'use strict';

/**
 * "Not in the Program of Study": matching the program's existing courses with a
 * new Program of Study, and folding a duplicate into the course that is kept.
 * Ported from the stand-alone module (utils/courseReconcile.js), mapped to the
 * integrated tables (Prerequisites.prerequisite_course_id,
 * consultant_courses.industry_consultant_id, assignments by academic_period_id).
 */

const { Op } = require('sequelize');
const db = require('../../models');

const STOP = new Set(['and', 'of', 'the', 'in', 'to', 'for', 'a', 'an', 'with', 'on', 'info', 'mgt', 'incl', 'intro']);

const codeKey = (s) => String(s || '').trim().toUpperCase();

function normTitle(t) {
  return String(t || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+(?:[0-9]+|i{1,3}|iv)$/, '')
    .trim();
}

const firstWord = (t) => normTitle(t).split(' ').find((w) => w.length >= 4 && !STOP.has(w)) || null;

function distance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

const partOf = (t) => {
  const m = String(t || '').trim().match(/\s(\d+|I{1,3}|IV)\s*$/i);
  if (!m) return null;
  return { I: 1, II: 2, III: 3, IV: 4 }[m[1].toUpperCase()] || Number(m[1]);
};

/** 'exact' | 'typo' | null: the same course title, allowing a small typo but never a different part number. */
function titleMatch(a, b) {
  const pa = partOf(a);
  const pb = partOf(b);
  if (pa !== null && pb !== null && pa !== pb) return null;
  const x = normTitle(a);
  const y = normTitle(b);
  if (!x || !y) return null;
  if (x === y) return 'exact';
  if (Math.min(x.length, y.length) >= 12 && distance(x, y) <= 2) return 'typo';
  return null;
}

const YEARS = { 'FIRST YEAR': 1, 'SECOND YEAR': 2, 'THIRD YEAR': 3, 'FOURTH YEAR': 4 };
const yearNum = (yearLvl) => YEARS[String(yearLvl || '').toUpperCase().trim()] || null;

/**
 * What an existing course is, against the courses being imported (`kept`) and
 * the Program of Study's other semesters (`elsewhere`): a duplicate of a kept
 * course, a course of another semester, or null (not in the curriculum).
 */
function findMatch(course, kept, elsewhere = []) {
  const code = codeKey(course.course_no);
  const sameCodeElsewhere = elsewhere.find((e) => codeKey(e.code) === code);
  if (sameCodeElsewhere) return { kind: 'other_semester', target: sameCodeElsewhere, how: 'code' };
  for (const how of ['exact', 'typo']) {
    const k = kept.find((x) => titleMatch(course.course_title, x.title) === how);
    if (k) return { kind: 'duplicate', target: k, how };
    const e = elsewhere.find((x) => titleMatch(course.course_title, x.title) === how);
    if (e) return { kind: 'other_semester', target: e, how };
  }
  const y = yearNum(course.year_lvl);
  const w = firstWord(course.course_title);
  if (y && w) {
    const hits = kept.filter((x) => x.year === y && firstWord(x.title) === w);
    if (hits.length === 1) return { kind: 'duplicate', target: hits[0], how: 'keyword' };
  }
  return null;
}

const assignmentWhere = (course, periodId) => ({
  academic_period_id: periodId,
  [Op.or]: [{ course_id: course.course_id }, { course_id: null, course_code: course.course_no }],
});

/** How many things point at a course (shown before archiving it). */
async function linkCounts(course, periodId) {
  const [assignments, consultants, prerequisites] = await Promise.all([
    db.CourseOfferingAssignment.count({ where: assignmentWhere(course, periodId) }),
    db.ConsultantCourse.count({ where: { course_id: course.course_id } }),
    db.Prerequisite.count({ where: { prerequisite_course_id: course.course_id } }),
  ]);
  return { assignments, consultants, prerequisites };
}

/**
 * The program's active courses. With a term (periodId): only the courses the
 * program offers IN THAT TERM (not archived there), so an upload in one term
 * never offers another term's courses for archiving. Without one: offered by
 * the program in any term, or by no program at all.
 */
async function programCourses(programId, periodId = null) {
  if (periodId) {
    const offers = await db.ProgramCourseOffering.findAll({
      where: { academic_period_id: periodId, archived: false, ...(programId ? { program_id: programId } : {}) },
      attributes: ['course_id'], raw: true,
    });
    if (!offers.length) return [];
    return db.Course.findAll({ where: { course_id: [...new Set(offers.map((o) => o.course_id))], archived: false } });
  }
  const courses = await db.Course.findAll({ where: { archived: false } });
  if (!programId) return courses;
  const offers = await db.ProgramCourseOffering.findAll({
    where: { course_id: courses.map((c) => c.course_id) }, attributes: ['course_id', 'program_id'], raw: true,
  });
  const progsOf = new Map();
  for (const o of offers) {
    if (!progsOf.has(o.course_id)) progsOf.set(o.course_id, new Set());
    progsOf.get(o.course_id).add(Number(o.program_id));
  }
  return courses.filter((c) => !progsOf.has(c.course_id) || progsOf.get(c.course_id).has(Number(programId)));
}

/** Fold a duplicate course into the kept one: its assignments, consultant links and prerequisite links move over. */
async function mergeCourseLinks({ from, to, periodId, actorId = null, transaction = null }) {
  const opts = transaction ? { transaction } : {};
  const result = { assignments: 0, consultants: 0, prerequisites: 0 };
  const rows = await db.CourseOfferingAssignment.findAll({ where: assignmentWhere(from, periodId), ...opts });
  for (const a of rows) {
    await a.update({ course_id: to.course_id, course_code: to.course_no, course_name: String(to.course_title || '').slice(0, 150), year_level: to.year_lvl || a.year_level }, opts);
    await db.CourseAssignmentHistory.create({
      academic_period_id: periodId, program_id: a.program_id || 0, course_code: to.course_no, course_name: to.course_title,
      action: 'course_merged', source: 'upload', changed_by_account_id: actorId, note: `Merged from ${from.course_no}`,
      lead_before: a.faculty_id ? { faculty_id: a.faculty_id, faculty_name: a.faculty_name } : null,
      lead_after: a.faculty_id ? { faculty_id: a.faculty_id, faculty_name: a.faculty_name } : null,
    }, opts);
    result.assignments += 1;
  }
  const links = await db.ConsultantCourse.findAll({ where: { course_id: from.course_id }, ...opts });
  for (const l of links) {
    const dupe = await db.ConsultantCourse.findOne({ where: { industry_consultant_id: l.industry_consultant_id, course_id: to.course_id }, ...opts });
    if (dupe) await l.destroy(opts);
    else await l.update({ course_id: to.course_id, course_code: String(to.course_no).slice(0, 32) }, opts);
    result.consultants += 1;
  }
  const pre = await db.Prerequisite.findAll({ where: { prerequisite_course_id: from.course_id }, ...opts });
  for (const p of pre) {
    const exists = p.course_id === to.course_id || await db.Prerequisite.findOne({ where: { course_id: p.course_id, prerequisite_course_id: to.course_id }, ...opts });
    if (exists) await p.destroy(opts);
    else await p.update({ prerequisite_course_id: to.course_id }, opts);
    result.prerequisites += 1;
  }
  return result;
}

module.exports = { codeKey, normTitle, titleMatch, yearNum, findMatch, linkCounts, programCourses, mergeCourseLinks };
