'use strict';

/**
 * The hours rule (utils/m1/courseNumbers.js): 1 unit = 18 hours a semester;
 * lecture hrs/week = lecture units, lab hrs/week = lab units × 3; exams take 10 hours
 * with a lab and 6 without; hours for topics = total − exam. The Program of Study's
 * Hrs/Week wins and a different value is flagged in the upload preview.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { courseNumbers, fromCourse } = require('../../utils/m1/courseNumbers');
const { checkProgramOfStudy } = require('../../utils/m1/programOfStudyChecks');

test('2 lec + 1 lab: 5 hrs/week, 90 hours, 10 exam, 80 for topics', () => {
  const n = courseNumbers({ lec: 2, lab: 1 });
  assert.deepEqual([n.lec_hrs_week, n.lab_hrs_week, n.hrs_per_week, n.total_hours, n.exam_hours, n.topic_hours], [2, 3, 5, 90, 10, 80]);
  assert.equal(n.hrs_source, 'units');
});

test('3 lec, no lab: 3 hrs/week, 54 hours, 6 exam, 48 for topics', () => {
  const n = courseNumbers({ lec: 3, lab: 0 });
  assert.deepEqual([n.hrs_per_week, n.total_hours, n.exam_hours, n.topic_hours], [3, 54, 6, 48]);
});

test('the Program of Study\'s Hrs/Week is used; a different value is flagged', () => {
  const same = courseNumbers({ lec: 2, lab: 1, hrsPerWeek: 5 });
  assert.equal(same.hrs_mismatch, false);
  const nstp = courseNumbers({ lec: 3, lab: 0, hrsPerWeek: 4 });
  assert.deepEqual([nstp.hrs_per_week, nstp.total_hours, nstp.topic_hours, nstp.hrs_mismatch, nstp.hrs_per_week_rule], [4, 72, 66, true, 3]);
  const checks = checkProgramOfStudy([{
    years_covered: [1], programTotal: null, years: [],
    courses: [
      { code: 'NSTP1k', lec: 3, lab: 0, total: 3, hrs: 4, year: 1, semester: 1, prerequisites: [] },
      { code: 'BIT111L', lec: 2, lab: 1, total: 3, hrs: 5, year: 1, semester: 1, prerequisites: [] },
    ],
  }], { prefixes: ['BIT'], programCode: 'BSIT' });
  assert.match(checks.rows.get('NSTP1K')[0].message, /give 3 hrs\/week .* says 4\. The Program of Study’s 4 is used/);
  assert.equal(checks.rows.get('BIT111L'), undefined);
});

test('stored courses: the hours from their record, else from the units', () => {
  assert.equal(fromCourse({ credit: '2 LEC, 1 LAB', contact_hrs: '2 Hrs Lec, 3 Hrs Lab' }).total_hours, 90);
  assert.equal(fromCourse({ credit: '3 LEC, 0 LAB', contact_hrs: null }).total_hours, 54);
  assert.equal(fromCourse({ credit: 'three units' }), null);
});
