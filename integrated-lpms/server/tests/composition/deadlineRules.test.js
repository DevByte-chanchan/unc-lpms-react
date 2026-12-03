'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  subtractCalendarDays,
  deriveLearningPlanDeadline,
  deriveTosDeadline,
  computeTermDeadlines,
  isDeadlineOverdue,
} = require('../../utils/deadlineHelper');

test('Learning Plan deadline is 1 week (7 days) before classes_start', () => {
  const period = {
    classes_start: '2026-08-10',
    midterm_exam: '2026-10-05',
    final_exam: '2026-12-07',
  };
  const lp = deriveLearningPlanDeadline(period);
  assert.equal(lp.deadlineDate, '2026-08-03');
  assert.equal(lp.deadline, new Date('2026-08-03T23:59:59+08:00').toISOString());
});

test('Learning Plan deadline handles month and year rollovers cleanly', () => {
  assert.equal(subtractCalendarDays('2027-01-04', 7), '2026-12-28');
  assert.equal(subtractCalendarDays('2026-03-03', 7), '2026-02-24');
  assert.equal(subtractCalendarDays('2028-03-03', 7), '2028-02-25'); // leap year
});

test('Missing classes_start / exam dates return null deadlines and are never overdue', () => {
  const empty = computeTermDeadlines({});
  assert.equal(empty.learningPlan.deadline, null);
  assert.equal(empty.learningPlan.deadlineDate, null);
  assert.equal(empty.midtermTos.deadline, null);
  assert.equal(empty.finalTos.deadline, null);
  assert.equal(isDeadlineOverdue(empty.learningPlan.deadline, 'Draft'), false);
});

test('TOS deadlines are 7 days before midterm_exam and final_exam, respecting deadline_override', () => {
  const period = {
    classes_start: '2026-08-10',
    midterm_exam: '2026-10-05',
    final_exam: '2026-12-07',
  };
  const mid = deriveTosDeadline(period, 'Midterm');
  const fin = deriveTosDeadline(period, 'Finals');
  assert.equal(mid.deadlineDate, '2026-09-28');
  assert.equal(fin.deadlineDate, '2026-11-30');

  const override = deriveTosDeadline(period, 'Midterm', {
    deadline_override: '2026-10-01T23:59:59+08:00',
  });
  assert.equal(override.deadlineDate, '2026-10-01');
  assert.equal(override.deadline, new Date('2026-10-01T23:59:59+08:00').toISOString());
});

test('Overdue rule: Asia/Manila end-of-day boundary (approved up to deadline day)', () => {
  const { deadline } = deriveLearningPlanDeadline({ classes_start: '2026-08-10' }); // due 2026-08-03

  // 1 second before midnight on deadline day -> NOT overdue
  assert.equal(isDeadlineOverdue(deadline, 'Draft', new Date('2026-08-03T23:59:58+08:00')), false);
  assert.equal(isDeadlineOverdue(deadline, 'Pending', new Date('2026-08-03T23:59:59+08:00')), false);

  // Midnight the next day -> OVERDUE for Draft, Pending, Returned
  const nextDay = new Date('2026-08-04T00:00:00+08:00');
  assert.equal(isDeadlineOverdue(deadline, 'Draft', nextDay), true);
  assert.equal(isDeadlineOverdue(deadline, 'Pending', nextDay), true);
  assert.equal(isDeadlineOverdue(deadline, 'Returned', nextDay), true);
  assert.equal(isDeadlineOverdue('2026-08-03', 'pending', nextDay), true);
});

test('Overdue rule: Approved learning plans and TOS are NOT overdue even after the deadline', () => {
  const { deadline } = deriveLearningPlanDeadline({ classes_start: '2026-08-10' });
  const afterDeadline = new Date('2026-08-10T10:00:00+08:00');

  assert.equal(isDeadlineOverdue(deadline, 'Approved', afterDeadline), false);
  assert.equal(isDeadlineOverdue(deadline, 'approved', afterDeadline), false);
  assert.equal(isDeadlineOverdue(deadline, true, afterDeadline), false);
  assert.equal(isDeadlineOverdue(deadline, false, afterDeadline), true);
});
