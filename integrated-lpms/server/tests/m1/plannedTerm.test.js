'use strict';

/**
 * A Program Head prepares the next term before the OVPAA creates it (status 'Planned',
 * migration 028): uploads go there, nobody is notified, and when the VPAA creates the same
 * term the placeholder becomes it (same row, no duplicates). Throwaway database
 * unc_lpms_planned_test, LPMS_DB_TESTS=1.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_planned_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';
process.env.CURRICULUM_STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lpms-curriculum-'));
const SERVER = path.resolve(__dirname, '..', '..');
const WORKBOOK = path.join(SERVER, 'seeders', 'data', 'program-of-study', 'Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx');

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
const upload = () => {
  const tmp = path.join(os.tmpdir(), `planned-${Date.now()}-${Math.random().toString(36).slice(2)}.xlsx`);
  fs.copyFileSync(WORKBOOK, tmp);
  return [{ path: tmp, originalname: 'Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx', size: fs.statSync(tmp).size }];
};

test('the Program Head prepares the next term; the VPAA creating it keeps everything', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const periods = require('../../controllers/courseAssignment/academicPeriodController');
  const { uploadCourses } = require('../../controllers/courseAssignment/uploads/courseUpload');
  const { listTermCourses } = require('../../services/courseTermService');
  const { ensureAssignmentInitialLogAndNotify } = require('../../services/offeringSyncService');
  const { pastTermProblem } = require('../../services/termGuard');
  t.after(() => db.sequelize.close());
  const [[{ name }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(name, TEST_DB);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['Notifications', 'AssignmentWorkflowLogs', 'CourseOfferingAssignments', 'term_carryovers', 'import_batches', 'course_pending_terms', 'course_catalog_info', 'curriculum_year_levels', 'curriculum_courses', 'program_curricula', 'ProgramCourseOfferings', 'Prerequisites', 'Courses', 'faculty', 'Programs', 'Departments', 'academic_periods', 'Users']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``).catch(() => {});
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  const head = await db.User.create({ name: 'Test Head', email: 'head.planned@unc.edu.ph', password_hash: 'x', roles: ['Program Head', 'Instructor'] });
  const vpaa = await db.User.create({ name: 'Test VPAA', email: 'vpaa.planned@unc.edu.ph', password_hash: 'x', roles: ['VPAA'] });
  const dept = await db.Department.create({ name: 'SCIS', code: 'SCIS' });
  const program = await db.Program.create({ code: 'BSIT', name: 'BS Information Technology', dept_id: dept.dept_id, stakeholder_id: head.user_id });
  const current = await db.AcademicPeriod.create({
    label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1,
    start_date: '2026-06-01', end_date: '2099-10-30', final_exam: '2099-10-20',
  });
  const asHead = { user_id: head.user_id, name: head.name, roles: ['Program Head'], activeRole: 'Program Head' };
  const asVpaa = { user_id: vpaa.user_id, name: vpaa.name, roles: ['VPAA'], activeRole: 'VPAA' };

  // 1. Locked until the current term's final exam has passed (DevByte-chanchan, a9e4cf8).
  const locked = await call(periods.openNextPeriod, { user: asHead, body: {} });
  assert.equal(locked.status, 403);
  assert.equal(locked.body.code, 'NEXT_TERM_LOCKED');
  await current.update({ final_exam: '2026-10-20' });

  // Then the Program Head opens it (no OVPAA term yet): the one early-opened period (Planned).
  const opened = await call(periods.openNextPeriod, { user: asHead, body: {} });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  assert.deepEqual([opened.body.status, opened.body.is_active, opened.body.semester, opened.body.school_year], ['Planned', false, '2nd Semester', '2026-2027']);
  const plannedId = opened.body.academic_period_id;
  assert.equal(await pastTermProblem(plannedId), null, 'the placeholder can be written');
  const again = await call(periods.openNextPeriod, { user: asHead, body: {} });
  assert.equal(again.body.academic_period_id, plannedId, 'only one placeholder');

  // Program Heads (who prepare it) and the VPAA (who completes it) see it; nobody else.
  const headList = await call(periods.listPeriods, { user: asHead });
  const vpaaList = await call(periods.listPeriods, { user: asVpaa });
  const deanList = await call(periods.listPeriods, { user: { ...asVpaa, roles: ['Dean'], activeRole: 'Dean' } });
  assert.ok(headList.body.some((p) => p.academic_period_id === plannedId));
  assert.ok(vpaaList.body.some((p) => p.academic_period_id === plannedId));
  assert.ok(!deanList.body.some((p) => p.academic_period_id === plannedId));

  // 2. Course Offerings uploaded into the placeholder: its 2nd-semester courses, not the current term's.
  const up = await call(uploadCourses, { user: asHead, files: upload(), body: { period_id: plannedId }, query: {} });
  assert.equal(up.status, 201, JSON.stringify(up.body).slice(0, 300));
  const plannedCourses = await listTermCourses({ periodId: plannedId, programId: program.program_id });
  assert.ok(plannedCourses.length >= 10, 'the 2nd-semester courses are in the placeholder');
  const currentBefore = (await listTermCourses({ periodId: current.academic_period_id, programId: program.program_id })).length;

  // 3. An assignment there tells nobody yet.
  const offering = await db.ProgramCourseOffering.findOne({ where: { academic_period_id: plannedId } });
  const assignment = await db.CourseOfferingAssignment.create({
    pc_offering_id: offering.pc_offering_id, course_id: offering.course_id, program_id: program.program_id,
    academic_period_id: plannedId, course_code: 'X', stakeholder_id: head.user_id, faculty_name: head.name, status: 'Active',
  });
  await ensureAssignmentInitialLogAndNotify(assignment, offering, null, asHead);
  assert.equal(await db.Notification.count({ where: { academic_period_id: plannedId } }), 0, 'no notice before the OVPAA sets the term');

  // 4. The VPAA creates the same term: the placeholder becomes it.
  const termsBefore = await db.AcademicPeriod.count();
  const offeringsBefore = await db.ProgramCourseOffering.count({ where: { academic_period_id: plannedId } });
  const made = await call(periods.createPeriod, {
    user: asVpaa,
    body: { school_year: '2026-2027', semester: '2nd Semester', start_date: '2026-11-09', end_date: '2027-03-27', classes_start: '2026-11-16' },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.academic_period_id, plannedId, 'the same row');
  assert.equal(made.body.promoted_from_early_open, true);
  assert.equal(made.body.status, 'Upcoming', 'the current term has not ended: it opens as Upcoming');
  assert.equal(String(made.body.classes_start).slice(0, 10), '2026-11-16', "the VPAA's calendar fills in");
  assert.equal(await db.AcademicPeriod.count(), termsBefore, 'no new term row');
  assert.equal(await db.ProgramCourseOffering.count({ where: { academic_period_id: plannedId } }), offeringsBefore, 'offerings kept, none duplicated');
  assert.ok(await db.CourseOfferingAssignment.findByPk(assignment.co_assign_id), 'assignment kept');

  // 5. The current term is untouched.
  const cur = await db.AcademicPeriod.findByPk(current.academic_period_id);
  assert.deepEqual([cur.is_active, cur.status], [true, 'Active']);
  assert.equal((await listTermCourses({ periodId: current.academic_period_id, programId: program.program_id })).length, currentBefore);
});
