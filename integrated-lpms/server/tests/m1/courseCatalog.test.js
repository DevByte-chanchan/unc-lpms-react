'use strict';

/**
 * services/courseCatalog.js: which catalog row a course goes to (no database).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCatalogRows, isProgramCourse } = require('../../services/courseCatalog');

const course = (course_code, group, description, parent_group = null) => ({ course_code, title: course_code, group, parent_group, description });
const program = (program_code, courses) => ({ program_code, source_file: `${program_code}.xlsx`, parsed: { revision: '04', courses } });

test('own courses go to the program; shared courses are stored once', () => {
  const rows = buildCatalogRows([
    program('BSIT', [course('BIT313L', 'Professional Courses', 'HCI'), course('MMW', 'GE Core Courses', 'Math', 'General Education')]),
    program('BSCS', [course('BCS216L', 'Professional Courses', 'DS2'), course('MMW', 'GE Core Courses', 'Math', 'General Education')]),
  ]);
  const find = (p, c) => rows.filter((r) => r.program_code === p && r.course_code === c);
  assert.equal(find('BSIT', 'BIT313L').length, 1);
  assert.equal(find('BSCS', 'BCS216L').length, 1);
  assert.equal(find(null, 'MMW').length, 1);
  assert.equal(find(null, 'MMW')[0].classification_group, 'General Education');
  assert.equal(rows.filter((r) => r.course_code === 'MMW').length, 1);
});

test('a shared course the programs disagree on: most programs win the shared row, the rest get their own', () => {
  const rows = buildCatalogRows([
    program('BSIT', [course('MATH311L', 'Additional Professional/Domain Courses', 'Stats')]),
    program('BSCS', [course('MATH311L', 'Additional Math Requirement', 'Stats')]),
    program('BLIS', [course('MATH311L', 'Additional Math Requirement', 'Stats')]),
  ]);
  const math = rows.filter((r) => r.course_code === 'MATH311L');
  assert.deepEqual(math.map((r) => [r.program_code, r.classification]), [
    [null, 'Additional Math Requirement'],
    ['BSIT', 'Additional Professional/Domain Courses'],
  ]);
});

test('program prefixes', () => {
  assert.equal(isProgramCourse('BIT313L', 'BSIT'), true);
  assert.equal(isProgramCourse('bit 313l', 'BSIT'), true);
  assert.equal(isProgramCourse('LIS111L', 'BLIS'), true);
  assert.equal(isProgramCourse('MMW', 'BSIT'), false);
  assert.equal(isProgramCourse('BCS216L', 'BSIT'), false);
});
