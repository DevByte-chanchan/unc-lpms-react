'use strict';

/**
 * Faculty and course-assignment statuses (defense revision, part 3).
 *
 * Faculty are Active (teaching this term) or Inactive (not teaching this
 * term), plus Emeritus. "On Leave" is gone. Only Active faculty belong in the
 * term's list; the others sit under View Archived and keep their account and
 * history.
 *
 * When a Lead Faculty stops being Active, their assignments in the current
 * term become Unassigned (old name kept as previous_lead_name) so the Program
 * Head picks a new Lead. Past terms are never touched.
 */

const db = require('../models');

const FACULTY_STATUSES = ['Active', 'Inactive', 'Emeritus'];
const ASSIGNMENT_STATUSES = ['Active', 'Unassigned', 'Emeritus', 'Inactive', 'Archived'];

/** 400 body for a faculty status that isn't allowed, or null. */
function facultyStatusProblem(status) {
  if (status === undefined || status === null) return null;
  if (FACULTY_STATUSES.includes(status)) return null;
  return {
    error: `Faculty status must be one of: ${FACULTY_STATUSES.join(', ')}.`,
    field: 'status',
  };
}

/** 400 body for an assignment status that isn't allowed, or null. */
function assignmentStatusProblem(status) {
  if (status === undefined || status === null) return null;
  if (ASSIGNMENT_STATUSES.includes(status)) return null;
  return { error: `Assignment status must be one of: ${ASSIGNMENT_STATUSES.join(', ')}.`, field: 'status' };
}

async function currentPeriod(transaction = null) {
  return db.AcademicPeriod.findOne({
    where: { is_active: true },
    order: [['sort_order', 'DESC'], ['academic_period_id', 'DESC']],
    ...(transaction ? { transaction } : {}),
  });
}

/**
 * The faculty member is no longer Active: unassign them as Lead from every
 * current-term assignment. Returns the number of rows changed.
 */
async function unassignLeadInCurrentTerm(faculty, { actor = null, reason = null } = {}) {
  const period = await currentPeriod();
  if (!period) return 0;
  const rows = await db.CourseOfferingAssignment.findAll({
    where: { academic_period_id: period.academic_period_id, faculty_id: faculty.faculty_id },
  });
  let changed = 0;
  for (const row of rows) {
    if (row.status === 'Archived') continue;
    const before = { faculty_id: row.faculty_id, faculty_name: row.faculty_name, stakeholder_id: row.stakeholder_id };
    await row.update({
      previous_lead_name: row.faculty_name || faculty.name,
      faculty_id: null,
      faculty_name: null,
      stakeholder_id: null,
      status: 'Unassigned',
      date_updated: new Date(),
    });
    await db.CourseAssignmentHistory.create({
      academic_period_id: period.academic_period_id,
      program_id: row.program_id || 0,
      course_code: row.course_code || '',
      course_name: row.course_name || null,
      action: 'unassigned',
      lead_before: before,
      lead_after: null,
      contributors_before: row.contributors || [],
      contributors_after: row.contributors || [],
      source: 'system',
      changed_by_account_id: actor?.user_id || null,
      note: (reason || `${faculty.name} is ${faculty.status}; pick a new Lead.`).slice(0, 255),
    });
    changed += 1;
  }
  return changed;
}

module.exports = {
  FACULTY_STATUSES,
  ASSIGNMENT_STATUSES,
  facultyStatusProblem,
  assignmentStatusProblem,
  currentPeriod,
  unassignLeadInCurrentTerm,
};
