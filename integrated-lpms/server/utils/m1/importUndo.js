'use strict';

/**
 * Undo for the Course Assignment uploads (ported from the stand-alone module,
 * utils/importUndo.js, mapped to the integrated tables).
 *
 * An upload merges (matching rows are updated, the rest inserted), so undo is a
 * point-in-time restore: the tables an upload can touch are photographed before
 * it writes and put back exactly as they were. Anything changed by hand after
 * the upload, inside the 30-second window, is put back too.
 *
 * Scope: the integrated M1 lists (departments, faculty, programs, industry
 * consultants, courses) are one list across terms, so their snapshot is the
 * whole table; course assignments and program course offerings belong to a
 * term, so theirs is the term's rows.
 *
 * Order matters: PARENTS FIRST. Restore deletes in reverse (children first) and
 * inserts forward (parents first).
 */

const { QueryTypes } = require('sequelize');
const db = require('../../models');

const { sequelize } = db;

// How long an upload stays undoable: the one definition of that deadline. The
// client counts down from each batch's `ms_remaining`, and the account emails an
// upload causes wait until it has passed (services/accountEmailWorker.js).
const UNDO_WINDOW_MS = 30 * 1000;

const whole = (table) => ({ table, where: '1 = 1' });
// The terms an upload writes into: one, or (a course file covering both semesters) several.
const termScoped = (table) => ({ table, where: 'academic_period_id IN (:pids)' });

const GROUPS = {
  departments: [whole('Departments')],
  faculty: [whole('faculty')],
  programs: [whole('Programs'), whole('program_registrar_codes')],
  industry_consultants: [whole('industry_consultants'), whole('consultant_courses'), whole('CourseConsultants')],
  // course_pending_terms: a course file's rows for a term that isn't open yet (services/courseTermService.js).
  // program_curricula / curriculum_courses / curriculum_year_levels: the revision a Program of
  // Study upload records, and which revision each year level follows (services/curriculumService.js).
  courses: [whole('Courses'), whole('Prerequisites'), termScoped('ProgramCourseOfferings'), termScoped('CourseOfferingAssignments'), whole('course_pending_terms'),
    whole('program_curricula'), whole('curriculum_courses'), termScoped('curriculum_year_levels'),
    // A Program of Study workbook also updates the program's classifications/descriptions.
    whole('course_catalog_info')],
  // An assignment upload can create the term's offering for a course (synced to Composition).
  course_offering_assignments: [termScoped('ProgramCourseOfferings'), termScoped('CourseOfferingAssignments')],
  // A Program Head's new Program of Study: the built-in classifications/descriptions, and the
  // courses and learning plans whose classification/description followed them (services/courseCatalog.js).
  course_catalog: [whole('course_catalog_info'), whole('Courses'), whole('ProgramCourseOfferings')],
};

const LABELS = {
  departments: 'department list',
  faculty: 'faculty list',
  programs: 'program list',
  courses: 'course offerings',
  course_offering_assignments: 'course assignments',
  industry_consultants: 'industry consultant list',
  course_catalog: 'course classifications and descriptions',
};

const ENTITIES = Object.keys(GROUPS);
const isKnownEntity = (entity) => Object.prototype.hasOwnProperty.call(GROUPS, entity);
// The table the user looks at (what an undo's 'N rows out, N back' counts).
const PRIMARY = { course_offering_assignments: 'CourseOfferingAssignments' };
const primaryTable = (entity) => PRIMARY[entity] || (GROUPS[entity] ? GROUPS[entity][0].table : null);

const createdAtOf = (batch) => batch.createdAt || batch.created_at || batch.get?.('created_at');
const msRemaining = (batch) => Math.max(0, UNDO_WINDOW_MS - (Date.now() - new Date(createdAtOf(batch)).getTime()));
const isExpired = (batch) => msRemaining(batch) === 0;

const pad = (n) => String(n).padStart(2, '0');
const toMysqlDateTime = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const ISO_Z = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.\d+)?Z$/;

/** A value as bulkInsert can write it back: DATETIMEs as MySQL literals, JSON columns serialized. */
function insertable(value) {
  if (value instanceof Date) return toMysqlDateTime(value);
  if (typeof value === 'string' && ISO_Z.test(value)) return toMysqlDateTime(new Date(value));
  if (value !== null && typeof value === 'object' && !Buffer.isBuffer(value)) return JSON.stringify(value);
  return value;
}
const normalizeRow = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, insertable(v)]));

/** The term ids as a list (one id, or several for an upload that writes into more than one term). */
const periodList = (periodIds) => [...new Set((Array.isArray(periodIds) ? periodIds : [periodIds]).map(Number).filter(Boolean))];

/**
 * Photograph every table this entity's upload can touch. Returns { table: [row, …] }
 * plus __periods, the terms photographed (what restoreSnapshot puts back).
 */
async function captureSnapshot(entity, periodIds, { transaction } = {}) {
  const specs = GROUPS[entity];
  if (!specs) throw new Error(`Unknown import entity: ${entity}`);
  const pids = periodList(periodIds);
  const snapshot = { __periods: pids };
  for (const spec of specs) {
    const rows = await sequelize.query(`SELECT * FROM \`${spec.table}\` WHERE ${spec.where}`, {
      replacements: { pids: pids.length ? pids : [0] }, type: QueryTypes.SELECT, transaction,
    });
    snapshot[spec.table] = rows.map(normalizeRow);
  }
  return snapshot;
}

/** Put the tables back exactly as the snapshot found them, in one transaction. */
async function restoreSnapshot(entity, periodId, snapshot) {
  const specs = GROUPS[entity];
  if (!specs) throw new Error(`Unknown import entity: ${entity}`);
  const restored = {};
  const removed = {};
  const pids = periodList(snapshot.__periods || periodId);
  // A table an older snapshot didn't photograph is left as it is (never emptied).
  const taken = specs.filter((spec) => Object.prototype.hasOwnProperty.call(snapshot, spec.table));
  await sequelize.transaction(async (tx) => {
    const opts = { transaction: tx, replacements: { pids: pids.length ? pids : [0] } };
    await sequelize.query('SET FOREIGN_KEY_CHECKS = 0', { transaction: tx });
    try {
      for (const spec of [...taken].reverse()) {
        const [counted] = await sequelize.query(`SELECT COUNT(*) AS n FROM \`${spec.table}\` WHERE ${spec.where}`, { ...opts, type: QueryTypes.SELECT });
        removed[spec.table] = Number(counted && counted.n) || 0;
        await sequelize.query(`DELETE FROM \`${spec.table}\` WHERE ${spec.where}`, opts);
      }
      for (const spec of taken) {
        const rows = (snapshot[spec.table] || []).map(normalizeRow);
        if (rows.length) await sequelize.getQueryInterface().bulkInsert(spec.table, rows, { transaction: tx });
        restored[spec.table] = rows.length;
      }
    } finally {
      await sequelize.query('SET FOREIGN_KEY_CHECKS = 1', { transaction: tx });
    }
  });
  return { restored, removed };
}

module.exports = {
  UNDO_WINDOW_MS,
  GROUPS,
  LABELS,
  ENTITIES,
  isKnownEntity,
  primaryTable,
  msRemaining,
  isExpired,
  captureSnapshot,
  restoreSnapshot,
  periodList,
};
