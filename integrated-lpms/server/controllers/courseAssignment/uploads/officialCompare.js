'use strict';

/**
 * POST /api/course-assignments/compare-official[?preview=1]   (Program Head)
 *
 * Ported from the stand-alone module (courseOfferingAssignmentController.
 * compareOfficialOfferings). Compares the program's pre-assignment with the
 * registrar's official SUBJECT OFFERINGS (an .xls/.xlsx/.csv export, or the
 * same as a PDF), using utils/m1/officialMatch.js:
 *
 *   confirmed    Lead + Contributors = the official set
 *   differs      Accept → the official set (a Lead who isn't official must be
 *                replaced by one picked from it)
 *   not_offered  keep (default) or archive
 *   new          Accept → added (Lead from the official set)
 *
 * The preview also lists schedule conflicts (the same faculty member, the same
 * day, overlapping times; TH read before T), registrar names that match no one,
 * and warns when the file is for another semester than the current term.
 *
 * The commit takes `decisions` (JSON): [{ course_code, action, lead_name? }]
 * and writes everything as ONE undoable import batch. Rows it confirms or
 * updates are marked Confirmed (official) (official_confirmed_at); the others
 * stay Pre-assigned. History source: 'official'.
 */

const db = require('../../../models');
const { syncOfferingForAssignment } = require('../../../services/offeringSyncService');
const { removeUploads, hasPdfMagic } = require('../../../middleware/upload');
const { isPreviewRequest } = require('../../../utils/m1/importPreview');
const {
  readMatrix, readSubjectOfferingsPdf, looksLikeSubjectOfferingsMatrix, parseSubjectOfferingsMatrix,
  extractProgramAssignments, filterOfferingsForProgram, yearLevelFromCode,
} = require('../../../utils/m1/teachingAssignmentParser');
const { programCoursePrefixes, programKeyFromPrefixes } = require('../../../utils/m1/courseCodeRules');
const { nameMatches, matchFacultyName, samePeople, buildOfficialCourses, sectionsOf, compareWithOfficial } = require('../../../utils/m1/officialMatch');
const { findScheduleConflicts } = require('../../../utils/m1/scheduleConflicts');
const { displayName } = require('../../../utils/m1/nameCase');
const { uploadTerm, headProgramFor } = require('../../../utils/m1/uploadScope');
const { beginImportBatch, completeImportBatch } = require('../importController');
const { registrarSectionPrograms } = require('../../../services/registrarCodes');

const codeKey = (s) => String(s || '').trim().toUpperCase();
const semesterOf = (p) => {
  const s = String((p && p.semester) || '').toLowerCase();
  return (s === '2' || s.includes('2nd') || s.includes('second')) ? 2 : 1;
};
const leadOf = (r) => (r && r.faculty_id ? { faculty_id: r.faculty_id, faculty_name: r.faculty_name } : null);

exports.compareOfficial = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
    const period = await uploadTerm(req, res);
    if (!period) return undefined;
    const program = await headProgramFor(req, res, req.body && (req.body.program_id || req.body.programId));
    if (!program) return undefined;

    const isPdf = hasPdfMagic(req.file.path);
    if (!isPdf && /\.pdf$/i.test(req.file.originalname || '')) return res.status(400).json({ error: "This file is named .pdf but isn't a PDF." });
    let matrix;
    try {
      matrix = isPdf ? await readSubjectOfferingsPdf(req.file.path) : readMatrix(req.file.path);
    } catch (err) {
      return res.status(err.status && err.status < 500 ? err.status : 400).json({ error: err.message || 'Could not read that file.' });
    }
    if (!looksLikeSubjectOfferingsMatrix(matrix)) {
      return res.status(400).json({
        error: isPdf
          ? "This PDF isn't the registrar's SUBJECT OFFERINGS (a table with CODE | COURSE NO | … | FACULTY). If it's the Program of Study, upload it in Course Offerings instead."
          : "This isn't the registrar's SUBJECT OFFERINGS export (CODE | COURSE NO | … | FACULTY). Download it from the registrar and try again.",
      });
    }

    const prefixes = programCoursePrefixes(program.code);
    const programKey = programKeyFromPrefixes(prefixes);
    const sectionPrograms = await registrarSectionPrograms();
    const parsed = parseSubjectOfferingsMatrix(matrix);
    if (isPdf && parsed.offerings.length && !parsed.faculty.length) {
      return res.status(400).json({ error: 'This PDF has no FACULTY names in the table. If its columns were cut off onto another page, print it again with "Fit to page width" (landscape) and upload that.' });
    }
    const extracted = extractProgramAssignments(parsed, prefixes, { programKey, sectionPrograms });
    const offerings = filterOfferingsForProgram(parsed.offerings, { prefixes, programKey, sectionPrograms });
    const facultyRows = await db.Faculty.findAll();
    const facultyList = facultyRows.map((f) => ({ id: f.faculty_id, name: f.name, status: f.status }));
    const official = buildOfficialCourses(extracted, offerings, facultyList);
    const officialOf = (code) => official.find((c) => codeKey(c.course_code) === codeKey(code)) || null;

    const programRows = await db.CourseOfferingAssignment.findAll({ where: { academic_period_id: period.academic_period_id, program_id: program.program_id } });
    const live = programRows.filter((r) => r.status !== 'Archived');
    const comparison = compareWithOfficial(live.map((r) => ({ ...r.get({ plain: true }), id: r.co_assign_id })), official);
    const counts = { confirmed: 0, differs: 0, not_offered: 0, new: 0 };
    comparison.forEach((r) => { counts[r.case] += 1; });

    const programCourseNos = new Set(offerings.map((o) => o.courseNo));
    let scheduleConflicts = [];
    try {
      scheduleConflicts = findScheduleConflicts(parsed.offerings, {
        relevant: (o) => programCourseNos.has(o.courseNo),
        nameOf: (n) => { const f = matchFacultyName(n, facultyList); return displayName(f ? f.name : n); },
      });
    } catch (err) {
      console.warn('[compare] schedule conflicts skipped:', err.message);
    }

    if (isPreviewRequest(req)) {
      const termSem = semesterOf(period);
      const termMismatch = parsed.termSemester && Number(parsed.termSemester) !== termSem
        ? `This file is for "${parsed.term}" but the current term is ${period.label}.` : null;
      return res.json({
        preview: true,
        filename: req.file.originalname,
        term_mismatch: termMismatch,
        term: parsed.term || null,
        program: program.code,
        counts,
        unmatched: [...new Set(official.flatMap((c) => c.people.filter((p) => !p.matched).map((p) => p.registrar_name)))],
        schedule_conflicts: scheduleConflicts,
        rows: comparison,
      });
    }

    // ---------- COMMIT ----------
    let decisions = req.body && req.body.decisions;
    try { decisions = typeof decisions === 'string' ? JSON.parse(decisions) : decisions; } catch { decisions = null; }
    const decisionBy = new Map((Array.isArray(decisions) ? decisions : []).filter((d) => d && d.course_code).map((d) => [codeKey(d.course_code), d]));
    const decide = (row) => decisionBy.get(codeKey(row.course_code)) || {};

    const errors = [];
    const plan = [];
    for (const row of comparison) {
      const d = decide(row);
      if (row.case === 'confirmed') { plan.push({ row, op: 'confirm' }); continue; }
      if (row.case === 'not_offered') { if (d.action === 'archive') plan.push({ row, op: 'archive' }); continue; }
      if (d.action !== 'accept' || row.no_official_faculty) continue;
      const people = (officialOf(row.course_code) || { people: [] }).people;
      let lead = row.proposed ? row.proposed.lead : null;
      if (d.lead_name) {
        const pick = people.find((p) => nameMatches(p.faculty_name, d.lead_name) || nameMatches(p.registrar_name, d.lead_name));
        if (!pick) { errors.push({ course_code: row.course_code, message: `${d.lead_name} is not teaching ${row.course_code} in the official list.` }); continue; }
        lead = { faculty_id: pick.faculty_id, faculty_name: pick.faculty_name };
      }
      if (row.case === 'differs' && !lead) { errors.push({ course_code: row.course_code, message: `Pick a Lead for ${row.course_code} from the official faculty.` }); continue; }
      plan.push({ row, op: row.case === 'new' ? 'add' : 'update', lead, people });
    }
    if (errors.length) return res.status(400).json({ error: errors.map((e) => e.message).join(' '), errors });

    const batch = await beginImportBatch('course_offering_assignments', period.academic_period_id, req.file.originalname, req.user);
    const now = new Date();
    const byId = new Map(programRows.map((r) => [r.co_assign_id, r]));
    const applied = { confirmed: 0, updated: 0, added: 0, archived: 0 };
    const facultyById = new Map(facultyRows.map((f) => [f.faculty_id, f]));
    const history = (row, action, before, note) => db.CourseAssignmentHistory.create({
      academic_period_id: period.academic_period_id, program_id: program.program_id, course_code: row.course_code, course_name: row.course_name,
      action, lead_before: before ? before.lead : null, lead_after: leadOf(row), contributors_before: before ? before.contributors : null,
      contributors_after: row.contributors || [], source: 'official', changed_by_account_id: req.user.user_id, note: note || req.file.originalname,
    });
    const peopleOn = (r) => (r ? [...(r.faculty_name ? [{ faculty_id: r.faculty_id, faculty_name: r.faculty_name }] : []), ...(Array.isArray(r.contributors) ? r.contributors : [])] : []);
    const sectionsFor = (code, r) => sectionsOf(officialOf(code)).map((s) => {
      const same = peopleOn(r).find((a) => samePeople(a, s));
      return same ? { ...s, faculty_name: same.faculty_name, faculty_id: same.faculty_id ?? s.faculty_id } : s;
    });
    // Only Active faculty in the term's list can be assigned.
    const activeOrNull = (p) => (p && p.faculty_id && facultyById.get(p.faculty_id) && facultyById.get(p.faculty_id).status === 'Active' ? p : null);

    await db.sequelize.transaction(async (transaction) => {
      for (const step of plan) {
        const { row } = step;
        const existing = row.assignment_id ? byId.get(row.assignment_id) : null;
        if (step.op === 'confirm') {
          const was = Boolean(existing.official_confirmed_at);
          await existing.update({ official_confirmed_at: now, sections: sectionsFor(row.course_code, existing) }, { transaction });
          if (!was) await history(existing, 'official_confirmed', { lead: leadOf(existing), contributors: existing.contributors || [] });
          applied.confirmed += 1;
          continue;
        }
        if (step.op === 'archive') {
          const before = { lead: leadOf(existing), contributors: existing.contributors || [] };
          await existing.update({ status: 'Archived' }, { transaction });
          await history(existing, 'archived', before, `Not in the official Subject Offerings (${req.file.originalname})`);
          applied.archived += 1;
          continue;
        }
        const target = existing || programRows.find((r) => r.status === 'Archived' && codeKey(r.course_code) === codeKey(row.course_code)) || null;
        const lead = activeOrNull(step.lead);
        const contributors = step.people
          .filter((p) => !(step.lead && samePeople(step.lead, p)))
          .filter((p) => activeOrNull(p))
          .map((p) => ({ faculty_id: p.faculty_id, faculty_name: displayName(p.faculty_name) }));
        const course = await db.Course.findOne({ where: { course_no: codeKey(row.course_code) } });
        let synced = null;
        if (course) {
          synced = await syncOfferingForAssignment({
            courseId: course.course_id, programId: program.program_id, academicPeriodId: period.academic_period_id,
            facultyId: lead ? lead.faculty_id : null, facultyName: lead ? lead.faculty_name : null, actorUser: req.user,
          }, transaction);
        }
        const fields = {
          faculty_id: lead ? lead.faculty_id : null,
          faculty_name: lead ? displayName(lead.faculty_name) : null,
          stakeholder_id: lead && synced ? synced.stakeholderId || null : null,
          contributors,
          status: lead ? 'Active' : 'Unassigned',
          official_confirmed_at: now,
          sections: sectionsFor(row.course_code, target),
        };
        if (target) {
          const before = { lead: leadOf(target), contributors: target.contributors || [] };
          if (Number(target.faculty_id || 0) !== Number(fields.faculty_id || 0)) fields.date_assigned = lead ? now : null;
          if (!target.pc_offering_id && synced && synced.offering) fields.pc_offering_id = synced.offering.pc_offering_id;
          await target.update(fields, { transaction });
          await history(target, 'official_updated', before);
          applied[existing ? 'updated' : 'added'] += 1;
        } else {
          const off = officialOf(row.course_code);
          const created = await db.CourseOfferingAssignment.create({
            pc_offering_id: synced && synced.offering ? synced.offering.pc_offering_id : null,
            course_id: course ? course.course_id : null,
            program_id: program.program_id,
            academic_period_id: period.academic_period_id,
            course_code: codeKey(row.course_code),
            course_name: row.course_name || (off && off.course_name) || (course && course.course_title) || null,
            year_level: (course && course.year_lvl) || yearLevelFromCode(row.course_code) || null,
            date_assigned: lead ? now : null,
            ...fields,
          }, { transaction });
          await history(created, 'official_updated', null, `Added from the official Subject Offerings (${req.file.originalname})`);
          applied.added += 1;
        }
      }
    });

    await completeImportBatch(batch, { ...applied, source: 'official' });
    return res.status(201).json({ applied, skipped: comparison.length - plan.length, counts, batch_id: batch ? batch.import_batch_id : null });
  } catch (err) {
    return next(err);
  } finally {
    removeUploads(req);
  }
};
