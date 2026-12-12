'use strict';

/**
 * utils/m1/registrarCourseList.js: the registrar system's Course list → one program
 * per distinct program, with its registrar codes; and the OCR of a screenshot of it
 * (utils/m1/ocrTable.js) on a rendered fixture (fixtures/makeRegistrarCoursesPng.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { groupPrograms, titleCase, splitCourse, normalizeId } = require('../../utils/m1/registrarCourseList');
const { readTableImage } = require('../../utils/m1/ocrTable');
const { closeOcr } = require('../../services/schoolCalendarReader');
const { ROWS, makeRegistrarCoursesPng } = require('./fixtures/makeRegistrarCoursesPng');
const { _test: { REGISTRAR_COLUMNS } } = require('../../controllers/courseAssignment/uploads/programUpload');

const rows = ROWS.map((r, i) => ({ rowNum: i + 1, cells: { no: r[0], id: r[1], course: r[2], description: r[3] } }));
const EXISTING = [
  { program_id: 1, code: 'BSIT', name: 'Bachelor of Science in Information Technology', dept_id: 3 },
  { program_id: 2, code: 'BSCS', name: 'Bachelor of Science in Computer Science', dept_id: 3 },
  { program_id: 3, code: 'ACT', name: 'Associate in Computer Technology', dept_id: 3 },
  { program_id: 4, code: 'BLIS', name: 'Bachelor of Library and Information Science', dept_id: 3 },
];

test('13 rows → 6 programs, with names in title case and the registrar codes under each', () => {
  const { programs, problems } = groupPrograms(rows, EXISTING);
  assert.deepEqual(problems, []);
  assert.deepEqual(programs.map((p) => [p.code, p.name]), [
    ['ACT', 'Associate in Computer Technology'],
    ['BLIS', 'Bachelor of Library and Information Science'],
    ['BSCS', 'Bachelor of Science in Computer Science'],
    ['BSIS', 'Bachelor of Science in Information Systems'],
    ['BSIT', 'Bachelor of Science in Information Technology'],
    ['CTC', '2-Yr Computer Technician Course (NC II)'],
  ]);
  const bsit = programs.find((p) => p.code === 'BSIT');
  assert.deepEqual(bsit.registrar.map((x) => [x.registrar_id, x.registrar_course]), [['OB', 'BSIT-4'], ['KT', 'BSIT-3'], ['FD', 'BSIT-2']]);
  const cs = programs.find((p) => p.code === 'BSCS');
  assert.equal(cs.file_code, 'BSCOMSC');
  assert.equal(cs.mapping, 'name');
  assert.equal(cs.existing.program_id, 2);
  assert.equal(programs.find((p) => p.code === 'BSIS').existing, null);
});

test('BSCOMSC maps to BSCS by the alias list when the names differ', () => {
  const { programs } = groupPrograms([{ rowNum: 1, cells: { id: 'OC', course: 'BSCOMSC-6', description: 'BS Computer Science' } }], EXISTING);
  assert.equal(programs[0].code, 'BSCS');
  assert.equal(programs[0].mapping, 'alias');
});

test('title case, codes and problems', () => {
  assert.equal(titleCase('BACHELOR OF SCIENCE IN INFORMATION TECHNOLOGY'), 'Bachelor of Science in Information Technology');
  assert.equal(titleCase('2-Yr Computer Technician Course (Nc li)'), '2-Yr Computer Technician Course (NC II)');
  assert.deepEqual(splitCourse('bsit 4'), { course: 'BSIT-4', code: 'BSIT', level: '4' });
  assert.deepEqual(splitCourse('BS1T-4'), { course: 'BSIT-4', code: 'BSIT', level: '4' });
  assert.equal(normalizeId('oB'), 'OB');
  const { problems } = groupPrograms([
    { rowNum: 1, cells: { id: 'OB', course: '', description: 'X' } },
    { rowNum: 2, cells: { id: 'OBX', course: 'BSIT-4', description: 'Bachelor Of Science In Information Technology' } },
  ], EXISTING);
  assert.deepEqual(problems.map((p) => [p.rowNum, p.field, Boolean(p.warning)]), [[1, 'Course', false], [2, 'ID', true]]);
});

test('OCR of a screenshot rebuilds the rows by position', { timeout: 120000 }, async () => {
  const png = path.join(os.tmpdir(), `registrar_courses_${process.pid}.png`);
  await makeRegistrarCoursesPng(png);
  try {
    const { rows: read } = await readTableImage(fs.readFileSync(png), REGISTRAR_COLUMNS);
    assert.equal(read.length, 13);
    // Course and Description are read right on every row (title case/NC II is fixed later).
    read.forEach((r, i) => {
      assert.equal(splitCourse(r.cells.course).course, ROWS[i][2], `row ${i + 1} course`);
      assert.equal(titleCase(r.cells.description), titleCase(ROWS[i][3]), `row ${i + 1} description`);
    });
    // A two-character ID OCR gets wrong is flagged low-confidence for the Dean to fix.
    read.forEach((r, i) => {
      if (normalizeId(r.cells.id) !== ROWS[i][1]) assert.ok(r.low.includes('id'), `row ${i + 1}: "${r.cells.id}" is wrong and not flagged`);
    });
    const right = read.filter((r, i) => normalizeId(r.cells.id) === ROWS[i][1]).length;
    assert.ok(right >= 10, `only ${right} of 13 IDs read right`);
    const { programs } = groupPrograms(read.map((r, i) => ({ rowNum: i + 1, cells: r.cells })), EXISTING);
    assert.deepEqual(programs.map((p) => p.code), ['ACT', 'BLIS', 'BSCS', 'BSIS', 'BSIT', 'CTC']);
  } finally {
    fs.rmSync(png, { force: true });
    await closeOcr();
  }
});
