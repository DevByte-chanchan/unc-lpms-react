'use strict';

/**
 * VPAA Approved TOS → Export (POST /api/tos/courses/:pcOfferingId/:period/export-pdf, tosExportController.js):
 *   - the file name is TOS_<CourseCode>_<Period>_<Term>.pdf;
 *   - VPAA only (401 signed out, 403 Dean / Instructor);
 *   - APPROVED only (404 for a pending TOS, a period without a TOS, an unknown period);
 *   - 200 application/pdf starting with %PDF for the approved one.
 * The route tests use the throwaway database unc_lpms_tosexport_test (LPMS_DB_TESTS=1); the PDF itself needs a
 * browser for PDF export (utils/pdfRenderer.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_tosexport_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-secret-for-tos-export';
const { tosFileName, termPart } = require('../../controllers/tos/tosExportController');

test('the file name: TOS_<CourseCode>_<Period>_<Term>.pdf', () => {
  assert.equal(termPart({ semester: '2nd Semester', school_year: '2026-2027' }), '2nd-Sem-2026-2027');
  assert.equal(termPart({ semester: '1st Semester', school_year: 'SY 2025 - 2026' }), '1st-Sem-2025-2026');
  assert.equal(termPart({ semester: 'Summer', school_year: '2026-2027' }), 'Summer-2026-2027');
  assert.equal(tosFileName({ courseCode: 'BIT322L', period: 'Finals', term: '2nd-Sem-2026-2027' }), 'TOS_BIT322L_Finals_2nd-Sem-2026-2027.pdf');
  assert.equal(tosFileName({ courseCode: 'BIT 322/L', period: 'Midterm', term: '' }), 'TOS_BIT322L_Midterm.pdf');
});

const SERVER = path.resolve(__dirname, '..', '..');
function prepareDatabase() {
  if (process.env.LPMS_DB_TESTS !== '1') return 'database tests are off (set LPMS_DB_TESTS=1 to run them)';
  try {
    execFileSync(process.execPath, ['migrate.js'], { cwd: SERVER, env: { ...process.env, DB_NAME: TEST_DB }, stdio: 'pipe', timeout: 300000 });
    return null;
  } catch (err) {
    return `no test database (${String(err.stderr || err.message).split('\n').find((l) => l.trim()) || 'MySQL not reachable'})`;
  }
}

test('Export the approved TOS: VPAA only, approved only, a real PDF', { skip: prepareDatabase() || false }, async (t) => {
  const express = require('express');
  const db = require('../../models');
  const { signSessionToken } = require('../../utils/session');
  const { pdfStatus, closeBrowser } = require('../../utils/pdfRenderer');
  const routes = require('../../routes');
  t.after(async () => { await closeBrowser(); await db.sequelize.close(); });

  const [[{ name: connected }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(connected, TEST_DB, `connected to ${connected}, not the test database: stopping before anything is deleted`);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['TosStatuses', 'ProgramCourseOfferings', 'Courses', 'Programs', 'Departments', 'academic_periods', 'Users']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``).catch(() => {});
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  const term = await db.AcademicPeriod.create({ label: '2nd Semester SY 2026-2027', school_year: '2026-2027', semester: '2nd Semester', is_active: true, status: 'Active', sort_order: 1 });
  const dept = await db.Department.create({ name: 'School of Computer and Information Sciences', code: 'SCIS', academic_period_id: term.academic_period_id });
  const program = await db.Program.create({ code: 'BSIT', name: 'BSIT', dept_id: dept.dept_id });
  const course = await db.Course.create({ course_no: 'BIT322L', course_title: 'Systems Integration' });
  const offering = await db.ProgramCourseOffering.create({ course_id: course.course_id, program_id: program.program_id, dept_id: dept.dept_id, academic_period_id: term.academic_period_id, revision_number: 1 });
  await db.TosStatus.create({ pc_offering_id: offering.pc_offering_id, exam_period: 'Finals', status: 'approved', approved_at: new Date() });
  await db.TosStatus.create({ pc_offering_id: offering.pc_offering_id, exam_period: 'Midterm', status: 'pending' });
  const user = (name, email, roles) => db.User.create({ name, email, password_hash: 'x', roles, role: roles[0], active_role: roles[0], must_change_password: false });
  const vpaa = await user('Test VPAA', 'vpaa.tosexport@unc.edu.ph', ['VPAA']);
  const dean = await user('Test Dean', 'dean.tosexport@unc.edu.ph', ['Dean']);
  const instructor = await user('Test Instructor', 'inst.tosexport@unc.edu.ph', ['Instructor']);

  const app = express();
  app.use('/api', routes);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}/api/tos/courses`;
  const html = '<!doctype html><html><head><style>@page{size:330mm 216mm;margin:0}</style></head><body><div class="page"><h1>TABLE OF SPECIFICATIONS</h1><p>BIT322L Finals · Approved by Test Dean</p></div><script>document.body.setAttribute("data-paginated","1")</script></body></html>';
  const post = (id, period, token) => fetch(`${base}/${id}/${period}/export-pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/html', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: html,
  });
  const id = offering.pc_offering_id;
  const asVpaa = signSessionToken(vpaa, 'VPAA');

  assert.equal((await post(id, 'Finals', null)).status, 401);
  assert.equal((await post(id, 'Finals', signSessionToken(dean, 'Dean'))).status, 403);
  assert.equal((await post(id, 'Finals', signSessionToken(instructor, 'Instructor'))).status, 403);
  const pending = await post(id, 'Midterm', asVpaa);
  assert.equal(pending.status, 404, 'a pending TOS is not exported');
  assert.equal((await pending.json()).code, 'TOS_NOT_APPROVED');
  assert.equal((await post(id, 'Prelims', asVpaa)).status, 404);
  assert.equal((await post(999999, 'Finals', asVpaa)).status, 404);

  if (!pdfStatus().ready) { t.diagnostic('no browser for PDF export here: the PDF itself was not made'); return; }
  const ok = await post(id, 'Finals', asVpaa);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'application/pdf');
  assert.equal(ok.headers.get('content-disposition'), 'attachment; filename="TOS_BIT322L_Finals_2nd-Sem-2026-2027.pdf"');
  const pdf = Buffer.from(await ok.arrayBuffer());
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  // the lower-case period in the link works too
  assert.equal((await post(id, 'finals', asVpaa)).status, 200);
});
