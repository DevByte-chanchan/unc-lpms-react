'use strict';

/**
 * Self-healing links between Course Assignment and the Faculty list.
 *
 * A Lead or Contributor whose name is on a course assignment but who has no
 * faculty_id (typed before they were on the Faculty page, a name-format
 * difference, an older row) is linked as soon as the name matches an Active
 * faculty member, with no button to press:
 *   - when the Course Assignment list is read (GET /course-assignments), and
 *   - when the Faculty list changes (Add, Edit, Bulk Upload, Restore).
 * Linked people are matched by id only; names are used only to find unlinked
 * people (services/facultyMatch.js, the one matcher).
 *
 * Linking a Lead keeps the usual side effects: the row becomes Active, gets the
 * Lead's account as stakeholder, and the offering is synced so the course shows
 * up for the Instructor in Composition and Submissions. A linked Lead whose
 * faculty record is no longer Active is unassigned the usual way (the row keeps
 * "Previously: …"). Past terms are never changed.
 */

const db = require('../models');
const { planRowLinks } = require('./facultyMatch');
const { syncOfferingForAssignment } = require('./offeringSyncService');
const { unassignLeadInCurrentTerm } = require('./facultyStatusService');
const { currentTerm, isPeriodWritable } = require('./termGuard');

/** The term that may be changed: the current term or an early-opened next term (services/termGuard.js), or null for any other. */
async function editablePeriod(periodId) {
  const current = await currentTerm();
  if (!current) return null;
  if (!periodId || Number(periodId) === Number(current.academic_period_id)) return current;
  const period = await db.AcademicPeriod.findByPk(Number(periodId));
  return period && isPeriodWritable(period, current) ? period : null;
}

/**
 * Link every unlinked Lead / Contributor in one term (default: the active term)
 * that now matches an Active faculty member. Returns the rows it changed:
 * [{ co_assign_id, course_code, before, after }].
 *   programIds  only these programs (default: all)
 *   actor       the account doing it (history, offering sync)
 */
async function linkAssignments({ periodId = null, programIds = null, actor = null } = {}) {
  const period = await editablePeriod(periodId);
  if (!period) return [];
  const where = { academic_period_id: period.academic_period_id };
  if (Array.isArray(programIds) && programIds.length) where.program_id = programIds.map(Number);
  const rows = await db.CourseOfferingAssignment.findAll({ where });
  if (!rows.length) return [];
  const faculty = await db.Faculty.findAll({ attributes: ['faculty_id', 'name', 'status', 'email'] });

  const changed = [];
  const inactiveLeads = new Map();
  for (const row of rows) {
    if (row.status === 'Archived') continue;
    const { changes, leadLinked, inactiveLead } = planRowLinks(row.toJSON(), faculty);
    if (inactiveLead) inactiveLeads.set(inactiveLead.faculty_id, inactiveLead);
    if (!Object.keys(changes).length) continue;

    const before = { faculty_id: row.faculty_id, faculty_name: row.faculty_name, status: row.status, contributors: row.contributors || [] };
    if (leadLinked) {
      const fac = faculty.find((f) => f.faculty_id === changes.faculty_id);
      const user = fac && fac.email ? await db.User.findOne({ where: { email: fac.email } }) : null;
      if (user) changes.stakeholder_id = user.user_id;
    }
    changes.date_updated = new Date();
    await row.update(changes);

    if (leadLinked) {
      // The new Lead also becomes the course's instructor in Composition and Submissions.
      try {
        await syncOfferingForAssignment({
          courseId: row.course_id,
          courseCode: row.course_code,
          programId: row.program_id,
          academicPeriodId: row.academic_period_id,
          facultyId: row.faculty_id,
          facultyName: row.faculty_name,
          actorUser: actor,
        });
      } catch (err) {
        console.error(`[faculty-link] offering sync for ${row.course_code} failed:`, err.message);
      }
    }

    await db.CourseAssignmentHistory.create({
      academic_period_id: row.academic_period_id,
      program_id: row.program_id || 0,
      course_code: row.course_code || '',
      course_name: row.course_name || null,
      action: 'linked',
      lead_before: { faculty_id: before.faculty_id, faculty_name: before.faculty_name },
      lead_after: { faculty_id: row.faculty_id, faculty_name: row.faculty_name, stakeholder_id: row.stakeholder_id },
      contributors_before: before.contributors,
      contributors_after: row.contributors || [],
      source: 'system',
      changed_by_account_id: actor?.user_id || null,
      note: 'Linked to the Faculty list',
    });
    changed.push({
      co_assign_id: row.co_assign_id,
      course_code: row.course_code,
      before,
      after: { faculty_id: row.faculty_id, faculty_name: row.faculty_name, status: row.status, contributors: row.contributors || [] },
    });
  }

  // A Lead linked to someone who is no longer Active: unassigned as usual
  // ("Previously: …"), only in the active term (that is what the service changes).
  if (inactiveLeads.size) {
    for (const f of inactiveLeads.values()) await unassignLeadInCurrentTerm(f, { actor });
  }
  return changed;
}

/** linkAssignments() that never fails the request it runs in (a Faculty save, a list read). */
async function linkAssignmentsSafely(opts) {
  try {
    return await linkAssignments(opts);
  } catch (err) {
    console.error('[faculty-link] linking course assignments failed:', err.message);
    return [];
  }
}

module.exports = { linkAssignments, linkAssignmentsSafely };
