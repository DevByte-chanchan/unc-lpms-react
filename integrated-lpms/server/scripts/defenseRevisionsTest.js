'use strict';

/**
 * Tests for the Course Assignment revisions from the initial defense.
 *
 *   npm run db:reset && node scripts/smokeTest.js && node scripts/defenseRevisionsTest.js
 *
 * Runs against an in-process server on a random port, like smokeTest.js. It
 * creates its own records (unique names per run) and expects the seeded demo
 * accounts. Mail is captured in memory (MAIL_MODE is forced to a test sink),
 * so nothing is sent.
 */

require('dotenv').config();
const http = require('http');
const assert = require('assert');
const app = require('../server');
const db = require('../models');

let baseUrl = '';
let passed = 0;
const RUN = Date.now().toString(36).slice(-5).toUpperCase();

function pass(name, detail = '') {
  passed += 1;
  console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
}

async function api(method, path, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { status: res.status, body: json };
}

async function login(email, password, role = undefined) {
  const r = await api('POST', '/api/auth/login', { body: { email, password, role } });
  assert.strictEqual(r.status, 200, `Login failed for ${email}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.token;
}

/* ------------------------------------------------------------------------ */

async function part1FacultyId(t) {
  console.log('\n--- 1. Faculty ID ---');
  const idA = `T${RUN}-A`;
  const idB = `T${RUN}-B`;

  const noId = await api('POST', '/api/faculty', { token: t.dean, body: { name: `No Id ${RUN}`, role: 'Instructor' } });
  assert.strictEqual(noId.status, 400, `create without Faculty ID should be 400, got ${noId.status}`);
  assert.strictEqual(noId.body.field, 'faculty_no');
  pass('Add faculty without a Faculty ID is refused', noId.body.error);

  const a = await api('POST', '/api/faculty', { token: t.dean, body: { name: `Ana Test ${RUN}`, faculty_no: idA, role: 'Instructor' } });
  assert.strictEqual(a.status, 201, `create A: ${a.status} ${JSON.stringify(a.body)}`);
  assert.strictEqual(a.body.faculty_no, idA);

  const dup = await api('POST', '/api/faculty', { token: t.dean, body: { name: `Ben Test ${RUN}`, faculty_no: ` ${idA} `, role: 'Instructor' } });
  assert.strictEqual(dup.status, 409, `duplicate should be 409, got ${dup.status}`);
  assert.strictEqual(dup.body.error, `This Faculty ID is already used by Ana Test ${RUN}.`);
  pass('A duplicate Faculty ID names who holds it', dup.body.error);

  const b = await api('POST', '/api/faculty', { token: t.dean, body: { name: `Ben Test ${RUN}`, faculty_no: idB, role: 'Instructor' } });
  assert.strictEqual(b.status, 201);
  const clash = await api('PUT', `/api/faculty/${b.body.faculty_id}`, { token: t.dean, body: { faculty_no: idA } });
  assert.strictEqual(clash.status, 409);
  const keep = await api('PUT', `/api/faculty/${a.body.faculty_id}`, { token: t.dean, body: { faculty_no: idA, name: `Ana Test ${RUN}` } });
  assert.strictEqual(keep.status, 200, 'saving a row with its own Faculty ID must not conflict');
  const clear = await api('PUT', `/api/faculty/${a.body.faculty_id}`, { token: t.dean, body: { faculty_no: '' } });
  assert.strictEqual(clear.status, 400, 'a set Faculty ID cannot be cleared');
  pass('Edit keeps Faculty IDs unique and required once set');

  const search = await api('GET', `/api/faculty?search=${encodeURIComponent(idB)}`, { token: t.dean });
  assert.strictEqual(search.status, 200);
  assert.ok(search.body.some((f) => f.faculty_no === idB), 'search by Faculty ID');
  const seeded = await api('GET', '/api/faculty', { token: t.dean });
  assert.ok(seeded.body.some((f) => f.faculty_no === 'FAC-1001'), 'seeded faculty have sample IDs');
  pass('Faculty list is searchable by Faculty ID; seeded rows have sample IDs');
}

/* ------------------------------------------------------------------------ */

const mailer = require('../services/mailer');
const outbox = [];
let nextMailResult = null; // set to { status: 'failed', reason } to simulate a failed send
mailer.setTestSink((msg) => {
  outbox.push(msg);
  const r = nextMailResult;
  nextMailResult = null;
  return r || { status: 'captured' };
});
const mailsTo = (email) => outbox.filter((m) => m.to === email);
const passwordIn = (msg) => (/Temporary password: (\S+)/.exec(msg.text) || [])[1] || null;

async function part2Accounts(t) {
  console.log('\n--- 2. Accounts made once, with a temporary password ---');
  const email = `ana.${RUN.toLowerCase()}@unc.edu.ph`;

  // Mailer modes, without a network.
  mailer.setTestSink(null);
  const saved = { mode: process.env.MAIL_MODE, host: process.env.SMTP_HOST, user: process.env.SMTP_USER, pass: process.env.SMTP_PASS, allow: process.env.MAIL_DEV_ALLOWLIST };
  process.env.MAIL_MODE = 'off';
  const off = await mailer.sendMail({ to: email, subject: 'x', text: 'y' });
  process.env.MAIL_MODE = 'live';
  Object.assign(process.env, { SMTP_HOST: 'smtp.invalid', SMTP_USER: 'u', SMTP_PASS: 'secret-pass', MAIL_DEV_ALLOWLIST: 'someone.else@unc.edu.ph' });
  const notListed = await mailer.sendMail({ to: email, subject: 'x', text: 'y' });
  for (const [k, v] of [['MAIL_MODE', saved.mode], ['SMTP_HOST', saved.host], ['SMTP_USER', saved.user], ['SMTP_PASS', saved.pass], ['MAIL_DEV_ALLOWLIST', saved.allow]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  mailer.setTestSink((msg) => { outbox.push(msg); const r = nextMailResult; nextMailResult = null; return r || { status: 'captured' }; });
  assert.strictEqual(off.status, 'skipped');
  assert.strictEqual(notListed.status, 'skipped', 'live mode outside production skips addresses not on MAIL_DEV_ALLOWLIST');
  pass('Mailer: off → skipped; live outside production skips non-allowlisted addresses', notListed.reason);

  // Watch the server log for any temporary password.
  const logged = [];
  const origLog = console.log;
  const origWarn = console.warn;
  console.log = (...a) => { logged.push(a.join(' ')); origLog(...a); };
  console.warn = (...a) => { logged.push(a.join(' ')); origWarn(...a); };

  const usersBefore = await db.User.count();
  const add = await api('POST', '/api/faculty', { token: t.dean, body: { name: `Ana Account ${RUN}`, faculty_no: `T${RUN}-ACC`, role: 'Assistant Professor', email } });
  assert.strictEqual(add.status, 201, JSON.stringify(add.body));
  assert.strictEqual(add.body.role, 'Assistant Professor', 'the faculty rank is kept as entered');
  assert.strictEqual(await db.User.count(), usersBefore + 1, 'one account created');
  const user = await db.User.findOne({ where: { email } });
  assert.strictEqual(user.must_change_password, true);
  assert.ok(user.temp_password_issued_at, 'issue time recorded');
  const days = (new Date(user.temp_password_expires_at) - new Date(user.temp_password_issued_at)) / 86400000;
  assert.ok(Math.abs(days - 7) < 0.01, `expires 7 days after issue (got ${days})`);
  const first = mailsTo(email);
  assert.strictEqual(first.length, 1, 'exactly one email');
  const temp = passwordIn(first[0]);
  assert.ok(temp && temp.length >= 12, 'temporary password of 12+ characters');
  for (const part of [`Ana Account ${RUN}`, email, '/login', 'You will be asked to change it when you sign in. It expires in 7 days.', 'Edrian Lait (Dean)']) {
    assert.ok(first[0].text.includes(part), `email mentions: ${part}`);
  }
  assert.ok(!JSON.stringify(add.body).includes(temp), 'the API never returns the password');
  pass('New person: one account, random 12+ char temporary password, one email with name, UNC email, link, expiry note and who added them');

  // First sign-in: only change-password is allowed.
  const firstLogin = await api('POST', '/api/auth/login', { body: { email, password: temp } });
  assert.strictEqual(firstLogin.status, 200);
  assert.strictEqual(firstLogin.body.user.must_change_password, true);
  const blocked = await api('GET', '/api/faculty', { token: firstLogin.body.token });
  assert.strictEqual(blocked.status, 403);
  assert.strictEqual(blocked.body.code, 'PASSWORD_CHANGE_REQUIRED');
  const noCurrent = await api('POST', '/api/auth/change-password', { token: firstLogin.body.token, body: { newPassword: 'MyOwnPass#2026' } });
  assert.strictEqual(noCurrent.status, 400, 'the current (temporary) password is required');
  const changed = await api('POST', '/api/auth/change-password', { token: firstLogin.body.token, body: { currentPassword: temp, newPassword: 'MyOwnPass#2026' } });
  assert.strictEqual(changed.status, 200, JSON.stringify(changed.body));
  assert.strictEqual(changed.body.user.must_change_password, false);
  const after = await api('GET', '/api/faculty', { token: changed.body.token });
  assert.strictEqual(after.status, 200);
  pass('First sign-in: every API but change-password answers 403 PASSWORD_CHANGE_REQUIRED until the password is changed');

  // Already signed in: no new temporary password.
  const refused = await api('POST', `/api/faculty/${add.body.faculty_id}/send-temp-password`, { token: t.dean });
  assert.strictEqual(refused.status, 409);
  const list = await api('GET', '/api/faculty', { token: t.dean });
  assert.strictEqual(list.body.find((f) => f.faculty_id === add.body.faculty_id).access.status, 'active');
  pass('After sign-in the Access is "Account active" and a new temporary password is refused', refused.body.error);

  // Existing account gaining a role: no second account, no new password.
  const consultantEmail = 'roberto.cruz@unc.edu.ph';
  const hashBefore = (await db.User.scope('withHash').findOne({ where: { email: consultantEmail } })).password_hash;
  const countBefore = await db.User.count();
  const sentBefore = mailsTo(consultantEmail).length;
  const again = await api('POST', '/api/faculty', { token: t.dean, body: { name: 'Roberto Cruz', faculty_no: `T${RUN}-RC`, role: 'Instructor', email: consultantEmail } });
  assert.strictEqual(again.status, 201);
  assert.strictEqual(await db.User.count(), countBefore, 'no second account');
  const rc = await db.User.scope('withHash').findOne({ where: { email: consultantEmail } });
  assert.strictEqual(rc.password_hash, hashBefore, 'password unchanged');
  assert.ok(rc.roles.includes('Instructor') && rc.roles.includes('Industry Consultant'), 'role added');
  const roleMails = mailsTo(consultantEmail).slice(sentBefore);
  assert.strictEqual(roleMails.length, 1);
  assert.ok(/You now have the Instructor role/.test(roleMails[0].subject) && !passwordIn(roleMails[0]), 'role email has no password');
  await loginAsRole(consultantEmail, 'Consultant@2026');
  pass('Existing account: only gains the role and a short "you now have the role" email; old password still works');

  // Send a new temporary password: replaces the old one, at most 5 per hour.
  const email2 = `ben.${RUN.toLowerCase()}@unc.edu.ph`;
  const b = await api('POST', '/api/faculty', { token: t.dean, body: { name: `Ben Account ${RUN}`, faculty_no: `T${RUN}-ACC2`, role: 'Instructor', email: email2 } });
  assert.strictEqual(b.status, 201);
  const oldTemp = passwordIn(mailsTo(email2)[0]);
  const re = await api('POST', `/api/faculty/${b.body.faculty_id}/send-temp-password`, { token: t.dean });
  assert.strictEqual(re.status, 200, JSON.stringify(re.body));
  const newTemp = passwordIn(mailsTo(email2)[1]);
  assert.ok(newTemp && newTemp !== oldTemp);
  assert.strictEqual((await api('POST', '/api/auth/login', { body: { email: email2, password: oldTemp } })).status, 401, 'old temporary password stops working');
  let status = 200;
  let sends = 2;
  while (status === 200 && sends < 10) {
    status = (await api('POST', `/api/faculty/${b.body.faculty_id}/send-temp-password`, { token: t.dean })).status;
    if (status === 200) sends += 1;
  }
  assert.strictEqual(status, 429);
  assert.strictEqual(sends, 5, `5 temporary passwords per hour (got ${sends})`);
  const insecure = await api('POST', `/api/faculty/${b.body.faculty_id}/send-temp-password`, { token: t.instructor });
  assert.strictEqual(insecure.status, 403, 'an Instructor cannot send temporary passwords');
  pass('Send new temporary password: replaces the old one, limited to 5 per person per hour, Dean/VPAA only');

  // Expiry after 7 days.
  const latest = passwordIn(mailsTo(email2).at(-1));
  await db.User.update({ temp_password_expires_at: new Date(Date.now() - 1000) }, { where: { email: email2 } });
  const expired = await api('POST', '/api/auth/login', { body: { email: email2, password: latest } });
  assert.strictEqual(expired.status, 403);
  assert.strictEqual(expired.body.code, 'TEMP_PASSWORD_EXPIRED');
  const exList = await api('GET', '/api/faculty', { token: t.dean });
  assert.strictEqual(exList.body.find((f) => f.faculty_id === b.body.faculty_id).access.status, 'expired');
  pass('A temporary password older than 7 days stops working; Access shows "Password expired"');

  // A failed send shows as such.
  const email3 = `cai.${RUN.toLowerCase()}@unc.edu.ph`;
  nextMailResult = { status: 'failed', reason: 'Simulated SMTP outage.' };
  const c = await api('POST', '/api/faculty', { token: t.dean, body: { name: `Cai Account ${RUN}`, faculty_no: `T${RUN}-ACC3`, role: 'Instructor', email: email3 } });
  assert.strictEqual(c.status, 201);
  const cRow = (await api('GET', '/api/faculty', { token: t.dean })).body.find((f) => f.faculty_id === c.body.faculty_id);
  assert.strictEqual(cRow.access.status, 'failed');
  assert.strictEqual(cRow.access.reason, 'Simulated SMTP outage.');
  pass('A failed email shows "Email not sent" with the reason');

  // Dean: no fixed password any more.
  const deanEmail = `dean.${RUN.toLowerCase()}@unc.edu.ph`;
  const dept = await api('POST', '/api/departments', { token: t.vpaa, body: { name: `Test School ${RUN}`, code: `T${RUN}`, dean: `Dean ${RUN}`, dean_email: deanEmail } });
  assert.strictEqual(dept.status, 201, JSON.stringify(dept.body));
  assert.strictEqual((await api('POST', '/api/auth/login', { body: { email: deanEmail, password: 'Dean@2026' } })).status, 401, "'Dean@2026' no longer works");
  const deanTemp = passwordIn(mailsTo(deanEmail)[0]);
  const deanLogin = await api('POST', '/api/auth/login', { body: { email: deanEmail, password: deanTemp } });
  assert.strictEqual(deanLogin.status, 200);
  assert.ok(deanLogin.body.user.roles.includes('Dean'));
  const deptRow = (await api('GET', '/api/departments', { token: t.vpaa })).body.find((d) => d.dept_id === dept.body.dept_id);
  assert.strictEqual(deptRow.access.status, 'sent');
  const deanResend = await api('POST', `/api/departments/${dept.body.dept_id}/send-temp-password`, { token: t.vpaa });
  assert.strictEqual(deanResend.status, 200);
  const deanByDean = await api('POST', `/api/departments/${dept.body.dept_id}/send-temp-password`, { token: t.dean });
  assert.strictEqual(deanByDean.status, 403, 'only the VPAA resends for a Dean');
  pass('Setting a Dean creates their account with a temporary password (no fixed Dean@2026); VPAA can resend');

  // Program Head set by the Dean (picked by name, as the Programs page does).
  const phEmail = `ph.${RUN.toLowerCase()}@unc.edu.ph`;
  const phFac = await api('POST', '/api/faculty', { token: t.dean, body: { name: `Pia Head ${RUN}`, faculty_no: `T${RUN}-PH`, role: 'Instructor', email: phEmail, department_id: 3 } });
  assert.strictEqual(phFac.status, 201);
  const phMailsBefore = mailsTo(phEmail).length;
  const prog = await api('PUT', '/api/programs/2', { token: t.dean, body: { program_head: `Pia Head ${RUN}` } });
  assert.strictEqual(prog.status, 200, JSON.stringify(prog.body));
  assert.strictEqual(prog.body.program_head_id, phFac.body.faculty_id);
  const phUser = await db.User.findOne({ where: { email: phEmail } });
  assert.ok(phUser.roles.includes('Program Head'));
  assert.strictEqual(prog.body.stakeholder_id, phUser.user_id);
  assert.strictEqual(mailsTo(phEmail).length, phMailsBefore + 1, 'one role email');
  const progResend = await api('POST', '/api/programs/2/send-temp-password', { token: t.dean });
  assert.strictEqual(progResend.status, 200, JSON.stringify(progResend.body));
  const progRow = (await api('GET', '/api/programs', { token: t.dean })).body.find((p) => p.program_id === 2);
  assert.strictEqual(progRow.access.status, 'sent');
  pass('Setting a Program Head gives them the role (one account per person); the Dean can resend their temporary password');

  // Industry consultant added by the Program Head.
  const icEmail = `ic.${RUN.toLowerCase()}@example.com`;
  const ic = await api('POST', '/api/industry-consultants', { token: t.ph, body: { name: `Ike Consultant ${RUN}`, email: icEmail } });
  assert.strictEqual(ic.status, 201, JSON.stringify(ic.body));
  assert.ok(ic.body.user_id);
  assert.ok(passwordIn(mailsTo(icEmail)[0]));
  const icResend = await api('POST', `/api/industry-consultants/${ic.body.industry_consultant_id}/send-temp-password`, { token: t.ph });
  assert.strictEqual(icResend.status, 200);
  const icByDean = await api('POST', `/api/industry-consultants/${ic.body.industry_consultant_id}/send-temp-password`, { token: t.dean });
  assert.strictEqual(icByDean.status, 403, 'only the Program Head resends for a consultant');
  pass('Adding an industry consultant creates their account; the Program Head can resend');

  console.log = origLog;
  console.warn = origWarn;
  const temps = outbox.map(passwordIn).filter(Boolean);
  const leaked = temps.filter((p) => logged.some((line) => line.includes(p)));
  assert.strictEqual(leaked.length, 0, 'no temporary password in the server log');
  pass(`No temporary password appears in the server log (${temps.length} passwords checked)`);
}

async function part3ActiveFaculty(t) {
  console.log('\n--- 3. Only active faculty in the term\'s list ---');
  const onLeave = await api('POST', '/api/faculty', { token: t.dean, body: { name: `Leave ${RUN}`, faculty_no: `T${RUN}-LV`, role: 'Instructor', status: 'On Leave' } });
  assert.strictEqual(onLeave.status, 400, '"On Leave" is no longer a status');
  pass('"On Leave" is refused as a faculty status', onLeave.body.error);

  // Migration 006 turns old On Leave rows into Inactive (re-run here on a planted row).
  const planted = await db.Faculty.create({ name: `Old Leave ${RUN}`, faculty_no: `T${RUN}-OL`, role: 'Instructor', status: 'On Leave', department_id: 3 });
  await require('../migrations/006_remove_on_leave').up({ context: { db, sequelize: db.sequelize } });
  assert.strictEqual((await planted.reload()).status, 'Inactive');
  pass('Migration 006 changes existing On Leave faculty to Inactive');

  // A Lead who becomes Inactive: current-term rows become Unassigned, past terms untouched.
  const email = `lead.${RUN.toLowerCase()}@unc.edu.ph`;
  const lead = await api('POST', '/api/faculty', { token: t.dean, body: { name: `Lea Lead ${RUN}`, faculty_no: `T${RUN}-LD`, role: 'Instructor', email, department_id: 3 } });
  assert.strictEqual(lead.status, 201);
  const fid = lead.body.faculty_id;
  const current = await db.AcademicPeriod.findOne({ where: { is_active: true } });
  const past = await db.AcademicPeriod.findOne({ where: { is_active: false }, order: [['sort_order', 'DESC']] });
  const course = await db.Course.findOne({ where: { course_no: 'BIT203' } });
  const made = await api('POST', '/api/course-assignments', { token: t.ph, body: { course_id: course.course_id, faculty_id: fid, program_id: 1, academic_period_id: current.academic_period_id } });
  assert.strictEqual(made.status, 201, JSON.stringify(made.body));
  assert.strictEqual(made.body.status, 'Active');
  const pastRow = await db.CourseOfferingAssignment.create({ course_id: course.course_id, program_id: 1, academic_period_id: past.academic_period_id, course_code: 'BIT203', course_name: course.course_title, faculty_id: fid, faculty_name: `Lea Lead ${RUN}`, status: 'Active' });

  const pastWrite = await api('PUT', `/api/course-assignments/${pastRow.co_assign_id}`, { token: t.ph, body: { sections: ['X'] } });
  assert.strictEqual(pastWrite.status, 403, 'a past term is read-only');
  assert.strictEqual(pastWrite.body.code, 'PAST_TERM_READ_ONLY');

  const inactive = await api('PUT', `/api/faculty/${fid}`, { token: t.dean, body: { status: 'Inactive' } });
  assert.strictEqual(inactive.status, 200, JSON.stringify(inactive.body));
  assert.ok(/Unassigned/.test(inactive.body.message || ''), 'the Dean is told what changed');
  const row = await db.CourseOfferingAssignment.findByPk(made.body.co_assign_id);
  assert.strictEqual(row.status, 'Unassigned');
  assert.strictEqual(row.faculty_id, null);
  assert.strictEqual(row.previous_lead_name, `Lea Lead ${RUN}`);
  const hist = await db.CourseAssignmentHistory.findOne({ where: { course_code: 'BIT203', action: 'unassigned' }, order: [['course_assignment_history_id', 'DESC']] });
  assert.ok(hist, 'history records the change');
  assert.strictEqual((await pastRow.reload()).faculty_id, fid, 'past term keeps its Lead');
  assert.strictEqual((await pastRow.reload()).status, 'Active');
  pass('A Lead who becomes Inactive leaves this term\'s rows Unassigned ("Previously: <name>"); past terms are untouched and read-only');

  const u = await db.User.findOne({ where: { email } });
  assert.strictEqual(u.is_active, true, 'the account stays');
  const listed = (await api('GET', '/api/faculty', { token: t.dean })).body.find((f) => f.faculty_id === fid);
  assert.strictEqual(listed.status, 'Inactive', 'listed as Inactive (the client shows it under View Archived)');
  pass('An Inactive faculty member keeps their account and history');

  // Picking a new Lead makes the row Active again; Set Active brings the faculty back.
  const relead = await api('PUT', `/api/course-assignments/${made.body.co_assign_id}`, { token: t.ph, body: { faculty_id: 4 } });
  assert.strictEqual(relead.status, 200);
  assert.strictEqual(relead.body.status, 'Active');
  assert.strictEqual(relead.body.previous_lead_name, null);
  const back = await api('POST', `/api/faculty/${fid}/inactivate`, { token: t.dean, body: { status: 'Active' } });
  assert.strictEqual(back.status, 200);
  assert.strictEqual(back.body.status, 'Active');
  const blank = await api('POST', '/api/course-assignments', { token: t.ph, body: { course_id: (await db.Course.findOne({ where: { course_no: 'BIT204' } })).course_id, program_id: 1, academic_period_id: current.academic_period_id } });
  assert.strictEqual(blank.status, 201);
  assert.strictEqual(blank.body.status, 'Unassigned', 'a row without a Lead is Unassigned');
  pass('Picking a new Lead makes the row Active; Set Active returns the faculty; no Lead means Unassigned');
}

async function part4AccessLabels(t) {
  console.log('\n--- 4. Clear access labels ---');
  const noMail = await api('POST', '/api/faculty', { token: t.dean, body: { name: `No Mail ${RUN}`, faculty_no: `T${RUN}-NM`, role: 'Instructor' } });
  assert.strictEqual(noMail.status, 201);
  const rows = (await api('GET', '/api/faculty', { token: t.dean })).body;
  const states = new Set(rows.map((f) => f.access && f.access.status));
  assert.strictEqual(rows.find((f) => f.faculty_id === noMail.body.faculty_id).access.status, 'none');
  assert.strictEqual(rows.find((f) => f.faculty_no === 'FAC-1002').access.status, 'active', 'seeded demo account is active');
  for (const s of states) assert.ok(['none', 'sent', 'failed', 'expired', 'active', 'disabled'].includes(s), `only the six plain states (got ${s})`);
  pass('Faculty Access uses only the six plain states; no email → "No account yet"', [...states].join(', '));

  const email = `dis.${RUN.toLowerCase()}@unc.edu.ph`;
  const f = await api('POST', '/api/faculty', { token: t.dean, body: { name: `Dee Disabled ${RUN}`, faculty_no: `T${RUN}-DS`, role: 'Instructor', email } });
  const u = await db.User.findOne({ where: { email } });
  await db.User.update({ status: 'Disabled', is_active: false }, { where: { user_id: u.user_id } });
  const dis = (await api('GET', '/api/faculty', { token: t.dean })).body.find((r) => r.faculty_id === f.body.faculty_id);
  assert.strictEqual(dis.access.status, 'disabled');
  pass('A disabled account shows "Disabled"');

  // User Accounts: the Dean's own faculty (/mine); the full list is the Superuser's, not the VPAA's.
  const accounts = await api('GET', '/api/user-accounts/mine', { token: t.dean });
  assert.strictEqual(accounts.status, 200);
  assert.ok(accounts.body.accounts.every((a) => a.access && a.access.status), 'every account has an Access state');
  const pending = accounts.body.accounts.find((a) => a.access.status === 'sent');
  assert.ok(pending, 'some account is waiting for first sign-in');
  const viaAccounts = await api('POST', `/api/user-accounts/${pending.user_id}/resend`, { token: t.dean });
  assert.strictEqual(viaAccounts.status, 200, JSON.stringify(viaAccounts.body));
  const byVpaa = await api('POST', `/api/user-accounts/${pending.user_id}/send-temp-password`, { token: t.vpaa });
  assert.strictEqual(byVpaa.status, 403);
  pass('User Accounts lists the same Access states; the Dean can send a new temporary password there (the VPAA cannot)');
}

async function part5EmptyNewTerm(t) {
  console.log('\n--- 5. An empty dashboard for a new term ---');
  const demo = await db.AcademicPeriod.findOne({ where: { is_active: true } });

  // The demo term has real seeded submissions; the counts come from them.
  const demoCounts = await api('GET', `/api/term-submission-counts?academic_period_id=${demo.academic_period_id}`, { token: t.vpaa });
  assert.strictEqual(demoCounts.status, 200, JSON.stringify(demoCounts.body));
  const submittedInDemo = await db.AssignmentWorkflowLog.count({
    where: { action_type: 'SUBMITTED' },
    include: [{ model: db.CourseOfferingAssignment, as: 'assignment', where: { academic_period_id: demo.academic_period_id }, required: true }],
    distinct: true,
    col: 'co_assign_id',
  });
  assert.ok(demoCounts.body.learning_plans.total <= submittedInDemo, 'counts never exceed real submissions');
  assert.strictEqual(demoCounts.body.tos.tracked, false);
  pass('Dashboard counts come from real records of the selected term', `${demoCounts.body.learning_plans.total} submitted plan(s) in ${demo.label}`);

  // A brand-new term starts empty everywhere.
  const created = await api('POST', '/api/academic-periods', { token: t.vpaa, body: { school_year: '2030-2031', semester: '1st Semester' } });
  assert.strictEqual(created.status, 201, JSON.stringify(created.body));
  const pid = created.body.academic_period_id;
  try {
    const counts = await api('GET', `/api/term-submission-counts?academic_period_id=${pid}`, { token: t.vpaa });
    assert.strictEqual(counts.body.learning_plans.total, 0);
    assert.ok(counts.body.learning_plans.by_department.length > 0 && counts.body.learning_plans.by_department.every((d) => d.count === 0), 'every department at zero');
    assert.ok(counts.body.tos.by_department.every((d) => d.count === 0));
    const vpaaList = await api('GET', '/api/assignments?year=2030&semester=1st%20Sem', { token: t.vpaa });
    assert.strictEqual((vpaaList.body.rows || []).length, 0, 'VPAA approved list is empty');
    const deanList = await api('GET', '/api/assignments?year=2030&semester=1st%20Sem', { token: t.dean });
    assert.strictEqual((deanList.body.rows || []).length, 0, 'Dean submitted list is empty');
    const missing = await api('GET', `/api/missing-submissions?academic_period_id=${pid}&school_year=2030-2031&semester=1st%20Semester`, { token: t.dean });
    assert.ok(missing.status === 200, `missing submissions: ${missing.status}`);
    pass('A newly created term shows zero on the charts and empty submitted / approved lists');
  } finally {
    await api('PUT', `/api/academic-periods/${demo.academic_period_id}`, { token: t.vpaa, body: { is_active: true } });
    await api('DELETE', `/api/academic-periods/${pid}`, { token: t.vpaa });
  }
  assert.strictEqual((await db.AcademicPeriod.findOne({ where: { is_active: true } })).academic_period_id, demo.academic_period_id);

  const deanCounts = await api('GET', `/api/term-submission-counts?academic_period_id=${demo.academic_period_id}`, { token: t.dean });
  assert.strictEqual(deanCounts.status, 200);
  assert.ok(deanCounts.body.learning_plans.by_department.every((d) => d.code === 'SCIS'), 'a Dean sees only their department');
  const byPh = await api('GET', `/api/term-submission-counts?academic_period_id=${demo.academic_period_id}`, { token: t.ph });
  assert.strictEqual(byPh.status, 403);
  pass('Counts are scoped: the Dean sees only their department; other roles are refused');
}

/** A Dean of another department, signed in with their own password. */
async function otherDeanToken(t) {
  const email = `sba.dean.${RUN.toLowerCase()}@unc.edu.ph`;
  const set = await api('PUT', '/api/departments/1', { token: t.vpaa, body: { dean: `SBA Dean ${RUN}`, dean_email: email } });
  assert.strictEqual(set.status, 200, JSON.stringify(set.body));
  const temp = passwordIn(mailsTo(email).at(-1));
  const first = await api('POST', '/api/auth/login', { body: { email, password: temp } });
  assert.strictEqual(first.status, 200);
  const changed = await api('POST', '/api/auth/change-password', { token: first.body.token, body: { currentPassword: temp, newPassword: `SbaDean#${RUN}2026` } });
  assert.strictEqual(changed.status, 200, JSON.stringify(changed.body));
  return changed.body.token;
}

async function part6PastTerms(t) {
  console.log('\n--- 6. Past terms in the archive ---');
  const past = await db.AcademicPeriod.findOne({ where: { is_active: false }, order: [['sort_order', 'DESC']] });
  const year = (past.school_year.match(/\d{4}/) || [])[0];
  const q = `/api/assignments?year=${year}&semester=1st%20Sem&stage=approved`;
  const pastOffering = await db.ProgramCourseOffering.findOne({ where: { academic_period_id: past.academic_period_id, dept_id: 3 }, order: [['pc_offering_id', 'ASC']] });

  const deanList = await api('GET', q, { token: t.dean });
  assert.strictEqual(deanList.status, 200);
  assert.ok(deanList.body.rows.length > 0, `the SCIS Dean sees ${past.label} approved plans`);
  assert.ok(deanList.body.rows.every((r) => r.department_code === 'SCIS'), 'only their own department');
  const vpaaList = await api('GET', q, { token: t.vpaa });
  assert.ok(vpaaList.body.rows.length >= deanList.body.rows.length, 'the VPAA sees all departments');
  pass(`The Dean and the VPAA can open ${past.label}'s approved plans`, `${deanList.body.rows.length} plan(s)`);

  const bundle = await api('GET', `/api/assignments/${pastOffering.pc_offering_id}/export-bundle`, { token: t.dean });
  assert.strictEqual(bundle.status, 200, 'a past plan can still be downloaded');
  const details = await api('GET', `/api/course-details/${pastOffering.pc_offering_id}/${pastOffering.revision_number}`, { token: t.dean });
  assert.strictEqual(details.status, 200, 'and opened');
  const act = await api('POST', '/api/assignments/action', { token: t.dean, body: { pc_offering_id: pastOffering.pc_offering_id, action_type: 'RETURNED', note: 'test' } });
  assert.strictEqual(act.status, 403, `a past plan can't be acted on (got ${act.status})`);
  assert.strictEqual(act.body.code, 'PAST_TERM_READ_ONLY');
  pass('Past-term plans open and download, but workflow actions are refused (read-only)');

  const other = await otherDeanToken(t);
  const otherList = await api('GET', q, { token: other });
  assert.strictEqual(otherList.status, 200);
  assert.strictEqual(otherList.body.rows.length, 0, "another department's Dean sees none of SCIS's plans");
  const forced = await api('GET', `${q}&dept_id=3`, { token: other });
  assert.strictEqual(forced.body.rows.length, 0, 'asking for another department in the query does not widen the scope');
  const otherBundle = await api('GET', `/api/assignments/${pastOffering.pc_offering_id}/export-bundle`, { token: other });
  assert.strictEqual(otherBundle.status, 403);
  const otherWorkflow = await api('GET', `/api/assignments/${pastOffering.pc_offering_id}`, { token: other });
  assert.strictEqual(otherWorkflow.status, 403);
  pass('A Dean is limited to their own department on the server (list, open and download)');
}

async function part7CarryOver(t) {
  console.log('\n--- 7. Carry over the course assignments into a new term ---');
  const carryOver = require('../services/carryOverService');
  const demo = await db.AcademicPeriod.findOne({ where: { is_active: true } });
  const created = [];

  // Source rows in the demo term: a Lead and a Contributor who later become Inactive.
  const z = await api('POST', '/api/faculty', { token: t.dean, body: { name: `Zed Leaving ${RUN}`, faculty_no: `T${RUN}-Z`, role: 'Instructor', department_id: 3 } });
  const w = await api('POST', '/api/faculty', { token: t.dean, body: { name: `Wes Leaving ${RUN}`, faculty_no: `T${RUN}-W`, role: 'Instructor', department_id: 3 } });
  const bit205 = await db.Course.findOne({ where: { course_no: 'BIT205' } });
  const src = await api('POST', '/api/course-assignments', { token: t.ph, body: {
    course_id: bit205.course_id, faculty_id: z.body.faculty_id, program_id: 1, academic_period_id: demo.academic_period_id,
    contributors: [{ faculty_id: w.body.faculty_id, faculty_name: `Wes Leaving ${RUN}` }, 'Juan Dela Cruz'], sections: ['BSIT 2A'],
  } });
  assert.strictEqual(src.status, 201, JSON.stringify(src.body));
  // They leave after this term (direct update: the demo term's rows keep them as history).
  await db.Faculty.update({ status: 'Inactive' }, { where: { faculty_id: [z.body.faculty_id, w.body.faculty_id] } });

  const sourceRows = await db.CourseOfferingAssignment.count({ where: { academic_period_id: demo.academic_period_id, program_id: 1, status: { [require('sequelize').Op.ne]: 'Archived' } } });
  const sourceOfferings = await db.ProgramCourseOffering.count({ where: { academic_period_id: demo.academic_period_id, program_id: 1 }, distinct: true, col: 'course_id' });

  // A. Skipped course (service level): a term that already offers only BIT313L.
  const x = await db.AcademicPeriod.create({ label: `1st Semester SY 2031-2032 (test ${RUN})`, school_year: '2031-2032', semester: '1st Semester', is_active: false, status: 'Closed', sort_order: 0 });
  created.push(x.academic_period_id);
  const bit313 = await db.Course.findOne({ where: { course_no: 'BIT313L' } });
  await db.ProgramCourseOffering.create({ course_id: bit313.course_id, program_id: 1, dept_id: 3, academic_period_id: x.academic_period_id, school_year: '2031-2032', semester: '1st Semester' });
  const skip = await carryOver.runCarryOver({ period: x, programId: 1, sourcePeriodId: demo.academic_period_id });
  assert.strictEqual(skip.record.status, 'copied');
  assert.strictEqual(skip.record.offerings_copied, 0, 'offerings are not copied when the term already has some');
  const xRows = await db.CourseOfferingAssignment.findAll({ where: { academic_period_id: x.academic_period_id, program_id: 1 } });
  assert.deepStrictEqual(xRows.map((r) => r.course_code), ['BIT313L'], 'only the offered course is carried over');
  assert.ok(skip.record.courses_skipped.includes('BIT205'), 'the rest are listed as skipped');
  pass('A course not offered in the new term is skipped', `skipped: ${skip.record.courses_skipped.join(', ')}`);

  // B. A new term created by the VPAA starts with last year's same-semester assignments, and sends nothing.
  const mailsBefore = outbox.length;
  const notesBefore = await db.Notification.count();
  const next = await api('POST', '/api/academic-periods', { token: t.vpaa, body: { school_year: '2027-2028', semester: '1st Semester' } });
  assert.strictEqual(next.status, 201, JSON.stringify(next.body));
  const pid = next.body.academic_period_id;
  created.push(pid);
  const rec = await db.TermCarryover.findOne({ where: { academic_period_id: pid, program_id: 1 } });
  assert.strictEqual(rec.status, 'copied');
  assert.strictEqual(rec.source_period_id, demo.academic_period_id, '1st Semester 2027-2028 copies 1st Semester 2026-2027');
  assert.strictEqual(rec.offerings_copied, sourceOfferings, 'the course offerings are copied first');
  const rows = await db.CourseOfferingAssignment.findAll({ where: { academic_period_id: pid, program_id: 1 } });
  assert.strictEqual(rows.length, sourceRows, `every source row carried over (${rows.length}/${sourceRows})`);
  assert.ok(rows.every((r) => r.carried_over && r.carried_from_period_id === demo.academic_period_id && !r.carry_confirmed_at));
  const hist = await db.CourseAssignmentHistory.count({ where: { academic_period_id: pid, action: 'carried_over' } });
  assert.strictEqual(hist, rows.length, 'each copied row records its source term in the history');
  assert.strictEqual(outbox.length, mailsBefore, 'no email for carried-over rows');
  assert.strictEqual(await db.Notification.count(), notesBefore, 'no notification for carried-over rows');
  assert.strictEqual(await db.AssignmentWorkflowLog.count({ where: { co_assign_id: rows.map((r) => r.co_assign_id) } }), 0, 'no ASSIGNED log yet');
  pass('A new term starts with last year\'s same-semester offerings and assignments, marked Carried over; nothing is sent', `${rows.length} rows from ${demo.label}`);

  const carried205 = rows.find((r) => r.course_code === 'BIT205');
  assert.strictEqual(carried205.status, 'Unassigned');
  assert.strictEqual(carried205.faculty_id, null);
  assert.strictEqual(carried205.previous_lead_name, `Zed Leaving ${RUN}`);
  assert.deepStrictEqual(carried205.dropped_contributors, [`Wes Leaving ${RUN}`]);
  assert.deepStrictEqual(carried205.contributors.map((c) => c.faculty_name), ['Juan Dela Cruz'], 'active contributors stay');
  assert.ok(carried205.contributors.every((c) => c.faculty_id), 'carried contributors are linked to their faculty row');
  assert.deepStrictEqual(carried205.sections, ['BSIT 2A'], 'sections are copied');
  pass('An inactive Lead becomes Unassigned ("Previously: <name>"); inactive Contributors are dropped and listed');

  // C. Runs once.
  const lazy = await api('GET', `/api/course-assignments/carry-over?academic_period_id=${pid}&program_id=1`, { token: t.ph });
  assert.strictEqual(lazy.status, 200);
  assert.strictEqual(lazy.body.state, 'copied');
  assert.strictEqual(lazy.body.source.label, demo.label);
  assert.strictEqual(lazy.body.pending, rows.length);
  const again = await carryOver.runCarryOver({ period: await db.AcademicPeriod.findByPk(pid), programId: 1 });
  assert.strictEqual(again.ran, false);
  const manualAgain = await api('POST', '/api/course-assignments/carry-over', { token: t.ph, body: { academic_period_id: pid, program_id: 1, source_period_id: (await db.AcademicPeriod.findOne({ where: { school_year: '2025-2026' } })).academic_period_id } });
  assert.strictEqual(manualAgain.status, 409);
  assert.strictEqual(await db.CourseOfferingAssignment.count({ where: { academic_period_id: pid, program_id: 1 } }), rows.length);
  pass('The copy runs once per term and program; running it again does nothing');

  // D. Confirm: one row, by editing, then all. Only confirmed rows with a Lead notify, once.
  const r313 = rows.find((r) => r.course_code === 'BIT313L');
  const byDean = await api('POST', `/api/course-assignments/${r313.co_assign_id}/confirm`, { token: t.dean });
  assert.strictEqual(byDean.status, 403, 'only the Program Head confirms');
  const leadBefore = mailsTo('kristine.sanlorenzo@unc.edu.ph').length;
  const one = await api('POST', `/api/course-assignments/${r313.co_assign_id}/confirm`, { token: t.ph });
  assert.strictEqual(one.status, 200, JSON.stringify(one.body));
  assert.ok(one.body.assignment.carry_confirmed_at);
  assert.strictEqual(mailsTo('kristine.sanlorenzo@unc.edu.ph').length, leadBefore + 1, 'the Lead is emailed on confirmation');
  assert.strictEqual(await db.AssignmentWorkflowLog.count({ where: { co_assign_id: r313.co_assign_id, action_type: 'ASSIGNED' } }), 1);
  const twice = await api('POST', `/api/course-assignments/${r313.co_assign_id}/confirm`, { token: t.ph });
  assert.strictEqual(twice.body.confirmed, 0);
  assert.strictEqual(mailsTo('kristine.sanlorenzo@unc.edu.ph').length, leadBefore + 1, 'confirming again sends nothing');
  const other = rows.find((r) => r.course_code !== 'BIT313L' && r.faculty_id);
  const edited = await api('PUT', `/api/course-assignments/${other.co_assign_id}`, { token: t.ph, body: { sections: ['BSIT 3C'] } });
  assert.strictEqual(edited.status, 200);
  assert.ok(edited.body.carry_confirmed_at, 'editing a row confirms it');
  const all = await api('POST', '/api/course-assignments/carry-over/confirm', { token: t.ph, body: { academic_period_id: pid, program_id: 1 } });
  assert.strictEqual(all.status, 200);
  assert.strictEqual(all.body.confirmed, rows.length - 2);
  assert.strictEqual((await carried205.reload()).carry_notified_at, null, 'an Unassigned row notifies nobody');
  const state = await api('GET', `/api/course-assignments/carry-over?academic_period_id=${pid}&program_id=1`, { token: t.ph });
  assert.strictEqual(state.body.pending, 0);
  pass('The Program Head confirms one row, by editing, or all; faculty are told only then, once per row');

  // E. No source term: blank, plus "Copy from a previous term".
  const second = await api('POST', '/api/academic-periods', { token: t.vpaa, body: { school_year: '2027-2028', semester: '2nd Semester' } });
  assert.strictEqual(second.status, 201);
  created.push(second.body.academic_period_id);
  assert.strictEqual(await db.CourseOfferingAssignment.count({ where: { academic_period_id: second.body.academic_period_id } }), 0, 'starts blank');
  const noSrc = await api('GET', `/api/course-assignments/carry-over?academic_period_id=${second.body.academic_period_id}&program_id=1`, { token: t.ph });
  assert.strictEqual(noSrc.body.state, 'no_source');
  const wrongSem = await api('POST', '/api/course-assignments/carry-over', { token: t.ph, body: { academic_period_id: second.body.academic_period_id, program_id: 1, source_period_id: demo.academic_period_id } });
  assert.strictEqual(wrongSem.status, 400, 'only a past term of the same semester can be the source');
  pass('No same-semester term last school year: the table starts blank (state no_source)');

  const later = await api('POST', '/api/academic-periods', { token: t.vpaa, body: { school_year: '2029-2030', semester: '1st Semester' } });
  created.push(later.body.academic_period_id);
  const lpid = later.body.academic_period_id;
  assert.strictEqual(await db.CourseOfferingAssignment.count({ where: { academic_period_id: lpid } }), 0);
  const choices = await api('GET', `/api/course-assignments/carry-over?academic_period_id=${lpid}&program_id=1`, { token: t.ph });
  assert.strictEqual(choices.body.state, 'no_source');
  assert.ok(choices.body.choices.some((c) => c.academic_period_id === demo.academic_period_id), 'past 1st semesters are offered');
  const copy = await api('POST', '/api/course-assignments/carry-over', { token: t.ph, body: { academic_period_id: lpid, program_id: 1, source_period_id: demo.academic_period_id } });
  assert.strictEqual(copy.status, 200, JSON.stringify(copy.body));
  assert.strictEqual(copy.body.state, 'copied');
  assert.strictEqual(await db.CourseOfferingAssignment.count({ where: { academic_period_id: lpid, program_id: 1 } }), sourceRows);
  pass('"Copy from a previous term" copies any past term of the same semester, by the same rules');

  // Leave the demo term current again; the test terms become past terms.
  await api('PUT', `/api/academic-periods/${demo.academic_period_id}`, { token: t.vpaa, body: { is_active: true } });
  await db.AcademicPeriod.update({ status: 'Closed', is_active: false }, { where: { academic_period_id: created } });
}

async function loginAsRole(email, password) {
  return login(email, password);
}

/* ------------------------------------------------------------------------ */

async function run() {
  await db.sequelize.authenticate();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  console.log(`\n[DefenseRevisionsTest] ${baseUrl} (run ${RUN})`);

  try {
    const t = {
      dean: await login('edrian.lait@unc.edu.ph', 'Dean@2026'),
      vpaa: await login('carlos.garcia@unc.edu.ph', 'Vpaa@2026'),
      ph: await login('kristine.sanlorenzo@unc.edu.ph', 'ProgramHead@2026', 'Program Head'),
      instructor: await login('kristine.sanlorenzo@unc.edu.ph', 'ProgramHead@2026', 'Instructor'),
    };
    await part1FacultyId(t);
    await part2Accounts(t);
    await part3ActiveFaculty(t);
    await part4AccessLabels(t);
    await part5EmptyNewTerm(t);
    await part6PastTerms(t);
    await part7CarryOver(t);

    console.log(`\nALL ${passed} DEFENSE REVISION TESTS PASSED\n`);
  } finally {
    server.close();
    await db.sequelize.close();
  }
}

run().catch((err) => {
  console.error('\n[DefenseRevisionsTest FAILED]', err);
  process.exit(1);
});
