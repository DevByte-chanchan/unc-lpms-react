'use strict';

/**
 * A term's deadlines (services/termDueDates.js) follow the one rule of utils/deadlineHelper.js:
 * the learning plan is submitted 7 days before Start of classes and is Overdue (unapproved) at
 * Start of classes; the TOS / questionnaire are due 7 days before each exam. Pure rules always;
 * the stored rows against a throwaway database (unc_lpms_duedates_test) when LPMS_DB_TESTS=1.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_duedates_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';

const { dueDateFrom, computeDeadlines, reviewGuidance } = require('../../services/termDueDates');
const { deriveLearningPlanDeadline, deriveTosDeadline } = require('../../utils/deadlineHelper');

const CALENDAR = { classes_start: '2026-08-10', midterm_exam: '2026-10-05', final_exam: '2026-12-07' };

test('N days before the calendar date', () => {
  assert.equal(dueDateFrom('2026-08-10', 7), '2026-08-03');
  assert.equal(dueDateFrom('2026-03-01', 1), '2026-02-28');
  assert.equal(dueDateFrom(null, 7), null);
});

test('the same dates as deadlineHelper: learning plan and TOS 7 days before their anchor', () => {
  const { items, settings } = computeDeadlines(CALENDAR);
  assert.deepEqual(settings, { learning_plan: 7, tos: 7, questionnaire: 7, program_head_review: 7 });
  assert.deepEqual(items.map((i) => [i.item, i.anchor, i.due_date, i.overdue_date]), [
    ['learning_plan', 'start_of_classes', '2026-08-03', '2026-08-10'],
    ['tos_midterm', 'midterm', '2026-09-28', '2026-09-29'],
    ['tos_final', 'final', '2026-11-30', '2026-12-01'],
    ['questionnaire_midterm', 'midterm', '2026-09-28', '2026-09-29'],
    ['questionnaire_final', 'final', '2026-11-30', '2026-12-01'],
  ]);
  assert.equal(items[0].due_date, deriveLearningPlanDeadline(CALENDAR).deadlineDate);
  assert.equal(items[0].overdue_date, deriveLearningPlanDeadline(CALENDAR).overdueDate);
  assert.equal(items[1].due_date, deriveTosDeadline(CALENDAR, 'Midterm').deadlineDate);
  assert.deepEqual(reviewGuidance(items), { submit_by: '2026-08-03', approve_by: '2026-08-09' });
});

test('a missing calendar date gives no due date, and says so', () => {
  const { items } = computeDeadlines({ classes_start: '2026-08-10', midterm_exam: null, final_exam: null });
  const tos = items.find((i) => i.item === 'tos_midterm');
  assert.equal(tos.due_date, null);
  assert.match(tos.missing, /no Midterm exam date/);
  assert.equal(items.find((i) => i.item === 'learning_plan').due_date, '2026-08-03');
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

test('stored per term from the calendar; days are not set per term', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const { termDeadlines, saveTermDeadlines } = require('../../services/termDueDates');
  t.after(() => db.sequelize.close());
  const [[{ name }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(name, TEST_DB);
  await db.sequelize.query('DELETE FROM term_due_dates');
  await db.sequelize.query('DELETE FROM academic_periods');

  const first = await db.AcademicPeriod.create({ label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1, ...CALENDAR });
  let d = await termDeadlines(first.academic_period_id);
  assert.equal(d.items.find((i) => i.item === 'learning_plan').due_date, '2026-08-03');
  assert.equal(await db.TermDueDate.count({ where: { academic_period_id: first.academic_period_id } }), 6);
  await assert.rejects(saveTermDeadlines(first.academic_period_id, { tos: 21 }, null), /one rule/);

  const second = await db.AcademicPeriod.create({ label: '2nd Semester SY 2026-2027', school_year: '2026-2027', semester: '2nd Semester', is_active: false, status: 'Upcoming', sort_order: 2, classes_start: '2027-01-11' });
  d = await termDeadlines(second.academic_period_id);
  assert.equal(d.items.find((i) => i.item === 'learning_plan').due_date, '2027-01-04');
  assert.equal(d.items.find((i) => i.item === 'tos_midterm').due_date, null);

  // The calendar gets its midterm date: the next read has the TOS date, stored.
  await second.update({ midterm_exam: '2027-03-08' });
  d = await termDeadlines(second.academic_period_id);
  assert.equal(d.items.find((i) => i.item === 'tos_midterm').due_date, '2027-03-01');
  const row = await db.TermDueDate.findOne({ where: { academic_period_id: second.academic_period_id, item: 'tos_midterm' } });
  assert.equal(String(row.due_date).slice(0, 10), '2027-03-01');
});
