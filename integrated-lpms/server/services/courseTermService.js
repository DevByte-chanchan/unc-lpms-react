'use strict';

/**
 * Course Offerings belong to their term.
 *
 * A course (Courses) is ONE catalog row per course code, shared by every term:
 * Composition, Submissions and the uploads look courses up by code. What a term
 * offers is its ProgramCourseOfferings rows (course × program × term), and from
 * migration 016 each offering also keeps:
 *   archived         archived in that term only;
 *   course_snapshot  the course as that term has it (title, units, hours,
 *                    year level, prerequisites).
 * So an upload, an edit or an archive in one term never changes another term:
 * the 1st Semester keeps its courses after the 2nd Semester's upload.
 *
 * A course file can cover both semesters of a school year. Each row goes to its
 * semester's term in the SAME school year as the term it is uploaded in:
 *   - that term is the current one, or opened after it  → written there now;
 *   - that term isn't open yet                          → kept pending
 *     (course_pending_terms), and written when the VPAA starts it;
 *   - that term is past                                 → never written.
 */

const db = require('../models');
const { ensureOfferingScaffold } = require('./offeringSyncService');
const { currentTerm } = require('./termGuard');
const { semesterFromCode } = require('../utils/m1/courseCodeRules');
const { catalogResolver } = require('./courseCatalog');

const codeKey = (s) => String(s || '').trim().toUpperCase();
const SEMESTER_NAMES = { 1: '1st Semester', 2: '2nd Semester', 3: 'Summer' };

/** 1, 2 or 3 (Summer): the semester of a term or of a course's Term text; null when unknown. */
function semesterNumber(value) {
  const s = String(value == null ? '' : value).trim().toLowerCase();
  if (!s) return null;
  if (/^(3|summer|mid-?year)\b|\b(summer|mid-?year)\b/.test(s)) return 3;
  if (/^2\b|\b(2nd|second)\b/.test(s)) return 2;
  if (/^1\b|\b(1st|first)\b/.test(s)) return 1;
  return null;
}

/** '2026-2027' from '2026-2027', '2026–2027', 'SY 2026-2027'; null when there's no year. */
function schoolYearOf(value) {
  const m = String(value || '').match(/(\d{4})\s*[-–]\s*(\d{4})/);
  return m ? `${m[1]}-${m[2]}` : null;
}

const startYear = (sy) => Number((String(sy || '').match(/\d{4}/) || [0])[0]);
/** Order of terms: school year, then semester. */
const termRank = (p) => startYear(schoolYearOf(p.school_year)) * 10 + (semesterNumber(p.semester) || 0);

/**
 * The semester a course row belongs to: its Term / Semester text, else the
 * semester digit of its code (BIT213L → 1), else the term it is uploaded in.
 */
function rowSemester(row, uploadSemester) {
  return semesterNumber(row.semester_raw) || semesterNumber(row.term) || semesterFromCode(row.course_no) || uploadSemester;
}

/**
 * Where each semester's rows go (pure: no database).
 *   rows      [{ course_no, …, semester }]
 *   periods   every AcademicPeriod ({ academic_period_id, label, school_year, semester })
 *   current   the current term
 *   schoolYear the school year of the term the file is uploaded in
 * → [{ semester, school_year, label, status: 'current'|'open'|'pending'|'past', period, rows }]
 */
function planTerms(rows, { periods, current, schoolYear }) {
  const bySem = new Map();
  for (const r of rows) {
    if (!bySem.has(r.semester)) bySem.set(r.semester, []);
    bySem.get(r.semester).push(r);
  }
  const currentRank = current ? termRank(current) : null;
  return [...bySem.entries()].sort((a, b) => a[0] - b[0]).map(([semester, list]) => {
    const period = (periods || []).find((p) => schoolYearOf(p.school_year) === schoolYear && semesterNumber(p.semester) === semester) || null;
    let status = 'pending';
    if (period) {
      if (current && Number(period.academic_period_id) === Number(current.academic_period_id)) status = 'current';
      else if (currentRank != null && termRank(period) < currentRank) status = 'past';
      else status = 'open';
    } else if (currentRank != null && startYear(schoolYear) * 10 + semester < currentRank) {
      status = 'past';   // a term of this school year that was never opened and is behind us
    }
    const label = `${SEMESTER_NAMES[semester] || `Semester ${semester}`} ${schoolYear.replace('-', '–')}`;
    return { semester, school_year: schoolYear, label, status, period, rows: list };
  });
}

/** "12 courses → 1st Semester 2026–2027 (current), 10 courses → 2nd Semester 2026–2027 (will appear when that term starts)". */
function planSummary(plan) {
  const what = {
    current: 'current',
    open: 'already open',
    pending: 'will appear when that term starts',
    past: 'past term: not changed',
  };
  return plan.map((t) => `${t.rows.length} course${t.rows.length === 1 ? '' : 's'} → ${t.label} (${what[t.status]})`).join(', ');
}

/** The course as a term keeps it (an offering's course_snapshot). */
function snapshotOf(course, prerequisites) {
  return {
    course_no: course.course_no,
    course_title: course.course_title,
    credit: course.credit ?? null,
    contact_hrs: course.contact_hrs ?? null,
    classification: course.classification ?? null,
    cmo: course.cmo ?? null,
    year_lvl: course.year_lvl ?? null,
    term: course.term ?? null,
    semester: course.semester ?? null,
    prerequisites_text: course.prerequisites_text ?? null,
    prerequisites: prerequisites || [],
  };
}

/** The prerequisite courses of a course, as { course_id, course_no, course_title }. */
async function prerequisitesOf(courseId, transaction) {
  const links = await db.Prerequisite.findAll({
    where: { course_id: courseId },
    include: [{ model: db.Course, as: 'prerequisiteCourse', attributes: ['course_id', 'course_no', 'course_title'] }],
    ...(transaction ? { transaction } : {}),
  });
  return links.filter((l) => l.prerequisiteCourse).map((l) => ({
    course_id: l.prerequisiteCourse.course_id, course_no: l.prerequisiteCourse.course_no, course_title: l.prerequisiteCourse.course_title,
  }));
}

/**
 * Before a course's catalog row changes: every OTHER term's offering of it keeps
 * the course as it is now — its details (when it has no snapshot yet) and, when
 * the course is archived, being archived there. Those terms never see the change.
 */
async function freezeOtherTerms(course, exceptPeriodId, transaction) {
  const opts = transaction ? { transaction } : {};
  const offerings = await db.ProgramCourseOffering.findAll({ where: { course_id: course.course_id }, ...opts });
  const others = offerings.filter((o) => Number(o.academic_period_id) !== Number(exceptPeriodId));
  if (!others.length) return 0;
  let snap = null;
  let changed = 0;
  for (const o of others) {
    const updates = {};
    if (!o.course_snapshot) {
      if (!snap) snap = snapshotOf(course, await prerequisitesOf(course.course_id, transaction));
      updates.course_snapshot = snap;
    }
    if (course.archived && !o.archived) updates.archived = true;
    if (Object.keys(updates).length) { await o.update(updates, opts); changed += 1; }
  }
  return changed;
}

/** This program's offering of a course in the term: found or created (and scaffolded for Composition). */
async function ensureOffering({ course, program, period, revisionNumber = null }) {
  let offering = await db.ProgramCourseOffering.findOne({
    where: { course_id: course.course_id, program_id: program.program_id, academic_period_id: period.academic_period_id },
    order: [['pc_offering_id', 'DESC']],
  });
  if (offering) {
    if (revisionNumber && offering.revision_number !== revisionNumber && !offering.approved_at) await offering.update({ revision_number: revisionNumber });
    return { offering, created: false };
  }
  const { Op } = require('sequelize');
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

/** One catalog row per course code: an active row wins over an archived one. */
async function courseIndex() {
  const all = await db.Course.findAll();
  const byNo = new Map();
  for (const c of all.sort((a, b) => Number(a.archived) - Number(b.archived))) {
    const k = codeKey(c.course_no);
    if (!byNo.has(k)) byNo.set(k, c);
  }
  return byNo;
}

/**
 * Write course rows into ONE term (the current term or one opened after it):
 * the catalog row is created or updated (other terms keep their snapshot first),
 * the term's offering is created / un-archived and gets the course's snapshot,
 * and prerequisites are linked. Never call it for a past term.
 *
 *   rows   [{ course_no, course_title, credit, contact_hrs, classification, cmo,
 *             year_lvl, term, prerequisites_text, prerequisites: ['BIT111L', …] }]
 *   prerequisiteMode 'replace' (the Program of Study is the authority) | 'add'
 * → { inserted, updated, offeringsCreated, addedCourses, updatedCourses, yearTally,
 *     prerequisitesLinked, unresolvedPrereqs, courses: Map(code → course) }
 */
async function writeCoursesToTerm({ rows, program, period, revisionNumber = null, prerequisiteMode = 'add', byNo = null, knownCodes = null }) {
  // A past term is read-only history: nothing writes into it.
  const current = await currentTerm();
  if (current && termRank(period) < termRank(current)) {
    throw Object.assign(new Error(`${period.label} is a past term and is read-only.`), { status: 403, code: 'PAST_TERM_READ_ONLY' });
  }
  const index = byNo || await courseIndex();
  const semester = semesterNumber(period.semester) || 1;
  const result = {
    inserted: 0, updated: 0, offeringsCreated: 0, addedCourses: [], updatedCourses: [],
    yearTally: { 'FIRST YEAR': 0, 'SECOND YEAR': 0, 'THIRD YEAR': 0, 'FOURTH YEAR': 0, unassigned: 0 },
    prerequisitesLinked: 0, unresolvedPrereqs: [], offerings: [],
  };
  const written = [];
  // Classification comes from the built-in catalog (services/courseCatalog.js), never the file.
  const catalogOf = await catalogResolver();
  for (const r of rows) {
    const fromCatalog = (catalogOf(program.code, r.course_no) || {}).classification || null;
    const cleanTitle = String(r.course_title || '')
      .replace(/\bSoftware Egineering\b/gi, 'Software Engineering')
      .slice(0, 150);
    const fields = {
      course_no: r.course_no,
      course_title: cleanTitle,
      credit: r.credit ?? null,
      contact_hrs: r.contact_hrs ?? null,
      classification: fromCatalog,
      cmo: r.cmo ? String(r.cmo).slice(0, 100) : null,
      year_lvl: r.year_lvl ?? null,
      term: r.term || period.label,
      semester,
      prerequisites_text: r.prerequisites_text ?? null,
    };
    let course = index.get(codeKey(r.course_no));
    if (course) {
      await freezeOtherTerms(course, period.academic_period_id);
      const oldYear = course.year_lvl;
      // The classification comes from the Program of Study (the catalog); it isn't typed
      // anywhere any more, so the catalog's value replaces an older one. None in the catalog: kept.
      await course.update({ ...fields, classification: fields.classification || course.classification, archived: false });
      if (oldYear !== fields.year_lvl) await pushYearLevel(course, period.academic_period_id, fields.year_lvl);
      result.updated += 1; result.updatedCourses.push({ code: r.course_no, title: fields.course_title });
    } else {
      course = await db.Course.create({ ...fields, archived: false, academic_period_id: period.academic_period_id });
      index.set(codeKey(r.course_no), course);
      result.inserted += 1; result.addedCourses.push({ code: r.course_no, title: fields.course_title });
    }
    const { offering, created } = await ensureOffering({ course, program, period, revisionNumber });
    if (created) result.offeringsCreated += 1;
    if (result.yearTally[fields.year_lvl] !== undefined) result.yearTally[fields.year_lvl] += 1; else result.yearTally.unassigned += 1;
    written.push({ course, offering, prerequisites: Array.isArray(r.prerequisites) ? r.prerequisites : [] });
  }

  const unresolved = new Set();
  for (const w of written) {
    if (prerequisiteMode === 'replace') await db.Prerequisite.destroy({ where: { course_id: w.course.course_id } });
    for (const code of w.prerequisites) {
      if (/standing/i.test(code)) continue;
      const target = index.get(codeKey(code));
      if (!target || target.course_id === w.course.course_id) {
        if (!knownCodes || !knownCodes.has(codeKey(code))) unresolved.add(code);
        continue;
      }
      const [, made] = await db.Prerequisite.findOrCreate({ where: { course_id: w.course.course_id, prerequisite_course_id: target.course_id } });
      if (made) result.prerequisitesLinked += 1;
    }
  }
  // The term's own copy of each course, prerequisites included, once they are linked.
  for (const w of written) {
    await w.offering.update({ archived: false, course_snapshot: snapshotOf(w.course, await prerequisitesOf(w.course.course_id)) });
    result.offerings.push(w.offering);
  }
  result.unresolvedPrereqs = [...unresolved];
  result.courses = index;
  return result;
}

/**
 * Keep a semester's rows for a term that isn't open yet: one pending list per
 * (program, school year, semester), replaced by the next upload of it.
 */
async function savePending({ program, schoolYear, semester, rows, filename, revisionNumber, uploadedInPeriodId, actor }) {
  const where = { program_id: program.program_id, school_year: schoolYear, semester };
  const existing = await db.CoursePendingTerm.findOne({ where });
  const values = {
    ...where, courses: rows, filename: filename ? String(filename).slice(0, 255) : null, revision_number: revisionNumber || null,
    uploaded_in_period_id: uploadedInPeriodId || null, applied_period_id: null, applied_at: null, created_by_account_id: actor?.user_id || null,
  };
  if (existing) await existing.update(values); else await db.CoursePendingTerm.create(values);
  return rows.length;
}

/**
 * A term the VPAA just started: fill its Course Offerings, for every program,
 * from the courses already uploaded for its school year and semester. One
 * import batch ('auto_fill') so it can be undone like an upload.
 * → { programs, courses, batch_id } (programs 0 when nothing was pending)
 */
async function fillTermFromPending(period, actor = null) {
  const schoolYear = schoolYearOf(period.school_year);
  const semester = semesterNumber(period.semester);
  if (!schoolYear || !semester) return { programs: 0, courses: 0, batch_id: null };
  const pending = await db.CoursePendingTerm.findAll({ where: { school_year: schoolYear, semester, applied_at: null } });
  if (!pending.length) return { programs: 0, courses: 0, batch_id: null };

  // Required here to avoid a load-time cycle (importController → models only).
  const { beginImportBatch, completeImportBatch } = require('../controllers/courseAssignment/importController');
  const batch = await beginImportBatch('courses', period.academic_period_id, 'Courses uploaded before this term started', actor, { action: 'auto_fill' });
  const byNo = await courseIndex();
  let courses = 0;
  let programs = 0;
  for (const p of pending) {
    const program = await db.Program.findByPk(p.program_id);
    if (!program) continue;
    const rows = Array.isArray(p.courses) ? p.courses : JSON.parse(p.courses || '[]');
    const knownCodes = new Set(rows.map((r) => codeKey(r.course_no)));
    const r = await writeCoursesToTerm({ rows, program, period, revisionNumber: p.revision_number, prerequisiteMode: 'replace', byNo, knownCodes });
    await p.update({ applied_period_id: period.academic_period_id, applied_at: new Date() });
    courses += r.inserted + r.updated;
    programs += 1;
  }
  await completeImportBatch(batch, { inserted: courses, updated: 0, programs, source: 'pending' });
  return { programs, courses, batch_id: batch ? batch.import_batch_id : null };
}

const SNAPSHOT_FIELDS = ['course_no', 'course_title', 'credit', 'contact_hrs', 'classification', 'cmo', 'year_lvl', 'term', 'semester', 'prerequisites_text'];
const parseSnapshot = (v) => {
  if (!v) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
};

/**
 * A term's courses as the Course Offerings page shows them: the courses the
 * program offers in that term (each as THAT term has it: its snapshot, its own
 * archived flag), plus courses created in the term that no term offers yet.
 *   archived  false: the term's active courses · true: active and archived ones
 */
async function listTermCourses({ periodId, programId = null, archived = false }) {
  const where = { academic_period_id: periodId };
  if (programId) where.program_id = programId;
  const offerings = await db.ProgramCourseOffering.findAll({ where });
  const byCourse = new Map();
  for (const o of offerings) {
    const had = byCourse.get(o.course_id);
    if (!had || (had.archived && !o.archived)) byCourse.set(o.course_id, o);
  }
  // Created in this term (by hand, older data) and offered by no term at all.
  const ownRows = await db.Course.findAll({ where: { academic_period_id: periodId }, attributes: ['course_id'], raw: true });
  const offeredAnywhere = ownRows.length
    ? new Set((await db.ProgramCourseOffering.findAll({ where: { course_id: ownRows.map((c) => c.course_id) }, attributes: ['course_id'], raw: true })).map((o) => o.course_id))
    : new Set();
  const ids = new Set([...byCourse.keys(), ...ownRows.map((c) => c.course_id).filter((id) => !offeredAnywhere.has(id))]);
  if (!ids.size) return [];
  const courses = await db.Course.findAll({
    where: { course_id: [...ids] },
    include: [{
      model: db.Prerequisite, as: 'prerequisites', required: false,
      include: [{ model: db.Course, as: 'prerequisiteCourse', attributes: ['course_id', 'course_no', 'course_title'] }],
    }],
    order: [['course_id', 'ASC']],
  });
  const out = [];
  for (const c of courses) {
    const o = byCourse.get(c.course_id) || null;
    const json = c.toJSON();
    const snap = o ? parseSnapshot(o.course_snapshot) : null;
    if (snap) {
      for (const f of SNAPSHOT_FIELDS) if (snap[f] !== undefined) json[f] = snap[f];
      json.prerequisites = (snap.prerequisites || []).map((p) => ({ course_id: c.course_id, prerequisite_course_id: p.course_id, prerequisiteCourse: p }));
    }
    json.archived = Boolean((o && o.archived) || (!o && c.archived) || (o && !snap && c.archived));
    json.pc_offering_id = o ? o.pc_offering_id : null;
    json.program_id = o ? o.program_id : null;
    // The term's description and who last edited it (the original is in the catalog).
    json.course_description = o ? o.course_description : null;
    json.description_edited_by_name = o ? o.description_edited_by_name : null;
    json.description_edited_at = o ? o.description_edited_at : null;
    if (!archived && json.archived) continue;
    out.push(json);
  }
  return out;
}

/**
 * Archive or restore a course in ONE term (its offering there). A course with no
 * offering in any term (created in that term) is archived on its catalog row.
 */
async function setArchivedInTerm({ course, periodId, programId = null, archived }) {
  const where = { course_id: course.course_id, academic_period_id: periodId };
  if (programId) where.program_id = programId;
  const offerings = await db.ProgramCourseOffering.findAll({ where });
  if (!offerings.length) {
    await course.update({ archived });
    return { scope: 'course' };
  }
  if (!archived && course.archived) {
    // Restoring a course the catalog had archived: it stays archived in the other terms.
    await freezeOtherTerms(course, periodId);
    await course.update({ archived: false });
  }
  for (const o of offerings) await o.update({ archived });
  return { scope: 'term', offerings: offerings.length };
}

/** After a course's details changed in a term: that term's offering keeps the new copy. */
async function refreshTermSnapshot(course, periodId) {
  const offerings = await db.ProgramCourseOffering.findAll({ where: { course_id: course.course_id, academic_period_id: periodId } });
  if (!offerings.length) return 0;
  const snap = snapshotOf(course, await prerequisitesOf(course.course_id));
  for (const o of offerings) await o.update({ course_snapshot: snap });
  return offerings.length;
}

/** The terms a file's rows go to, for the term it is uploaded in. */
async function termPlanFor(rows, uploadPeriod) {
  const periods = await db.AcademicPeriod.findAll({ raw: true });
  const current = await currentTerm();
  return planTerms(rows, { periods, current, schoolYear: schoolYearOf(uploadPeriod.school_year) });
}

module.exports = {
  SEMESTER_NAMES,
  semesterNumber,
  schoolYearOf,
  termRank,
  rowSemester,
  planTerms,
  planSummary,
  snapshotOf,
  prerequisitesOf,
  freezeOtherTerms,
  ensureOffering,
  pushYearLevel,
  courseIndex,
  writeCoursesToTerm,
  savePending,
  fillTermFromPending,
  termPlanFor,
  listTermCourses,
  setArchivedInTerm,
  refreshTermSnapshot,
};
