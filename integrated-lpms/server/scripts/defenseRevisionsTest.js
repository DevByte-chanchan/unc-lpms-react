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

async function login(email, password) {
  const r = await api('POST', '/api/auth/login', { body: { email, password } });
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
  assert.ok(seeded.body.some((f) => f.faculty_no === 'FAC-0001'), 'seeded faculty have sample IDs');
  pass('Faculty list is searchable by Faculty ID; seeded rows have sample IDs');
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
      dean: await login('sophia.sterling@unc.edu.ph', 'Dean@2026'),
      vpaa: await login('carlos.garcia@unc.edu.ph', 'Vpaa@2026'),
      ph: await login('olivia.vance@unc.edu.ph', 'ProgramHead@2026'),
      instructor: await login('monica.norton@unc.edu.ph', 'Instructor@2026'),
    };
    await part1FacultyId(t);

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
