'use strict';

/**
 * POST /api/departments/invite-deans — "Create all accounts" on the VPAA's Departments page.
 *   - VPAA only (401 signed out, 403 for a Dean);
 *   - only eligible departments get an account: Active, a Dean name, a valid email, no account yet;
 *     the others are skipped with the reason ("Account active", "No email", "Inactive", "No dean");
 *   - one email at a time; a department whose email fails is "failed" and the rest go on;
 *   - a second call creates nothing new, and two calls at once never make a second account;
 *   - retry: true sends a new temporary password to a department whose email failed;
 *   - ?stream=1 answers one NDJSON line per department; the run is written to the audit log.
 * No email leaves the machine: the mailer's test sink takes every message.
 * Throwaway database unc_lpms_inviteall_test, LPMS_DB_TESTS=1 (MariaDB/MySQL or TiDB).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_inviteall_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-secret-for-invite-all';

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

test('Create all accounts: eligible only, isolated failures, no duplicates, VPAA only', { skip: skip || false }, async (t) => {
  const express = require('express');
  const db = require('../../models');
  const mailer = require('../../services/mailer');
  const { signSessionToken } = require('../../utils/session');
  const routes = require('../../routes');
  t.after(async () => { mailer.setTestSink(null); await db.sequelize.close(); });

  const [[{ name: connected }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(connected, TEST_DB, `connected to ${connected}, not the test database: stopping before anything is deleted`);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['AccountInvitations', 'Departments', 'academic_periods', 'Users']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``).catch(() => {});
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');
  // Audit rows cannot be deleted (immutability triggers): read only the ones this run writes.
  const auditStart = Number(await db.AuditLog.max('audit_id')) || 0;

  // ── fixtures ──
  const term = await db.AcademicPeriod.create({ label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1 });
  const user = (name, email, roles, extra = {}) => db.User.create({ name, email, password_hash: 'x', roles, role: roles[0], active_role: roles[0], must_change_password: false, ...extra });
  const vpaa = await user('Test VPAA', 'vpaa.invite@unc.edu.ph', ['VPAA']);
  const otherDean = await user('Other Dean', 'other.dean@unc.edu.ph', ['Dean']);
  await user('Active Dean', 'active.dean@unc.edu.ph', ['Dean']);
  const dept = (code, extra) => db.Department.create({ name: `Dept ${code}`, code, status: 'Active', academic_period_id: term.academic_period_id, ...extra });
  const a = await dept('AAA', { dean: 'Dean A', dean_email: 'dean.a@unc.edu.ph' });
  const b = await dept('BBB', { dean: 'Dean B', dean_email: 'dean.b@unc.edu.ph' });
  const c = await dept('CCC', { dean: 'Active Dean', dean_email: 'active.dean@unc.edu.ph' });
  const d = await dept('DDD', { dean: 'Dean D', dean_email: null });
  const e = await dept('EEE', { dean: 'Dean E', dean_email: 'dean.e@unc.edu.ph', status: 'Inactive' });
  const f = await dept('FFF', { dean: 'Dean F', dean_email: 'dean.f@unc.edu.ph' });
  const g = await dept('GGG', { dean: 'Dean G', dean_email: 'dean.g@unc.edu.ph' });
  const h = await dept('HHH', { dean: '', dean_email: 'dean.h@unc.edu.ph' });
  const ids = [a, b, c, d, e, f, h].map((x) => x.dept_id);

  // Every email goes to this sink: F's fails the first time; at most one is in flight at once.
  const sent = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let failF = true;
  mailer.setTestSink(async ({ to }) => {
    inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 15));
    inFlight -= 1;
    sent.push(to);
    if (to === 'dean.f@unc.edu.ph' && failF) return { status: 'failed', reason: 'The mail server refused dean.f@unc.edu.ph.' };
    return { status: 'captured' };
  });

  const app = express();
  app.use(express.json());
  app.use('/api', routes);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}/api/departments/invite-deans`;
  const tokenOf = (u, role) => signSessionToken(u, role);
  const post = (body, token, query = '') => fetch(base + query, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const asVpaa = tokenOf(vpaa, 'VPAA');
  const usersWith = async (email) => db.User.count({ where: { email } });

  // ── permission ──
  assert.equal((await post({ ids }, null)).status, 401);
  assert.equal((await post({ ids }, tokenOf(otherDean, 'Dean'))).status, 403);
  assert.equal(sent.length, 0, 'nothing is sent for a refused request');
  assert.equal(await usersWith('dean.a@unc.edu.ph'), 0);

  // ── first run ──
  const first = await post({ ids }, asVpaa);
  assert.equal(first.status, 200);
  const { results, summary } = await first.json();
  const byCode = Object.fromEntries(results.map((r) => [r.code, r]));
  assert.equal(byCode.AAA.status, 'created');
  assert.equal(byCode.BBB.status, 'created');
  assert.deepEqual([byCode.CCC.status, byCode.CCC.reason], ['skipped', 'Account active']);
  assert.deepEqual([byCode.DDD.status, byCode.DDD.reason], ['skipped', 'No email']);
  assert.deepEqual([byCode.EEE.status, byCode.EEE.reason], ['skipped', 'Inactive']);
  assert.deepEqual([byCode.HHH.status, byCode.HHH.reason], ['skipped', 'No dean']);
  assert.equal(byCode.FFF.status, 'failed', 'the failed email is reported for that department');
  assert.match(byCode.FFF.reason, /refused/);
  assert.equal(byCode.AAA.access.status, 'sent', 'Access updates to "Temporary password sent"');
  assert.deepEqual(summary, { total: 7, created: 2, skipped: 4, failed: 1 });
  assert.deepEqual(sent.sort(), ['dean.a@unc.edu.ph', 'dean.b@unc.edu.ph', 'dean.f@unc.edu.ph']);
  assert.equal(maxInFlight, 1, 'one email at a time');
  for (const email of ['dean.a@unc.edu.ph', 'dean.b@unc.edu.ph', 'dean.f@unc.edu.ph']) assert.equal(await usersWith(email), 1);
  assert.equal(await usersWith('dean.e@unc.edu.ph'), 0, 'an inactive department gets no account');
  assert.equal((await db.Department.findByPk(a.dept_id)).stakeholder_id, (await db.User.findOne({ where: { email: 'dean.a@unc.edu.ph' } })).user_id, 'linked as on the row action');
  const deanA = await db.User.findOne({ where: { email: 'dean.a@unc.edu.ph' } });
  assert.ok((deanA.roles || []).includes('Dean'));
  assert.equal(deanA.must_change_password, true);

  // ── second run: nothing new ──
  sent.length = 0;
  const again = await (await post({ ids }, asVpaa)).json();
  assert.deepEqual(again.summary, { total: 7, created: 0, skipped: 7, failed: 0 });
  assert.equal(sent.length, 0);
  for (const email of ['dean.a@unc.edu.ph', 'dean.b@unc.edu.ph', 'dean.f@unc.edu.ph']) assert.equal(await usersWith(email), 1);

  // ── retry the failed one ──
  failF = false;
  const retried = await (await post({ ids: [f.dept_id], retry: true }, asVpaa)).json();
  assert.equal(retried.results[0].status, 'created');
  assert.equal(retried.results[0].access.status, 'sent');
  assert.deepEqual(sent, ['dean.f@unc.edu.ph']);
  assert.equal(await usersWith('dean.f@unc.edu.ph'), 1);
  // retry never touches a department that is not "Email not sent"
  sent.length = 0;
  const retryAll = await (await post({ ids, retry: true }, asVpaa)).json();
  assert.equal(retryAll.summary.created, 0);
  assert.equal(sent.length, 0);

  // ── two at once: one account ──
  sent.length = 0;
  const [r1, r2] = await Promise.all([post({ ids: [g.dept_id] }, asVpaa), post({ ids: [g.dept_id] }, asVpaa)]);
  const both = [...(await r1.json()).results, ...(await r2.json()).results];
  assert.equal(both.filter((r) => r.status === 'created').length, 1);
  assert.equal(both.filter((r) => r.status === 'skipped').length, 1);
  assert.equal(await usersWith('dean.g@unc.edu.ph'), 1);
  assert.equal(sent.length, 1);

  // ── stream ──
  const streamed = await post({ ids: [a.dept_id, d.dept_id] }, asVpaa, '?stream=1');
  assert.match(streamed.headers.get('content-type'), /application\/x-ndjson/);
  const lines = (await streamed.text()).trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.type), ['start', 'result', 'result', 'done']);
  assert.equal(lines[0].total, 2);
  assert.deepEqual(lines[3].summary, { total: 2, created: 0, skipped: 2, failed: 0 });

  // ── audit ──
  const audits = await db.AuditLog.findAll({ where: { action: 'departments.invite_deans', audit_id: { [db.Sequelize.Op.gt]: auditStart } }, order: [['audit_id', 'ASC']] });
  assert.ok(audits.length >= 1);
  const firstAudit = JSON.parse(audits[0].details);
  assert.equal(firstAudit.created, 2);
  assert.deepEqual(firstAudit.failed_ids, [f.dept_id]);
  assert.equal(audits[0].actor_user_id, vpaa.user_id);
});
