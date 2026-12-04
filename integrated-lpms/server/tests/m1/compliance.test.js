'use strict';

/**
 * Faculty Compliance and NTEs (services/complianceService.js). The state rules are
 * pure; the tracker and "one NTE per item" run against a throwaway database
 * (unc_lpms_compliance_test) when LPMS_DB_TESTS=1, with the PDF renderer and the
 * mailer replaced by stubs.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_compliance_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';

const { learningPlanState, tosState, isOverdue } = require('../../services/complianceService');

test('learning plan and TOS states', () => {
  assert.equal(learningPlanState('draft', { has_modifications: false }), 'not_started');
  assert.equal(learningPlanState('draft', { has_modifications: true }), 'draft');
  assert.equal(learningPlanState('parallel_review', {}), 'submitted');
  assert.equal(learningPlanState('dean_review', {}), 'submitted');
  assert.equal(learningPlanState('returned', {}), 'returned');
  assert.equal(learningPlanState('draft', { approved_at: new Date() }), 'approved');
  assert.equal(tosState(null), 'not_started');
  assert.equal(tosState({ status: 'pending' }), 'submitted');
  assert.equal(tosState({ status: 'approved' }), 'approved');
});

test('overdue: on start of classes (LP) or exam day (TOS) when not yet approved', () => {
  // The one rule (utils/deadlineHelper.js): a learning plan not approved is Overdue from Start of
  // classes; a TOS not approved is Overdue from exam day (whether still on instructor or PH/Dean).
  assert.equal(isOverdue('learning_plan', 'submitted', '2026-08-10', '2026-08-10'), true, 'unapproved at Start of classes');
  assert.equal(isOverdue('learning_plan', 'draft', '2026-08-10', '2026-08-09'), false, 'not before Start of classes');
  assert.equal(isOverdue('learning_plan', 'approved', '2026-08-10', '2026-08-20'), false, 'approved is never overdue');
  assert.equal(isOverdue('tos_midterm', 'submitted', '2026-10-05', '2026-10-05'), true, 'unapproved on exam day');
  assert.equal(isOverdue('tos_midterm', 'draft', '2026-10-05', '2026-10-04'), false, 'not before exam day (approval window)');
  assert.equal(isOverdue('tos_midterm', 'approved', '2026-10-05', '2026-10-10'), false);
  assert.equal(isOverdue('tos_final', 'draft', null, '2026-10-10'), false, 'no exam date, never overdue');
});

const SERVER = path.resolve(__dirname, '..', '..');
function prepareDatabase() {
  if (process.env.LPMS_DB_TESTS !== '1') return 'database tests are off (set LPMS_DB_TESTS=1 to run them)';
  try {
    execFileSync(process.execPath, ['migrate.js'], { cwd: SERVER, env: { ...process.env, DB_NAME: TEST_DB }, stdio: 'pipe', timeout: 180000 });
    return null;
  } catch (err) {
    return `no test database (${String(err.stderr || err.message).split('\n').find((l) => l.trim()) || 'MySQL not reachable'})`;
  }
}
const skip = prepareDatabase();

test('the tracker shows an overdue plan; an NTE is issued once per item', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const { complianceFor, issueNte } = require('../../services/complianceService');
  t.after(() => db.sequelize.close());
  const [[{ name }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(name, TEST_DB);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['nte_records', 'Notifications', 'term_due_dates', 'AssignmentWorkflowLogs', 'CourseOfferingAssignments', 'ProgramCourseOfferings', 'Courses', 'Programs', 'Departments', 'faculty', 'Users', 'academic_periods']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``).catch(() => {});
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  const term = await db.AcademicPeriod.create({ label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1, classes_start: '2026-08-10' });
  const dept = await db.Department.create({ name: 'SCIS', code: 'SCIS' });
  const program = await db.Program.create({ code: 'BSIT', name: 'Bachelor of Science in Information Technology', dept_id: dept.dept_id });
  const fac = await db.Faculty.create({ faculty_no: 'T-1', name: 'Juan Dela Cruz', email: 'juan.test@unc.edu.ph', status: 'Active', department_id: dept.dept_id });
  const user = await db.User.create({ name: fac.name, email: fac.email, password_hash: 'x', roles: ['Instructor'], faculty_id: fac.faculty_id });
  const head = { user_id: 999, name: 'Kristine San Lorenzo', activeRole: 'Program Head' };
  const course = await db.Course.create({ course_no: 'BIT213L', course_title: 'Object-Oriented Programming' });
  const offering = await db.ProgramCourseOffering.create({ course_id: course.course_id, program_id: program.program_id, dept_id: dept.dept_id, academic_period_id: term.academic_period_id });
  await db.CourseOfferingAssignment.create({ pc_offering_id: offering.pc_offering_id, program_id: program.program_id, academic_period_id: term.academic_period_id, course_code: 'BIT213L', faculty_id: fac.faculty_id, faculty_name: fac.name, stakeholder_id: user.user_id, status: 'Active' });

  // Learning plan due Aug 3 (7 days before Aug 10); on Aug 10 it is overdue. No midterm date: no TOS due date.
  const data = await complianceFor({ periodId: term.academic_period_id, programIds: [program.program_id], today: '2026-08-10' });
  assert.equal(data.faculty.length, 1);
  const lp = data.faculty[0].courses[0].items.learning_plan;
  assert.deepEqual([lp.state, lp.due_date, lp.overdue], ['not_started', '2026-08-03', true]);
  assert.equal(data.faculty[0].courses[0].items.tos_midterm.overdue, false);

  const sent = [];
  const deps = { renderPdf: async () => Buffer.from('%PDF-1.4 stub'), send: async (m) => { sent.push(m); return { status: 'sent' }; }, today: '2026-08-10' };
  const first = await issueNte({ periodId: term.academic_period_id, pcOfferingId: offering.pc_offering_id, item: 'learning_plan', actor: head, ...deps });
  assert.equal(first.record.item, 'learning_plan');
  assert.equal(first.record.issued_by_name, 'Kristine San Lorenzo');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'juan.test@unc.edu.ph');
  assert.equal(sent[0].attachments[0].contentType, 'application/pdf');
  const note = await db.Notification.findOne({ where: { recipient_user_id: user.user_id, type: 'nte' } });
  assert.equal(note.recipient_role, 'Instructor');

  // Once per item; never for an item that isn't overdue.
  await assert.rejects(issueNte({ periodId: term.academic_period_id, pcOfferingId: offering.pc_offering_id, item: 'learning_plan', actor: head, ...deps }), /already issued/);
  await assert.rejects(issueNte({ periodId: term.academic_period_id, pcOfferingId: offering.pc_offering_id, item: 'tos_midterm', actor: head, ...deps }), /only be issued for an overdue/);
  assert.equal(sent.length, 1);
  assert.equal(await db.NteRecord.count(), 1);
  const after = await complianceFor({ periodId: term.academic_period_id, programIds: [program.program_id], today: '2026-08-10' });
  assert.ok(after.faculty[0].courses[0].items.learning_plan.nte);

  // A PDF that can't be made issues nothing.
  await db.sequelize.query('DELETE FROM nte_records');
  await assert.rejects(issueNte({ periodId: term.academic_period_id, pcOfferingId: offering.pc_offering_id, item: 'learning_plan', actor: head, ...deps, renderPdf: async () => { throw new Error('no browser'); } }), /could not be made/);
  assert.equal(await db.NteRecord.count(), 0);
});
