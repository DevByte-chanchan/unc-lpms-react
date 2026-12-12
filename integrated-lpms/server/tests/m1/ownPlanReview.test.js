'use strict';

/**
 * One person can be Program Head and Instructor. Approving their own learning plan
 * as Program Head is not blocked; the history records it and the review data flags
 * it (own_plan). Throwaway database unc_lpms_ownplan_test, LPMS_DB_TESTS=1.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_ownplan_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';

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

function call(handler, req) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, body }); return this; },
    };
    Promise.resolve(handler(req, res, (err) => (err ? reject(err) : resolve({ status: res.statusCode, body: null })))).catch(reject);
  });
}

test('a Program Head approving their own plan: allowed, recorded, flagged', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const { performWorkflowAction, getOfferingWorkflow } = require('../../controllers/submissions/assignmentWorkflowController');
  t.after(() => db.sequelize.close());
  const [[{ name }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(name, TEST_DB);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['Notifications', 'AssignmentWorkflowLogs', 'CourseOfferingAssignments', 'ProgramCourseOfferings', 'Courses', 'Programs', 'Departments', 'faculty', 'Users', 'academic_periods']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``);
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  const term = await db.AcademicPeriod.create({ label: 'T1', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1 });
  const dept = await db.Department.create({ name: 'SCIS', code: 'SCIS' });
  const fac = await db.Faculty.create({ faculty_no: 'T-9', name: 'Kristine San Lorenzo', status: 'Active', department_id: dept.dept_id });
  const user = await db.User.create({ name: fac.name, email: 'kristine.own@unc.edu.ph', password_hash: 'x', roles: ['Program Head', 'Instructor'], faculty_id: fac.faculty_id });
  const program = await db.Program.create({ code: 'BSIT', name: 'BSIT', dept_id: dept.dept_id, program_head_id: fac.faculty_id, stakeholder_id: user.user_id, program_head: fac.name });
  const course = await db.Course.create({ course_no: 'BIT313L', course_title: 'HCI' });
  const offering = await db.ProgramCourseOffering.create({ course_id: course.course_id, program_id: program.program_id, dept_id: dept.dept_id, academic_period_id: term.academic_period_id, revision_number: 1 });
  const a = await db.CourseOfferingAssignment.create({ pc_offering_id: offering.pc_offering_id, program_id: program.program_id, academic_period_id: term.academic_period_id, faculty_id: fac.faculty_id, faculty_name: fac.name, stakeholder_id: user.user_id, status: 'Active' });
  await db.AssignmentWorkflowLog.create({ co_assign_id: a.co_assign_id, actor_role: 'INSTRUCTOR', action_type: 'SUBMITTED', actor_name: fac.name });

  const asHead = { user_id: user.user_id, id: user.user_id, name: fac.name, facultyId: fac.faculty_id, roles: ['Program Head', 'Instructor'], activeRole: 'Program Head', workflowRole: 'PROGRAM_HEAD' };
  const wf = await call(getOfferingWorkflow, { params: { pcId: offering.pc_offering_id }, user: asHead, query: {} });
  assert.equal(wf.body.own_plan, true);

  const r = await call(performWorkflowAction, { params: {}, body: { pc_offering_id: offering.pc_offering_id, action_type: 'ACCEPTED' }, user: asHead });
  assert.ok(r.status < 300, `blocked: ${r.status} ${JSON.stringify(r.body)}`);
  const log = await db.AssignmentWorkflowLog.findOne({ where: { co_assign_id: a.co_assign_id, action_type: 'ACCEPTED', actor_role: 'PROGRAM_HEAD' } });
  assert.ok(log, 'the approval is recorded');
  assert.match(log.note, /Reviewed their own plan/);
});
