'use strict';

/**
 * A course's prerequisites and co-requisites, each resolved to where the course can be
 * opened (Course Offerings → course page, the prerequisite chips).
 *
 * Since course offerings belong to their term (migration 016), a prerequisite from an
 * earlier semester or year level is usually NOT in the term being viewed. A code is
 * looked up, in order:
 *   1. term          offered by this program in the term being viewed
 *   2. other-term    offered by this program in another term (the latest one that has it)
 *   3. curriculum    in this program's Program of Study revision, not offered in any term yet
 *   4. catalog       a shared GE / PE / NSTP course, or another program's (course_catalog_info)
 *   5. course        a course row only (no offering, no catalog entry)
 *   6. none          not in the system
 * Text requirements ("3rd Year Standing", "Consent of Instructor") are not courses, and
 * "None" means no prerequisites.
 *
 * resolveRequisites({ courseId, periodId, programId })
 *   → { course_no, prerequisites: [Item], corequisites: [Item], none: boolean }
 *   Item: { kind: 'course' | 'text', code, label?, title, credit, contact_hrs, classification,
 *           classification_group, description, year_lvl, source, course_id, period }
 *   period: { id, label, status, writable } when the course is offered in a term.
 */

const db = require('../models');
const { listTermCourses } = require('./courseTermService');
const { catalogResolver, programCodesById } = require('./courseCatalog');
const { isWritableTerm } = require('./termGuard');

const codeKey = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const NONE = /^(none|n\/?a|-+|—)$/i;
// "BIT111L", "BIT 111L", "MATH311L", "NSTP1k", "BIT-SPE1"; a known code without digits (PC, MMW) is checked separately.
const CODE_SHAPE = /^[A-Za-z]{2,8}(?:[\s-]?[A-Za-z]{0,4})?[\s-]?\d{1,4}[A-Za-z]{0,3}$/;

/** "BIT111L, BIT112L" / "BIT111L; 3rd Year Standing" → tokens */
function splitRequisites(text) {
  return String(text || '').split(/[,;|/\n]+|\band\b|&/i).map((s) => s.trim()).filter(Boolean);
}

const termLabel = (p) => (p ? String(p.label || '').replace(/\bSY\s+/i, '') : '');

async function resolveRequisites({ courseId, periodId = null, programId = null }) {
  const course = await db.Course.findByPk(courseId, { raw: true });
  if (!course) return null;

  // The terms this program has offered courses in, newest first, with each term's courses.
  const periods = await db.AcademicPeriod.findAll({ order: [['sort_order', 'DESC'], ['academic_period_id', 'DESC']], raw: true });
  const termCache = new Map();
  const termCourses = async (pid) => {
    if (!termCache.has(pid)) {
      const rows = programId ? await listTermCourses({ periodId: pid, programId }) : [];
      termCache.set(pid, new Map(rows.map((r) => [codeKey(r.course_no), r])));
    }
    return termCache.get(pid);
  };

  // This course as the viewed term has it (its own copy of the prerequisites), else the course row.
  const here = periodId ? (await termCourses(Number(periodId))).get(codeKey(course.course_no)) : null;
  const prereqText = (here && here.prerequisites_text) || course.prerequisites_text || '';

  // The program's Program of Study revisions, newest first: their courses (and co-requisites).
  const curricula = programId
    ? await db.ProgramCurriculum.findAll({ where: { program_id: programId }, order: [['uploaded_at', 'DESC'], ['curriculum_id', 'DESC']], raw: true })
    : [];
  const curriculumCourses = new Map();
  if (curricula.length) {
    const rows = await db.CurriculumCourse.findAll({ where: { curriculum_id: curricula.map((c) => c.curriculum_id) }, raw: true });
    const order = new Map(curricula.map((c, i) => [c.curriculum_id, i]));
    rows.sort((a, b) => order.get(a.curriculum_id) - order.get(b.curriculum_id));
    for (const r of rows) {
      const k = codeKey(r.course_no);
      if (!curriculumCourses.has(k)) curriculumCourses.set(k, { ...r, revision: (curricula[order.get(r.curriculum_id)] || {}).revision });
    }
  }

  const programCode = programId ? (await programCodesById([programId])).get(Number(programId)) || null : null;
  const catalogOf = await catalogResolver();
  const allCourseRows = new Map((await db.Course.findAll({ attributes: ['course_id', 'course_no', 'course_title', 'credit', 'contact_hrs', 'year_lvl'], raw: true }))
    .map((r) => [codeKey(r.course_no), r]));
  const known = (code) => {
    const k = codeKey(code);
    return Boolean(allCourseRows.get(k) || curriculumCourses.get(k) || catalogOf(programCode, code));
  };

  const periodInfo = (p) => ({ id: p.academic_period_id, label: termLabel(p), status: p.status, writable: isWritableTerm(p) });

  async function resolveCode(code) {
    const k = codeKey(code);
    const cat = catalogOf(programCode, code) || null;
    const fromCatalog = cat ? {
      classification: cat.classification || null, classification_group: cat.classification_group || null,
    } : {};
    const base = { kind: 'course', code, ...fromCatalog };

    // 1. The term being viewed.
    if (periodId) {
      const t = (await termCourses(Number(periodId))).get(k);
      if (t) {
        const p = periods.find((x) => Number(x.academic_period_id) === Number(periodId));
        return { ...base, code: t.course_no, title: t.course_title, credit: t.credit, contact_hrs: t.contact_hrs, year_lvl: t.year_lvl,
          source: 'term', course_id: t.course_id, period: p ? periodInfo(p) : null };
      }
    }
    // 2. Another term of this program (the latest that offers it).
    for (const p of periods) {
      if (periodId && Number(p.academic_period_id) === Number(periodId)) continue;
      const t = (await termCourses(p.academic_period_id)).get(k);
      if (t) {
        return { ...base, code: t.course_no, title: t.course_title, credit: t.credit, contact_hrs: t.contact_hrs, year_lvl: t.year_lvl,
          source: 'other-term', course_id: t.course_id, period: periodInfo(p) };
      }
    }
    // 3. This program's Program of Study revision.
    const cc = curriculumCourses.get(k);
    if (cc) {
      return { ...base, code: cc.course_no, title: cc.course_title, credit: cc.credit, contact_hrs: cc.contact_hrs,
        year_lvl: cc.year_level ? ['', 'FIRST YEAR', 'SECOND YEAR', 'THIRD YEAR', 'FOURTH YEAR'][cc.year_level] || null : null,
        semester: cc.semester || null, revision: cc.revision || null, source: 'curriculum', course_id: null, period: null };
    }
    // 4. The catalog: a shared GE / PE / NSTP course, or another program's.
    const row = allCourseRows.get(k);
    if (cat) {
      return { ...base, title: cat.course_title || (row && row.course_title) || null, credit: cat.credit || (row && row.credit) || null,
        contact_hrs: cat.contact_hrs || (row && row.contact_hrs) || null, shared: !cat.program_code, source: 'catalog', course_id: null, period: null };
    }
    // 5. A course row only.
    if (row) {
      return { ...base, code: row.course_no, title: row.course_title, credit: row.credit, contact_hrs: row.contact_hrs, year_lvl: row.year_lvl,
        source: 'course', course_id: null, period: null };
    }
    return { ...base, title: null, source: 'none', course_id: null, period: null };
  }

  async function resolveText(text) {
    const tokens = splitRequisites(text);
    const out = [];
    for (const tok of tokens) {
      if (NONE.test(tok)) continue;
      if (CODE_SHAPE.test(tok) || known(tok)) out.push(await resolveCode(tok.replace(/\s+/g, '')));
      else out.push({ kind: 'text', code: tok, label: tok });
    }
    return out;
  }

  const prerequisites = await resolveText(prereqText);
  const own = curriculumCourses.get(codeKey(course.course_no));
  const corequisites = await resolveText(own && own.corequisites_text);
  const none = prerequisites.length === 0;
  return { course_no: course.course_no, prerequisites, corequisites, none };
}

/**
 * The read-only page of a course that is only in the curriculum or the catalog: its
 * code, title, units, hours, classification and description. → object | null
 */
async function referenceCourse({ code, programId = null }) {
  const k = codeKey(code);
  if (!k) return null;
  const programCode = programId ? (await programCodesById([programId])).get(Number(programId)) || null : null;
  const cat = (await catalogResolver())(programCode, code);
  let cc = null;
  if (programId) {
    const curricula = await db.ProgramCurriculum.findAll({ where: { program_id: programId }, order: [['uploaded_at', 'DESC'], ['curriculum_id', 'DESC']], raw: true });
    for (const c of curricula) {
      const rows = await db.CurriculumCourse.findAll({ where: { curriculum_id: c.curriculum_id }, raw: true });
      const hit = rows.find((r) => codeKey(r.course_no) === k);
      if (hit) { cc = { ...hit, revision: c.revision, cmo: c.cmo }; break; }
    }
  }
  const row = (await db.Course.findAll({ raw: true })).find((r) => codeKey(r.course_no) === k) || null;
  if (!cat && !cc && !row) return null;
  return {
    course_no: (cc && cc.course_no) || (row && row.course_no) || code,
    course_title: (cc && cc.course_title) || (cat && cat.course_title) || (row && row.course_title) || null,
    credit: (cc && cc.credit) || (cat && cat.credit) || (row && row.credit) || null,
    contact_hrs: (cc && cc.contact_hrs) || (cat && cat.contact_hrs) || (row && row.contact_hrs) || null,
    classification: (cat && cat.classification) || (row && row.classification) || null,
    classification_group: (cat && cat.classification_group) || null,
    catalog_description: (cat && cat.description) || null,
    year_lvl: cc && cc.year_level ? ['', 'FIRST YEAR', 'SECOND YEAR', 'THIRD YEAR', 'FOURTH YEAR'][cc.year_level] : (row && row.year_lvl) || null,
    cmo: (cc && cc.cmo) || (row && row.cmo) || null,
    prerequisites_text: (cc && cc.prerequisites_text) || null,
    corequisites_text: (cc && cc.corequisites_text) || null,
    source: cc ? 'curriculum' : (cat ? 'catalog' : 'course'),
    revision: cc ? cc.revision : null,
    shared: Boolean(cat && !cat.program_code),
  };
}

module.exports = { resolveRequisites, referenceCourse, splitRequisites, CODE_SHAPE };
