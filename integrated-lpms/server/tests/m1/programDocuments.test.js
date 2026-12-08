'use strict';

/**
 * Program Documents are final once uploaded (services/programDocumentPolicy.js):
 * a new version is allowed only until a learning plan of the course is submitted in
 * the current term; every version is kept; instructors may still edit the learning
 * plan's CO–PO alignment even when the Program Head's CO–PO document is uploaded.
 * Throwaway database unc_lpms_programdocs_test, LPMS_DB_TESTS=1.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_programdocs_test';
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

test('final after upload; new versions until a plan is submitted; instructor may still edit CO–PO alignment', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const policy = require('../../services/programDocumentPolicy');
  const { updateCourseProgramOutcomeAlignment } = require('../../controllers/composition/courseOutcomeAlignmentController');
  t.after(() => db.sequelize.close());
  const [[{ name }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(name, TEST_DB);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['program_document_versions', 'CourseDocuments', 'AssignmentWorkflowLogs', 'CourseOfferingAssignments', 'ProgramCourseOfferings', 'Courses', 'Programs', 'Departments', 'academic_periods']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``);
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  const term = await db.AcademicPeriod.create({ label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1 });
  const dept = await db.Department.create({ name: 'SCIS', code: 'SCIS' });
  const program = await db.Program.create({ code: 'BSIT', name: 'BSIT', dept_id: dept.dept_id });
  const course = await db.Course.create({ course_no: 'BIT213L', course_title: 'OOP' });
  const offering = await db.ProgramCourseOffering.create({ course_id: course.course_id, program_id: program.program_id, dept_id: dept.dept_id, academic_period_id: term.academic_period_id, revision_number: 1 });
  const assignment = await db.CourseOfferingAssignment.create({ pc_offering_id: offering.pc_offering_id, program_id: program.program_id, academic_period_id: term.academic_period_id, faculty_name: 'Juan Dela Cruz', faculty_id: 1, status: 'Active' });
  const head = { user_id: 5, name: 'Kristine San Lorenzo' };

  // Assigned but not submitted: a new version may still be uploaded.
  assert.equal(await policy.courseDocumentLock(offering.pc_offering_id), null);
  assert.equal(await policy.programDocumentLock(program.program_id), null);
  await policy.recordVersion({ kind: 'co-po', pcOfferingId: offering.pc_offering_id, fileName: 'copo-v1.xlsx', data: Buffer.from('v1'), actor: head });
  await policy.recordVersion({ kind: 'co-po', pcOfferingId: offering.pc_offering_id, fileName: 'copo-v2.xlsx', data: Buffer.from('v2'), actor: head });
  const v = await policy.versions({ kind: 'co-po', pcOfferingId: offering.pc_offering_id });
  assert.deepEqual(v.map((x) => [x.version, x.file_name, x.uploaded_by_name, x.program_id]), [[2, 'copo-v2.xlsx', 'Kristine San Lorenzo', program.program_id], [1, 'copo-v1.xlsx', 'Kristine San Lorenzo', program.program_id]]);

  // Submitted: locked, and the reason says so.
  await db.AssignmentWorkflowLog.create({ co_assign_id: assignment.co_assign_id, actor_role: 'INSTRUCTOR', action_type: 'SUBMITTED', actor_name: 'Juan Dela Cruz' });
  assert.match(await policy.courseDocumentLock(offering.pc_offering_id), /BIT213L .* was submitted on .*final/);
  assert.match(await policy.programDocumentLock(program.program_id), /was submitted/);

  // The learning plan's CO–PO remains editable by the instructor even after a CO–PO document is uploaded/locked.
  const req = { params: { pcId: offering.pc_offering_id, revNum: 1 }, body: { courseOutcomes: [], programOutcomes: [] }, user: { id: 9, role: 'instructor' } };
  let r = await call(updateCourseProgramOutcomeAlignment, req);
  assert.equal(r.status, 200);
  await db.CourseDocument.create({ pc_offering_id: offering.pc_offering_id, kind: 'co-po', file_name: 'copo.xlsx', content_type: 'application/octet-stream', data: Buffer.from('x'), uploaded_by: 5 });
  assert.equal(await policy.coPoEditProblem(offering.pc_offering_id), null);
  r = await call(updateCourseProgramOutcomeAlignment, req);
  assert.equal(r.status, 200);
  assert.equal(r.body.message, 'Successfully updated');
});
