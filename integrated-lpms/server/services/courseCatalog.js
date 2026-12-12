'use strict';

/**
 * Built-in course classification and description (table course_catalog_info).
 *
 * Read from the registrar's Program of Study files (utils/m1/programOfStudyWorkbook.js),
 * so the Program Head never uploads them separately:
 *
 *   loadCatalogFromFiles()     the seeded files (server/seeders/data/program-of-study):
 *                              BSIT, BSCS, ACT and BLIS. `npm run catalog:load`, and db:reset.
 *   catalogResolver()          (programCode, courseCode) → { classification, classification_group,
 *                              description } | null, for every page that shows a course.
 *   planProgramUpdate()        a Program Head's new Program of Study .xlsx → new / changed /
 *   applyProgramUpdate()       unchanged per course, then the write (Program Documents).
 *
 * Which row a course lives in:
 *   - a course with the program's own prefix (BSIT → BIT…) → (program_code, code);
 *   - any other course (MMW, PC, PE1k, NSTP1k, GEE-LITE, MATH311L …) is SHARED: one row
 *     with program_code NULL. When the programs' files disagree about it (MATH311L is
 *     "Additional Math Requirement" for BSCS and BLIS but "Additional Professional/Domain
 *     Courses" for BSIT), the shared row takes what most programs say and each program
 *     that says otherwise gets its own row, which wins over the shared one.
 */

const fs = require('fs');
const path = require('path');
const db = require('../models');
const {
  codeKey, readWorkbookSheets, readDocxTables, parseProgramOfStudy, sheetKind,
} = require('../utils/m1/programOfStudyWorkbook');
const { programCoursePrefixes, matchesPrefixes } = require('../utils/m1/courseCodeRules');

const DATA_DIR = path.join(__dirname, '..', 'seeders', 'data', 'program-of-study');

/**
 * The files the catalog is built from. Each program's own Rev file first; the
 * combined PROGRAM_OF_STUDY.xlsx's grouping sheet for that program fills any
 * course the Rev file doesn't group.
 */
const SOURCES = [
  { program: 'BSIT', files: [{ file: 'Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx' }, { file: 'PROGRAM_OF_STUDY.xlsx', sheets: ['(4)Course Grouping'], kind: 'grouping' }] },
  { program: 'BSCS', files: [{ file: 'Rev_2__BSCS___PROGRAM_OF_STUDY.xlsx' }, { file: 'PROGRAM_OF_STUDY.xlsx', sheets: ['BSCS1', 'BSCS2'], kind: 'grouping' }] },
  { program: 'ACT', files: [{ file: 'Rev_2__ACT___PROGRAM_OF_STUDY_1.xlsx' }, { file: 'PROGRAM_OF_STUDY.xlsx', sheets: ['ACT'], kind: 'grouping' }] },
  { program: 'BLIS', files: [{ file: 'BLIS_CURR_2023.docx' }, { file: 'PROGRAM_OF_STUDY.xlsx', sheets: ['BLIS'], kind: 'grouping' }] },
];

/** True when the course belongs to this program by its prefix (BIT313L → BSIT). */
const isProgramCourse = (courseCode, programCode) =>
  Boolean(programCode) && matchesPrefixes(codeKey(courseCode), programCoursePrefixes(programCode));

/** One file → the sheets parseProgramOfStudy reads (priority: lower is read first). */
async function sheetsOf({ file, sheets, kind }, priority, dir) {
  const full = path.join(dir, file);
  if (/\.docx$/i.test(file)) {
    return (await readDocxTables(fs.readFileSync(full))).map((s) => ({ ...s, priority }));
  }
  return readWorkbookSheets(full)
    .filter((s) => (sheets ? sheets.includes(s.name) : sheetKind(s.name)))
    .map((s) => ({ ...s, kind: kind || sheetKind(s.name), priority }));
}

/** The seeded files → [{ program_code, source_file, parsed }]. */
async function parseSources({ dir = DATA_DIR, sources = SOURCES } = {}) {
  const out = [];
  for (const src of sources) {
    const sheets = [];
    for (let i = 0; i < src.files.length; i += 1) {
      if (!fs.existsSync(path.join(dir, src.files[i].file))) continue;
      sheets.push(...await sheetsOf(src.files[i], i, dir));
    }
    if (!sheets.length) { out.push({ program_code: src.program, source_file: null, parsed: null }); continue; }
    const primary = src.files.find((f) => fs.existsSync(path.join(dir, f.file)));
    out.push({ program_code: src.program, source_file: primary.file, parsed: parseProgramOfStudy(sheets, { filename: primary.file }) });
  }
  return out;
}

const valueOf = (c) => ({
  classification: c.group || null,
  classification_group: c.parent_group || null,
  description: c.description || null,
});
/** Title and units as stored on a course (utils/m1/courseNumbers.js formats). */
const numbersOf = (c) => {
  const { formatCredit, formatContactHrs } = require('../utils/m1/courseNumbers');
  const lec = Number(c.lec_units) || 0;
  const lab = Number(c.lab_units) || 0;
  const has = c.lec_units != null || c.lab_units != null;
  return {
    course_title: c.title ? String(c.title).slice(0, 150) : null,
    credit: has ? formatCredit({ lec, lab, nonCredit: Boolean(c.non_credit) }) : null,
    contact_hrs: has ? formatContactHrs({ lec, lab, hrsPerWeek: c.hrs_per_week }) : null,
  };
};
const sameValue = (a, b) => a.classification === b.classification
  && a.classification_group === b.classification_group && a.description === b.description;

/**
 * Parsed programs → catalog rows (no database).
 *   programs  [{ program_code, source_file, parsed }]
 * → [{ program_code | null, course_code, classification, classification_group, description, source_file, revision }]
 */
function buildCatalogRows(programs) {
  const rows = [];
  const shared = new Map();   // codeKey → [{ program_code, course_code, value, source_file, revision }]
  for (const p of programs) {
    if (!p.parsed) continue;
    for (const c of p.parsed.courses) {
      if (!c.group && !c.description) continue;
      const entry = { course_code: c.course_code, ...valueOf(c), ...numbersOf(c), source_file: p.source_file, revision: p.parsed.revision };
      if (isProgramCourse(c.course_code, p.program_code)) {
        rows.push({ program_code: p.program_code, ...entry });
      } else {
        const k = codeKey(c.course_code);
        const list = shared.get(k) || [];
        list.push({ program_code: p.program_code, ...entry });
        shared.set(k, list);
      }
    }
  }
  for (const list of shared.values()) {
    // The value most programs give (ties: the first program), then each program that differs.
    const tally = [];
    for (const e of list) {
      const t = tally.find((x) => sameValue(x.e, e));
      if (t) t.n += 1; else tally.push({ e, n: 1 });
    }
    const top = tally.reduce((a, b) => (b.n > a.n ? b : a)).e;
    rows.push({ ...top, program_code: null });
    for (const e of list) if (!sameValue(e, top)) rows.push({ ...e });
  }
  return rows;
}

const rowKey = (programCode, courseCode) => `${programCode || '*'}|${codeKey(courseCode)}`;

/** Upsert catalog rows (never deletes). → { inserted, updated, unchanged } */
async function writeCatalogRows(rows, { transaction } = {}) {
  const existing = await db.CourseCatalogInfo.findAll({ transaction });
  const byKey = new Map(existing.map((r) => [rowKey(r.program_code, r.course_code), r]));
  const counts = { inserted: 0, updated: 0, unchanged: 0 };
  for (const r of rows) {
    const k = rowKey(r.program_code, r.course_code);
    const had = byKey.get(k);
    const fields = {
      classification: r.classification, classification_group: r.classification_group,
      description: r.description, source_file: r.source_file, revision: r.revision,
      // Title and units: written when the file gives them, else kept.
      ...(r.course_title ? { course_title: r.course_title } : {}),
      ...(r.credit ? { credit: r.credit } : {}),
      ...(r.contact_hrs ? { contact_hrs: r.contact_hrs } : {}),
    };
    if (!had) {
      const created = await db.CourseCatalogInfo.create({ program_code: r.program_code || null, course_code: r.course_code, ...fields }, { transaction });
      byKey.set(k, created);
      counts.inserted += 1;
    } else if (Object.keys(fields).some((f) => (had[f] ?? null) !== (fields[f] ?? null))) {
      await had.update(fields, { transaction });
      counts.updated += 1;
    } else {
      counts.unchanged += 1;
    }
  }
  return counts;
}

/**
 * Load the seeded files into course_catalog_info.
 * → { written: { inserted, updated, unchanged }, programs: [{ program, file, revision, courses,
 *      classified, withDescription, byGroup, noDescription, noGroup, unmatchedDescriptions, missingFile }] }
 */
async function loadCatalogFromFiles(opts = {}) {
  const programs = await parseSources(opts);
  const rows = buildCatalogRows(programs);
  const { written, plansFilled } = await db.sequelize.transaction(async (transaction) => ({
    written: await writeCatalogRows(rows, { transaction }),
    plansFilled: await fillOfferingDescriptions({ transaction }),
  }));
  const report = programs.map((p) => (p.parsed ? {
    program: p.program_code,
    file: p.source_file,
    revision: p.parsed.revision,
    courses: p.parsed.counts.courses,
    classified: p.parsed.courses.filter((c) => c.group).length,
    withDescription: p.parsed.counts.withDescription,
    byGroup: p.parsed.counts.byGroup,
    noDescription: p.parsed.noDescription,
    noGroup: p.parsed.noGroup,
    unmatchedDescriptions: p.parsed.unmatchedDescriptions,
  } : { program: p.program_code, missingFile: true }));
  return { written, plansFilled, rows: rows.length, programs: report };
}

/**
 * Every catalog row, as a lookup: (programCode, courseCode) → the course's
 * classification and description (the program's row first, then the shared one,
 * field by field), or null when the catalog doesn't have the course.
 */
async function catalogResolver({ transaction } = {}) {
  const rows = await db.CourseCatalogInfo.findAll({ raw: true, transaction });
  const byKey = new Map(rows.map((r) => [rowKey(r.program_code, r.course_code), r]));
  return (programCode, courseCode) => {
    if (!courseCode) return null;
    const own = programCode ? byKey.get(rowKey(programCode, courseCode)) : null;
    const sh = byKey.get(rowKey(null, courseCode));
    if (!own && !sh) return null;
    const pick = (f) => (own && own[f] != null && own[f] !== '' ? own[f] : (sh ? sh[f] ?? null : null));
    return {
      classification: pick('classification'),
      classification_group: pick('classification_group'),
      description: pick('description'),
      course_title: pick('course_title'),
      credit: pick('credit'),
      contact_hrs: pick('contact_hrs'),
      program_code: own ? own.program_code : null,
      revision: pick('revision'),
    };
  };
}

/**
 * The text a new offering got before the catalog existed (services/offeringSyncService.js):
 * "Course learning plan for BIT313L — Human Computer Interaction." Nobody typed it, so it
 * counts as empty.
 */
const isPlaceholderDescription = (text) => !String(text || '').trim()
  || /^Course learning plan for \S+ — .*\.$/.test(String(text).trim());

/**
 * Learning plans whose Course Description is still empty or the placeholder take the
 * catalog's description. `previous` (Map codeKey → old catalog description) also moves
 * plans that still show the OLD catalog text to the new one. Typed text is never touched.
 *   programCode   only that program's plans (null: every program)
 * → number of plans updated
 */
async function fillOfferingDescriptions({ programCode = null, previous = null, transaction } = {}) {
  const lookup = await catalogResolver({ transaction });
  const where = {};
  if (programCode) {
    const program = await db.Program.findOne({ where: { code: programCode }, attributes: ['program_id'], transaction });
    if (!program) return 0;
    where.program_id = program.program_id;
  }
  const offerings = await db.ProgramCourseOffering.findAll({
    where,
    attributes: ['pc_offering_id', 'program_id', 'course_id', 'course_description'],
    include: [{ model: db.Course, as: 'Course', attributes: ['course_no'] }],
    transaction,
  });
  const codes = await programCodesById(offerings.map((o) => o.program_id));
  let n = 0;
  for (const o of offerings) {
    if (!o.Course) continue;
    const info = lookup(codes.get(Number(o.program_id)) || null, o.Course.course_no);
    if (!info || !info.description || info.description === o.course_description) continue;
    const old = previous ? previous.get(codeKey(o.Course.course_no)) : null;
    const replaceable = isPlaceholderDescription(o.course_description) || (old && o.course_description === old);
    if (!replaceable) continue;
    await db.ProgramCourseOffering.update({ course_description: info.description }, { where: { pc_offering_id: o.pc_offering_id }, transaction });
    n += 1;
  }
  return n;
}

/** Programs by id → code, for pages that hold program ids. */
/**
 * Each listed course gets its program's classification from the catalog (the Program of
 * Study), so Courses.classification matches what every page shows. A course the catalog
 * doesn't know keeps its value. → number of courses changed
 */
async function syncCourseClassifications(programCode, courseNos, { transaction } = {}) {
  const lookup = await catalogResolver({ transaction });
  let changed = 0;
  for (const no of [...new Set((courseNos || []).filter(Boolean))]) {
    const info = lookup(programCode || null, no);
    if (!info || !info.classification) continue;
    const [n] = await db.Course.update({ classification: info.classification }, {
      where: { course_no: no, [db.Sequelize.Op.or]: [{ classification: null }, { classification: { [db.Sequelize.Op.ne]: info.classification } }] },
      transaction,
    });
    changed += n;
  }
  return changed;
}

async function programCodesById(ids) {
  const list = [...new Set((ids || []).filter(Boolean).map(Number))];
  if (!list.length) return new Map();
  const rows = await db.Program.findAll({ where: { program_id: list }, attributes: ['program_id', 'code'], raw: true });
  return new Map(rows.map((r) => [Number(r.program_id), r.code]));
}

/* ------------------------------------------------ a Program Head's new file */

const FIELD_LABELS = { classification: 'Classification', classification_group: 'Group', description: 'Description' };

/**
 * What a program's new Program of Study would change, course by course (no write).
 *   program   { code }
 *   parsed    parseProgramOfStudy() of the uploaded file
 * → { items: [{ course_code, title, target: 'program' | 'shared', status: 'new' | 'changed' | 'unchanged' | 'skipped',
 *               changes: [{ field, label, before, after }], before, after, reason }],
 *     counts: { new, changed, unchanged, skipped } }
 *
 * Only this program's courses and the shared courses (GE, PE, NSTP …) change; a course
 * with ANOTHER program's prefix is skipped. A shared course this program already has its
 * own row for updates that row, never the shared one. A value the file leaves empty
 * keeps what the catalog has.
 */
async function planProgramUpdate(program, parsed) {
  const rows = await db.CourseCatalogInfo.findAll({ raw: true });
  const byKey = new Map(rows.map((r) => [rowKey(r.program_code, r.course_code), r]));
  const items = [];
  for (const c of parsed.courses) {
    const own = isProgramCourse(c.course_code, program.code);
    const otherProgram = !own && /^[A-Z]+\d/.test(codeKey(c.course_code))
      && ['BIT', 'BCS', 'ACT', 'LIS'].some((p) => codeKey(c.course_code).startsWith(p));
    const base = { course_code: c.course_code, title: c.title };
    if (otherProgram) {
      items.push({ ...base, target: null, status: 'skipped', changes: [], reason: `Not a ${program.code} course.` });
      continue;
    }
    let target = own ? 'program' : 'shared';
    let had = byKey.get(rowKey(own ? program.code : null, c.course_code));
    if (!own) {
      const mine = byKey.get(rowKey(program.code, c.course_code));
      if (mine) { target = 'program'; had = mine; }
    }
    const fileValue = valueOf(c);
    if (!c.group && !c.description) {
      items.push({ ...base, target, status: 'skipped', changes: [], reason: 'The file has no classification or description for it.' });
      continue;
    }
    const before = had ? { classification: had.classification, classification_group: had.classification_group, description: had.description } : null;
    const after = {
      classification: fileValue.classification || (before ? before.classification : null),
      classification_group: fileValue.classification ? fileValue.classification_group : (before ? before.classification_group : null),
      description: fileValue.description || (before ? before.description : null),
      ...numbersOf(c),
    };
    const changes = before
      ? Object.keys(FIELD_LABELS).filter((f) => (before[f] ?? null) !== (after[f] ?? null))
        .map((f) => ({ field: f, label: FIELD_LABELS[f], before: before[f] ?? null, after: after[f] ?? null }))
      : [];
    const status = !had ? 'new' : (changes.length ? 'changed' : 'unchanged');
    items.push({ ...base, target, status, changes, before, after });
  }
  const counts = { new: 0, changed: 0, unchanged: 0, skipped: 0 };
  for (const it of items) counts[it.status] += 1;
  return { items, counts };
}

/**
 * Write a plan (new + changed rows). The program's courses that still show the
 * classification the catalog had (or none) take the new one; a classification
 * someone typed by hand is left alone.
 * Learning plans whose description is the placeholder or the old catalog text follow too.
 * → { inserted, updated, coursesUpdated, plansUpdated }
 */
async function applyProgramUpdate(program, plan, { filename, revision, fillPlans = true } = {}) {
  const todo = plan.items.filter((it) => it.status === 'new' || it.status === 'changed');
  return db.sequelize.transaction(async (transaction) => {
    const rows = todo.map((it) => ({
      program_code: it.target === 'program' ? program.code : null,
      course_code: it.course_code,
      ...it.after,
      source_file: filename ? String(filename).slice(0, 255) : null,
      revision: revision || null,
    }));
    const written = await writeCatalogRows(rows, { transaction });

    // The courses take the new classifications: they come from the Program of Study only
    // (read-only in the learning plan), so an older value is replaced.
    const coursesUpdated = await syncCourseClassifications(program.code, todo.map((it) => it.course_code), { transaction });
    // Learning plans still showing the placeholder or the old catalog text take the new description.
    const previous = new Map(todo.filter((it) => it.before && it.before.description)
      .map((it) => [codeKey(it.course_code), it.before.description]));
    // (Off for the Course Offerings workbook upload: its Undo covers only its own terms.)
    const plansUpdated = fillPlans ? await fillOfferingDescriptions({ programCode: program.code, previous, transaction }) : 0;
    return { inserted: written.inserted, updated: written.updated, coursesUpdated, plansUpdated };
  });
}

module.exports = {
  syncCourseClassifications,
  DATA_DIR,
  SOURCES,
  isProgramCourse,
  parseSources,
  buildCatalogRows,
  writeCatalogRows,
  loadCatalogFromFiles,
  catalogResolver,
  programCodesById,
  isPlaceholderDescription,
  fillOfferingDescriptions,
  planProgramUpdate,
  applyProgramUpdate,
};
