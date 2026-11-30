'use strict';

/**
 * POST /api/courses/upload[?preview=1]   (Program Head)
 *
 * Ported from the stand-alone module (courseController.uploadCourses and
 * programOfStudyController.uploadProgramOfStudy). Two kinds of file:
 *
 *   One spreadsheet (.xlsx/.xls/.csv): a flat course list (Code and Course
 *   Name required; year level, units, hours, classification, CMO, term,
 *   prerequisites optional), or the registrar's Subject Offerings export (only
 *   the Program Head's program is kept, one row per course). Unrecognised year
 *   levels are set in the next step (yearLevelOverrides / skipCodes).
 *
 *   The registrar's Program of Study PDFs (up to 4, usually two halves): reads
 *   each course (code, title, units, contact hours, prerequisites, year and
 *   semester) and the program, CMO, effectivity and revision; keeps only the
 *   current term's semester; checks the units against the printed totals (a
 *   warning when they don't match); lists the program's courses that the PDF
 *   doesn't have ("Not in the Program of Study", archive or keep); keeps the
 *   PDFs so the Dean can open them ("View Program of Study").
 *
 * Courses are one catalog: matched by code (updated) or added. Each imported
 * course gets this program's offering for the term (inheriting the last
 * approved revision), synced to Composition through offeringSyncService. One
 * import batch for Undo (courses, prerequisites, the term's offerings and
 * assignments; the kept PDFs are taken back separately).
 */

const fs = require('fs');
const { Op } = require('sequelize');
const db = require('../../../models');
const { ensureOfferingScaffold } = require('../../../services/offeringSyncService');
const { storeDocuments } = require('../../../services/curriculumDocuments');
const { removeUploads, hasPdfMagic } = require('../../../middleware/upload');
const { parseSheet, pick, canonicalize } = require('../../../utils/m1/excelParser');
const { isPreviewRequest, PreviewRows, previewResponse } = require('../../../utils/m1/importPreview');
const { looksLikeSubjectOfferings, parseSubjectOfferings, offeringRowsFromSubjectOfferings, leftOutCourses } = require('../../../utils/m1/teachingAssignmentParser');
const { programCoursePrefixes, programKeyFromPrefixes, matchesPrefixes } = require('../../../utils/m1/courseCodeRules');
const { parseProgramOfStudyPdf, yearLabel, semesterLabel } = require('../../../utils/m1/programOfStudyParser');
const { checkProgramOfStudy, numbersOfRow } = require('../../../utils/m1/programOfStudyChecks');
const { formatCredit, formatContactHrs } = require('../../../utils/m1/courseNumbers');
const { codeKey, findMatch, linkCounts, programCourses, mergeCourseLinks } = require('../../../utils/m1/courseReconcile');
const { uploadTerm, headProgramFor } = require('../../../utils/m1/uploadScope');
const { beginImportBatch, completeImportBatch } = require('../importController');

const YEAR_LONG = ['', 'FIRST YEAR', 'SECOND YEAR', 'THIRD YEAR', 'FOURTH YEAR'];
const parseJson = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
const trimOrNull = (v) => (v != null && String(v).trim() !== '' ? String(v).trim() : null);

/**
 * Only the program's OWN courses are imported: the course number starts with
 * one of its prefixes (BSIT → BIT…). Shared courses (GEE, MATH, PE, NSTP …) and
 * other programs' courses are left out and listed once in the preview.
 */
const leftOutPayload = (program, courses) => ({ program: program.code, courses });
const noOwnCoursesMessage = (program, leftOut) =>
  `None of the courses in this file are ${program.code} courses (left out ${leftOut.length}: ${leftOut.slice(0, 3).map((c) => c.code).join(', ')}${leftOut.length > 3 ? ', …' : ''}).`;

class CourseUploadError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/** 1 or 2: the semester of a term. */
function semesterOfPeriod(p) {
  const s = String((p && p.semester) || '').toLowerCase().trim();
  return (s === '2' || s.includes('2nd') || s.includes('second')) ? 2 : 1;
}

/** A messy year level ("2nd yr", "Sophomore", "III", "Year 4") as one of the four stored forms, or null. */
function normalizeYearLevel(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (!s) return null;
  if (s.includes('first') || s.includes('1st') || s.includes('freshman')) return 'FIRST YEAR';
  if (s.includes('second') || s.includes('2nd') || s.includes('sophomore')) return 'SECOND YEAR';
  if (s.includes('third') || s.includes('3rd') || s.includes('junior')) return 'THIRD YEAR';
  if (s.includes('fourth') || s.includes('4th') || s.includes('senior')) return 'FOURTH YEAR';
  if (/\biv\b/.test(s)) return 'FOURTH YEAR';
  if (/\biii\b/.test(s)) return 'THIRD YEAR';
  if (/\bii\b/.test(s)) return 'SECOND YEAR';
  if (/\bi\b/.test(s)) return 'FIRST YEAR';
  const d = s.match(/[1-4]/);
  return d ? YEAR_LONG[Number(d[0])] : null;
}

/** The year level from the code's level digit ("BIT313L" → THIRD YEAR), or null. */
function inferYearLevelFromCode(courseNo) {
  const m = String(courseNo || '').match(/\d+/);
  if (!m) return null;
  const lead = Number(m[0][0]);
  return lead >= 1 && lead <= 4 ? YEAR_LONG[lead] : null;
}

/** The program a sheet row names (code or name), else the uploader's program; null when it names another one. */
function makeProgramResolver(programs, defaultProgramId) {
  const byKey = new Map();
  for (const pr of programs) {
    if (pr.code) byKey.set(canonicalize(pr.code), pr.program_id);
    if (pr.name) byKey.set(canonicalize(pr.name), pr.program_id);
  }
  return (raw) => {
    const k = canonicalize(raw);
    if (!k) return defaultProgramId;
    if (byKey.has(k)) return byKey.get(k);
    for (const pr of programs) {
      const nk = canonicalize(pr.name);
      if (nk && (nk.includes(k) || k.includes(nk))) return pr.program_id;
    }
    return null;
  };
}

/** Sheet rows → course fields (no database). Code and Course Name are required. */
function parseCourseRows(rows) {
  const parsed = [];
  const errors = [];
  const skipped = [];
  rows.forEach((row, i) => {
    const rowNum = row._rowNum || i + 2;
    const course_no = pick(row, 'courseno', 'coursenumber', 'coursecode', 'code', 'courseid', 'subjectcode', 'catalogno', 'catalognumber', 'subject');
    const course_title = pick(row, 'coursetitle', 'title', 'coursename', 'descriptivetitle', 'subjecttitle', 'descriptiontitle', 'description', 'name');
    const common = {
      rowNum,
      program_raw: trimOrNull(pick(row, 'program', 'programcode', 'prog', 'programname', 'curriculum', 'degreeprogram', 'degree', 'major')),
      term: trimOrNull(pick(row, 'term', 'semester', 'sem', 'schoolyear', 'sy', 'termsemester')),
      credit: trimOrNull(pick(row, 'credit', 'credits', 'creditunits', 'creditunit', 'units', 'unit', 'noofunits', 'totalunits')),
      contact_hrs: trimOrNull(pick(row, 'contacthours', 'contacthrs', 'contacthour', 'contact', 'hours', 'hrs', 'hoursperweek', 'hrsperweek')),
      classification: trimOrNull(pick(row, 'classification', 'classif', 'category', 'coursecategory', 'type', 'coursetype')),
      cmo: trimOrNull(pick(row, 'cmo', 'cmono', 'cmonumber', 'cmoref', 'memo', 'chedmemo', 'ched')),
      prereqRaw: pick(row, 'prerequisites', 'prerequisite', 'prereq', 'prereqs', 'prerequisitecodes', 'prerequisitecourses'),
    };
    const rawYear = pick(row, 'yearlevel', 'yearlvl', 'year', 'level', 'yr', 'yearstanding', 'standing');
    if (!course_no || !course_title) {
      errors.push({ row: rowNum, message: 'Missing Code or Course Name: skipped.' });
      skipped.push({ ...common, course_no: trimOrNull(course_no), course_title: trimOrNull(course_title), year_lvl_raw: trimOrNull(rawYear) });
      return;
    }
    const codeStr = String(course_no).trim().toUpperCase();
    const normYear = normalizeYearLevel(rawYear);
    const inferred = normYear ? null : inferYearLevelFromCode(codeStr);
    parsed.push({
      ...common,
      course_no: codeStr,
      course_title: String(course_title).trim(),
      year_lvl_raw: trimOrNull(rawYear),
      year_lvl: normYear || inferred,
      year_inferred: !normYear && Boolean(inferred),
    });
  });
  return { parsed, errors, skipped };
}

/** This program's offering of a course in the term (created like assignment sync does, then scaffolded for Composition). */
async function ensureOffering({ course, program, period, revisionNumber = null }) {
  let offering = await db.ProgramCourseOffering.findOne({
    where: { course_id: course.course_id, program_id: program.program_id, academic_period_id: period.academic_period_id },
    order: [['pc_offering_id', 'DESC']],
  });
  if (offering) {
    if (revisionNumber && offering.revision_number !== revisionNumber && !offering.approved_at) await offering.update({ revision_number: revisionNumber });
    return { offering, created: false };
  }
  const priorApproved = await db.ProgramCourseOffering.findOne({
    where: { course_id: course.course_id, program_id: program.program_id, approved_at: { [Op.ne]: null } },
    order: [['revision_number', 'DESC'], ['pc_offering_id', 'DESC']],
  });
  offering = await db.ProgramCourseOffering.create({
    course_id: course.course_id,
    program_id: program.program_id,
    dept_id: program.dept_id,
    academic_period_id: period.academic_period_id,
    school_year: period.school_year || null,
    semester: period.semester || null,
    revision_number: priorApproved ? priorApproved.revision_number : (revisionNumber || 1),
    base_pc_offering_id: priorApproved ? priorApproved.pc_offering_id : null,
    has_modifications: false,
    is_revision_incremented: false,
    approved_at: null,
    course_description: (priorApproved && priorApproved.course_description) || `Course learning plan for ${course.course_no} — ${course.course_title}.`,
  });
  await ensureOfferingScaffold(offering);
  return { offering, created: true };
}

/** A changed year level is copied onto the course's assignments in the term. */
async function pushYearLevel(course, periodId, yearLvl) {
  if (!yearLvl) return;
  await db.CourseOfferingAssignment.update({ year_level: yearLvl }, { where: { course_code: course.course_no, academic_period_id: periodId } });
}

/** One course per code across the catalog: the active row wins over an archived one. */
async function courseIndex() {
  const all = await db.Course.findAll();
  const byNo = new Map();
  for (const c of all.sort((a, b) => Number(a.archived) - Number(b.archived))) {
    const k = codeKey(c.course_no);
    if (!byNo.has(k)) byNo.set(k, c);
  }
  return byNo;
}

/* ─── spreadsheet ────────────────────────────────────────────────────────── */

async function uploadSheet(req, res, { period, program, file }) {
  let rows;
  let headers;
  let sheetLayout = 'flat';
  let sheetTerm = null;
  let otherProgramCount = 0;
  let leftOut = [];
  const prefixes = programCoursePrefixes(program.code);
  try {
    if (looksLikeSubjectOfferings(file.path)) {
      sheetLayout = 'subject-offerings';
      const sheet = parseSubjectOfferings(file.path);
      leftOut = leftOutCourses(sheet.offerings, prefixes);
      const programKey = programKeyFromPrefixes(prefixes);
      const firstRowOf = new Map();
      for (const o of sheet.offerings) {
        const k = String(o.baseCode || '').toUpperCase();
        const r = (o.rows && o.rows[0]) || null;
        if (r && (!firstRowOf.has(k) || r < firstRowOf.get(k))) firstRowOf.set(k, r);
      }
      const allBases = new Set(sheet.offerings.map((o) => String(o.baseCode || '').toUpperCase()));
      rows = offeringRowsFromSubjectOfferings(sheet, { prefixes, programKey })
        .map((r) => ({ courseno: r.courseno, coursetitle: r.description, units: r.units, term: r.term, yearlevel: r.yearlevel, _rowNum: firstRowOf.get(String(r.courseno).toUpperCase()) }))
        .sort((a, b) => (a._rowNum || 0) - (b._rowNum || 0));
      otherProgramCount = allBases.size - rows.length;
      headers = sheet.headers;
      sheetTerm = sheet.term || null;
    } else {
      ({ rows, headers } = parseSheet(file.path));
    }
  } catch {
    throw new CourseUploadError(`Could not read "${file.originalname}" as a spreadsheet. Save it as .xlsx, .xls or .csv and try again.`);
  }
  if (!headers.length || !rows.length) throw new CourseUploadError(`"${file.originalname}" is empty: no course rows under the header row.`);

  const read = parseCourseRows(rows);
  const { errors, skipped } = read;
  // A flat course list goes through the same rule as the registrar's export.
  if (sheetLayout === 'flat') {
    const notOwn = read.parsed.filter((p) => !matchesPrefixes(p.course_no, prefixes));
    leftOut = leftOutCourses(notOwn.map((p) => ({ baseCode: p.course_no, title: p.course_title })), prefixes);
  }
  const parsed = read.parsed.filter((p) => matchesPrefixes(p.course_no, prefixes));
  const programs = await db.Program.findAll({ attributes: ['program_id', 'code', 'name'], raw: true });
  const resolveProgramId = makeProgramResolver(programs, program.program_id);
  const unresolvedPrograms = new Set();
  const otherPrograms = new Set();
  for (const p of parsed) {
    const pid = p.program_raw ? resolveProgramId(p.program_raw) : program.program_id;
    if (p.program_raw && pid === null) unresolvedPrograms.add(p.program_raw);
    else if (pid !== null && Number(pid) !== Number(program.program_id)) otherPrograms.add(p.program_raw);
  }
  const inferredYearCount = parsed.filter((p) => p.year_inferred).length;

  if (isPreviewRequest(req)) {
    if (!parsed.length && !skipped.length) throw new CourseUploadError(leftOut.length ? noOwnCoursesMessage(program, leftOut) : 'No course rows found.');
    const cellsFor = (p) => ({
      'Course No.': p.course_no || '', 'Course Title': p.course_title || '', Program: p.program_raw || '', 'Year Level': p.year_lvl_raw || '',
      Term: p.term || '', Credit: p.credit || '', 'Contact Hours': p.contact_hrs || '', CMO: p.cmo || '',
      Prerequisites: p.prereqRaw ? String(p.prereqRaw).trim() : '',
    });
    const preview = new PreviewRows();
    const all = [...parsed.map((p) => ({ p, bad: false })), ...skipped.map((p) => ({ p, bad: true }))].sort((a, b) => a.p.rowNum - b.p.rowNum);
    for (const { p, bad } of all) {
      const cells = cellsFor(p);
      if (bad) {
        const missing = [];
        if (!p.course_no) missing.push({ field: 'Course No.', message: 'Missing Code: this row is skipped.' });
        if (!p.course_title) missing.push({ field: 'Course Title', message: 'Missing Course Name: this row is skipped.' });
        preview.error(p.rowNum, cells, missing);
        continue;
      }
      const warnings = [];
      if (p.year_lvl === null) warnings.push({ field: 'Year Level', message: p.year_lvl_raw ? `Year level "${p.year_lvl_raw}" wasn't recognised: you set it in the next step.` : 'No year level given: you set it in the next step.' });
      const pid = p.program_raw ? resolveProgramId(p.program_raw) : program.program_id;
      if (p.program_raw && pid === null) warnings.push({ field: 'Program', message: `Program "${p.program_raw}" is not a program here; the row goes to ${program.code}.` });
      else if (pid !== null && Number(pid) !== Number(program.program_id)) warnings.push({ field: 'Program', message: `This row is for another program (${p.program_raw}): it goes to ${program.code}, the only program you can upload for.` });
      if (warnings.length) preview.warning(p.rowNum, cells, warnings); else preview.ok(p.rowNum, cells);
    }
    const unassigned = parsed.filter((p) => p.year_lvl === null).map((p) => ({
      row: p.rowNum, course_no: p.course_no, course_title: p.course_title, raw_year_level: p.year_lvl_raw, credit: p.credit,
      contact_hrs: p.contact_hrs, classification: p.classification, cmo: p.cmo, term: p.term, prerequisites: p.prereqRaw || null,
    }));
    return previewResponse(res, {
      filename: file.originalname, headers, preview,
      extra: {
        total: parsed.length,
        recognizedCount: parsed.length - unassigned.length,
        inferredYearCount,
        programColumnPresent: parsed.some((p) => p.program_raw),
        unresolvedPrograms: [...unresolvedPrograms],
        unassigned,
        sheetLayout,
        sheetTerm,
        otherProgramCount,
        leftOut: leftOutPayload(program, leftOut),
      },
    });
  }

  if (!parsed.length && leftOut.length) throw new CourseUploadError(noOwnCoursesMessage(program, leftOut));
  if (!parsed.length) {
    throw new CourseUploadError('No valid course rows found. The sheet needs a Code column (e.g. "Course No.", "Code") and a Course Name column (e.g. "Course Title", "Course Name").');
  }
  const overrides = parseJson(req.body.yearLevelOverrides, {});
  const skipSet = new Set((parseJson(req.body.skipCodes, []) || []).map(codeKey));
  const overrideByKey = new Map();
  Object.entries(overrides || {}).forEach(([code, yl]) => { const n = normalizeYearLevel(yl); if (n) overrideByKey.set(codeKey(code), n); });

  const semester = semesterOfPeriod(period);
  const byNo = await courseIndex();
  const batch = await beginImportBatch('courses', period.academic_period_id, file.originalname, req.user);

  let inserted = 0; let updated = 0; let offeringsCreated = 0; let notImported = 0; let assignedViaPopup = 0;
  const addedCourses = []; const updatedCourses = []; const extras = [];
  const yearTally = { 'FIRST YEAR': 0, 'SECOND YEAR': 0, 'THIRD YEAR': 0, 'FOURTH YEAR': 0, unassigned: 0 };
  for (const p of parsed) {
    const key = codeKey(p.course_no);
    if (skipSet.has(key)) { notImported += 1; continue; }
    let yearLvl = p.year_lvl;
    if (yearLvl === null && overrideByKey.has(key)) { yearLvl = overrideByKey.get(key); assignedViaPopup += 1; }
    const fields = {
      course_no: p.course_no, course_title: p.course_title.slice(0, 150), credit: p.credit, contact_hrs: p.contact_hrs,
      classification: p.classification, cmo: p.cmo ? p.cmo.slice(0, 100) : null, term: p.term || period.label, year_lvl: yearLvl, semester, archived: false,
      prerequisites_text: p.prereqRaw ? String(p.prereqRaw).trim() : null,
    };
    let course = byNo.get(key);
    if (course) {
      const oldYear = course.year_lvl;
      await course.update(fields);
      if (oldYear !== yearLvl) await pushYearLevel(course, period.academic_period_id, yearLvl);
      updated += 1; updatedCourses.push({ code: p.course_no, title: p.course_title });
    } else {
      course = await db.Course.create({ ...fields, academic_period_id: period.academic_period_id });
      byNo.set(key, course);
      inserted += 1; addedCourses.push({ code: p.course_no, title: p.course_title });
    }
    const { created } = await ensureOffering({ course, program, period });
    if (created) offeringsCreated += 1;
    if (yearTally[yearLvl] !== undefined) yearTally[yearLvl] += 1; else yearTally.unassigned += 1;
    extras.push({ course, prereqRaw: p.prereqRaw });
  }

  let prerequisitesLinked = 0;
  const unresolvedPrereqs = new Set();
  for (const ex of extras) {
    if (!ex.prereqRaw) continue;
    for (const code of String(ex.prereqRaw).split(/[,;|/]+/).map((s) => s.trim()).filter(Boolean)) {
      if (/standing/i.test(code)) continue;
      const target = byNo.get(codeKey(code));
      if (!target) { unresolvedPrereqs.add(code); continue; }
      if (target.course_id === ex.course.course_id) continue;
      const [, created] = await db.Prerequisite.findOrCreate({ where: { course_id: ex.course.course_id, prerequisite_course_id: target.course_id } });
      if (created) prerequisitesLinked += 1;
    }
  }

  await completeImportBatch(batch, { inserted, updated });
  return res.status(201).json({
    inserted, updated, offeringsCreated, addedCourses, updatedCourses,
    skipped: errors.length, notImported, assignedViaPopup, inferredYearCount, errors, headers,
    prerequisitesLinked, unresolvedPrereqs: [...unresolvedPrereqs],
    yearBreakdown: yearTally, programBreakdown: { [program.code]: inserted + updated },
    unresolvedPrograms: [...unresolvedPrograms],
    leftOut: leftOutPayload(program, leftOut),
    batch_id: batch ? batch.import_batch_id : null,
  });
}

/* ─── Program of Study PDFs ──────────────────────────────────────────────── */

async function readPdfs(files) {
  const parsed = [];
  for (const f of files) {
    if (!hasPdfMagic(f.path)) throw new CourseUploadError(`"${f.originalname}" isn't a real PDF file.`);
    let p;
    try {
      p = await parseProgramOfStudyPdf(await fs.promises.readFile(f.path));
    } catch (err) {
      throw new CourseUploadError(`"${f.originalname}": ${err.message || 'could not be read.'}`, err.status && err.status < 500 ? err.status : 422);
    }
    parsed.push({ file: f, parsed: p });
  }
  parsed.sort((a, b) => (a.parsed.years_covered[0] || 9) - (b.parsed.years_covered[0] || 9));
  const seen = new Set();
  for (const { file, parsed: p } of parsed) {
    if (seen.has(p.sha256)) throw new CourseUploadError(`"${file.originalname}" was picked twice.`);
    seen.add(p.sha256);
  }
  return parsed;
}

function headerNotes(parsed, program) {
  const notes = [];
  const revs = new Set(parsed.map((x) => x.parsed.header.revision || '?'));
  if (revs.size > 1) notes.push(`The files are different revisions (${[...revs].join(', ')}). Upload the two halves of the same revision.`);
  const names = new Set(parsed.map((x) => canonicalize(x.parsed.header.program_name || '')).filter(Boolean));
  if (names.size > 1) notes.push('The files are for different programs.');
  if (program && program.name && names.size === 1) {
    const pdf = [...names][0];
    const mine = canonicalize(program.name);
    const words = (s) => s.replace(/^(bachelorofscience|bs)/, '');
    if (pdf && mine && !(pdf.includes(words(mine)) || mine.includes(words(pdf)))) {
      notes.push(`This Program of Study is for "${parsed[0].parsed.header.program_name}", but you are importing into ${program.code} (${program.name}).`);
    }
  }
  const years = parsed.flatMap((x) => x.parsed.years_covered);
  const dup = years.filter((y, i) => years.indexOf(y) !== i);
  if (dup.length) notes.push(`Two files both contain ${[...new Set(dup)].map(yearLabel).join(', ')}.`);
  return notes;
}

function numberCells(c) {
  const n = numbersOfRow(c);
  return {
    Units: c.nonCredit ? `(${c.lec}) non-credit` : `${c.lec} LEC + ${c.lab} LAB = ${c.lec + c.lab}`,
    Hours: n ? `${n.hrs_per_week}/wk · ${n.contact_hrs_semester}/sem` : '',
    Instructional: n ? `${n.instructional_hrs} h` : '',
  };
}

function semesterSummary(rows, semester) {
  const byYear = new Map();
  const total = { courses: 0, units: 0, hrs: 0 };
  for (const c of rows) {
    const units = c.nonCredit ? 0 : c.lec + c.lab;
    total.courses += 1; total.units += units; total.hrs += c.hrs || 0;
    if (!byYear.has(c.year)) byYear.set(c.year, { year: c.year, label: yearLabel(c.year), courses: 0, units: 0, hrs: 0 });
    const y = byYear.get(c.year);
    y.courses += 1; y.units += units; y.hrs += c.hrs || 0;
  }
  return { semester, label: semesterLabel(semester), ...total, byYear: [...byYear.values()].sort((a, b) => a.year - b.year) };
}

/** The program's courses the PDF doesn't import for this semester, each with a suggested Archive or Keep. */
async function reconcileList({ periodId, programId, selected, allCourses, prefixes }) {
  const importing = new Set(selected.map((c) => codeKey(c.code)));
  const kept = selected.map((c) => ({ code: c.code, title: c.title, year: c.year }));
  const elsewhere = allCourses.filter((c) => !importing.has(codeKey(c.code))).map((c) => ({ code: c.code, title: c.title, year: c.year, semester: c.semester }));
  const out = [];
  for (const c of await programCourses(programId)) {
    if (importing.has(codeKey(c.course_no))) continue;
    // Shared / other programs' courses are no longer imported; they are not offered for archiving here.
    if (prefixes && prefixes.length && !matchesPrefixes(c.course_no, prefixes)) continue;
    const m = findMatch(c, kept, elsewhere);
    let reason;
    if (m && m.kind === 'duplicate') reason = `Duplicate of ${m.target.code}`;
    else if (m) reason = `Belongs to ${yearLabel(m.target.year)} · ${semesterLabel(m.target.semester)}${codeKey(m.target.code) === codeKey(c.course_no) ? '' : ` (${m.target.code})`}`;
    else reason = 'Not in the curriculum — check it';
    out.push({
      course_id: c.course_id, course_no: c.course_no, course_title: c.course_title, year_lvl: c.year_lvl,
      kind: m ? m.kind : 'unknown', match_code: m ? m.target.code : null, reason, decision: m ? 'archive' : 'keep',
      links: await linkCounts(c, periodId),
    });
  }
  return out.sort((a, b) => String(a.course_no).localeCompare(String(b.course_no), undefined, { numeric: true }));
}

async function uploadProgramOfStudy(req, res, { period, program, files }) {
  const semester = semesterOfPeriod(period);
  const parsed = await readPdfs(files);
  const pdfs = parsed.map((x) => x.parsed);
  const allCourses = pdfs.flatMap((p) => p.courses);
  const prefixes = programCoursePrefixes(program.code);
  const inSemester = allCourses.filter((c) => c.semester === semester).sort((a, b) => a.year - b.year);
  const leftOut = leftOutCourses(inSemester.map((c) => ({ baseCode: c.code, title: c.title })), prefixes);
  const selected = inSemester.filter((c) => matchesPrefixes(c.code, prefixes));
  // The unit checks read every row, so the printed totals still add up.
  const checks = checkProgramOfStudy(pdfs, { prefixes, programCode: program.code });
  const notes = headerNotes(parsed, program);
  const header = pdfs[0].header;
  const documents = parsed.map(({ file, parsed: p }) => ({
    name: file.originalname, part_label: p.part_label, years: p.years_covered, pages: p.pages, sha256: p.sha256,
    program_name: p.header.program_name, cmo: p.header.cmo, effectivity: p.header.effectivity, revision: p.header.revision,
  }));

  if (isPreviewRequest(req)) {
    const preview = new PreviewRows();
    selected.forEach((c, i) => {
      const cells = { 'Course No.': c.code, 'Course Title': c.title, 'Year Level': yearLabel(c.year), ...numberCells(c), Prerequisites: c.prereqRaw || '' };
      const issues = (checks.rows.get(codeKey(c.code)) || []).map((x) => ({ field: x.field, message: x.message, level: x.level }));
      if (issues.length) preview.warning(i + 1, cells, issues); else preview.ok(i + 1, cells);
    });
    const reconcile = await reconcileList({ periodId: period.academic_period_id, programId: program.program_id, selected, allCourses, prefixes });
    return previewResponse(res, {
      filename: parsed.map((x) => x.file.originalname).join(' + '),
      headers: Object.keys((preview.rows[0] && preview.rows[0].cells) || {}),
      preview,
      extra: {
        sheetLayout: 'program-of-study',
        total: selected.length,
        recognizedCount: selected.length,
        unassigned: [],
        leftOut: leftOutPayload(program, leftOut),
        programOfStudy: {
          header, documents, notes, semester, semesterLabel: semesterLabel(semester),
          summary: semesterSummary(selected, semester),
          checks: { semesters: checks.semesters.filter((s) => !s.ok).map((s) => ({ label: s.label, issues: s.issues })), years: checks.years, program: checks.program },
          reconcile,
        },
      },
    });
  }

  if (!selected.length && leftOut.length) throw new CourseUploadError(noOwnCoursesMessage(program, leftOut));
  if (!selected.length) throw new CourseUploadError(`The Program of Study has no ${semesterLabel(semester)} courses to import for this term.`);
  const archiveIds = new Set((parseJson(req.body && req.body.reconcile, {}).archive || []).map(Number));
  const reconcile = await reconcileList({ periodId: period.academic_period_id, programId: program.program_id, selected, allCourses, prefixes });
  const batch = await beginImportBatch('courses', period.academic_period_id, parsed.map((x) => x.file.originalname).join(' + '), req.user);
  const revisionNumber = parseInt(header.revision, 10) || 1;
  const byNo = await courseIndex();

  let inserted = 0; let updated = 0; let offeringsCreated = 0;
  const addedCourses = []; const updatedCourses = []; const imported = [];
  const yearTally = { 'FIRST YEAR': 0, 'SECOND YEAR': 0, 'THIRD YEAR': 0, 'FOURTH YEAR': 0, unassigned: 0 };
  for (const c of selected) {
    const fields = {
      course_no: c.code,
      course_title: String(c.title).slice(0, 150),
      credit: formatCredit({ lec: c.lec, lab: c.lab, nonCredit: c.nonCredit }),
      contact_hrs: formatContactHrs({ lec: c.lec, lab: c.lab, hrsPerWeek: c.hrs }),
      cmo: header.cmo ? String(header.cmo).slice(0, 100) : null,
      year_lvl: YEAR_LONG[c.year] || null,
      term: period.label,
      semester,
      prerequisites_text: c.prereqRaw || null,
      archived: false,
    };
    let course = byNo.get(codeKey(c.code));
    if (course) {
      const oldYear = course.year_lvl;
      await course.update(fields);
      if (oldYear !== fields.year_lvl) await pushYearLevel(course, period.academic_period_id, fields.year_lvl);
      updated += 1; updatedCourses.push({ code: c.code, title: c.title });
    } else {
      course = await db.Course.create({ ...fields, academic_period_id: period.academic_period_id });
      byNo.set(codeKey(c.code), course);
      inserted += 1; addedCourses.push({ code: c.code, title: c.title });
    }
    const { created } = await ensureOffering({ course, program, period, revisionNumber });
    if (created) offeringsCreated += 1;
    if (yearTally[fields.year_lvl] !== undefined) yearTally[fields.year_lvl] += 1;
    imported.push({ course, prerequisites: c.prerequisites || [] });
  }

  // The PDF is the authority for the imported courses' prerequisite links.
  let prerequisitesLinked = 0;
  const unresolvedPrereqs = new Set();
  for (const { course, prerequisites } of imported) {
    await db.Prerequisite.destroy({ where: { course_id: course.course_id } });
    for (const code of prerequisites) {
      if (/standing/i.test(code)) continue;
      const target = byNo.get(codeKey(code));
      if (!target || target.course_id === course.course_id || target.archived) {
        if (!allCourses.some((x) => codeKey(x.code) === codeKey(code))) unresolvedPrereqs.add(code);
        continue;
      }
      await db.Prerequisite.create({ course_id: course.course_id, prerequisite_course_id: target.course_id });
      prerequisitesLinked += 1;
    }
  }

  // The leftovers the Program Head ticked Archive: their links move first, then they are archived.
  const archived = [];
  const merged = [];
  for (const r of reconcile) {
    if (!archiveIds.has(r.course_id)) continue;
    const course = await db.Course.findByPk(r.course_id);
    if (!course || course.archived) continue;
    const target = r.kind === 'duplicate' && r.match_code ? byNo.get(codeKey(r.match_code)) : null;
    if (target && target.course_id !== course.course_id) {
      const moved = await mergeCourseLinks({ from: course, to: target, periodId: period.academic_period_id, actorId: req.user.user_id });
      merged.push({ from: course.course_no, to: target.course_no, ...moved });
    }
    await course.update({ archived: true });
    archived.push({ code: course.course_no, title: course.course_title, reason: r.reason });
  }

  await completeImportBatch(batch, { inserted, updated, archived: archived.length });

  let stored = null;
  try {
    stored = await storeDocuments({
      files: parsed.map((x) => ({ path: x.file.path, originalname: x.file.originalname, size: x.file.size, parsed: x.parsed })),
      programId: program.program_id, periodId: period.academic_period_id, batchId: batch ? batch.import_batch_id : null, actorId: req.user.user_id,
    });
  } catch (err) {
    console.error('[program-of-study] the import landed but the PDFs could not be kept:', err.message);
  }

  return res.status(201).json({
    inserted, updated, offeringsCreated, addedCourses, updatedCourses,
    skipped: 0, notImported: 0, assignedViaPopup: 0, inferredYearCount: 0, errors: [], headers: [],
    prerequisitesLinked, unresolvedPrereqs: [...unresolvedPrereqs],
    yearBreakdown: yearTally, programBreakdown: { [program.code]: selected.length }, unresolvedPrograms: [],
    leftOut: leftOutPayload(program, leftOut),
    batch_id: batch ? batch.import_batch_id : null,
    programOfStudy: {
      semesterLabel: semesterLabel(semester), archived, merged, notes,
      documents: stored ? { stored: stored.rows.length, copied: stored.copied, reused: stored.reused, superseded: stored.superseded } : null,
    },
  });
}

exports.uploadCourses = async (req, res, next) => {
  try {
    const files = Array.isArray(req.files) ? req.files : (req.file ? [req.file] : []);
    if (!files.length) return res.status(400).json({ error: 'No file uploaded.' });
    const period = await uploadTerm(req, res);
    if (!period) return undefined;
    const program = await headProgramFor(req, res, (req.body && (req.body.programId || req.body.program_id)) || (req.query && (req.query.programId || req.query.program_id)));
    if (!program) return undefined;
    const pdfs = files.filter((f) => /\.pdf$/i.test(f.originalname || ''));
    if (pdfs.length) {
      if (pdfs.length !== files.length) throw new CourseUploadError('Pick either the Program of Study PDFs or one spreadsheet, not both.');
      return await uploadProgramOfStudy(req, res, { period, program, files: pdfs });
    }
    if (files.length > 1) throw new CourseUploadError('Pick one spreadsheet at a time.');
    return await uploadSheet(req, res, { period, program, file: files[0] });
  } catch (err) {
    if (err instanceof CourseUploadError) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    removeUploads(req);
  }
};

exports._test = { normalizeYearLevel, inferYearLevelFromCode, semesterOfPeriod };
