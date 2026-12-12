'use strict';

/**
 * Opening the next term early (services/termGuard.js, academicPeriodController).
 * The rules are pure and always tested; the flow runs against a throwaway database
 * (unc_lpms_upcoming_test) when LPMS_DB_TESTS=1.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_upcoming_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';

const { isWritableTerm, hasEnded, coversDate, manilaToday } = require('../../services/termGuard');

test('writable terms: the current and the upcoming one', () => {
  assert.equal(isWritableTerm({ is_active: true, status: 'Active' }), true);
  assert.equal(isWritableTerm({ is_active: false, status: 'Upcoming' }), true);
  assert.equal(isWritableTerm({ is_active: false, status: 'Closed' }), false);
  assert.equal(isWritableTerm(null), false);
});

test('a term has ended the day after its end date (Manila)', () => {
  assert.equal(hasEnded({ end_date: '2026-12-02' }, '2026-12-03'), true);
  assert.equal(hasEnded({ end_date: '2026-12-03' }, '2026-12-03'), false);
  assert.equal(hasEnded({ end_date: null }, '2026-12-03'), false);
  assert.equal(manilaToday(new Date('2026-12-02T17:00:00Z')), '2026-12-03');
});

test('coversDate checks whether today falls within a term date scope', () => {
  assert.equal(coversDate({ start_date: '2026-07-20', end_date: '2027-01-01' }, '2026-12-04'), true);
  assert.equal(coversDate({ start_date: '2026-07-20', end_date: '2026-12-04' }, '2026-12-04'), true);
  assert.equal(coversDate({ start_date: '2026-12-04', end_date: '2027-01-01' }, '2026-12-04'), true);
  assert.equal(coversDate({ start_date: '2026-07-20', end_date: '2026-12-03' }, '2026-12-04'), false);
  assert.equal(coversDate({ start_date: '2026-12-09', end_date: '2027-04-24' }, '2026-12-04'), false);
  assert.equal(coversDate({ start_date: null, end_date: '2027-01-01' }, '2026-12-04'), true);
  assert.equal(coversDate({ start_date: '2026-07-20', end_date: null }, '2026-12-04'), false);
  assert.equal(coversDate(null, '2026-12-04'), false);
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

test('open the next term early; it becomes current at the end date', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const { createPeriod } = require('../../controllers/courseAssignment/academicPeriodController');
  const { pastTermProblem, rollTerms, currentTerm } = require('../../services/termGuard');
  t.after(() => db.sequelize.close());
  const [[{ name }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(name, TEST_DB);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['term_carryovers', 'academic_periods', 'Programs']) await db.sequelize.query(`DELETE FROM \`${table}\``).catch(() => {});
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  const today = manilaToday();
  const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  const vpaa = { user: { user_id: 1, name: 'VPAA', activeRole: 'VPAA', roles: ['VPAA'] } };
  const past = await db.AcademicPeriod.create({ label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: false, status: 'Closed', sort_order: 1, start_date: '2026-06-01', end_date: '2026-10-30' });
  const current = await db.AcademicPeriod.create({ label: '2nd Semester SY 2026-2027', school_year: '2026-2027', semester: '2nd Semester', is_active: true, status: 'Active', sort_order: 2, start_date: today, end_date: plus(30) });

  // The current term hasn't ended: the next one opens as Upcoming, the current stays.
  let r = await call(createPeriod, { ...vpaa, body: { school_year: '2027-2028', semester: '1st Semester', start_date: plus(40), end_date: plus(160) } });
  assert.equal(r.status, 201);
  assert.equal(r.body.status, 'Upcoming');
  assert.equal(r.body.is_active, false);
  assert.equal((await currentTerm()).academic_period_id, current.academic_period_id);
  // Program Heads can write into it; a past term stays read-only.
  assert.equal(await pastTermProblem(r.body.academic_period_id), null);
  assert.equal(await pastTermProblem(current.academic_period_id), null);
  assert.equal((await pastTermProblem(past.academic_period_id)).code, 'PAST_TERM_READ_ONLY');
  // Only one upcoming term.
  const again = await call(createPeriod, { ...vpaa, body: { school_year: '2027-2028', semester: '2nd Semester' } });
  assert.equal(again.status, 409);

  // Before the end date nothing changes; after it, the upcoming term is current.
  assert.deepEqual(await rollTerms(), { closed: null, started: null });
  const rolled = await rollTerms({ now: new Date(Date.now() + 32 * 86400000) });
  assert.equal(rolled.closed, current.label);
  assert.equal(rolled.started.academic_period_id, r.body.academic_period_id);
  await current.reload();
  assert.equal(current.status, 'Closed');
  assert.equal((await currentTerm()).academic_period_id, r.body.academic_period_id);

  // Once the current term has ended, the next one is current right away (and the old one closes).
  const next = await db.AcademicPeriod.findByPk(r.body.academic_period_id);
  await next.update({ end_date: plus(-1) });
  r = await call(createPeriod, { ...vpaa, body: { school_year: '2027-2028', semester: '2nd Semester', start_date: plus(10), end_date: plus(120) } });
  assert.equal(r.status, 201);
  assert.equal(r.body.status, 'Active');
  await next.reload();
  assert.equal(next.status, 'Closed');

  // Extending a closed past term whose end_date is still in the past keeps it Closed.
  const { updatePeriod } = require('../../controllers/courseAssignment/academicPeriodController');
  let u = await call(updatePeriod, { ...vpaa, params: { id: next.academic_period_id }, body: { start_date: plus(-30), end_date: plus(-1) } });
  assert.equal(u.status, 200);
  assert.equal(u.body.status, 'Closed');
  assert.equal(u.body.is_active, false);

  // Extending a closed past term so today falls within [start_date, end_date] reopens it
  // as the Current Term, and moves the newer active term back to Upcoming.
  u = await call(updatePeriod, { ...vpaa, params: { id: next.academic_period_id }, body: { start_date: plus(-30), end_date: plus(20) } });
  assert.equal(u.status, 200);
  assert.equal(u.body.status, 'Active');
  assert.equal(u.body.is_active, true);
  assert.equal(u.body.reopened, true);
  assert.equal((await currentTerm()).academic_period_id, next.academic_period_id);
  const movedNext = await db.AcademicPeriod.findByPk(r.body.academic_period_id);
  assert.equal(movedNext.status, 'Upcoming');
  assert.equal(movedNext.is_active, false);
});
