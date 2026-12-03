'use strict';

/**
 * Course details are fixed after a Program of Study upload; only the description is
 * editable, per term, with who/when (utils/courseFixedFields.js, courseController,
 * the learning plan's course details). DB part: unc_lpms_fixedfields_test, LPMS_DB_TESTS=1.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_fixedfields_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';

const { fixedFieldChanges } = require('../../utils/courseFixedFields');

test('a fixed field sent unchanged is fine; a change is not', () => {
  const course = { credit: '2 LEC, 1 LAB', course_title: 'OOP' };
  const names = { credit: 'credit', course_title: 'course_title' };
  assert.deepEqual(fixedFieldChanges(course, { credit: '2 LEC, 1 LAB ' }, names), []);
  assert.deepEqual(fixedFieldChanges(course, { credit: '3 LEC, 0 LAB', course_title: 'OOP' }, names), ['credit']);
  assert.deepEqual(fixedFieldChanges(course, {}, names), []);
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

test('only the description can be edited, per term, with who and when', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const { updateCourse } = require('../../controllers/courseAssignment/courseController');
  const { updateCourseDetailsByPcOffering } = require('../../controllers/composition/courseDetailsController');
  t.after(() => db.sequelize.close());
  const [[{ name }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(name, TEST_DB);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['ProgramCourseOfferings', 'Courses', 'Programs', 'Departments', 'academic_periods']) await db.sequelize.query(`DELETE FROM \`${table}\``);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  const term = await db.AcademicPeriod.create({ label: 'T1', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1 });
  const dept = await db.Department.create({ name: 'SCIS', code: 'SCIS' });
  const program = await db.Program.create({ code: 'BSIT', name: 'BSIT', dept_id: dept.dept_id });
  const course = await db.Course.create({ course_no: 'BIT213L', course_title: 'Object-Oriented Programming', credit: '2 LEC, 2 LAB', contact_hrs: '2 Hrs Lec, 6 Hrs Lab', cmo: 'CMO No. 25 s. 2015' });
  const offering = await db.ProgramCourseOffering.create({ course_id: course.course_id, program_id: program.program_id, dept_id: dept.dept_id, academic_period_id: term.academic_period_id, revision_number: 1 });
  const head = { user_id: 7, id: 7, name: 'Kristine San Lorenzo', activeRole: 'Program Head', role: 'program-head' };

  // Course Offerings: units can't change; the description can, for this term.
  let r = await call(updateCourse, { user: head, params: { id: course.course_id }, query: {}, body: { credit: '3 LEC, 0 LAB', period_id: term.academic_period_id, program_id: program.program_id } });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'FIXED_COURSE_FIELDS');
  r = await call(updateCourse, { user: head, params: { id: course.course_id }, query: {}, body: { course_description: 'Updated within context.', period_id: term.academic_period_id, program_id: program.program_id } });
  assert.equal(r.status, 200);
  await offering.reload();
  assert.equal(offering.course_description, 'Updated within context.');
  assert.equal(offering.description_edited_by_name, 'Kristine San Lorenzo');
  assert.ok(offering.description_edited_at);
  await course.reload();
  assert.equal(course.credit, '2 LEC, 2 LAB');

  // The learning plan's Course Details: same rule.
  r = await call(updateCourseDetailsByPcOffering, { user: head, params: { pcId: offering.pc_offering_id, revNum: 1 }, body: { credits: '9 LEC' } });
  assert.equal(r.status, 403);
  r = await call(updateCourseDetailsByPcOffering, { user: head, params: { pcId: offering.pc_offering_id, revNum: 1 }, body: { description: 'From the plan.', code: 'BIT213L' } });
  assert.equal(r.status, 200);
  await offering.reload();
  assert.equal(offering.course_description, 'From the plan.');
});
