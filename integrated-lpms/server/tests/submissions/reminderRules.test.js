'use strict';

// The pure rules of the reminder job (services/reminderService.js). No database: run with node --test.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  schoolClock,
  daysUntil,
  reminderKindFor,
  scheduleOf,
  reminderText,
  learningPlanReminderWindow,
  buildTwoWeeksAheadNotice,
  buildSubmissionDueUnsubmittedNotice,
  tosReminderWindow,
  buildTosTwoWeeksAheadNotice,
  buildTosSubmissionDueUnsubmittedNotice,
} = require('../../services/reminderService');

test('the school day and hour are Manila time', () => {
  // 23:30 UTC is 7:30 AM the next day in Manila
  assert.deepEqual(schoolClock(new Date('2026-06-11T23:30:00Z'), 'Asia/Manila'), { day: '2026-06-12', hour: 7, weekday: 5 });
});

test('reminders on the schedule days before the due date, then every Nth day overdue', () => {
  const schedule = scheduleOf({ remind_before: '7,3,1,0', overdue_every: 3 });
  assert.equal(reminderKindFor(daysUntil('2026-06-12', '2026-06-05'), schedule), 'before-7');
  assert.equal(reminderKindFor(daysUntil('2026-06-12', '2026-06-12'), schedule), 'due');
  assert.equal(reminderKindFor(daysUntil('2026-06-12', '2026-06-10'), schedule), null, 'two days before is not on the schedule');
  assert.equal(reminderKindFor(daysUntil('2026-06-12', '2026-06-15'), schedule), 'overdue');
  assert.equal(reminderKindFor(-4, schedule), null);
  assert.equal(reminderKindFor(-3, scheduleOf({ remind_before: '7', overdue_every: 0 })), null, 'every 0: no overdue reminders');
  assert.deepEqual(scheduleOf(null), { before: [7, 3, 1, 0], every: 3 }, 'the defaults');
});

test('the words: how long is left, and submit or resubmit', () => {
  assert.equal(reminderText(1, false), 'reminder: submit your learning plan (due tomorrow)');
  assert.equal(reminderText(-1, true), 'reminder: resubmit your learning plan (1 day overdue)');
  assert.equal(reminderText(-5, false), 'reminder: submit your learning plan (5 days overdue)');
});

test('Learning Plan calendar reminders: 2 weeks ahead and 1 week ahead unsubmitted windows', () => {
  // classes_start = 2026-06-15 -> 2wk ahead = 2026-06-01, 1wk submission due = 2026-06-08
  const tooEarly = learningPlanReminderWindow('2026-06-15', '2026-05-31');
  assert.equal(tooEarly.sendTwoWeeksAhead, false);
  assert.equal(tooEarly.sendSubmissionDueUnsubmitted, false);

  const twoWeeks = learningPlanReminderWindow('2026-06-15', '2026-06-01');
  assert.equal(twoWeeks.advanceReminderDate, '2026-06-01');
  assert.equal(twoWeeks.submissionDueDate, '2026-06-08');
  assert.equal(twoWeeks.sendTwoWeeksAhead, true);
  assert.equal(twoWeeks.sendSubmissionDueUnsubmitted, false);

  const dayBeforeDue = learningPlanReminderWindow('2026-06-15', '2026-06-07');
  assert.equal(dayBeforeDue.sendTwoWeeksAhead, true);
  assert.equal(dayBeforeDue.sendSubmissionDueUnsubmitted, false);

  const onDueDay = learningPlanReminderWindow('2026-06-15', '2026-06-08');
  assert.equal(onDueDay.sendTwoWeeksAhead, false);
  assert.equal(onDueDay.sendSubmissionDueUnsubmitted, true);

  const n2wk = buildTwoWeeksAheadNotice({
    courseCode: 'BIT313L',
    classesStartDate: '2026-06-15',
    submissionDueDate: '2026-06-08',
    termLabel: '1st Semester SY 2026-2027',
  });
  assert.match(n2wk.message, /Jun 8, 2026/);
  assert.match(n2wk.message, /Jun 15, 2026/);

  const n1wk = buildSubmissionDueUnsubmittedNotice({
    courseCode: 'BIT313L',
    classesStartDate: '2026-06-15',
    submissionDueDate: '2026-06-08',
    termLabel: '1st Semester SY 2026-2027',
  });
  assert.match(n1wk.message, /not been submitted yet/i);
  assert.match(n1wk.message, /Jun 8, 2026/);
});

test('TOS calendar reminders: 2 weeks before exam (create TOS) and 1 week before exam (submit deadline)', () => {
  // midterm_exam = 2026-10-05 -> 2wk ahead = 2026-09-21, 1wk submission due = 2026-09-28
  const tooEarly = tosReminderWindow('2026-10-05', '2026-09-20', 'Midterm');
  assert.equal(tooEarly.sendTwoWeeksAhead, false);
  assert.equal(tooEarly.sendSubmissionDueUnsubmitted, false);

  const twoWeeks = tosReminderWindow('2026-10-05', '2026-09-21', 'Midterm');
  assert.equal(twoWeeks.advanceReminderDate, '2026-09-21');
  assert.equal(twoWeeks.submissionDueDate, '2026-09-28');
  assert.equal(twoWeeks.sendTwoWeeksAhead, true);
  assert.equal(twoWeeks.sendSubmissionDueUnsubmitted, false);

  const onDueDay = tosReminderWindow('2026-10-05', '2026-09-28', 'Midterm');
  assert.equal(onDueDay.sendTwoWeeksAhead, false);
  assert.equal(onDueDay.sendSubmissionDueUnsubmitted, true);

  const n2wk = buildTosTwoWeeksAheadNotice({
    courseCode: 'BIT205',
    examPeriod: 'Midterm',
    examDate: '2026-10-05',
    submissionDueDate: '2026-09-28',
    termLabel: '1st Semester SY 2026-2027',
  });
  assert.match(n2wk.message, /Sep 28, 2026/);
  assert.match(n2wk.message, /Oct 5, 2026/);

  const n1wk = buildTosSubmissionDueUnsubmittedNotice({
    courseCode: 'BIT205',
    examPeriod: 'Finals',
    examDate: '2026-12-07',
    submissionDueDate: '2026-11-30',
    termLabel: '1st Semester SY 2026-2027',
  });
  assert.match(n1wk.message, /not been submitted yet/i);
  assert.match(n1wk.message, /Nov 30, 2026/);
});
