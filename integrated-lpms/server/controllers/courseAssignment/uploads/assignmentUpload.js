'use strict';

/**
 * Course assignments (Program Head) — ported from the stand-alone module
 * (courseOfferingAssignmentController: upload, revalidate, resend notice).
 *
 * POST /api/course-assignments/upload[?preview=1]
 *   The registrar's Teaching Assignment export (grouped by faculty), its Subject
 *   Offerings export (grouped by course; also as a PDF), or a flat sheet (Course
 *   Code, Course Name, Lead Faculty, Contributors, Year Level). Only the Program
 *   Head's program is kept, one row per course. Names are matched to the faculty
 *   list in any order, with or without middle initials; when several faculty
 *   share a course, the one with the most sections is the Lead and the others
 *   Contributors. Only Active faculty are assigned.
 *   Confirm writes every change with its history (source 'upload'), confirms the
 *   carried-over rows it matches, and lists the program's assignments the file
 *   doesn't have (missing). It notifies nobody: the Program Head sends the
 *   notices (Notify), so an undone upload has told no one.
 *
 * POST /api/course-assignments/revalidate   re-check every assignment against the
 *   current offerings and faculty list; returns { total, changed, summary }.
 *
 * POST /api/course-assignments/:id/notify { faculty_id }   tell one person, for real.
 */

const { Op } = require('sequelize');
const db = require('../../../models');
const { syncOfferingForAssignment } = require('../../../services/offeringSyncService');
const { notifyPerson } = require('../../../services/assignmentDelivery');
const { pastTermProblem, currentTerm } = require('../../../services/termGuard');
const { removeUploads, hasPdfMagic } = require('../../../middleware/upload');
const { parseSheet, pick } = require('../../../utils/m1/excelParser');
const { isPreviewRequest, PreviewRows, previewResponse } = require('../../../utils/m1/importPreview');
const {
  looksLikeTeachingAssignment, parseTeachingAssignment, looksLikeSubjectOfferings, parseSubjectOfferings,
  readSubjectOfferingsPdf, parseSubjectOfferingsMatrix, extractProgramAssignments, leftOutCourses,
} = require('../../../utils/m1/teachingAssignmentParser');
const { programCoursePrefixes, programKeyFromPrefixes, matchesPrefixes } = require('../../../utils/m1/courseCodeRules');
const { findFaculty, nameMatches } = require('../../../services/facultyMatch');
const { displayName } = require('../../../utils/m1/nameCase');
const { uploadTerm, headProgramFor, headPrograms } = require('../../../utils/m1/uploadScope');
const { beginImportBatch, completeImportBatch } = require('../importController');
const { registrarSectionPrograms } = require('../../../services/registrarCodes');

const codeKey = (s) => String(s || '').trim().toUpperCase();
const leadOf = (r) => (r && r.faculty_id ? { faculty_id: r.faculty_id, faculty_name: r.faculty_name } : null);
const peopleKey = (list) => JSON.stringify((list || []).map((c) => Number(c.faculty_id) || String(c.faculty_name || '').toLowerCase()).sort());

/** The faculty list as a lookup, with the one shared matcher (services/facultyMatch.js). */
function facultyLists(faculty) {
  return { find: (name) => findFaculty(name, faculty) };
}

/** This term's offerings of the program, by course code. */
async function offeredByCode(programId, periodId) {
  const offerings = await db.ProgramCourseOffering.findAll({ where: { program_id: programId, academic_period_id: periodId, archived: false } });
  const courses = offerings.length ? await db.Course.findAll({ where: { course_id: offerings.map((o) => o.course_id) } }) : [];
  const out = new Map();
  for (const o of offerings) {
    const c = courses.find((x) => x.course_id === o.course_id);
    if (c && !c.archived) out.set(codeKey(c.course_no), { course: c, offering: o });
  }
  return out;
}

/**
 * Read the file into one row per course: { course_code, course_name, lead_name, other_names, year_level, sections_by_name, meta }.
 * Only the program's OWN courses are kept (course number starts with its prefix, BSIT → BIT…); shared
 * courses (GEE, MATH, PE, NSTP …) and other programs' courses go to extraction.leftOut instead.
 */
async function readAssignmentFile(file, program) {
  const prefixes = programCoursePrefixes(program.code);
  const programKey = programKeyFromPrefixes(prefixes);
  const isPdf = /\.pdf$/i.test(file.originalname || '');
  if (isPdf && !hasPdfMagic(file.path)) throw Object.assign(new Error(`"${file.originalname}" isn't a real PDF file.`), { status: 400 });
  let parsed = null;
  // The PDF reader returns the table's rows (a matrix); parse it like the Excel export.
  if (isPdf) parsed = parseSubjectOfferingsMatrix(await readSubjectOfferingsPdf(file.path));
  else if (looksLikeTeachingAssignment(file.path)) parsed = parseTeachingAssignment(file.path);
  else if (looksLikeSubjectOfferings(file.path)) parsed = parseSubjectOfferings(file.path);
  if (parsed) {
    const rows = extractProgramAssignments(parsed, prefixes, { programKey, sectionPrograms: await registrarSectionPrograms() }).map((e) => ({
      course_code: e.course_code, course_name: e.course_name, lead_name: e.lead_name || '', other_names: e.other_names || [],
      year_level: e.year_level, sections_by_name: e.sections_by_name || {}, sections: e.sections || [],
      meta: { semester: e.semester, shared: e.shared, leadChosen: (e.other_names || []).length > 0 },
    }));
    return {
      rows, headers: ['Course Code', 'Course Name', 'Lead Faculty', 'Contributors', 'Year Level'],
      extraction: { layout: parsed.layout || (isPdf ? 'subject-offerings-pdf' : 'export'), term: parsed.term || null, termSemester: parsed.termSemester ?? null, orphans: parsed.orphans || [] },
      leftOut: leftOutCourses(parsed.offerings, prefixes),
    };
  }
  let sheet;
  try { sheet = parseSheet(file.path); } catch {
    throw Object.assign(new Error(`Could not read "${file.originalname}" as a spreadsheet.`), { status: 400 });
  }
  if (!sheet.headers.length || !sheet.rows.length) throw Object.assign(new Error(`"${file.originalname}" is empty: no course rows.`), { status: 400 });
  const allRows = sheet.rows.map((row) => {
    const contributorsRaw = pick(row, 'contributors', 'contributor', 'coteachers', 'coteacher', 'cofaculty', 'contributingfaculty');
    return {
      course_code: String(pick(row, 'courseid', 'coursecode', 'code', 'courseno', 'coursenumber', 'subjectcode') || '').trim(),
      course_name: pick(row, 'coursename', 'courseoffering', 'coursetitle', 'coursedescription', 'description', 'title', 'subjectname', 'name'),
      lead_name: String(pick(row, 'leadfaculty', 'leadfacultyname', 'lead', 'facultyname', 'assignedfaculty', 'faculty', 'instructorname', 'instructor', 'professor', 'teacher') || '').trim(),
      other_names: contributorsRaw ? String(contributorsRaw).split(/[;,]/).map((s) => s.trim()).filter(Boolean) : [],
      year_level: pick(row, 'yearlevel', 'yearlvl', 'year', 'level', 'yr'),
      sections_by_name: {},
      sections: [],
      meta: null,
    };
  });
  // A row with no code stays, so the preview can say it's missing.
  const isOwn = (r) => !r.course_code || matchesPrefixes(r.course_code, prefixes);
  const leftOut = leftOutCourses(allRows.filter((r) => !isOwn(r)).map((r) => ({ baseCode: r.course_code, title: r.course_name })), prefixes);
  const rows = allRows.filter(isOwn);
  return { rows, headers: sheet.headers, extraction: { layout: 'flat', term: null, termSemester: null, orphans: [] }, leftOut };
}

const YEARS = { 1: 'FIRST YEAR', 2: 'SECOND YEAR', 3: 'THIRD YEAR', 4: 'FOURTH YEAR' };
const yearOf = (v, course) => {
  const s = String(v || '').trim();
  const d = s.match(/[1-4]/);
  if (/first|1st/i.test(s) || (d && d[0] === '1')) return YEARS[1];
  if (/second|2nd/i.test(s) || (d && d[0] === '2')) return YEARS[2];
  if (/third|3rd/i.test(s) || (d && d[0] === '3')) return YEARS[3];
  if (/fourth|4th/i.test(s) || (d && d[0] === '4')) return YEARS[4];
  return (course && course.year_lvl) || null;
};

async function writeHistory(entry) {
  await db.CourseAssignmentHistory.create({ source: 'upload', ...entry });
}

exports.uploadAssignments = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
    const period = await uploadTerm(req, res);
    if (!period) return undefined;
    const program = await headProgramFor(req, res, req.body && (req.body.program_id || req.body.programId));
    if (!program) return undefined;

    const { rows, headers, extraction, leftOut: leftOutList } = await readAssignmentFile(req.file, program);
    const leftOut = { program: program.code, courses: leftOutList || [] };
    const offered = await offeredByCode(program.program_id, period.academic_period_id);
    const faculty = await db.Faculty.findAll();
    const lists = facultyLists(faculty);
    const asListed = (n) => { const m = lists.find(n); return m ? displayName(m.name) : displayName(String(n).trim()); };

    const preview = new PreviewRows();
    const records = [];
    const errors = [];
    const warnings = [];
    const claimed = new Map();

    rows.forEach((row, i) => {
      const rowNum = i + 2;
      const code = codeKey(row.course_code);
      const lead = row.lead_name ? lists.find(row.lead_name) : null;
      const cells = {
        'Course Code': code, 'Course Name': row.course_name ? String(row.course_name).trim() : '',
        'Lead Faculty': row.lead_name ? asListed(row.lead_name) : '', Contributors: row.other_names.map(asListed).join(', '),
        'Year Level': row.year_level ? String(row.year_level) : '',
      };
      if (!code) {
        errors.push({ row: rowNum, message: 'Missing Course Code: skipped.' });
        preview.error(rowNum, cells, [{ field: 'Course Code', message: 'Missing Course Code: this row is skipped.' }]);
        return;
      }
      const hit = offered.get(code);
      if (!hit) {
        const message = `${code} is not in ${program.code}'s course offerings for ${period.label}: add it to the course offerings first. This row is skipped.`;
        errors.push({ row: rowNum, message });
        preview.error(rowNum, cells, [{ field: 'Course Code', message }]);
        return;
      }
      if (claimed.has(code)) {
        const message = `This course is already on row ${claimed.get(code)}: a course is assigned once. This row is skipped.`;
        errors.push({ row: rowNum, message });
        preview.error(rowNum, cells, [{ field: 'Course Code', message }]);
        return;
      }
      claimed.set(code, rowNum);
      const issues = [];
      let leadFaculty = null;
      // A name that isn't in the faculty list is still extracted: it is kept as the
      // Lead, labelled "Not in faculty list", until that person is added to the
      // Faculty page (Re-validate then links it).
      let unlistedLead = null;
      if (row.lead_name && !lead) {
        unlistedLead = displayName(row.lead_name);
        issues.push({ field: 'Lead Faculty', message: `${unlistedLead} is not in the faculty list: kept as Lead and labelled "Not in faculty list". Add them on the Faculty page and the course links to them automatically.` });
      }
      else if (lead && lead.status !== 'Active') issues.push({ field: 'Lead Faculty', message: `${displayName(lead.name)} is ${lead.status}: only Active faculty are assigned, so the course is imported Unassigned.` });
      else if (lead) leadFaculty = lead;
      if (!row.lead_name) issues.push({ field: 'Lead Faculty', message: 'No Lead Faculty: the course is imported Unassigned.' });
      if (row.meta && row.meta.leadChosen && leadFaculty) {
        const counts = Object.entries(row.sections_by_name).map(([n, s]) => `${displayName(n)} (${s.length} section${s.length === 1 ? '' : 's'})`).join(', ');
        issues.push({ field: 'Lead Faculty', message: `Taught by ${counts}. Lead set to ${displayName(leadFaculty.name)} (most sections); change it in Edit if needed.` });
      }
      const contributors = [];
      for (const n of row.other_names) {
        const f = lists.find(n);
        if (!f) {
          const nm = displayName(n);
          if (unlistedLead && nameMatches(nm, unlistedLead)) continue;
          if (contributors.some((c) => !c.faculty_id && nameMatches(c.faculty_name, nm))) continue;
          issues.push({ field: 'Contributors', message: `${nm} is not in the faculty list: kept and labelled "Not in faculty list".` });
          contributors.push({ faculty_id: null, faculty_name: nm, not_listed: true });
          continue;
        }
        if (f.status !== 'Active') { issues.push({ field: 'Contributors', message: `${displayName(f.name)} is ${f.status}: left out.` }); continue; }
        if (leadFaculty && f.faculty_id === leadFaculty.faculty_id) continue;
        if (contributors.some((c) => c.faculty_id === f.faculty_id)) continue;
        contributors.push({ faculty_id: f.faculty_id, faculty_name: displayName(f.name) });
      }
      if (row.meta && row.meta.semester && extraction.termSemester && row.meta.semester !== extraction.termSemester) {
        issues.push({ field: 'Course Code', message: `${code} reads as semester ${row.meta.semester}, but the file is for semester ${extraction.termSemester}; imported as is.` });
      }
      cells.Status = leadFaculty ? 'Active' : 'Unassigned';
      if (issues.length) { preview.warning(rowNum, cells, issues); warnings.push({ row: rowNum, course_code: code, message: issues.map((x) => x.message).join(' ') }); } else preview.ok(rowNum, cells);
      const sections = Object.entries(row.sections_by_name).map(([n, secs]) => {
        const f = lists.find(n);
        return { faculty_name: f ? displayName(f.name) : displayName(n), faculty_id: f ? f.faculty_id : null, sections: secs };
      });
      records.push({
        code, course: hit.course, offering: hit.offering, course_name: row.course_name ? String(row.course_name).trim() : hit.course.course_title,
        lead: leadFaculty, unlistedLead, contributors, year_level: yearOf(row.year_level, hit.course), sections,
      });
    });

    if (isPreviewRequest(req)) return previewResponse(res, { filename: req.file.originalname, headers, preview, extra: { extraction, leftOut } });
    if (!records.length && !rows.length && leftOut.courses.length) {
      return res.status(400).json({ error: `None of the courses in this file are ${program.code} courses (left out ${leftOut.courses.length}).`, headers, errors, leftOut });
    }
    if (!records.length) return res.status(400).json({ error: 'No valid rows found.', headers, errors });

    const batch = await beginImportBatch('course_offering_assignments', period.academic_period_id, req.file.originalname, req.user);
    const existing = await db.CourseOfferingAssignment.findAll({ where: { academic_period_id: period.academic_period_id, program_id: program.program_id } });
    const byCode = new Map();
    for (const a of existing) if (a.status !== 'Archived' && !byCode.has(codeKey(a.course_code))) byCode.set(codeKey(a.course_code), a);

    let inserted = 0; let updated = 0; let unchanged = 0; let confirmed = 0;
    await db.sequelize.transaction(async (transaction) => {
      for (const r of records) {
        const old = byCode.get(r.code);
        const status = r.lead ? 'Active' : 'Unassigned';
        const leadName = r.lead ? displayName(r.lead.name) : (r.unlistedLead || null);
        if (old) {
          const leadSame = Number(old.faculty_id || 0) === Number(r.lead ? r.lead.faculty_id : 0)
            && (r.lead || (!old.faculty_name && !leadName) || nameMatches(old.faculty_name, leadName));
          const contribSame = peopleKey(old.contributors) === peopleKey(r.contributors);
          const carry = old.carried_over && !old.carry_confirmed_at;
          if (leadSame && contribSame && old.status === status && !carry) {
            if (r.sections.length) await old.update({ sections: r.sections }, { transaction });
            unchanged += 1;
            continue;
          }
          const before = { lead: leadOf(old), contributors: old.contributors || [] };
          let stakeholderId = old.stakeholder_id;
          if (!leadSame && r.lead) {
            const synced = await syncOfferingForAssignment({ courseId: r.course.course_id, programId: program.program_id, academicPeriodId: period.academic_period_id, facultyId: r.lead.faculty_id, facultyName: r.lead.name, actorUser: req.user }, transaction);
            stakeholderId = synced.stakeholderId || null;
          }
          await old.update({
            faculty_id: r.lead ? r.lead.faculty_id : null,
            faculty_name: leadName,
            previous_lead_name: !leadName && old.faculty_name ? old.faculty_name : old.previous_lead_name,
            stakeholder_id: r.lead ? stakeholderId : null,
            contributors: r.contributors,
            sections: r.sections.length ? r.sections : old.sections,
            year_level: r.year_level || old.year_level,
            status,
            date_assigned: leadSame ? old.date_assigned : new Date(),
            date_updated: new Date(),
            ...(carry ? { carry_confirmed_at: new Date() } : {}),
          }, { transaction });
          if (carry) confirmed += 1;
          updated += 1;
          await writeHistory({
            academic_period_id: period.academic_period_id, program_id: program.program_id, course_code: r.code, course_name: r.course_name,
            action: !leadSame ? (r.lead ? 'lead_changed' : 'unassigned') : (!contribSame ? 'contributors_changed' : 'carry_confirmed'),
            lead_before: before.lead, lead_after: leadOf(old), contributors_before: before.contributors, contributors_after: r.contributors,
            changed_by_account_id: req.user.user_id, note: req.file.originalname,
          });
        } else {
          const synced = await syncOfferingForAssignment({
            courseId: r.course.course_id, programId: program.program_id, academicPeriodId: period.academic_period_id,
            facultyId: r.lead ? r.lead.faculty_id : null, facultyName: r.lead ? r.lead.name : null, actorUser: req.user,
          }, transaction);
          const row = await db.CourseOfferingAssignment.create({
            pc_offering_id: synced.offering ? synced.offering.pc_offering_id : r.offering.pc_offering_id,
            course_id: r.course.course_id,
            program_id: program.program_id,
            academic_period_id: period.academic_period_id,
            course_code: r.course.course_no,
            course_name: r.course_name,
            year_level: r.year_level,
            stakeholder_id: r.lead ? synced.stakeholderId || null : null,
            faculty_id: r.lead ? r.lead.faculty_id : null,
            faculty_name: leadName,
            contributors: r.contributors,
            sections: r.sections,
            status,
            date_assigned: r.lead ? new Date() : null,
          }, { transaction });
          await db.AssignmentWorkflowLog.create({
            co_assign_id: row.co_assign_id, stakeholder_id: String(req.user.user_id), actor_user_id: req.user.user_id,
            actor_name: req.user.name, actor_role: 'PROGRAM_HEAD', action_type: 'ASSIGNED',
            note: `Assigned ${row.course_code} to ${leadName || 'nobody yet'} (upload)`, is_viewed: false,
          }, { transaction });
          inserted += 1;
          await writeHistory({
            academic_period_id: period.academic_period_id, program_id: program.program_id, course_code: r.code, course_name: r.course_name,
            action: 'assigned', lead_before: null, lead_after: leadOf(row), contributors_before: [], contributors_after: r.contributors,
            changed_by_account_id: req.user.user_id, note: req.file.originalname,
          });
        }
      }
    });

    const inFile = new Set(records.map((r) => r.code));
    const missing = existing
      .filter((a) => a.status !== 'Archived' && !inFile.has(codeKey(a.course_code)))
      .map((a) => ({ id: a.co_assign_id, course_code: a.course_code, course_name: a.course_name, faculty_name: a.faculty_name, status: a.status }));
    await completeImportBatch(batch, { inserted, updated, confirmed });
    return res.status(201).json({
      inserted, updated, unchanged, confirmed, skipped: errors.length, warnings, errors, headers, extraction, missing, leftOut,
      batch_id: batch ? batch.import_batch_id : null,
    });
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    removeUploads(req);
  }
};

/** POST /api/course-assignments/revalidate { period_id?, program_id? } */
exports.revalidate = async (req, res, next) => {
  try {
    const periodId = Number((req.body && (req.body.period_id || req.body.academic_period_id)) || req.query.period_id || req.query.academic_period_id) || null;
    const problem = await pastTermProblem(periodId);
    if (problem) return res.status(403).json(problem);
    const period = periodId ? await db.AcademicPeriod.findByPk(periodId) : await currentTerm();
    const where = { academic_period_id: period.academic_period_id, status: { [Op.ne]: 'Archived' } };
    if (req.user.activeRole === 'Program Head') {
      const mine = await headPrograms(req);
      where.program_id = mine.map((p) => p.program_id);
    } else if (req.body && req.body.program_id) where.program_id = Number(req.body.program_id);
    const rows = await db.CourseOfferingAssignment.findAll({ where });
    const faculty = await db.Faculty.findAll();
    const lists = facultyLists(faculty);
    const offerCache = new Map();
    let changed = 0;
    let updated = 0;
    const summary = {};
    for (const row of rows) {
      if (!offerCache.has(row.program_id)) offerCache.set(row.program_id, await offeredByCode(row.program_id, period.academic_period_id));
      const hit = offerCache.get(row.program_id).get(codeKey(row.course_code));
      const lead = row.faculty_id ? faculty.find((f) => f.faculty_id === row.faculty_id) : (row.faculty_name ? lists.find(row.faculty_name) : null);
      const leadOk = Boolean(hit && lead && lead.status === 'Active');
      // A Lead from the file who isn't in the faculty list keeps their name until added.
      const keepUnlisted = !leadOk && !row.faculty_id && row.faculty_name && !lead;
      const contributors = [];
      for (const c of (Array.isArray(row.contributors) ? row.contributors : [])) {
        // Older rows store a Contributor as a plain name.
        const cName = typeof c === 'string' ? c : c && c.faculty_name;
        const f = c && c.faculty_id ? faculty.find((x) => x.faculty_id === Number(c.faculty_id)) : lists.find(cName);
        if (f && f.status === 'Active') contributors.push({ faculty_id: f.faculty_id, faculty_name: displayName(f.name) });
        else if (!f && cName && !(c && c.faculty_id)) contributors.push({ faculty_id: null, faculty_name: cName, not_listed: true });
      }
      const next = {
        status: leadOk ? 'Active' : 'Unassigned',
        course_id: hit ? hit.course.course_id : row.course_id,
        pc_offering_id: hit ? hit.offering.pc_offering_id : row.pc_offering_id,
        faculty_id: leadOk ? lead.faculty_id : null,
        faculty_name: leadOk ? displayName(lead.name) : (keepUnlisted ? row.faculty_name : null),
        previous_lead_name: !leadOk && !keepUnlisted && row.faculty_name ? row.faculty_name : row.previous_lead_name,
        year_level: hit ? (hit.course.year_lvl || row.year_level) : row.year_level,
        contributors,
      };
      const differs = next.status !== row.status || Number(next.faculty_id || 0) !== Number(row.faculty_id || 0)
        || Number(next.pc_offering_id || 0) !== Number(row.pc_offering_id || 0) || (next.year_level || null) !== (row.year_level || null)
        || peopleKey(contributors) !== peopleKey(row.contributors);
      if (differs) {
        if (next.status !== row.status) changed += 1;
        const before = { lead: leadOf(row), contributors: row.contributors || [] };
        await row.update(next);
        updated += 1;
        // A newly linked Lead also becomes the course's instructor in Composition and Submissions.
        if (next.faculty_id && Number(next.faculty_id) !== Number((before.lead && before.lead.faculty_id) || 0)) {
          await syncOfferingForAssignment({
            courseId: row.course_id, courseCode: row.course_code, programId: row.program_id, academicPeriodId: row.academic_period_id,
            facultyId: next.faculty_id, facultyName: next.faculty_name, actorUser: req.user,
          });
        }
        await db.CourseAssignmentHistory.create({
          academic_period_id: row.academic_period_id, program_id: row.program_id || 0, course_code: row.course_code, course_name: row.course_name,
          action: 'revalidated', lead_before: before.lead, lead_after: leadOf(row), contributors_before: before.contributors, contributors_after: contributors,
          source: 'manual', changed_by_account_id: req.user.user_id, note: 'Re-validate',
        });
      }
      summary[next.status] = (summary[next.status] || 0) + 1;
    }
    return res.json({ total: rows.length, changed, updated, summary });
  } catch (err) {
    return next(err);
  }
};

/** POST /api/course-assignments/:id/notify { faculty_id } */
exports.notify = async (req, res, next) => {
  try {
    const row = await db.CourseOfferingAssignment.findByPk(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Course assignment not found.' });
    const problem = await pastTermProblem(row.academic_period_id);
    if (problem) return res.status(403).json(problem);
    if (req.user.activeRole === 'Program Head') {
      const mine = await headPrograms(req);
      if (!mine.some((p) => Number(p.program_id) === Number(row.program_id))) {
        return res.status(403).json({ error: 'You can only notify for your own program.' });
      }
    }
    const r = await notifyPerson(row, Number(req.body && req.body.faculty_id), req.user);
    return res.status(r.status).json({ message: r.message, sent: r.sent, mail: r.mail });
  } catch (err) {
    return next(err);
  }
};
