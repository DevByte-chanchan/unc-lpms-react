'use strict';

// The pure rules of the reminder job (services/reminderService.js). No database: run with node --test.
const test = require('node:test');
const assert = require('node:assert/strict');
const { schoolClock, daysUntil, reminderKindFor, scheduleOf, reminderText } = require('../../services/reminderService');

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
