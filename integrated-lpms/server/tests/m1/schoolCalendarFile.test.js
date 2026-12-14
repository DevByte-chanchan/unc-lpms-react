'use strict';

/**
 * The school calendar's file route: upload, then GET /api/school-calendars/:id/file
 * returns the same bytes with the right Content-Type, also after a "restart" that
 * wipes the server's disk (the file is kept in the database, school_calendar_chunks).
 *
 * Runs against an in-memory stand-in for the two tables by default. With
 * LPMS_DB_TESTS=1 it uses a throwaway MySQL/TiDB database, unc_lpms_calendar_test.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const REAL_DB = process.env.LPMS_DB_TESTS === '1';
const TEST_DB = 'unc_lpms_calendar_test';
if (REAL_DB) process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';

const SERVER = path.resolve(__dirname, '..', '..');

function prepareDatabase() {
  if (!REAL_DB) return null;
  try {
    execFileSync(process.execPath, ['migrate.js'], { cwd: SERVER, env: { ...process.env, DB_NAME: TEST_DB }, stdio: 'pipe', timeout: 180000 });
    return null;
  } catch (err) {
    return `no test database (${String(err.stderr || err.message).split('\n').find((l) => l.trim()) || 'MySQL not reachable'})`;
  }
}
const skip = prepareDatabase();

/** The two tables, in memory: enough of Sequelize for services/schoolCalendars.js. */
function fakeTables(db) {
  const calendars = [];
  const chunks = new Map(); // `${id}:${index}` → Buffer
  let nextId = 1;
  const wrap = (r) => r && {
    ...r,
    get: () => ({ ...r }),
    save: async () => {},
  };
  const match = (r, where = {}) => Object.entries(where).every(([k, v]) => r[k] === v);
  db.SchoolCalendar.findOne = async ({ where } = {}) => wrap([...calendars].reverse().find((r) => match(r, where)));
  db.SchoolCalendar.findByPk = async (id) => wrap(calendars.find((r) => r.school_calendar_id === Number(id)));
  db.SchoolCalendar.create = async (vals) => {
    if (calendars.some((r) => r.sha256 === vals.sha256)) {
      const e = new Error('dup'); e.name = 'SequelizeUniqueConstraintError'; throw e;
    }
    const row = { ...vals, school_calendar_id: nextId++, createdAt: new Date() };
    calendars.push(row);
    return wrap(row);
  };
  db.SchoolCalendarChunk.sync = async () => {};
  db.SchoolCalendarChunk.destroy = async ({ where }) => {
    for (const k of [...chunks.keys()]) if (k.startsWith(where.school_calendar_id + ':')) chunks.delete(k);
  };
  db.SchoolCalendarChunk.create = async ({ school_calendar_id: id, chunk_index: i, data }) => {
    chunks.set(`${id}:${i}`, Buffer.from(data));
  };
  db.SchoolCalendarChunk.findAll = async ({ where }) => [...chunks.entries()]
    .filter(([k]) => k.startsWith(where.school_calendar_id + ':'))
    .map(([k, data]) => ({ chunk_index: Number(k.split(':')[1]), data }))
    .sort((a, b) => a.chunk_index - b.chunk_index);
  db.SchoolCalendarChunk.count = async ({ where }) => [...chunks.keys()].filter((k) => k.startsWith(where.school_calendar_id + ':')).length;
  db.sequelize.transaction = async (fn) => fn({});
}

/** A fresh server process's modules and an empty disk, as after a redeploy. */
async function boot() {
  for (const mod of ['services/schoolCalendars', 'controllers/courseAssignment/documentReadingController']) {
    delete require.cache[require.resolve(path.join(SERVER, mod))];
  }
  process.env.SCHOOL_CALENDAR_STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lpms-cal-disk-'));
  const express = require('express');
  const { uploadCalendar } = require('../../middleware/upload');
  const ctl = require('../../controllers/courseAssignment/documentReadingController');
  const { CALENDAR_2026_ROWS } = require('./fixtures/schoolCalendar2026Rows');
  const app = express();
  app.locals.calendarAiReader = async () => CALENDAR_2026_ROWS; // the picture's "AI" reading
  app.use((req, _res, next) => { req.user = { user_id: 1 }; next(); });
  app.post('/api/school-calendars', uploadCalendar, ctl.uploadCalendar);
  app.get('/api/school-calendars/:id/file', ctl.calendarFile);
  app.use((err, _req, res, _next) => res.status(500).json({ error: err.message }));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const disk = process.env.SCHOOL_CALENDAR_STORAGE_DIR;
  const close = () => new Promise((r) => server.close(r)).then(() => fs.rmSync(disk, { recursive: true, force: true }));
  return { base, close, disk };
}

async function upload(base, name, type, bytes) {
  const fd = new FormData();
  fd.append('file', new Blob([bytes], { type }), name);
  fd.append('school_year', '2026-2027');
  const res = await fetch(`${base}/api/school-calendars`, { method: 'POST', body: fd });
  return { status: res.status, body: await res.json() };
}

async function getFile(base, id) {
  const res = await fetch(`${base}/api/school-calendars/${id}/file`);
  const type = res.headers.get('content-type');
  const bytes = Buffer.from(await res.arrayBuffer());
  return { status: res.status, type, bytes };
}

test('calendar file route: upload a JPG and a PDF, survive a restart that wipes the disk', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  if (REAL_DB) {
    t.after(() => db.sequelize.close());
    await db.sequelize.query('DELETE FROM school_calendar_chunks');
    await db.sequelize.query('DELETE FROM school_calendars');
  } else {
    fakeTables(db);
  }
  const sharp = require('sharp');
  const { makeCalendarPdf } = require('./fixtures/makeCalendarPdf');
  const { CHUNK_BYTES } = require('../../services/schoolCalendars');

  // A noisy JPG, so it is larger than one part and is kept in several rows.
  const w = 900; const h = 700;
  const jpg = await sharp(crypto.randomBytes(w * h * 3), { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
  assert.ok(jpg.length > CHUNK_BYTES, `the test JPG (${jpg.length} B) should span several parts`);
  const pdf = Buffer.from(await makeCalendarPdf());

  // 1. Upload both.
  let srv = await boot();
  const upJpg = await upload(srv.base, 'SCHOOL CALENDAR.jpg', 'image/jpeg', jpg);
  assert.equal(upJpg.status, 201, JSON.stringify(upJpg.body));
  assert.equal(upJpg.body.mime, 'image/jpeg');
  const upPdf = await upload(srv.base, 'calendar.pdf', 'application/pdf', pdf);
  assert.equal(upPdf.status, 201, JSON.stringify(upPdf.body));
  assert.equal(upPdf.body.mime, 'application/pdf');
  assert.deepEqual(fs.readdirSync(srv.disk), [], 'nothing is written to the server disk');

  const first = await getFile(srv.base, upJpg.body.id);
  assert.equal(first.status, 200);
  assert.equal(first.type, 'image/jpeg');
  assert.ok(first.bytes.equals(jpg));
  await srv.close();

  // 2. "Restart": fresh modules, an empty disk. Both still come back, byte for byte.
  srv = await boot();
  t.after(() => srv.close());
  const jpgAgain = await getFile(srv.base, upJpg.body.id);
  assert.equal(jpgAgain.status, 200);
  assert.equal(jpgAgain.type, 'image/jpeg');
  assert.ok(jpgAgain.bytes.equals(jpg));
  const pdfAgain = await getFile(srv.base, upPdf.body.id);
  assert.equal(pdfAgain.status, 200);
  assert.equal(pdfAgain.type, 'application/pdf');
  assert.ok(pdfAgain.bytes.equals(pdf));

  // 3. A lost file: 404 with the message the modal shows. Uploading it again brings it back.
  await db.SchoolCalendarChunk.destroy({ where: { school_calendar_id: upPdf.body.id } });
  const gone = await fetch(`${srv.base}/api/school-calendars/${upPdf.body.id}/file`);
  assert.equal(gone.status, 404);
  assert.equal((await gone.json()).error, 'The calendar file is missing. Please upload it again.');
  const again = await upload(srv.base, 'calendar.pdf', 'application/pdf', pdf);
  assert.equal(again.status, 200);
  assert.equal(again.body.reused, true);
  assert.equal(again.body.id, upPdf.body.id);
  const back = await getFile(srv.base, upPdf.body.id);
  assert.equal(back.status, 200);
  assert.ok(back.bytes.equals(pdf));

  // 4. An unknown id is a 404, not a crash.
  assert.equal((await fetch(`${srv.base}/api/school-calendars/999999/file`)).status, 404);
});
