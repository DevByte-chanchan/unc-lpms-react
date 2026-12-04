'use strict';

// What a learning plan needs before it goes to the reviewers, checked on the server for every submit path
// (POST /submit-learning-plan and the SUBMITTED workflow action), so no path skips them. Ported from the
// Submissions module (composition branch v2: iedRule, assessmentWeights, lateSubmission).
//   - at least one course outcome, and grading weights that total 100% in each term (the composition module's rule;
//     v2's I/E/D-per-CO and 20/30/50 rules were dropped for the integrated system, Nov 2026)
//   (no industry consultant is needed: one is assigned only after the Dean approves the plan; team decision, Dec 2026)
//   - a first submission after the program's due date for the term needs the instructor's reason (panel feedback)

const db = require('../models');
const { deriveLearningPlanDeadline } = require('./deadlineHelper');

// The grading weights the composition module keeps on each ILO (prelim/midterm/semi/final_weight); like its own plan
// checks (assignmentWorkflowController.getPlanChecks), every term must total 100%.
const TERM_PERIODS = [
  { column: 'prelim_weight', label: 'Prelim' },
  { column: 'midterm_weight', label: 'Midterm' },
  { column: 'semi_weight', label: 'Semi-final' },
  { column: 'final_weight', label: 'Final' },
];
const WEIGHT_TOLERANCE = 0.05;
const MIN_REASON = 5;
const MAX_REASON = 1000;
const NO_CONSULTANT = 'This course has no industry consultant yet. Ask your Program Head to assign one.';

const select = (sql, replacements) => db.sequelize.query(sql, { replacements, type: db.Sequelize.QueryTypes.SELECT });

const findWeightProblems = (ilos = []) => {
  const show = (n) => String(Math.round(n * 100) / 100);
  return TERM_PERIODS.flatMap(({ column, label }) => {
    const total = ilos.reduce((sum, ilo) => sum + (Number(ilo[column]) || 0), 0);
    return Math.abs(total - 100) > WEIGHT_TOLERANCE ? [`${label}: the grading weights total ${show(total)}%, but must total 100%.`] : [];
  });
};

const consultantMissing = async (offeringId) => {
  const [row] = await select(
    `SELECT EXISTS (SELECT 1 FROM CourseConsultants cc WHERE cc.course_id = pco.course_id AND cc.is_active = 1) AS has
       FROM ProgramCourseOfferings pco WHERE pco.pc_offering_id = ?`, [offeringId]);
  return !row || !Number(row.has);
};

// The reasons a plan cannot be submitted yet; empty = it may be submitted.
const planSubmissionBlockers = async (offeringId) => {
  const cos = await select('SELECT co_id FROM CourseOutcomes WHERE pc_offering_id = ? ORDER BY co_id', [offeringId]);
  const coIds = cos.map((co) => co.co_id);
  const ilos = coIds.length
    ? await select(`SELECT ${TERM_PERIODS.map((p) => p.column).join(', ')} FROM IntendedLearningOutcomes WHERE co_id IN (?)`, [coIds])
    : [];
  return [
    ...(coIds.length ? [] : ['This learning plan has no course outcomes yet.']),
    ...(coIds.length ? findWeightProblems(ilos) : []),
  ];
};

// Today in the school's time zone, as YYYY-MM-DD.
const schoolDay = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: process.env.LPMS_TIMEZONE || 'Asia/Manila' }).format(now);
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

// Is submitting now late? Late = the plan's first submission, after the submission due date
// (1 week ahead of the term's classes_start, or the program's explicit TermDeadlines.syllabus_due).
// A resubmission after a return, and a revision or carry-over of an approved plan, are not late.
const lateSubmission = async (offeringId, now = new Date()) => {
  const [plan] = await select(
    `SELECT pco.base_pc_offering_id AS baseId, pco.carried_from_offering_id AS carriedFrom,
            td.syllabus_due AS due, ap.classes_start AS classesStart
       FROM ProgramCourseOfferings pco
       LEFT JOIN TermDeadlines td ON td.program_id = pco.program_id AND td.school_year = pco.school_year AND td.semester = pco.semester
       LEFT JOIN academic_periods ap ON ap.academic_period_id = pco.academic_period_id
         OR (pco.academic_period_id IS NULL AND ap.school_year = pco.school_year AND ap.semester = pco.semester)
      WHERE pco.pc_offering_id = ?
      LIMIT 1`, [offeringId]);
  const derivedDue = plan?.classesStart ? deriveLearningPlanDeadline({ classes_start: plan.classesStart }).deadlineDate : null;
  const due = derivedDue || (plan?.due ? (plan.due instanceof Date ? plan.due.toISOString() : String(plan.due)).slice(0, 10) : null);
  if (!due || plan.baseId != null || plan.carriedFrom != null) return { late: false, dueDate: due };
  const [before] = await select(
    `SELECT 1 AS yes FROM AssignmentWorkflowLogs l INNER JOIN CourseOfferingAssignments a ON a.co_assign_id = l.co_assign_id
      WHERE a.pc_offering_id = ? AND l.action_type = 'SUBMITTED' LIMIT 1`, [offeringId]);
  if (before) return { late: false, dueDate: due };
  const daysLate = daysBetween(due, schoolDay(now));
  return daysLate > 0 ? { late: true, daysLate, dueDate: due } : { late: false, dueDate: due };
};

const cleanReason = (reason) => String(reason ?? '').replace(/\s+/g, ' ').trim();

// The refusal for a late submission without a usable reason, or null.
const lateReasonProblem = (late, reason) => {
  if (!late.late) return null;
  const text = cleanReason(reason);
  if (text.length < MIN_REASON) {
    return {
      code: 'LATE_REASON_REQUIRED', daysLate: late.daysLate, dueDate: late.dueDate,
      error: `This learning plan is ${late.daysLate} day${late.daysLate === 1 ? '' : 's'} late (due ${late.dueDate}). Say why it is late; the Program Head and the Dean will read it.`,
    };
  }
  if (text.length > MAX_REASON) return { code: 'LATE_REASON_TOO_LONG', error: `The reason is longer than ${MAX_REASON} characters.` };
  return null;
};

// Everything a submit route checks, in one call: { blockers } or { lateProblem } refusal bodies, or { late } to proceed.
const checkSubmission = async (offeringId, reason, now = new Date()) => {
  const blockers = await planSubmissionBlockers(offeringId);
  if (blockers.length) return { refusal: { error: blockers.join(' '), message: blockers.join(' '), blockers } };
  // A late plan is still submitted, with no explanation asked here: it is marked late, and the Program Head may issue
  // a Notice to Explain (Faculty Compliance page, services/complianceService.js issueNte; team decision, Dec 2026).
  const late = await lateSubmission(offeringId, now);
  return { late, note: null };
};

module.exports = {
  findWeightProblems, consultantMissing, planSubmissionBlockers,
  lateSubmission, lateReasonProblem, cleanReason, checkSubmission, schoolDay, NO_CONSULTANT,
};
