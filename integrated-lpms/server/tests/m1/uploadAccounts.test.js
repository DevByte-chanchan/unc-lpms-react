'use strict';

/**
 * Accounts from the Department, Faculty and Industry Consultant uploads (CA-REQ-19, 20, 21).
 *   - the preview flags a missing, invalid or repeated email, and one that is already another department's Dean,
 *     and says per row: New account / Existing account kept / Role/scope will change;
 *   - Confirm makes an account only for a new email, in the same transaction as the rows; a second upload of the
 *     same file makes no duplicate; a returning person keeps their account and password;
 *   - the emails are queued and sent after the commit; a failed one does not undo the import, shows in the
 *     summary and can be retried;
 *   - a changed email or role sends the account details again;
 *   - archiving takes the role away (the account is disabled when none is left), restoring gives it back;
 *   - only the VPAA uploads departments, the VPAA or a Dean faculty, a Program Head consultants.
 * No email leaves the machine: the mailer's test sink takes every message.
 * Throwaway database unc_lpms_uploadacct_test, LPMS_DB_TESTS=1 (MariaDB/MySQL or TiDB).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_uploadacct_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-secret-for-upload-accounts';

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
const skip = prepareDatabase();

test('Upload accounts: preview errors, one account per new email, queued emails, retry, resend, archive', { skip: skip || false }, async (t) => {
  const express = require('express');
  const XLSX = require('xlsx');
  const db = require('../../models');
  const mailer = require('../../services/mailer');
  const { sendDueAccountEmails } = require('../../services/accountEmailWorker');
  const { signSessionToken } = require('../../utils/session');
  const routes = require('../../routes');
  t.after(async () => { mailer.setTestSink(null); await db.sequelize.close(); });

  const [[{ name: connected }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(connected, TEST_DB, `connected to ${connected}, not the test database: stopping before anything is deleted`);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['AccountInvitations', 'import_batches', 'consultant_courses', 'CourseConsultants', 'industry_consultants', 'faculty', 'Programs', 'Departments', 'academic_periods', 'Users']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``).catch(() => {});
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');
  const auditStart = Number(await db.AuditLog.max('audit_id')) || 0;

  // ── fixtures ──
  const term = await db.AcademicPeriod.create({
    label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1,
    start_date: '2026-06-01', end_date: '2099-12-31',
  });
  const user = (name, email, roles, extra = {}) => db.User.create({ name, email, password_hash: 'kept-hash', roles, role: roles[0], active_role: roles[0], must_change_password: false, ...extra });
  const vpaa = await user('Test VPAA', 'vpaa.up@unc.edu.ph', ['VPAA']);
  const dean = await user('Some Dean', 'some.dean@unc.edu.ph', ['Dean']);
  const head = await user('Prog Head', 'prog.head@unc.edu.ph', ['Program Head', 'Instructor']);
  // A returning person: already faculty, about to become a Dean as well (role change, same account and password).
  const returning = await user('Returning Person', 'returning.person@unc.edu.ph', ['Instructor']);
  const other = await db.Department.create({ name: 'Other School', code: 'OTH', dean: 'Some Dean', dean_email: 'some.dean@unc.edu.ph', stakeholder_id: dean.user_id, status: 'Active', academic_period_id: term.academic_period_id });
  const program = await db.Program.create({ code: 'BSIT', name: 'BS Information Technology', dept_id: other.dept_id, stakeholder_id: head.user_id });

  // Every email goes to this sink. Addresses in `failing` fail.
  const sent = [];
  const failing = new Set(['dean.fail@unc.edu.ph']);
  mailer.setTestSink(async ({ to, subject }) => {
    sent.push({ to, subject });
    if (failing.has(to)) return { status: 'failed', reason: `The mail server refused ${to}.` };
    return { status: 'captured' };
  });
  const flushEmails = () => sendDueAccountEmails(new Date(Date.now() + 10 * 60 * 1000)); // past the undo window

  const app = express();
  app.use(express.json());
  app.use('/api', routes);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const tok = (u, role) => signSessionToken(u, role);
  const asVpaa = tok(vpaa, 'VPAA');
  const asDean = tok(dean, 'Dean');
  const asHead = tok(head, 'Program Head');
  const send = (method, p, token, body) => fetch(base + p, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
    body: body instanceof FormData ? body : (body ? JSON.stringify(body) : undefined),
  });
  const sheet = (rows, name) => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
    const file = path.join(os.tmpdir(), `lpms-upacct-${Date.now()}-${Math.random().toString(36).slice(2)}.xlsx`);
    XLSX.writeFile(wb, file);
    t.after(() => fs.rmSync(file, { force: true }));
    return file;
  };
  const upload = async (p, file, token, fields = {}) => {
    const fd = new FormData();
    fd.append('file', new Blob([fs.readFileSync(file)]), path.basename(file));
    fd.append('period_id', String(term.academic_period_id));
    for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
    const res = await send('POST', p, token, fd);
    return { status: res.status, body: await res.json() };
  };
  const usersWith = (email) => db.User.count({ where: { email } });

  // ── Departments: preview ──
  const deptFile = sheet([
    ['Name', 'Code', 'Dean', 'Dean Email'],
    ['School A', 'SAA', 'Dean A', 'dean.a@unc.edu.ph'],
    ['School F', 'SFF', 'Dean F', 'dean.fail@unc.edu.ph'],
    ['School R', 'SRR', 'Returning Person', 'returning.person@unc.edu.ph'],
    ['School M', 'SMM', 'Dean M', ''],
    ['School D', 'SDD', 'Dean D', 'dean.a@unc.edu.ph'],
    ['School X', 'SXX', 'Dean X', 'some.dean@unc.edu.ph'],
    ['School Y', 'SYY', 'Dean Y', 'not-an-email'],
  ], 'Departments');
  const pv = await upload('/departments/upload?preview=1', deptFile, asVpaa);
  assert.equal(pv.status, 200);
  const row = Object.fromEntries(pv.body.rows.map((r) => [r.cells.Code, r]));
  assert.equal(row.SAA.cells.Account, 'New account');
  assert.equal(row.SRR.cells.Account, 'Role/scope will change', 'an existing account that gains the Dean role');
  assert.equal(row.SMM.level, 'error');
  assert.match(row.SMM.errors[0].message, /Missing Dean Email/);
  assert.equal(row.SDD.level, 'error');
  assert.match(row.SDD.errors[0].message, /already the Dean Email on row 2/);
  assert.equal(row.SXX.level, 'error');
  assert.match(row.SXX.errors[0].message, /already the Dean of Other School/);
  assert.equal(row.SYY.level, 'error');
  assert.equal(pv.body.errorCount, 4);
  assert.equal(await usersWith('dean.a@unc.edu.ph'), 0, 'a preview writes nothing');

  // ── permissions ──
  assert.equal((await upload('/departments/upload', deptFile, null)).status, 401);
  assert.equal((await upload('/departments/upload', deptFile, asDean)).status, 403, 'only the VPAA uploads departments');
  assert.equal((await upload('/departments/upload', deptFile, asHead)).status, 403);

  // ── Departments: confirm ──
  const c1 = await upload('/departments/upload', deptFile, asVpaa);
  assert.equal(c1.status, 201, JSON.stringify(c1.body).slice(0, 300));
  assert.deepEqual(c1.body.accounts, { created: 2, kept: 0, changed: 1 });
  assert.equal(c1.body.skipped, 4, 'the error rows are skipped');
  assert.equal(await usersWith('dean.a@unc.edu.ph'), 1);
  assert.equal(await usersWith('dean.fail@unc.edu.ph'), 1);
  const ret = await db.User.scope('withHash').findByPk(returning.user_id);
  assert.equal(ret.password_hash, 'kept-hash', 'a returning person keeps their password');
  assert.ok(ret.roles.includes('Dean') && ret.roles.includes('Instructor'));
  const deanA = await db.User.findOne({ where: { email: 'dean.a@unc.edu.ph' } });
  assert.equal(deanA.must_change_password, true, 'the first sign-in forces a password change');
  assert.equal((await db.Department.findOne({ where: { code: 'SAA' } })).stakeholder_id, deanA.user_id);
  assert.equal(sent.length, 0, 'no email during the undo window');

  // The emails go out after the commit; the failed one does not undo the import.
  await flushEmails();
  const toA = sent.filter((m) => m.to === 'dean.a@unc.edu.ph');
  assert.equal(toA.length, 1);
  assert.match(toA[0].subject, /account and temporary password/);
  assert.ok(sent.some((m) => m.to === 'returning.person@unc.edu.ph' && /role/.test(m.subject)), 'the returning person is told about the new role');
  assert.equal(await db.Department.count({ where: { code: ['SAA', 'SFF', 'SRR'] } }), 3, 'the rows stay');
  const sumRes = await send('GET', `/imports/${c1.body.batch_id}/accounts`, asVpaa);
  const sum = await sumRes.json();
  assert.equal(sumRes.status, 200);
  assert.equal(sum.saved, 3);
  assert.deepEqual(sum.accounts, { created: 2, kept: 0, changed: 1 });
  assert.equal(sum.emails.failed, 1);
  assert.equal(sum.failures[0].email, 'dean.fail@unc.edu.ph');
  assert.match(sum.failures[0].reason, /refused/);
  assert.equal(sum.settled, true);
  assert.equal((await send('GET', `/imports/${c1.body.batch_id}/accounts`, asDean)).status, 403, 'only who uploaded it (or the VPAA)');

  // Retry failed emails: queued again, then sent.
  failing.clear();
  const retry = await (await send('POST', `/imports/${c1.body.batch_id}/retry-emails`, asVpaa)).json();
  assert.equal(retry.queued, 1);
  await flushEmails();
  assert.ok(sent.filter((m) => m.to === 'dean.fail@unc.edu.ph').length >= 2);
  const sum2 = await (await send('GET', `/imports/${c1.body.batch_id}/accounts`, asVpaa)).json();
  assert.equal(sum2.emails.failed, 0);
  assert.equal(sum2.emails.sent, 3);

  // A second upload of the same file: no duplicate accounts, passwords kept, no new emails.
  const hashA = (await db.User.scope('withHash').findByPk(deanA.user_id)).password_hash;
  const before = sent.length;
  const c2 = await upload('/departments/upload', deptFile, asVpaa);
  assert.equal(c2.status, 201);
  assert.deepEqual(c2.body.accounts, { created: 0, kept: 3, changed: 0 });
  assert.equal(await usersWith('dean.a@unc.edu.ph'), 1);
  assert.equal((await db.User.scope('withHash').findByPk(deanA.user_id)).password_hash, hashA);
  await flushEmails();
  assert.equal(sent.length, before, 'nothing is sent again');

  // ── Faculty: upload (VPAA), then an email change sends the details again ──
  const facFile = sheet([
    ['Faculty ID', 'Name', 'Email', 'Status'],
    ['F-1', 'Ana Reyes', 'ana.reyes@unc.edu.ph', 'Active'],
    ['F-2', 'Ben Cruz', 'ana.reyes@unc.edu.ph', 'Active'],
    ['F-3', 'Returning Person', 'returning.person@unc.edu.ph', 'Active'],
  ], 'Faculty');
  assert.equal((await upload('/faculty/upload', facFile, asHead)).status, 403, 'a Program Head does not upload faculty');
  const fpv = await upload('/faculty/upload?preview=1', facFile, asVpaa);
  const frow = Object.fromEntries(fpv.body.rows.map((r) => [r.cells['Faculty ID'], r]));
  assert.equal(frow['F-1'].cells.Account, 'New account');
  assert.equal(frow['F-2'].level, 'error', 'an email repeated in the file');
  assert.equal(frow['F-3'].cells.Account, 'Existing account kept');
  const fc = await upload('/faculty/upload', facFile, asVpaa);
  assert.equal(fc.status, 201, JSON.stringify(fc.body).slice(0, 300));
  assert.deepEqual(fc.body.accounts, { created: 1, kept: 1, changed: 0 });
  await flushEmails();
  const ana = await db.Faculty.findOne({ where: { faculty_no: 'F-1' } });
  const anaUser = await db.User.findOne({ where: { email: 'ana.reyes@unc.edu.ph' } });
  const n0 = sent.length;
  const upd = await send('PUT', `/faculty/${ana.faculty_id}`, asVpaa, { email: 'ana.reyes2@unc.edu.ph' });
  assert.equal(upd.status, 200);
  assert.equal((await db.User.findByPk(anaUser.user_id)).email, 'ana.reyes2@unc.edu.ph', 'the unused account follows the new email');
  assert.ok(sent.slice(n0).some((m) => m.to === 'ana.reyes2@unc.edu.ph' && /temporary password/i.test(m.subject)), 'the details go to the new address');
  // A role change for someone who already signed in: their details, never a new password.
  const n1 = sent.length;
  const retFac = await db.Faculty.findOne({ where: { faculty_no: 'F-3' } });
  await send('PUT', `/faculty/${retFac.faculty_id}`, asVpaa, { role: 'Professor' });
  assert.ok(sent.slice(n1).some((m) => m.to === 'returning.person@unc.edu.ph' && /details changed/.test(m.subject)));
  assert.equal((await db.User.scope('withHash').findByPk(returning.user_id)).password_hash, 'kept-hash');

  // ── Archive / restore ──
  const deptA = await db.Department.findOne({ where: { code: 'SAA' } });
  await send('PUT', `/departments/${deptA.dept_id}`, asVpaa, { status: 'Archived' });
  let a1 = await db.User.findByPk(deanA.user_id);
  assert.equal(a1.is_active, false, 'archiving the only record disables the account');
  await send('PUT', `/departments/${deptA.dept_id}`, asVpaa, { status: 'Active' });
  a1 = await db.User.findByPk(deanA.user_id);
  assert.equal(a1.is_active, true, 'restoring enables it again');
  const deptR = await db.Department.findOne({ where: { code: 'SRR' } });
  await send('PUT', `/departments/${deptR.dept_id}`, asVpaa, { status: 'Archived' });
  const r1 = await db.User.findByPk(returning.user_id);
  assert.equal(r1.is_active, true, 'still faculty: the account stays');
  assert.ok(!r1.roles.includes('Dean') && r1.roles.includes('Instructor'), 'only the Dean role goes');
  assert.equal((await send('POST', `/faculty/${ana.faculty_id}/inactivate`, asVpaa, { status: 'Inactive' })).status, 200);
  assert.equal((await db.User.findByPk(anaUser.user_id)).is_active, false, 'an Inactive faculty member\'s account is disabled');
  await send('POST', `/faculty/${ana.faculty_id}/inactivate`, asVpaa, { status: 'Active' });
  assert.equal((await db.User.findByPk(anaUser.user_id)).is_active, true, 'Active again: enabled');

  // ── Industry consultants (Program Head) ──
  const conFile = sheet([
    ['Name', 'Email'],
    ['Carla Tan', 'carla.tan@example.com'],
    ['Dup Row', 'carla.tan@example.com'],
    ['No Mail', ''],
  ], 'Industry Consultants');
  assert.equal((await upload('/industry-consultants/upload', conFile, asVpaa, { program_id: program.program_id })).status, 403, 'only a Program Head');
  const cpv = await upload('/industry-consultants/upload?preview=1', conFile, asHead);
  assert.equal(cpv.body.errorCount, 2, 'a repeated and a missing email');
  assert.equal(cpv.body.rows.find((r) => r.cells.Name === 'Carla Tan').cells.Account, 'New account');
  const cc = await upload('/industry-consultants/upload', conFile, asHead);
  assert.equal(cc.status, 201, JSON.stringify(cc.body).slice(0, 300));
  assert.deepEqual(cc.body.accounts, { created: 1, kept: 0, changed: 0 });
  await flushEmails();
  const carla = await db.IndustryConsultant.findOne({ where: { email: 'carla.tan@example.com' } });
  const n2 = sent.length;
  await send('PUT', `/industry-consultants/${carla.industry_consultant_id}`, asHead, { email: 'carla.t@example.com' });
  assert.ok(sent.slice(n2).some((m) => m.to === 'carla.t@example.com'), 'a consultant\'s new email gets the details');
  await send('PUT', `/industry-consultants/${carla.industry_consultant_id}`, asHead, { status: 'Unavailable' });
  assert.equal((await db.User.findByPk(carla.user_id)).is_active, false, 'archived consultant: account disabled');
  await send('PUT', `/industry-consultants/${carla.industry_consultant_id}`, asHead, { status: 'Active' });
  assert.equal((await db.User.findByPk(carla.user_id)).is_active, true, 'restored: enabled');

  // ── audit: accounts made and emails sent, never a password ──
  const { Op } = require('sequelize');
  const audits = await db.AuditLog.findAll({ where: { audit_id: { [Op.gt]: auditStart }, action: { [Op.like]: 'account.%' } } });
  const actions = new Set(audits.map((a) => a.action));
  for (const a of ['account.created', 'account.role_added', 'account.email', 'account.disabled', 'account.enabled', 'account.role_removed', 'account.email_retry']) {
    assert.ok(actions.has(a), `audit has ${a}`);
  }
  assert.ok(audits.every((a) => !/temporary password:|password_hash/i.test(a.details || '')), 'no password in the audit log');
});
