'use strict';

/**
 * POST /api/courses/upload[?preview=1]   (Program Head)
 *
 * Ported from the stand-alone module (courseController.uploadCourses and
 * programOfStudyController.uploadProgramOfStudy). Two kinds of file:
 *
 *   One spreadsheet (.xlsx/.xls/.csv): a flat course list (Code and Course
 *   Name required; year level, units, hours, CMO, term,
 *   prerequisites optional), or the registrar's Subject Offerings export (only
 *   the Program Head's program is kept, one row per course). Unrecognised year
 *   levels are set in the next step (yearLevelOverrides / skipCodes).
 *
 *   The registrar's Program of Study PDFs (up to 4, usually two halves): reads
 *   each course (code, title, units, contact hours, prerequisites, year and
 *   semester) and the program, CMO, effectivity and revision; checks the units
 *   against the printed totals (a warning when they don't match); lists this
 *   term's courses that the PDF doesn't have ("Not in the Program of Study",
 *   archive or keep, in this term only); keeps the PDFs so the Dean can open
 *   them ("View Program of Study").
 *
 * A file can cover both semesters. Each course goes to its semester's term in
 * the same school year (services/courseTermService.js): the current term and
 * any term opened after it get it now, a term not open yet keeps it pending
 * until the VPAA starts it, a past term is never changed. Courses are one
 * catalog (matched by code, updated or added); each term's offering keeps its
 * own copy of the course, so another term's upload never changes it. One
 * import batch for Undo covers every term written (courses, prerequisites, the
 * terms' offerings and assignments, the pending lists; the kept PDFs are taken
 * back separately).
 */

const fs = require('fs');
const db = require('../../../models');
const {
  courseIndex, writeCoursesToTerm, savePending, termPlanFor, planSummary, rowSemester,
} = require('../../../services/courseTermService');
const { storeDocuments } = require('../../../services/curriculumDocuments');
const { removeUploads, hasPdfMagic } = require('../../../middleware/upload');
const { parseSheet, pick, canonicalize } = require('../../../utils/m1/excelParser');
const { isPreviewRequest, PreviewRows, previewResponse } = require('../../../utils/m1/importPreview');
const { looksLikeSubjectOfferings, parseSubjectOfferings, offeringRowsFromSubjectOfferings, leftOutCourses } = require('../../../utils/m1/teachingAssignmentParser');
const { programCoursePrefixes, programImportPrefixes, programKeyFromPrefixes, matchesPrefixes } = require('../../../utils/m1/courseCodeRules');
const { parseProgramOfStudyPdf, yearLabel, semesterLabel } = require('../../../utils/m1/programOfStudyParser');
const { checkProgramOfStudy, numbersOfRow } = require('../../../utils/m1/programOfStudyChecks');
const { formatCredit, formatContactHrs } = require('../../../utils/m1/courseNumbers');
const { codeKey, findMatch, linkCounts, programCourses, mergeCourseLinks } = require('../../../utils/m1/courseReconcile');
const { uploadTerm, headProgramFor } = require('../../../utils/m1/uploadScope');
const { beginImportBatch, completeImportBatch } = require('../importController');
const { catalogResolver } = require('../../../services/courseCatalog');
const curricula = require('../../../services/curriculumService');
const { planProgramUpdate, applyProgramUpdate, syncCourseClassifications } = require('../../../services/courseCatalog');
const {
  parseProgramOfStudy, readWorkbookSheets, readDocxTables, sheetKind, looksLikeProgramOfStudyWorkbook, workbookKinds,
} = require('../../../utils/m1/programOfStudyWorkbook');
const { registrarSectionPrograms } = require('../../../services/registrarCodes');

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
      // A classification column is ignored: it comes from the built-in catalog (services/courseCatalog.js).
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

/**
 * Write a file's course rows to the terms they belong to (services/courseTermService.js):
 * the current term and any term opened after it get them now, a term that isn't
 * open yet keeps them pending, a past term is never written. One import batch
 * covers every term written, so Undo puts them all back.
 *   plan   termPlanFor(rows, period)
 * → { byTerm: [{ label, status, count, … }], totals, current: result of the current term }
 */
async function writePlan({ plan, program, period, req, filename, revisionNumber, prerequisiteMode, knownCodes }) {
  const writable = plan.filter((t) => t.status === 'current' || t.status === 'open');
  const batch = await beginImportBatch('courses', period.academic_period_id, filename, req.user, {
    alsoPeriods: writable.map((t) => t.period.academic_period_id).filter((id) => Number(id) !== Number(period.academic_period_id)),
  });
  const byNo = await courseIndex();
  const totals = {
    inserted: 0, updated: 0, offeringsCreated: 0, prerequisitesLinked: 0, pending: 0, notWritten: 0,
    addedCourses: [], updatedCourses: [], unresolvedPrereqs: new Set(),
    yearTally: { 'FIRST YEAR': 0, 'SECOND YEAR': 0, 'THIRD YEAR': 0, 'FOURTH YEAR': 0, unassigned: 0 },
  };
  const byTerm = [];
  // The current term first, so its courses exist when the other term's prerequisites are linked.
  const order = [...plan].sort((a, b) => (a.status === 'current' ? -1 : 0) - (b.status === 'current' ? -1 : 0));
  for (const t of order) {
    const entry = { semester: t.semester, label: t.label, status: t.status, count: t.rows.length };
    if (t.status === 'current' || t.status === 'open') {
      const r = await writeCoursesToTerm({ rows: t.rows, program, period: t.period, revisionNumber, prerequisiteMode, byNo, knownCodes });
      totals.inserted += r.inserted; totals.updated += r.updated; totals.offeringsCreated += r.offeringsCreated;
      totals.prerequisitesLinked += r.prerequisitesLinked;
      totals.addedCourses.push(...r.addedCourses); totals.updatedCourses.push(...r.updatedCourses);
      r.unresolvedPrereqs.forEach((c) => totals.unresolvedPrereqs.add(c));
      Object.keys(totals.yearTally).forEach((k) => { totals.yearTally[k] += r.yearTally[k] || 0; });
    } else if (t.status === 'pending') {
      totals.pending += await savePending({
        program, schoolYear: t.school_year, semester: t.semester, rows: t.rows, filename, revisionNumber,
        uploadedInPeriodId: period.academic_period_id, actor: req.user,
      });
    } else {
      totals.notWritten += t.rows.length;   // a past term is read-only
    }
    byTerm.push(entry);
  }
  byTerm.sort((a, b) => a.semester - b.semester);
  totals.unresolvedPrereqs = [...totals.unresolvedPrereqs];
  return { batch, byTerm, totals };
}

/** The preview's line for where a row goes ("2nd Semester 2026–2027 · when that term starts"). */
const goesTo = (t) => `${t.label}${{ current: '', open: '', pending: ' · when that term starts', past: ' · past term: not changed' }[t.status]}`;

/* ─── spreadsheet ────────────────────────────────────────────────────────── */

async function uploadSheet(req, res, { period, program, file }) {
  let rows;
  let headers;
  let sheetLayout = 'flat';
  let sheetTerm = null;
  let otherProgramCount = 0;
  let leftOut = [];
  const prefixes = programImportPrefixes(program.code, program.department && program.department.code);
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
      rows = offeringRowsFromSubjectOfferings(sheet, { prefixes, programKey, sectionPrograms: await registrarSectionPrograms() })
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
  // Neither a course table nor a Program of Study workbook: say what was expected, not one error per row.
  if (sheetLayout === 'flat') {
    const have = new Set(headers.map(canonicalize));
    const codeCol = ['courseno', 'coursenumber', 'coursecode', 'code', 'courseid', 'subjectcode', 'catalogno', 'catalognumber', 'subject'].some((h) => have.has(h));
    const titleCol = ['coursetitle', 'title', 'coursename', 'descriptivetitle', 'subjecttitle', 'descriptiontitle', 'description', 'name'].some((h) => have.has(h));
    if (!codeCol || !titleCol) {
      const sheets = workbookKinds(file.path).map((x) => x.name);
      throw new CourseUploadError(`"${file.originalname}" isn't a course list or a Program of Study workbook. `
        + 'No curriculum sheet was found (expected "(3)Curriculum" or "(1)Prospectus Front"), and the first sheet has no Course No. and Course Title columns. '
        + `Sheets found: ${sheets.join(', ') || 'none'}.`);
    }
  }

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
  // Each row's semester: its Term column, else its code (BIT213L → 1st), else this term's.
  const uploadSemester = semesterOfPeriod(period);
  for (const p of parsed) p.semester = rowSemester({ course_no: p.course_no, term: p.term }, uploadSemester);

  if (isPreviewRequest(req)) {
    const plan = await termPlanFor(parsed, period);
    const planOf = new Map();
    plan.forEach((t) => t.rows.forEach((r) => planOf.set(r, t)));
    if (!parsed.length && !skipped.length) throw new CourseUploadError(leftOut.length ? noOwnCoursesMessage(program, leftOut) : 'No course rows found.');
    const catalogOf = await catalogResolver();
    const cellsFor = (p) => ({
      'Course No.': p.course_no || '', 'Course Title': p.course_title || '', Program: p.program_raw || '', 'Year Level': p.year_lvl_raw || '',
      Term: p.term || '', Credit: p.credit || '', 'Contact Hours': p.contact_hrs || '', CMO: p.cmo || '',
      Classification: (p.course_no && catalogOf(program.code, p.course_no)?.classification) || '',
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
      if (planOf.has(p)) cells['Goes to'] = goesTo(planOf.get(p));
      const warnings = [];
      if (planOf.has(p) && planOf.get(p).status === 'past') warnings.push({ field: 'Goes to', message: `${planOf.get(p).label} is a past term: this row doesn't change it.` });
      if (p.year_lvl === null) warnings.push({ field: 'Year Level', message: p.year_lvl_raw ? `Year level "${p.year_lvl_raw}" wasn't recognised: you set it in the next step.` : 'No year level given: you set it in the next step.' });
      const pid = p.program_raw ? resolveProgramId(p.program_raw) : program.program_id;
      if (p.program_raw && pid === null) warnings.push({ field: 'Program', message: `Program "${p.program_raw}" is not a program here; the row goes to ${program.code}.` });
      else if (pid !== null && Number(pid) !== Number(program.program_id)) warnings.push({ field: 'Program', message: `This row is for another program (${p.program_raw}): it goes to ${program.code}, the only program you can upload for.` });
      if (warnings.length) preview.warning(p.rowNum, cells, warnings); else preview.ok(p.rowNum, cells);
    }
    const unassigned = parsed.filter((p) => p.year_lvl === null).map((p) => ({
      row: p.rowNum, course_no: p.course_no, course_title: p.course_title, raw_year_level: p.year_lvl_raw, credit: p.credit,
      contact_hrs: p.contact_hrs, classification: catalogOf(program.code, p.course_no)?.classification || null, cmo: p.cmo, term: p.term, prerequisites: p.prereqRaw || null,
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
        // Which term each semester's rows go to (e.g. "12 courses → 1st Semester 2026–2027 (current), …").
        termPlan: plan.map((t) => ({ semester: t.semester, label: t.label, status: t.status, count: t.rows.length })),
        termSummary: planSummary(plan),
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

  let notImported = 0; let assignedViaPopup = 0;
  const courseRows = [];
  for (const p of parsed) {
    const key = codeKey(p.course_no);
    if (skipSet.has(key)) { notImported += 1; continue; }
    let yearLvl = p.year_lvl;
    if (yearLvl === null && overrideByKey.has(key)) { yearLvl = overrideByKey.get(key); assignedViaPopup += 1; }
    courseRows.push({
      course_no: p.course_no, course_title: p.course_title.slice(0, 150), credit: p.credit, contact_hrs: p.contact_hrs,
      cmo: p.cmo ? p.cmo.slice(0, 100) : null, year_lvl: yearLvl, semester: p.semester,
      prerequisites_text: p.prereqRaw ? String(p.prereqRaw).trim() : null,
      prerequisites: p.prereqRaw ? String(p.prereqRaw).split(/[,;|/]+/).map((s) => s.trim()).filter(Boolean) : [],
    });
  }

  // Each semester's rows go to their own term of this school year; nothing else changes.
  const plan = await termPlanFor(courseRows, period);
  const { batch, byTerm, totals } = await writePlan({
    plan, program, period, req, filename: file.originalname, prerequisiteMode: 'add', knownCodes: new Set(courseRows.map((r) => codeKey(r.course_no))),
  });
  await completeImportBatch(batch, { inserted: totals.inserted, updated: totals.updated, pending: totals.pending });
  return res.status(201).json({
    inserted: totals.inserted, updated: totals.updated, offeringsCreated: totals.offeringsCreated,
    addedCourses: totals.addedCourses, updatedCourses: totals.updatedCourses,
    skipped: errors.length, notImported, assignedViaPopup, inferredYearCount, errors, headers,
    prerequisitesLinked: totals.prerequisitesLinked, unresolvedPrereqs: totals.unresolvedPrereqs,
    yearBreakdown: totals.yearTally, programBreakdown: { [program.code]: totals.inserted + totals.updated },
    unresolvedPrograms: [...unresolvedPrograms],
    leftOut: leftOutPayload(program, leftOut),
    termPlan: byTerm, termSummary: planSummary(plan), pending: totals.pending, notWritten: totals.notWritten,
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
    Credit: c.nonCredit ? `(${c.lec}) non-credit` : `${c.lec} LEC + ${c.lab} LAB = ${c.lec + c.lab}`,
    'Contact Hours': n ? `${n.hrs_per_week}/wk · ${n.contact_hrs_semester}/sem` : '',
    'Exam hrs': n ? `${n.exam_hours} h` : '',
    'Topic hrs': n ? `${n.topic_hours} h` : '',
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

/**
 * The program's courses IN THIS TERM that the PDF doesn't import for it, each
 * with a suggested Archive or Keep. Only this term's offerings are looked at, so
 * another term's courses are never offered for archiving.
 */
async function reconcileList({ periodId, programId, selected, allCourses, prefixes }) {
  const importing = new Set(selected.map((c) => codeKey(c.code)));
  const kept = selected.map((c) => ({ code: c.code, title: c.title, year: c.year }));
  const elsewhere = allCourses.filter((c) => !importing.has(codeKey(c.code))).map((c) => ({ code: c.code, title: c.title, year: c.year, semester: c.semester }));
  const out = [];
  for (const c of await programCourses(programId, periodId)) {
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

const file0Name = (parsed) => parsed.map((x) => x.file.originalname).join(' + ');

/** The program's total units as the workbook states it: the (5) Summary of Changes "Total" row, new curriculum (last column). */
function workbookProgramTotal(wb) {
  const s = wb && wb.summary_of_changes;
  const total = s && s.rows.find((r) => /^total$/i.test(r.group));
  if (!total) return null;
  const n = Number(String(total.values[s.columns[s.columns.length - 1]] || '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** "Rev 4 · CMO No. 25 S. 2015 · 26 BIT courses (1st Sem: 13 → 1st Semester 2026–2027; …) · 18 left out (not BSIT)". */
function overviewLine({ header, program, own, plan, leftOut }) {
  const prefix = programCoursePrefixes(program.code).find((x) => x !== program.code) || program.code;
  const sems = plan.map((t) => semesterLabel(t.semester).replace(' Semester', ' Sem') + ': ' + t.rows.length + ' → ' + t.label
    + (t.status === 'pending' ? ' (when it starts)' : t.status === 'past' ? ' (past: not written)' : ''));
  return [
    header.revision ? curricula.revLabel({ revision: header.revision }) : null,
    header.cmo,
    own.length + ' ' + prefix + ' courses' + (sems.length ? ' (' + sems.join('; ') + ')' : ''),
    leftOut.length ? leftOut.length + ' left out (not ' + program.code + ')' : null,
  ].filter(Boolean).join(' · ');
}

/**
 * The registrar's Program of Study WORKBOOK (.xlsx/.xls, every sheet) or the BLIS
 * curriculum (.docx) → the same shape the Program of Study PDF reader gives, so one
 * pipeline takes both. Also keeps the workbook's own result (classification,
 * description, PO mapping, summary of changes, warnings) as .workbook.
 */
async function readWorkbook(file) {
  const crypto = require('node:crypto');
  const bytes = await fs.promises.readFile(file.path);
  const isDocx = /.docx$/i.test(file.originalname || '');
  let sheets;
  try {
    sheets = isDocx ? await readDocxTables(bytes) : readWorkbookSheets(bytes).filter((x) => sheetKind(x.name));
  } catch {
    throw new CourseUploadError(`"${file.originalname}" could not be opened. Upload the Program of Study workbook (.xlsx) or curriculum (.docx).`);
  }
  const wb = parseProgramOfStudy(sheets, { filename: file.originalname });
  const inCurriculum = wb.courses.filter((c) => c.in_curriculum && c.year_level && c.semester);
  if (!inCurriculum.length) {
    throw new CourseUploadError(`No curriculum was found in "${file.originalname}" (expected a "(3)Curriculum" or "(1)Prospectus Front" sheet with FIRST YEAR / FIRST SEMESTER tables).`);
  }
  const courses = inCurriculum.map((c) => ({
    code: c.course_code, title: c.title, lec: c.lec_units ?? 0, lab: c.lab_units ?? 0, total: c.total_units,
    hrs: c.hrs_per_week, nonCredit: c.non_credit, year: c.year_level, semester: c.semester,
    prerequisites: c.prerequisites, prereqRaw: c.prerequisites_text || '',
  }));
  const years = [];
  for (const y of [...new Set(courses.map((c) => c.year))].sort()) {
    const semesters = [...new Set(courses.filter((c) => c.year === y).map((c) => c.semester))].sort().map((sem) => ({
      semester: sem, courses: courses.filter((c) => c.year === y && c.semester === sem), totals: wb.semester_totals[`${y}|${sem}`] || null,
    }));
    years.push({ year: y, semesters });
  }
  const header = {
    program_name: wb.program_name, cmo: wb.cmo, effectivity: wb.effectivity, revision: wb.revision,
    doc_control: wb.doc_control_no, doc_control_no: wb.doc_control_no, summary_of_changes: wb.summary_of_changes,
  };
  return [{
    file,
    parsed: {
      header, years, courses, programTotal: workbookProgramTotal(wb), years_covered: years.map((y) => y.year), part_label: isDocx ? 'Curriculum (Word)' : 'Workbook (all sheets)',
      pages: null, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), kind: 'workbook', workbook: wb,
    },
  }];
}

/** Is this one file the Program of Study workbook / curriculum (not a flat course table)? */
function isProgramOfStudyFile(file) {
  if (/.docx$/i.test(file.originalname || '')) return true;
  return /.xlsx?$/i.test(file.originalname || '') && looksLikeProgramOfStudyWorkbook(file.path);
}

async function uploadProgramOfStudy(req, res, { period, program, files, workbook = null }) {
  const semester = semesterOfPeriod(period);
  const parsed = workbook || await readPdfs(files);
  // The workbook's own reading (classification, description, PO mapping, warnings), when it is one.
  const wb = workbook ? workbook[0].parsed.workbook : null;
  const wbByCode = new Map((wb ? wb.courses : []).map((c) => [codeKey(c.course_code), c]));
  const pdfs = parsed.map((x) => x.parsed);
  const allCourses = pdfs.flatMap((p) => p.courses);
  const prefixes = programImportPrefixes(program.code, program.department && program.department.code);
  const catalogOf = await catalogResolver();
  // Both semesters are read: each course goes to its own semester's term (services/courseTermService.js).
  const sorted = [...allCourses].sort((a, b) => (a.semester - b.semester) || (a.year - b.year));
  const leftOut = leftOutCourses(sorted.map((c) => ({ baseCode: c.code, title: c.title })), prefixes);
  const own = sorted.filter((c) => matchesPrefixes(c.code, prefixes));
  // This term's own courses: what the summary and the Archive / Keep review are about.
  const selected = own.filter((c) => c.semester === semester);
  // The unit checks read every row, so the printed totals still add up.
  const checks = checkProgramOfStudy(pdfs, { prefixes, programCode: program.code });
  const notes = headerNotes(parsed, program);
  if (wb) {
    // Sheet versions that disagree with the curriculum, and own courses with no description.
    notes.push(...wb.warnings);
    const noDesc = own.filter((c) => !(wbByCode.get(codeKey(c.code)) || {}).description).map((c) => c.code);
    if (noDesc.length) notes.push('No description in the workbook for ' + noDesc.join(', ') + '.');
  }
  const header = pdfs[0].header;
  const revisionNumber = parseInt(header.revision, 10) || 1;
  const documents = parsed.map(({ file, parsed: p }) => ({
    name: file.originalname, part_label: p.part_label, years: p.years_covered, pages: p.pages, sha256: p.sha256,
    program_name: p.header.program_name, cmo: p.header.cmo, effectivity: p.header.effectivity, revision: p.header.revision,
    kind: p.kind || 'pdf',
  }));
  const rowOf = (c) => ({
    course_no: c.code,
    course_title: String(c.title).slice(0, 150),
    credit: formatCredit({ lec: c.lec, lab: c.lab, nonCredit: c.nonCredit }),
    contact_hrs: formatContactHrs({ lec: c.lec, lab: c.lab, hrsPerWeek: c.hrs }),
    cmo: header.cmo ? String(header.cmo).slice(0, 100) : null,
    year_lvl: YEAR_LONG[c.year] || null,
    semester: c.semester,
    prerequisites_text: c.prereqRaw || null,
    po_mapping: (wbByCode.get(codeKey(c.code)) || {}).po_mapping || null,
    corequisites_text: ((wbByCode.get(codeKey(c.code)) || {}).corequisites || []).join(', ') || null,
    prerequisites: c.prerequisites || [],
  });
  const allRows = own.map(rowOf);

  // Curriculum revisions: a NEW revision starts at 1st Year; the other year levels stay
  // on the revision they follow in this term. Only the year levels on this revision are written.
  const revision = String(header.revision || '1').trim();
  const sameRev = await db.ProgramCurriculum.findOne({ where: { program_id: program.program_id, revision } });
  const previousRev = sameRev ? null : await curricula.latestCurriculum(program.program_id);
  const termMap = (await curricula.mappingOf(program.program_id, period.academic_period_id)) || {};
  const NEW = 'new';
  const targetMap = sameRev
    ? (Object.keys(termMap).length ? termMap : { 1: sameRev.curriculum_id, 2: sameRev.curriculum_id, 3: sameRev.curriculum_id, 4: sameRev.curriculum_id })
    : (previousRev ? curricula.mappingForNewRevision(termMap, NEW, previousRev.curriculum_id) : { 1: NEW, 2: NEW, 3: NEW, 4: NEW });
  const thisRev = sameRev ? sameRev.curriculum_id : NEW;
  const onThisRev = (r) => { const y = curricula.yearNum(r.year_lvl); return !y || String(targetMap[y]) === String(thisRev); };
  const rows = allRows.filter(onThisRev);
  const yearsOnThisRev = curricula.YEARS.filter((y) => String(targetMap[y]) === String(thisRev));
  const ord = ['', '1st', '2nd', '3rd', '4th'];
  const yearText = (ys) => (ys.length === 4 ? 'all year levels' : ys.map((y) => ord[y] + ' Year').join(', '));
  const revisionInfo = {
    revision, is_new: !sameRev, previous: previousRev ? curricula.revLabel(previousRev) : null, years: yearsOnThisRev,
    message: sameRev
      ? `${curricula.revLabel({ revision })} is already this program's revision: its courses are refreshed from this file (${yearText(yearsOnThisRev)} in this term).`
      : (previousRev
        ? `New revision ${curricula.revLabel({ revision })}${header.cmo ? ' (' + header.cmo + ')' : ''}. ${curricula.revLabel(previousRev)} is kept. In this term ${yearText(yearsOnThisRev)} follow${yearsOnThisRev.length === 1 ? 's' : ''} the new revision; the other year levels stay on theirs, and it moves up one year level each school year. You can change this on Course Offerings → Curriculum per year level.`
        : `First revision of this program: ${curricula.revLabel({ revision })}${header.cmo ? ' (' + header.cmo + ')' : ''}, for all year levels.`),
  };
  const plan = await termPlanFor(rows, period);

  if (isPreviewRequest(req)) {
    const planOf = new Map();
    plan.forEach((t) => t.rows.forEach((r) => planOf.set(codeKey(r.course_no), t)));
    const preview = new PreviewRows();
    // Grouped by year level, then semester (the order the Program of Study lists them).
    const byYearSem = [...own].sort((a, b) => (a.year - b.year) || (a.semester - b.semester));
    byYearSem.forEach((c, i) => {
      const t = planOf.get(codeKey(c.code));
      const w = wbByCode.get(codeKey(c.code));
      const cells = {
        'Course No.': c.code, 'Course Title': c.title, 'Year Level': yearLabel(c.year), Term: semesterLabel(c.semester),
        ...numberCells(c), CMO: header.cmo || '',
        Classification: (w && w.classification) || catalogOf(program.code, c.code)?.classification || '',
        Prerequisites: c.prereqRaw || '',
        ...(wb ? { Description: (w && w.description) || '' } : {}),
        'Goes to': t ? goesTo(t) : '',
      };
      if (wb && !c.title) {
        preview.error(i + 1, cells, [{ field: 'Course Title', message: c.code + ' has no title in the curriculum sheet.' }]);
        return;
      }
      if (wb && !c.lec && !c.lab && !c.nonCredit) {
        preview.error(i + 1, cells, [{ field: 'Units', message: c.code + ' has no units in the curriculum sheet.' }]);
        return;
      }
      const issues = (checks.rows.get(codeKey(c.code)) || []).map((x) => ({ field: x.field, message: x.message, level: x.level }));
      if (t && t.status === 'past') issues.push({ field: 'Goes to', message: `${t.label} is a past term: this row doesn't change it.` });
      if (issues.length) preview.warning(i + 1, cells, issues); else preview.ok(i + 1, cells);
    });
    const reconcile = await reconcileList({ periodId: period.academic_period_id, programId: program.program_id, selected, allCourses, prefixes });
    return previewResponse(res, {
      filename: parsed.map((x) => x.file.originalname).join(' + '),
      headers: Object.keys((preview.rows[0] && preview.rows[0].cells) || {}),
      preview,
      extra: {
        sheetLayout: 'program-of-study',
        total: own.length,
        recognizedCount: own.length,
        unassigned: [],
        leftOut: leftOutPayload(program, leftOut),
        termPlan: plan.map((t) => ({ semester: t.semester, label: t.label, status: t.status, count: t.rows.length })),
        termSummary: planSummary(plan),
        programOfStudy: {
          header, documents, notes, semester, semesterLabel: semesterLabel(semester), revision: revisionInfo,
          source: wb ? 'workbook' : 'pdf',
          overview: overviewLine({ header, program, own, plan, leftOut }),
          summary: semesterSummary(selected, semester),
          checks: { semesters: checks.semesters.filter((s) => !s.ok).map((s) => ({ label: s.label, issues: s.issues })), years: checks.years, program: checks.program },
          reconcile,
        },
      },
    });
  }

  if (!own.length && leftOut.length) throw new CourseUploadError(noOwnCoursesMessage(program, leftOut));
  if (!own.length) throw new CourseUploadError('The Program of Study has no courses to import.');
  const archiveIds = new Set((parseJson(req.body && req.body.reconcile, {}).archive || []).map(Number));
  const reconcile = await reconcileList({ periodId: period.academic_period_id, programId: program.program_id, selected, allCourses, prefixes });
  const knownCodes = new Set(allCourses.map((c) => codeKey(c.code)));
  const { batch, byTerm, totals } = await writePlan({
    plan, program, period, req, filename: parsed.map((x) => x.file.originalname).join(' + '), revisionNumber, prerequisiteMode: 'replace', knownCodes,
  });
  // After the batch's snapshot (writePlan), so Undo takes the revision and the mapping back too.
  const { curriculum } = await curricula.recordRevision({
    programId: program.program_id, header, rows: allRows, filename: parsed.map((x) => x.file.originalname).join(' + '), actor: req.user,
  });
  const resolved = Object.fromEntries(Object.entries(targetMap).map(([y, id]) => [y, id === NEW ? curriculum.curriculum_id : id]));
  for (const t of plan.filter((x) => (x.status === 'current' || x.status === 'open') && x.period)) {
    await curricula.setMapping(program.program_id, t.period.academic_period_id, resolved, req.user);
    // The year levels on this revision show its courses: the old revision's own courses there are archived (this term only).
    if (previousRev) await curricula.applyMappingToTerm({ program, period: t.period, actor: req.user, years: yearsOnThisRev });
  }
  const byNo = await courseIndex();

  // The leftovers the Program Head ticked Archive: archived in THIS term only (their
  // offering here), never in another term. A duplicate's links move to the kept course first.
  const archived = [];
  const merged = [];
  for (const r of reconcile) {
    if (!archiveIds.has(r.course_id)) continue;
    const course = await db.Course.findByPk(r.course_id);
    if (!course) continue;
    const offering = await db.ProgramCourseOffering.findOne({
      where: { course_id: course.course_id, program_id: program.program_id, academic_period_id: period.academic_period_id, archived: false },
    });
    if (!offering) continue;
    const target = r.kind === 'duplicate' && r.match_code ? byNo.get(codeKey(r.match_code)) : null;
    if (target && target.course_id !== course.course_id) {
      const moved = await mergeCourseLinks({ from: course, to: target, periodId: period.academic_period_id, actorId: req.user.user_id });
      merged.push({ from: course.course_no, to: target.course_no, ...moved });
    }
    await offering.update({ archived: true });
    archived.push({ code: course.course_no, title: course.course_title, reason: r.reason });
  }

  await completeImportBatch(batch, { inserted: totals.inserted, updated: totals.updated, archived: archived.length, pending: totals.pending });

  // The workbook's classifications and descriptions update this program's catalog (services/courseCatalog.js).
  let catalogUpdate = null;
  if (wb) {
    try {
      const catalogPlan = await planProgramUpdate(program, wb);
      catalogUpdate = await applyProgramUpdate(program, catalogPlan, { filename: file0Name(parsed), revision: wb.revision, fillPlans: false });
      // The courses just written take the new classifications too (they were written before the catalog changed).
      catalogUpdate.coursesClassified = await syncCourseClassifications(program.code, own.map((c) => c.code));
    } catch (err) {
      console.error('[program-of-study] the classifications/descriptions were not updated:', err.message);
    }
  }

  let stored = null;
  // The uploaded files are kept for "Program of Study" on Course Offerings: the PDFs to
  // view, the registrar's workbook (or Word curriculum) to download.
  try {
    stored = await storeDocuments({
      files: parsed.map((x) => ({ path: x.file.path, originalname: x.file.originalname, size: x.file.size, parsed: x.parsed })),
      programId: program.program_id, periodId: period.academic_period_id, batchId: batch ? batch.import_batch_id : null, actorId: req.user.user_id,
    });
  } catch (err) {
    console.error('[program-of-study] the import landed but the files could not be kept:', err.message);
  }

  return res.status(201).json({
    inserted: totals.inserted, updated: totals.updated, offeringsCreated: totals.offeringsCreated,
    addedCourses: totals.addedCourses, updatedCourses: totals.updatedCourses,
    skipped: 0, notImported: 0, assignedViaPopup: 0, inferredYearCount: 0, errors: [], headers: [],
    prerequisitesLinked: totals.prerequisitesLinked, unresolvedPrereqs: totals.unresolvedPrereqs,
    yearBreakdown: totals.yearTally, programBreakdown: { [program.code]: totals.inserted + totals.updated }, unresolvedPrograms: [],
    leftOut: leftOutPayload(program, leftOut),
    termPlan: byTerm, termSummary: planSummary(plan), pending: totals.pending, notWritten: totals.notWritten,
    batch_id: batch ? batch.import_batch_id : null,
    programOfStudy: {
      semesterLabel: semesterLabel(semester), archived, merged, notes, revision: revisionInfo, catalog: catalogUpdate,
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
    // The registrar's Program of Study workbook (or the .docx curriculum) is read whole, before the flat-table reader.
    if (isProgramOfStudyFile(files[0])) {
      return await uploadProgramOfStudy(req, res, { period, program, files, workbook: await readWorkbook(files[0]) });
    }
    return await uploadSheet(req, res, { period, program, file: files[0] });
  } catch (err) {
    if (err instanceof CourseUploadError) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    removeUploads(req);
  }
};

exports._test = { normalizeYearLevel, inferYearLevelFromCode, semesterOfPeriod };
