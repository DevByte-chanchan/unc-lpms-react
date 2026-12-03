'use strict';

/**
 * One Program Head per program (services/programHeadService.js), against a
 * throwaway database (unc_lpms_programhead_test, built by migrate.js). Skipped
 * unless LPMS_DB_TESTS=1 and MySQL is reachable. No email is sent (MAIL_MODE=off).
 *
 *   - assigning a second Program Head asks first (409), then replaces the first;
 *     the old one keeps Instructor and loses Program Head (unless they head
 *     another program); both changes are in the audit log;
 *   - the Programs and Faculty uploads never make a Program Head;
 *   - a role edit can't add or remove Program Head behind a program's back;
 *   - the access check (headPrograms) follows the current Program Head.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_programhead_test';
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

/** A sheet as an upload file (the upload deletes it afterwards). */
function sheetFile(rows, name) {
  const XLSX = require('xlsx');
  const tmp = path.join(os.tmpdir(), `ph-${Date.now()}-${Math.random().toString(36).slice(2)}.xlsx`);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Sheet1');
  XLSX.writeFile(wb, tmp);
  return { path: tmp, originalname: name, size: fs.statSync(tmp).size };
}

test('one Program Head per program', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const { updateProgram } = require('../../controllers/courseAssignment/programController');
  const { uploadPrograms } = require('../../controllers/courseAssignment/uploads/programUpload');
  const { uploadFaculty } = require('../../controllers/courseAssignment/uploads/facultyUpload');
  const { updateAccount } = require('../../controllers/auth/userAccountController');
  const { headPrograms } = require('../../utils/m1/uploadScope');
  const { programHeadConflicts } = require('../../services/programHeadService');
  t.after(() => db.sequelize.close());

  const [[{ name: connected }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(connected, TEST_DB, `connected to ${connected}, not the test database: stopping before anything is deleted`);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['import_batches', 'AuditLogs', 'AccountNotices', 'program_registrar_codes', 'Programs', 'faculty', 'Departments', 'academic_periods', 'Users']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``).catch(() => {});
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  await db.AcademicPeriod.create({ label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1 });
  const dept = await db.Department.create({ name: 'School of Computer and Information Sciences', code: 'SCIS' });
  const dean = await db.User.create({ name: 'Test Dean', email: 'dean.test@unc.edu.ph', password_hash: 'x', roles: ['Dean'] });
  const deanReq = (extra) => ({ user: { user_id: dean.user_id, name: dean.name, roles: ['Dean'], activeRole: 'Dean', departmentId: dept.dept_id }, query: {}, ...extra });
  const facA = await db.Faculty.create({ faculty_no: 'T-001', name: 'Kristine San Lorenzo', email: 'kristine.test@unc.edu.ph', department_id: dept.dept_id, status: 'Active' });
  const facB = await db.Faculty.create({ faculty_no: 'T-002', name: 'Juan Dela Cruz', email: 'juan.test@unc.edu.ph', department_id: dept.dept_id, status: 'Active' });
  const userA = await db.User.create({ name: facA.name, email: facA.email, password_hash: 'x', roles: ['Instructor'], faculty_id: facA.faculty_id });
  const bsit = await db.Program.create({ code: 'BSIT', name: 'Bachelor of Science in Information Technology', dept_id: dept.dept_id });
  const bscs = await db.Program.create({ code: 'BSCS', name: 'Bachelor of Science in Computer Science', dept_id: dept.dept_id });

  const edit = (program, body) => call(updateProgram, deanReq({ params: { id: program.program_id }, body }));
  const rolesOf = async (email) => (await db.User.findOne({ where: { email } })).roles;
  const headReq = async (email) => {
    const u = await db.User.findOne({ where: { email } });
    return { user: { user_id: u.user_id, facultyId: u.faculty_id, roles: u.roles, activeRole: 'Program Head' } };
  };

  // Kristine heads BSIT.
  let r = await edit(bsit, { program_head_id: facA.faculty_id });
  assert.equal(r.status, 200);
  assert.ok((await rolesOf(facA.email)).includes('Program Head'));
  assert.deepEqual((await headPrograms(await headReq(facA.email))).map((p) => p.code), ['BSIT']);

  // Juan for BSIT: asked first, nothing changes.
  r = await edit(bsit, { program_head_id: facB.faculty_id });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'REPLACE_PROGRAM_HEAD');
  assert.equal(r.body.error, 'Replace Kristine San Lorenzo with Juan Dela Cruz as BSIT Program Head?');
  await bsit.reload();
  assert.equal(bsit.program_head_id, facA.faculty_id);

  // Confirmed: Juan replaces Kristine, who keeps Instructor only.
  r = await edit(bsit, { program_head_id: facB.faculty_id, confirm_replace: true });
  assert.equal(r.status, 200);
  await bsit.reload();
  assert.equal(bsit.program_head_id, facB.faculty_id);
  assert.equal(bsit.program_head, 'Juan Dela Cruz');
  assert.deepEqual(await rolesOf(facA.email), ['Instructor']);
  assert.ok((await rolesOf(facB.email)).includes('Program Head'));
  const logs = await db.AuditLog.findAll({ where: { entity_type: 'program', entity_id: String(bsit.program_id) }, order: [['audit_id', 'ASC']] });
  assert.deepEqual(logs.map((l) => l.action), ['program_head_assigned', 'program_head_replaced', 'program_head_role_removed']);
  // The access check follows the current Program Head.
  assert.deepEqual((await headPrograms(await headReq(facA.email))).map((p) => p.code), []);
  assert.deepEqual((await headPrograms(await headReq(facB.email))).map((p) => p.code), ['BSIT']);

  // Someone who heads two programs keeps the role when replaced on one.
  r = await edit(bscs, { program_head_id: facB.faculty_id });
  assert.equal(r.status, 200);
  r = await edit(bsit, { program_head_id: facA.faculty_id, confirm_replace: true });
  assert.equal(r.status, 200);
  assert.ok((await rolesOf(facB.email)).includes('Program Head'));
  assert.deepEqual((await headPrograms(await headReq(facB.email))).map((p) => p.code), ['BSCS']);

  // Uploads never make a Program Head (several people "Program Head" for one program).
  const programs = sheetFile([['Code', 'Name', 'Program Head'], ['BSIT', 'Bachelor of Science in Information Technology', 'Juan Dela Cruz'], ['BSIS', 'Bachelor of Science in Information Systems', 'Kristine San Lorenzo']], 'programs.xlsx');
  r = await call(uploadPrograms, deanReq({ file: programs, body: {}, query: { preview: '1' } }));
  assert.equal(r.status, 200);
  assert.ok(r.body.rows.every((row) => row.errors.some((e) => /not assigned by an upload/.test(e.message))));
  r = await call(uploadPrograms, deanReq({ file: sheetFile([['Code', 'Name', 'Program Head'], ['BSIT', 'Bachelor of Science in Information Technology', 'Juan Dela Cruz'], ['BSIS', 'Bachelor of Science in Information Systems', 'Kristine San Lorenzo']], 'programs.xlsx'), body: {} }));
  assert.equal(r.status, 201);
  await bsit.reload();
  assert.equal(bsit.program_head_id, facA.faculty_id, 'the upload changed the Program Head');
  const bsis = await db.Program.findOne({ where: { code: 'BSIS' } });
  assert.equal(bsis.program_head_id, null);

  const faculty = sheetFile([['Faculty ID', 'Faculty Name', 'Role'], ['T-003', 'REYES, MARK A.', 'Program Head'], ['T-004', 'Ana Santos', 'Program Head']], 'faculty.xlsx');
  r = await call(uploadFaculty, deanReq({ file: faculty, body: {} }));
  assert.equal(r.status, 201);
  assert.deepEqual(await rolesOf('mark.reyes@unc.edu.ph'), ['Instructor']);
  assert.equal((await db.Faculty.findOne({ where: { faculty_no: 'T-003' } })).role, 'Instructor');

  // A role edit can't make or unmake a Program Head.
  const mark = await db.User.findOne({ where: { email: 'mark.reyes@unc.edu.ph' } });
  const su = { user: { user_id: dean.user_id, roles: ['Superuser'], activeRole: 'Superuser' } };
  r = await call(updateAccount, { ...su, params: { id: mark.user_id }, body: { roles: ['Instructor', 'Program Head'] } });
  assert.equal(r.status, 400);
  r = await call(updateAccount, { ...su, params: { id: userA.user_id }, body: { roles: ['Instructor'] } });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Program Head of BSIT/);

  assert.deepEqual((await programHeadConflicts()).conflicts, []);
});
