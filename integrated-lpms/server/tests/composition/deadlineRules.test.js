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
  isTosOverdue,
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

test('TOS schedule: 2wk advance reminder, 1wk submission deadline, exam-day overdue threshold, respecting deadline_override', () => {
  const period = {
    classes_start: '2026-08-10',
    midterm_exam: '2026-10-05',
    final_exam: '2026-12-07',
  };
  const mid = deriveTosDeadline(period, 'Midterm');
  const fin = deriveTosDeadline(period, 'Finals');
  assert.equal(mid.advanceReminderDate, '2026-09-21');
  assert.equal(mid.deadlineDate, '2026-09-28');
  assert.equal(mid.submissionDueDate, '2026-09-28');
  assert.equal(mid.examDate, '2026-10-05');
  assert.equal(mid.overdueDate, '2026-10-05');
  assert.equal(mid.overdueAt, new Date('2026-10-05T00:00:00+08:00').toISOString());

  assert.equal(fin.advanceReminderDate, '2026-11-23');
  assert.equal(fin.deadlineDate, '2026-11-30');
  assert.equal(fin.examDate, '2026-12-07');
  assert.equal(fin.overdueDate, '2026-12-07');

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

test('TOS overdue rule: 1-week approval window before exam is NOT overdue; reaching exam day IS overdue whether with instructor or PH/Dean unless approved', () => {
  const tos = deriveTosDeadline({ midterm_exam: '2026-10-05' }, 'Midterm'); // 2wk=Sep 21, submit by Sep 28, exam=Oct 5

  const onSubmitDue = new Date('2026-09-28T23:59:59+08:00');
  const midApprovalWeek = new Date('2026-10-01T12:00:00+08:00');
  const nightBeforeExam = new Date('2026-10-04T23:59:59+08:00');
  for (const t of [onSubmitDue, midApprovalWeek, nightBeforeExam]) {
    assert.equal(isTosOverdue(tos, 'draft', t), false);
    assert.equal(isTosOverdue(tos, 'pending', t), false);
    assert.equal(isTosOverdue(tos, 'returned', t), false);
  }

  // Reached exam day (2026-10-05 00:00:00+08:00) -> OVERDUE if still on instructor (draft/returned) OR with PH/Dean (pending)
  const atExamDay = new Date('2026-10-05T00:00:00+08:00');
  assert.equal(isTosOverdue(tos, 'draft', atExamDay), true);
  assert.equal(isTosOverdue(tos, 'pending', atExamDay), true);
  assert.equal(isTosOverdue(tos, 'returned', atExamDay), true);
  assert.equal(isTosOverdue('2026-10-05', 'pending', atExamDay), true);

  // Approved TOS -> NEVER overdue
  assert.equal(isTosOverdue(tos, 'approved', atExamDay), false);
  assert.equal(isTosOverdue(tos, true, new Date('2026-10-12T10:00:00+08:00')), false);

  // Legacy isDeadlineOverdue helper still works for explicit date checks
  assert.equal(isDeadlineOverdue(tos.deadline, 'draft', new Date('2026-09-29T00:00:00+08:00')), true);
});
