'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  subtractCalendarDays,
  deriveLearningPlanDeadline,
  deriveTosDeadline,
  computeTermDeadlines,
  isDeadlineOverdue,
  isLearningPlanOverdue,
} = require('../../utils/deadlineHelper');

test('Learning Plan schedule: 2wk advance reminder, 1wk submission deadline, classes_start overdue threshold', () => {
  const period = {
    classes_start: '2026-08-10',
    midterm_exam: '2026-10-05',
    final_exam: '2026-12-07',
  };
  const lp = deriveLearningPlanDeadline(period);
  assert.equal(lp.advanceReminderDate, '2026-07-27');
  assert.equal(lp.deadlineDate, '2026-08-03');
  assert.equal(lp.submissionDueDate, '2026-08-03');
  assert.equal(lp.deadline, new Date('2026-08-03T23:59:59+08:00').toISOString());
  assert.equal(lp.classesStartDate, '2026-08-10');
  assert.equal(lp.overdueDate, '2026-08-10');
  assert.equal(lp.overdueAt, new Date('2026-08-10T00:00:00+08:00').toISOString());
});

test('Learning Plan deadline handles month and year rollovers cleanly', () => {
  assert.equal(subtractCalendarDays('2027-01-04', 7), '2026-12-28');
  assert.equal(subtractCalendarDays('2027-01-04', 14), '2026-12-21');
  assert.equal(subtractCalendarDays('2026-03-03', 7), '2026-02-24');
  assert.equal(subtractCalendarDays('2028-03-03', 7), '2028-02-25'); // leap year
});

test('Missing classes_start / exam dates return null deadlines and are never overdue', () => {
  const empty = computeTermDeadlines({});
  assert.equal(empty.learningPlan.deadline, null);
  assert.equal(empty.learningPlan.deadlineDate, null);
  assert.equal(empty.learningPlan.overdueAt, null);
  assert.equal(empty.midtermTos.deadline, null);
  assert.equal(empty.finalTos.deadline, null);
  assert.equal(isLearningPlanOverdue(empty.learningPlan, 'Draft'), false);
  assert.equal(isDeadlineOverdue(empty.midtermTos.deadline, 'Draft'), false);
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

test('Learning Plan overdue rule: 1-week approval window before classes_start is NOT overdue; reaching classes_start IS overdue whether submitted or not', () => {
  const lp = deriveLearningPlanDeadline({ classes_start: '2026-08-10' }); // submit by 2026-08-03, classes start 2026-08-10

  // On submission due date and during the 1-week approval window (up to 1 second before classes_start) -> NOT overdue
  const onSubmitDue = new Date('2026-08-03T23:59:59+08:00');
  const midApprovalWindow = new Date('2026-08-06T12:00:00+08:00');
  const justBeforeClasses = new Date('2026-08-09T23:59:59+08:00');
  for (const t of [onSubmitDue, midApprovalWindow, justBeforeClasses]) {
    assert.equal(isLearningPlanOverdue(lp, 'Draft', t), false);
    assert.equal(isLearningPlanOverdue(lp, 'Pending', t), false);
    assert.equal(isLearningPlanOverdue(lp, 'Returned', t), false);
  }

  // Reached start of classes (2026-08-10 00:00:00+08:00) -> OVERDUE whether submitted (Pending/Returned) or not submitted (Draft)
  const atClassesStart = new Date('2026-08-10T00:00:00+08:00');
  assert.equal(isLearningPlanOverdue(lp, 'Draft', atClassesStart), true);
  assert.equal(isLearningPlanOverdue(lp, 'Pending', atClassesStart), true);
  assert.equal(isLearningPlanOverdue(lp, 'Returned', atClassesStart), true);
  assert.equal(isLearningPlanOverdue('2026-08-10', 'pending', atClassesStart), true);

  // Approved learning plan -> NEVER overdue even after classes start
  assert.equal(isLearningPlanOverdue(lp, 'Approved', atClassesStart), false);
  assert.equal(isLearningPlanOverdue(lp, 'approved', new Date('2026-08-20T10:00:00+08:00')), false);
  assert.equal(isLearningPlanOverdue(lp, true, atClassesStart), false);
});

test('TOS overdue rule: Asia/Manila end-of-day boundary (approved up to TOS deadline day)', () => {
  const { deadline } = deriveTosDeadline({ midterm_exam: '2026-10-05' }, 'Midterm'); // due 2026-09-28

  assert.equal(isDeadlineOverdue(deadline, 'Draft', new Date('2026-09-28T23:59:59+08:00')), false);
  assert.equal(isDeadlineOverdue(deadline, 'Pending', new Date('2026-09-28T23:59:59+08:00')), false);

  const nextDay = new Date('2026-09-29T00:00:00+08:00');
  assert.equal(isDeadlineOverdue(deadline, 'Draft', nextDay), true);
  assert.equal(isDeadlineOverdue(deadline, 'Pending', nextDay), true);
  assert.equal(isDeadlineOverdue(deadline, 'Returned', nextDay), true);
  assert.equal(isDeadlineOverdue(deadline, 'Approved', nextDay), false);
  assert.equal(isDeadlineOverdue(deadline, true, nextDay), false);
});
