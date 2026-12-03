'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  nextTermSpec,
  sameTermIdentity,
  isFinalExamEnded,
  isEarlyNextPeriod,
  pickActiveTerm,
} = require('../../utils/nextTermHelper');
const { isPeriodWritable } = require('../../services/termGuard');

test('nextTermSpec computes 2nd Sem of same SY after 1st Sem', () => {
  const next = nextTermSpec({ school_year: '2026-2027', semester: '1st Semester' });
  assert.deepEqual(next, {
    school_year: '2026-2027',
    semester: '2nd Semester',
    label: '2nd Semester SY 2026-2027',
  });

  const fromNumeric = nextTermSpec({ school_year: '2026-2027', semester: '1' });
  assert.deepEqual(fromNumeric, next);
});

test('nextTermSpec rolls over to 1st Sem of next SY after 2nd Sem or Summer', () => {
  assert.deepEqual(nextTermSpec({ school_year: '2026-2027', semester: '2nd Semester' }), {
    school_year: '2027-2028',
    semester: '1st Semester',
    label: '1st Semester SY 2027-2028',
  });
  assert.deepEqual(nextTermSpec({ school_year: '2026-2027', semester: '2' }), {
    school_year: '2027-2028',
    semester: '1st Semester',
    label: '1st Semester SY 2027-2028',
  });
  assert.deepEqual(nextTermSpec({ school_year: '2026-2027', semester: 'Summer' }), {
    school_year: '2027-2028',
    semester: '1st Semester',
    label: '1st Semester SY 2027-2028',
  });
});

test('sameTermIdentity normalizes semester formats and compares school years', () => {
  assert.equal(
    sameTermIdentity({ school_year: '2026-2027', semester: '2' }, { school_year: '2026-2027', semester: '2nd Semester' }),
    true
  );
  assert.equal(
    sameTermIdentity({ school_year: '2026-2027', semester: '1st Sem' }, { school_year: '2026-2027', semester: '1st Semester' }),
    true
  );
  assert.equal(
    sameTermIdentity({ school_year: '2026-2027', semester: '2nd Semester' }, { school_year: '2025-2026', semester: '2nd Semester' }),
    false
  );
  assert.equal(
    sameTermIdentity({ school_year: '2026-2027', semester: '1st Semester' }, { school_year: '2026-2027', semester: '2nd Semester' }),
    false
  );
});

test('isFinalExamEnded unlocks strictly after the final_exam date', () => {
  const period = { school_year: '2026-2027', semester: '1st Semester', final_exam: '2026-10-23' };
  assert.equal(isFinalExamEnded(period, '2026-10-22'), false);
  assert.equal(isFinalExamEnded(period, '2026-10-23'), false); // still on final exam day
  assert.equal(isFinalExamEnded(period, '2026-10-24'), true);  // day after final exam → unlocked
  assert.equal(isFinalExamEnded(period, '2026-12-03'), true);
  assert.equal(isFinalExamEnded({ school_year: '2026-2027', semester: '1st Semester', final_exam: null }, '2026-12-03'), false);
});

test('pickActiveTerm keeps is_active=true as Current even when an early-open next term exists', () => {
  const past = { academic_period_id: 1, school_year: '2025-2026', semester: '1st Semester', is_active: false, status: 'Closed', sort_order: 1 };
  const current = { academic_period_id: 2, school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 2, final_exam: '2026-10-23' };
  const earlyNext = { academic_period_id: 7, school_year: '2026-2027', semester: '2nd Semester', is_active: false, status: 'Active', sort_order: 7 };

  const active = pickActiveTerm([past, current, earlyNext]);
  assert.equal(active.academic_period_id, 2);

  assert.equal(isEarlyNextPeriod(earlyNext, current), true);
  assert.equal(isEarlyNextPeriod(current, current), false);
  assert.equal(isEarlyNextPeriod(past, current), false);

  assert.equal(isPeriodWritable(current, current), true);
  assert.equal(isPeriodWritable(earlyNext, current), true);
  assert.equal(isPeriodWritable(past, current), false);
});

test('next-term lock progression: locked before final exam → unlocked + new locked option on top after final exam', () => {
  const active = { academic_period_id: 2, school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', final_exam: '2026-10-23' };

  // Before/on final exam: 2nd Sem 2026-2027 is locked
  assert.equal(isFinalExamEnded(active, '2026-10-23'), false);
  const lockedBefore = nextTermSpec(active);
  assert.equal(lockedBefore.label, '2nd Semester SY 2026-2027');

  // Day after final exam: 2nd Sem 2026-2027 unlocks, and 1st Sem 2027-2028 takes over as the new locked option
  assert.equal(isFinalExamEnded(active, '2026-10-24'), true);
  const unlocked = nextTermSpec(active);
  const newLocked = nextTermSpec(unlocked);
  assert.equal(unlocked.label, '2nd Semester SY 2026-2027');
  assert.equal(newLocked.label, '1st Semester SY 2027-2028');
});
