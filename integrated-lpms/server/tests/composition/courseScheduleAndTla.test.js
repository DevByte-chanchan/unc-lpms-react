'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  computeCourseScheduleMeta,
  resolveEffectiveWeekHours,
  computeDefaultCoHours,
  normalizeClassPhase,
  resolveActivePhaseGroup,
  FLIPPED_PHASES,
  MODALITY_PHASES,
  ALL_CLASS_PHASES,
} = require('../../utils/courseScheduleHelper');
const { validateSlice } = require('../../controllers/composition/weeklyContentWorkflowController');

test('with-lab course (2 Hrs Lec, 3 Hrs Lab) computes 18 weeks / 90 total hrs / 10 exam hrs / 2+3 Week 1 split', () => {
  const meta = computeCourseScheduleMeta({
    credit: '2 LEC, 1 LAB',
    contact_hrs: '2 Hrs Lec, 3 Hrs Lab',
  });

  assert.equal(meta.courseHasLab, true);
  assert.equal(meta.lecContactHours, 2);
  assert.equal(meta.labContactHours, 3);
  assert.equal(meta.totalWeeklyHours, 5);
  assert.equal(meta.totalSemesterWeeks, 18);
  assert.equal(meta.lecSemesterHours, 36);
  assert.equal(meta.labSemesterHours, 54);
  assert.equal(meta.totalSemesterHours, 90);
  assert.equal(meta.examWeeks, 2);
  assert.equal(meta.examWeekHours, 5);
  assert.equal(meta.totalExamHours, 10);
  assert.equal(meta.netTeachingHours, 80);
  assert.equal(meta.orientationHours, 2);
  assert.equal(meta.co1Week1Hours, 3);
  assert.equal(meta.orientationWeeks, 0.4);

  const co1 = computeDefaultCoHours({ coIndex: 0, weekCount: 4, scheduleMeta: meta });
  const co2 = computeDefaultCoHours({ coIndex: 1, weekCount: 4, scheduleMeta: meta });
  assert.equal(co1.effectiveCoHours, 18);
  assert.equal(co2.effectiveCoHours, 20);
  // Total: Orient (2) + CO1 (18) + CO2 (20) + Midterm (5) + CO3 (20) + CO4 (20) + Final (5) = 90
  assert.equal(meta.orientationHours + co1.effectiveCoHours + co2.effectiveCoHours * 3 + meta.totalExamHours, 90);
});

test('non-lab course (3 Hrs Lec, 0 Hrs Lab and "3 Hrs Lec") computes 18 weeks / 54 total hrs / 6 exam hrs / 1+2 Week 1 split', () => {
  const variants = [
    { credit: '3 LEC, 0 LAB', contact_hrs: '3 Hrs Lec, 0 Hrs Lab' },
    { credit: '3 LEC, 0 LAB', contact_hrs: '3 Hrs Lec' },
    { credit: '3 LEC', contact_hrs: '3 Hrs Lec' },
    { credit: '3 LEC, 0 LAB', contact_hrs: '' },
  ];

  for (const course of variants) {
    const meta = computeCourseScheduleMeta(course);
    assert.equal(meta.courseHasLab, false, `expected courseHasLab=false for ${JSON.stringify(course)}`);
    assert.equal(meta.lecContactHours, 3);
    assert.equal(meta.labContactHours, 0);
    assert.equal(meta.totalWeeklyHours, 3);
    assert.equal(meta.totalSemesterWeeks, 18);
    assert.equal(meta.lecSemesterHours, 54);
    assert.equal(meta.labSemesterHours, 0);
    assert.equal(meta.totalSemesterHours, 54);
    assert.equal(meta.examWeeks, 2);
    assert.equal(meta.examWeekHours, 3);
    assert.equal(meta.totalExamHours, 6);
    assert.equal(meta.netTeachingHours, 48);
    assert.equal(meta.orientationHours, 1);
    assert.equal(meta.co1Week1Hours, 2);
    assert.equal(meta.orientationWeeks, 0.33);

    const co1 = computeDefaultCoHours({ coIndex: 0, weekCount: 4, scheduleMeta: meta });
    const co2 = computeDefaultCoHours({ coIndex: 1, weekCount: 4, scheduleMeta: meta });
    assert.equal(co1.effectiveCoHours, 11);
    assert.equal(co2.effectiveCoHours, 12);
    // Total: Orient (1) + CO1 (11) + CO2 (12) + Midterm (3) + CO3 (12) + CO4 (12) + Final (3) = 54
    assert.equal(meta.orientationHours + co1.effectiveCoHours + co2.effectiveCoHours * 3 + meta.totalExamHours, 54);
  }
});

test('non-lab week hours override stale 5.0 Week DB rows using authoritative course contact hours', () => {
  const nonLabMeta = computeCourseScheduleMeta({
    credit: '3 LEC, 0 LAB',
    contact_hrs: '3 Hrs Lec, 0 Hrs Lab',
  });

  // Even if DB Weeks.hours has stale 5.0 from legacy scaffolding, effective hours use 3 hrs/wk
  assert.equal(
    resolveEffectiveWeekHours({ weekHours: 5.0, scheduleMeta: nonLabMeta, isOrientation: true, isFirstWeekOfCourse: true }),
    1
  );
  assert.equal(
    resolveEffectiveWeekHours({ weekHours: 5.0, scheduleMeta: nonLabMeta, isOrientation: false, isFirstWeekOfCourse: true }),
    2
  );
  assert.equal(
    resolveEffectiveWeekHours({ weekHours: 5.0, scheduleMeta: nonLabMeta, isOrientation: false, isFirstWeekOfCourse: false }),
    3
  );
});

test('non-credit 2-hr non-lab course ((2) LEC, 0 LAB) parses cleanly', () => {
  const meta = computeCourseScheduleMeta({
    credit: '(2) LEC, 0 LAB',
    contact_hrs: '2 Hrs Lec',
  });
  assert.equal(meta.courseHasLab, false);
  assert.equal(meta.totalWeeklyHours, 2);
  assert.equal(meta.totalSemesterHours, 36);
  assert.equal(meta.totalExamHours, 4);
  assert.equal(meta.netTeachingHours, 32);
  assert.equal(meta.orientationHours, 1);
  assert.equal(meta.co1Week1Hours, 1);
});

test('course_snapshot provides fallback schedule metadata when catalog course lacks strings', () => {
  const meta = computeCourseScheduleMeta(
    { credit: '', contact_hrs: '' },
    { course_snapshot: JSON.stringify({ credit: '3 LEC, 0 LAB', contact_hrs: '3 Hrs Lec' }) }
  );
  assert.equal(meta.courseHasLab, false);
  assert.equal(meta.totalWeeklyHours, 3);
  assert.equal(meta.orientationHours, 1);
});

test('class phase normalization handles all 5 phases cleanly without substring collisions', () => {
  assert.equal(normalizeClassPhase('preclass'), 'Pre-class');
  assert.equal(normalizeClassPhase('Pre-class'), 'Pre-class');
  assert.equal(normalizeClassPhase('inclass'), 'In-class');
  assert.equal(normalizeClassPhase('In-Class'), 'In-class');
  assert.equal(normalizeClassPhase('postclass'), 'Post-class');
  assert.equal(normalizeClassPhase('Post-class'), 'Post-class');
  assert.equal(normalizeClassPhase('asynchronous'), 'Asynchronous');
  assert.equal(normalizeClassPhase('Asynchronous'), 'Asynchronous');
  assert.equal(normalizeClassPhase('synchronous'), 'Synchronous');
  assert.equal(normalizeClassPhase('Synchronous'), 'Synchronous');
  assert.equal(ALL_CLASS_PHASES.length, 5);
  assert.deepEqual(resolveActivePhaseGroup([{ class_phase: 'preclass' }]), FLIPPED_PHASES);
  assert.deepEqual(resolveActivePhaseGroup([{ class_phase: 'asynchronous' }]), MODALITY_PHASES);
});

function makeValidSubtopics(minutes) {
  return [
    {
      topic_id: 1,
      title: 'Core Subtopic',
      estimated_minutes: minutes,
      topic: { topic_id: 1, title: 'Core Topic' },
    },
  ];
}

function makeValidRefs() {
  return [{ reference: { type: 'Textbook', title: 'Primary Textbook' } }];
}

function makeAssessmentsForFirstTla(tlaId = 1) {
  const map = new Map();
  map.set(tlaId, [{ name: 'Quiz 1', description: 'Short quiz' }]);
  return map;
}

test('validateSlice enforces exact weekly minute budgets for non-lab Orientation (60m), CO1 W1 (120m), and regular week (180m)', () => {
  const validTlas = [
    { tla_id: 1, tla_name: 'Reading', description: 'Read chapter', performed_by: 'S', class_phase: 'asynchronous' },
    { tla_id: 2, tla_name: 'Discussion', description: 'Live lecture', performed_by: 'T', class_phase: 'synchronous' },
  ];

  // Orientation (1 hr = 60 mins)
  const orientOk = validateSlice({
    subtopics: makeValidSubtopics(60),
    tlas: validTlas,
    assessmentsByTlaId: makeAssessmentsForFirstTla(1),
    weeklyRefs: makeValidRefs(),
    budgetHours: 1,
  });
  assert.equal(orientOk.isValid, true);
  assert.equal(orientOk.budgetMinutes, 60);

  const orientWrong = validateSlice({
    subtopics: makeValidSubtopics(120),
    tlas: validTlas,
    assessmentsByTlaId: makeAssessmentsForFirstTla(1),
    weeklyRefs: makeValidRefs(),
    budgetHours: 1,
  });
  assert.equal(orientWrong.isValid, false);
  assert.ok(orientWrong.invalidColumns.includes('Topics'));

  // CO1 Week 1 (2 hrs = 120 mins)
  const co1W1Ok = validateSlice({
    subtopics: makeValidSubtopics(120),
    tlas: validTlas,
    assessmentsByTlaId: makeAssessmentsForFirstTla(1),
    weeklyRefs: makeValidRefs(),
    budgetHours: 2,
  });
  assert.equal(co1W1Ok.isValid, true);
  assert.equal(co1W1Ok.budgetMinutes, 120);

  // Regular non-lab week (3 hrs = 180 mins)
  const regWeekOk = validateSlice({
    subtopics: makeValidSubtopics(180),
    tlas: validTlas,
    assessmentsByTlaId: makeAssessmentsForFirstTla(1),
    weeklyRefs: makeValidRefs(),
    budgetHours: 3,
  });
  assert.equal(regWeekOk.isValid, true);
  assert.equal(regWeekOk.budgetMinutes, 180);
});

test('validateSlice allows either consistent TLA phase set (Pre/In/Post OR Async/Sync) for any course and rejects mixed/incomplete sets', () => {
  const flippedTlas = [
    { tla_id: 1, tla_name: 'Pre-reading', description: 'Prep', performed_by: 'S', class_phase: 'preclass' },
    { tla_id: 2, tla_name: 'Lecture', description: 'Discuss', performed_by: 'T', class_phase: 'inclass' },
    { tla_id: 3, tla_name: 'Reflection', description: 'Reflect', performed_by: 'S', class_phase: 'postclass' },
  ];
  const modalityTlas = [
    { tla_id: 1, tla_name: 'Self-paced Video', description: 'Watch', performed_by: 'S', class_phase: 'asynchronous' },
    { tla_id: 2, tla_name: 'Live Seminar', description: 'Discuss', performed_by: 'T', class_phase: 'synchronous' },
  ];

  // Both sets pass regardless of budget (3 hrs non-lab or 5 hrs lab)
  assert.equal(
    validateSlice({
      subtopics: makeValidSubtopics(180),
      tlas: flippedTlas,
      assessmentsByTlaId: makeAssessmentsForFirstTla(1),
      weeklyRefs: makeValidRefs(),
      budgetHours: 3,
    }).isValid,
    true
  );

  assert.equal(
    validateSlice({
      subtopics: makeValidSubtopics(300),
      tlas: modalityTlas,
      assessmentsByTlaId: makeAssessmentsForFirstTla(1),
      weeklyRefs: makeValidRefs(),
      budgetHours: 5,
    }).isValid,
    true
  );

  // Incomplete Pre/In/Post (missing Post-class) fails
  const missingPost = validateSlice({
    subtopics: makeValidSubtopics(180),
    tlas: flippedTlas.slice(0, 2),
    assessmentsByTlaId: makeAssessmentsForFirstTla(1),
    weeklyRefs: makeValidRefs(),
    budgetHours: 3,
  });
  assert.equal(missingPost.isValid, false);
  assert.ok(missingPost.issues.tlas.some((m) => m.includes('Post-class')));

  // Incomplete Async/Sync (missing Synchronous) fails
  const missingSync = validateSlice({
    subtopics: makeValidSubtopics(180),
    tlas: modalityTlas.slice(0, 1),
    assessmentsByTlaId: makeAssessmentsForFirstTla(1),
    weeklyRefs: makeValidRefs(),
    budgetHours: 3,
  });
  assert.equal(missingSync.isValid, false);
  assert.ok(missingSync.issues.tlas.some((m) => m.includes('Synchronous')));

  // Mixing Pre-class with Synchronous fails consistency check
  const mixed = validateSlice({
    subtopics: makeValidSubtopics(180),
    tlas: [
      { tla_id: 1, tla_name: 'Prep', description: 'Read', performed_by: 'S', class_phase: 'preclass' },
      { tla_id: 2, tla_name: 'Live', description: 'Meet', performed_by: 'T', class_phase: 'synchronous' },
    ],
    assessmentsByTlaId: makeAssessmentsForFirstTla(1),
    weeklyRefs: makeValidRefs(),
    budgetHours: 3,
  });
  assert.equal(mixed.isValid, false);
  assert.ok(mixed.issues.tlas.some((m) => m.includes('Pre-class / In-class / Post-class')));
});
