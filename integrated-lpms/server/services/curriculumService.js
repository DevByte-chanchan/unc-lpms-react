'use strict';

/**
 * Curriculum revisions side by side (migration 023).
 *
 * Each Program of Study upload is a REVISION of the program's curriculum
 * (program_curricula + its curriculum_courses); an older revision is never deleted
 * or overwritten. Each term says which revision each year level follows
 * (curriculum_year_levels):
 *
 *   a new revision        1st Year → the new revision; 2nd–4th Year keep theirs
 *   a new school year     the mapping moves up one year level: 2nd Year takes last
 *                         year's 1st-Year revision, and so on, until the new
 *                         revision covers every year level
 *   the same school year  (2nd Semester) the same mapping as the 1st
 *
 * The Program Head can change the mapping of the current or upcoming term. A term's
 * Course Offerings for a year level are that revision's courses for the term's
 * semester (applyMappingToTerm): written with the revision's details (units, hours,
 * CMO, prerequisites) into the term's own copy of each course, so Course
 * Assignment and the learning plan read that revision. One of the program's own
 * courses (BIT… for BSIT) of that year level that the revision doesn't have is
 * archived in this term only, unless someone is assigned to it (then it is kept and
 * reported). Shared GE / PE / NSTP courses aren't in a Program of Study upload and
 * are never archived by it.
 */

const db = require('../models');
const { termRank, schoolYearOf, semesterNumber, writeCoursesToTerm, courseIndex } = require('./courseTermService');
const { programCoursePrefixes, matchesPrefixes } = require('../utils/m1/courseCodeRules');

const YEAR_LONG = ['', 'FIRST YEAR', 'SECOND YEAR', 'THIRD YEAR', 'FOURTH YEAR'];
const YEARS = [1, 2, 3, 4];
const yearNum = (v) => {
  const s = String(v || '').toUpperCase();
  const i = YEAR_LONG.indexOf(s);
  if (i > 0) return i;
  const n = Number(String(v || '').match(/[1-4]/)?.[0]);
  return n >= 1 && n <= 4 ? n : null;
};
const key = (s) => String(s || '').trim().toUpperCase();
const revLabel = (c) => (c ? `Rev ${String(c.revision).replace(/^0+(?=\d)/, '')}` : '');

/* ------------------------------------------------------------ pure rules */

/** Next school year: each year level takes the revision the level below had (1st Year keeps its own). */
function shiftMapping(prev) {
  return { 1: prev[1], 2: prev[1], 3: prev[2], 4: prev[3] };
}

/** A new revision starts at 1st Year; 2nd–4th Year keep what they had (or the previous revision). */
function mappingForNewRevision(current, newId, previousId) {
  return { 1: newId, 2: current[2] || previousId, 3: current[3] || previousId, 4: current[4] || previousId };
}

/* -------------------------------------------------------------- storage */

async function mappingOf(programId, periodId, { transaction } = {}) {
  const rows = await db.CurriculumYearLevel.findAll({ where: { program_id: programId, academic_period_id: periodId }, raw: true, transaction });
  if (!rows.length) return null;
  return Object.fromEntries(rows.map((r) => [r.year_level, r.curriculum_id]));
}

async function setMapping(programId, periodId, map, actor = null, { transaction } = {}) {
  for (const y of YEARS) {
    if (!map[y]) continue;
    const had = await db.CurriculumYearLevel.findOne({ where: { program_id: programId, academic_period_id: periodId, year_level: y }, transaction });
    if (had) {
      if (Number(had.curriculum_id) !== Number(map[y])) await had.update({ curriculum_id: map[y], set_by: actor ? actor.user_id : had.set_by }, { transaction });
    } else {
      await db.CurriculumYearLevel.create({ program_id: programId, academic_period_id: periodId, year_level: y, curriculum_id: map[y], set_by: actor ? actor.user_id : null }, { transaction });
    }
  }
}

async function latestCurriculum(programId, { exceptId = null } = {}) {
  const rows = await db.ProgramCurriculum.findAll({ where: { program_id: programId }, order: [['curriculum_id', 'DESC']] });
  return rows.find((r) => !exceptId || Number(r.curriculum_id) !== Number(exceptId)) || null;
}

/**
 * The term's mapping, made when missing: from the latest earlier term that has one
 * (moved up a year level when this term starts a new school year), else every year
 * level on the newest revision. Null when the program has no revision.
 */
async function ensureMapping(programId, period, actor = null) {
  const have = await mappingOf(programId, period.academic_period_id);
  if (have && YEARS.every((y) => have[y])) return have;
  const curricula = await db.ProgramCurriculum.findAll({ where: { program_id: programId }, raw: true });
  if (!curricula.length) return have;
  const rows = await db.CurriculumYearLevel.findAll({ where: { program_id: programId }, raw: true });
  const periods = await db.AcademicPeriod.findAll({ where: { academic_period_id: [...new Set(rows.map((r) => r.academic_period_id))] }, raw: true });
  const earlier = periods.filter((p) => termRank(p) < termRank(period)).sort((a, b) => termRank(b) - termRank(a))[0];
  let map;
  if (earlier) {
    const prev = Object.fromEntries(rows.filter((r) => r.academic_period_id === earlier.academic_period_id).map((r) => [r.year_level, r.curriculum_id]));
    map = schoolYearOf(earlier.school_year) !== schoolYearOf(period.school_year) ? shiftMapping(prev) : { ...prev };
  } else {
    const newest = curricula.sort((a, b) => b.curriculum_id - a.curriculum_id)[0];
    map = { 1: newest.curriculum_id, 2: newest.curriculum_id, 3: newest.curriculum_id, 4: newest.curriculum_id };
  }
  const merged = { ...map, ...(have || {}) };
  await setMapping(programId, period.academic_period_id, merged, actor);
  return merged;
}

/**
 * Record a Program of Study upload as a revision. The same revision number again
 * refreshes that revision's courses; a new number adds a revision (older ones stay).
 *   rows  [{ course_no, course_title, credit, contact_hrs, year_lvl, semester, prerequisites_text,
 *           po_mapping?, corequisites_text? }]   header { revision, cmo, effectivity, doc_control_no?, summary_of_changes? }
 * → { curriculum, isNew }
 */
async function recordRevision({ programId, header, rows, filename, actor }) {
  const revision = String((header && header.revision) || '1').trim().slice(0, 16);
  let curriculum = await db.ProgramCurriculum.findOne({ where: { program_id: programId, revision } });
  const isNew = !curriculum;
  const fields = {
    cmo: header && header.cmo ? String(header.cmo).slice(0, 100) : null,
    effective_term: header && header.effectivity ? String(header.effectivity).slice(0, 100) : null,
    source_file: filename ? String(filename).slice(0, 255) : null,
    uploaded_at: new Date(),
    uploaded_by: actor ? actor.user_id : null,
    // The workbook's extras (migration 026); a PDF has none, and doesn't clear them.
    ...(header && header.doc_control_no ? { doc_control_no: String(header.doc_control_no).slice(0, 40) } : {}),
    ...(header && header.summary_of_changes ? { summary_of_changes: header.summary_of_changes } : {}),
  };
  if (curriculum) await curriculum.update(fields);
  else curriculum = await db.ProgramCurriculum.create({ program_id: programId, revision, ...fields });
  const existing = await db.CurriculumCourse.findAll({ where: { curriculum_id: curriculum.curriculum_id } });
  const byNo = new Map(existing.map((c) => [key(c.course_no), c]));
  for (const r of rows) {
    const f = {
      course_title: String(r.course_title || r.course_no).slice(0, 150), credit: r.credit || null, contact_hrs: r.contact_hrs || null,
      year_level: yearNum(r.year_lvl), semester: Number(r.semester) || null, prerequisites_text: r.prerequisites_text || null,
      ...(r.po_mapping ? { po_mapping: r.po_mapping } : {}),
      ...(r.corequisites_text ? { corequisites_text: r.corequisites_text } : {}),
    };
    const had = byNo.get(key(r.course_no));
    if (had) await had.update(f);
    else await db.CurriculumCourse.create({ curriculum_id: curriculum.curriculum_id, course_no: r.course_no, ...f });
  }
  return { curriculum, isNew };
}

/**
 * Write a term's courses from its mapping: for each year level, the mapped revision's
 * courses of the term's semester. → { written, archived: [code], kept: [code] }
 *   years   only these year levels (default all four)
 */
async function applyMappingToTerm({ program, period, actor = null, years = YEARS }) {
  const map = await mappingOf(program.program_id, period.academic_period_id);
  const out = { written: 0, archived: [], kept: [] };
  if (!map) return out;
  const semester = semesterNumber(period.semester) || 1;
  const curricula = await db.ProgramCurriculum.findAll({ where: { curriculum_id: [...new Set(Object.values(map))] }, raw: true });
  const byId = new Map(curricula.map((c) => [c.curriculum_id, c]));
  const rows = [];
  const yearsWritten = new Set();
  for (const y of years) {
    const cur = byId.get(map[y]);
    if (!cur) continue;
    const courses = await db.CurriculumCourse.findAll({ where: { curriculum_id: cur.curriculum_id, year_level: y, semester }, raw: true });
    if (!courses.length) continue;
    yearsWritten.add(y);
    for (const c of courses) {
      rows.push({
        course_no: c.course_no, course_title: c.course_title, credit: c.credit, contact_hrs: c.contact_hrs, cmo: cur.cmo,
        year_lvl: YEAR_LONG[y], semester, prerequisites_text: c.prerequisites_text,
        prerequisites: c.prerequisites_text ? String(c.prerequisites_text).split(/[,;|/]+/).map((s) => s.trim()).filter(Boolean) : [],
      });
    }
  }
  if (!rows.length) return out;
  const r = await writeCoursesToTerm({
    rows, program, period, prerequisiteMode: 'replace', byNo: await courseIndex(), knownCodes: new Set(rows.map((x) => key(x.course_no))),
  });
  out.written = r.inserted + r.updated;

  // A course of a written year level that its revision doesn't have: archived here (not if assigned).
  const want = new Set(rows.map((x) => key(x.course_no)));
  const prefixes = programCoursePrefixes(program.code);
  const offerings = await db.ProgramCourseOffering.findAll({
    where: { program_id: program.program_id, academic_period_id: period.academic_period_id, archived: false },
    include: [{ model: db.Course, as: 'Course', attributes: ['course_no', 'year_lvl'] }],
  });
  for (const o of offerings) {
    if (!o.Course || want.has(key(o.Course.course_no))) continue;
    if (!matchesPrefixes(key(o.Course.course_no), prefixes)) continue;   // shared GE / PE / NSTP: not the revision's
    let snapYear = null;
    try { snapYear = (typeof o.course_snapshot === 'string' ? JSON.parse(o.course_snapshot) : o.course_snapshot || {}).year_lvl; } catch { snapYear = null; }
    const y = yearNum(snapYear || o.Course.year_lvl);
    if (!y || !yearsWritten.has(y)) continue;
    const assigned = await db.CourseOfferingAssignment.count({ where: { pc_offering_id: o.pc_offering_id, status: 'Active' } });
    if (assigned) { out.kept.push(o.Course.course_no); continue; }
    await o.update({ archived: true });
    out.archived.push(o.Course.course_no);
  }
  return out;
}

/** The program's revisions and the term's mapping, for Course Offerings. */
async function curriculaFor(programId, periodId) {
  const curricula = await db.ProgramCurriculum.findAll({ where: { program_id: programId }, order: [['curriculum_id', 'ASC']], raw: true });
  const counts = await db.CurriculumCourse.count({ where: { curriculum_id: curricula.map((c) => c.curriculum_id) }, group: ['curriculum_id'] });
  const countOf = new Map((counts || []).map((c) => [c.curriculum_id, Number(c.count)]));
  const map = periodId ? (await mappingOf(programId, periodId)) || {} : {};
  const byId = new Map(curricula.map((c) => [c.curriculum_id, c]));
  // "1st Year · Rev 5 · CMO …", "2nd–4th Year · Rev 4 · CMO …": consecutive year levels on one revision.
  const groups = [];
  for (const y of YEARS) {
    const id = map[y] || null;
    const last = groups[groups.length - 1];
    if (last && last.curriculum_id === id) last.to = y;
    else groups.push({ from: y, to: y, curriculum_id: id });
  }
  const ord = ['', '1st', '2nd', '3rd', '4th'];
  return {
    revisions: curricula.map((c) => ({ ...c, label: revLabel(c), course_count: countOf.get(c.curriculum_id) || 0 })),
    mapping: map,
    summary: groups.filter((g) => g.curriculum_id).map((g) => {
      const c = byId.get(g.curriculum_id);
      return {
        years: g.from === g.to ? `${ord[g.from]} Year` : `${ord[g.from]}–${ord[g.to]} Year`,
        curriculum_id: g.curriculum_id, revision: revLabel(c), cmo: c ? c.cmo : null, effective_term: c ? c.effective_term : null,
      };
    }),
  };
}

module.exports = {
  YEARS, YEAR_LONG, yearNum, revLabel,
  shiftMapping, mappingForNewRevision,
  mappingOf, setMapping, latestCurriculum, ensureMapping, recordRevision, applyMappingToTerm, curriculaFor,
};
