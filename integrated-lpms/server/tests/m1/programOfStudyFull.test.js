'use strict';

/**
 * The whole Program of Study workbook in one read (utils/m1/programOfStudyWorkbook.js):
 * (3) curriculum with year, semester, units and hours; (1) the side-by-side prospectus;
 * (2) prerequisites and co-requisites; (4) classification; (5) summary of changes;
 * (6) descriptions; (7) course → PO mapping; the header (CMO, revision, effectivity).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  parseProgramOfStudyWorkbook, parseProgramOfStudy, parseProspectusFront, readDocxTables, codeKey, looksLikeProgramOfStudyWorkbook,
} = require('../../utils/m1/programOfStudyWorkbook');

const DIR = path.join(__dirname, '..', '..', 'seeders', 'data', 'program-of-study');
const read = (f) => parseProgramOfStudyWorkbook(path.join(DIR, f), { filename: f });
const perTerm = (r) => {
  const out = {};
  for (const c of r.courses.filter((x) => x.in_curriculum)) {
    const k = `${c.year_level}/${c.semester}`;
    out[k] = (out[k] || 0) + 1;
  }
  return out;
};
const course = (r, code) => r.courses.find((c) => codeKey(c.course_code) === codeKey(code));

test('BSIT Rev 2: every sheet, merged by code', () => {
  const r = read('Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx');
  assert.equal(r.program_name, 'BS Information Technology');
  assert.equal(r.cmo, 'CMO No. 25 S. 2015');
  assert.equal(r.revision, '04');
  assert.equal(r.effectivity, '1st Semester SY 2022-2023');
  assert.equal(r.doc_control_no, 'UNC-RG-CS-02');
  assert.deepEqual(perTerm(r), { '1/1': 8, '1/2': 8, '2/1': 6, '2/2': 7, '3/1': 7, '3/2': 6, '4/1': 6, '4/2': 5 });

  const bit111 = course(r, 'BIT111L');
  assert.equal(bit111.title, 'Introduction to Computing', 'the curriculum title, not the description sheet\'s');
  assert.deepEqual([bit111.year_level, bit111.semester, bit111.lec_units, bit111.lab_units, bit111.total_units, bit111.hrs_per_week], [1, 1, 2, 1, 3, 5]);
  assert.deepEqual(bit111.prerequisites, []);
  assert.equal(bit111.classification, 'Common Courses');
  assert.match(bit111.description, /^This course is an introduction to computer systems/);
  assert.equal(bit111.po_mapping.PO1, 'I');

  const bit213 = course(r, 'BIT213L');
  assert.deepEqual([bit213.year_level, bit213.semester, bit213.lec_units, bit213.lab_units, bit213.total_units], [2, 1, 2, 2, 4]);
  assert.deepEqual(bit213.prerequisites, ['BIT122L']);
  assert.equal(bit213.classification, 'Professional Electives');

  const bit313 = course(r, 'BIT313L');
  assert.deepEqual([bit313.year_level, bit313.semester], [3, 1]);
  assert.deepEqual(bit313.prerequisites, ['BIT222L']);
  assert.equal(bit313.classification, 'Professional Courses');

  const socarts = course(r, 'SOCARTS1');
  assert.equal(socarts.non_credit, true, '"(2)" is non-credit');

  assert.equal(r.summary_of_changes.columns[0], 'CMO Minimum Requirements');
  assert.deepEqual(r.summary_of_changes.rows.find((x) => x.group === 'Total').values, { 'CMO Minimum Requirements': '146', 'UNC 2018 Curriculum': '149', 'Proposed 2022 Curriculum': '153' });
});

test('BSCS and ACT Rev 2', () => {
  const cs = read('Rev_2__BSCS___PROGRAM_OF_STUDY.xlsx');
  assert.equal(cs.revision, '06');
  assert.deepEqual(perTerm(cs), { '1/1': 8, '1/2': 8, '2/1': 7, '2/2': 7, '3/1': 7, '3/2': 6, '4/1': 6, '4/2': 5 });
  const bcs216 = course(cs, 'BCS216L');
  assert.deepEqual([bcs216.year_level, bcs216.semester, bcs216.total_units, bcs216.classification], [2, 1, 3, 'Professional Courses']);
  assert.deepEqual(bcs216.prerequisites, ['BCS121L']);

  const act = read('Rev_2__ACT___PROGRAM_OF_STUDY_1.xlsx');
  assert.equal(act.cmo, 'CMO No. 13 S. 2021');
  assert.deepEqual(perTerm(act), { '1/1': 8, '1/2': 8, '2/1': 6, '2/2': 7 });
  const act224 = course(act, 'ACT224L');
  assert.deepEqual([act224.year_level, act224.semester, act224.total_units, act224.classification], [2, 2, 6, 'Internship']);
});

test('the (1) Prospectus Front puts the two semesters side by side', () => {
  const rows = [
    ['FIRST YEAR'],
    ['FIRST SEMESTER', '', '', '', '', '', '', 'SECOND SEMESTER'],
    ['FG', 'SUBJ ID', 'SUBJECT DESCRIPTION', 'LEC', 'LAB', 'T.U.', '', 'FG', 'SUBJ ID', 'SUBJECT DESCRIPTION', '', '', '', 'LEC', 'LAB', 'T.U.'],
    ['', 'BIT111L', 'Introduction to Computing', '2', '1', '3', '', '', 'BIT121L', 'Discrete Structures', '', '', '', '3', '', '3'],
    ['', 'SOCARTS1', 'The University', '(2)', '', '(2)', '', '', '', '', '', '', '', '', '', ''],
    ['', 'TOTAL', '', '18', '2', '20', '', '', 'TOTAL', '', '', '', '', '18', '2', '20'],
    ['SECOND YEAR'],
    ['FIRST SEMESTER', '', '', '', '', '', '', 'SECOND SEMESTER'],
    ['FG', 'SUBJ ID', 'SUBJECT DESCRIPTION', 'LEC', 'LAB', 'T.U.', '', 'FG', 'SUBJ ID', 'SUBJECT DESCRIPTION', '', '', '', 'LEC', 'LAB', 'T.U.'],
    ['', '', '', '', '', '', '', '', 'RPH', 'Readings in the Philippine History', '', '', '', '3', '', '3'],
  ];
  assert.deepEqual(parseProspectusFront(rows).map((c) => [c.course_code, c.year_level, c.semester, c.lec_units, c.lab_units, c.total_units, c.non_credit]), [
    ['BIT111L', 1, 1, 2, 1, 3, false],
    ['BIT121L', 1, 2, 3, 0, 3, false],
    ['SOCARTS1', 1, 1, 2, 0, 2, true],
    ['RPH', 2, 2, 3, 0, 3, false],
  ]);
  // The real sheet: 53 courses, the same as the curriculum, semesters split right.
  const XLSX = require('xlsx');
  const wb = XLSX.readFile(path.join(DIR, 'Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx'));
  const front = parseProspectusFront(XLSX.utils.sheet_to_json(wb.Sheets['(1)Prospectus Front (For Releas'], { header: 1, defval: '', raw: false }));
  assert.equal(front.length, 53);
  assert.deepEqual(front.filter((c) => c.course_code === 'BIT121L').map((c) => [c.year_level, c.semester]), [[1, 2]]);
});

test('a prospectus version that disagrees with the curriculum is a warning; the curriculum wins', () => {
  const r = read('Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx');
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /^"\(1\)Prospectus Front" differs from the curriculum sheet: it lists PATHFit1 "Movement Competency Training" \(1st Year · 1st Sem\)/);
  assert.match(r.warnings[0], /doesn't list PE1k "PATH-FIT I \(Exercise-Based\)"/);
  assert.match(r.warnings[0], /The curriculum sheet is used\.$/);
  assert.equal(course(r, 'PATHFit1'), undefined, 'the prospectus-only code is not a course');
  assert.equal(course(r, 'PE1k').title, 'PATH-FIT I (Exercise-Based)');
});

test('descriptions are matched by code (the code on its own line, or with the title)', () => {
  const r = parseProgramOfStudy([
    { name: '(3)Curriculum', rows: [
      ['FIRST YEAR'], ['FIRST SEMESTER'],
      ['SUBJ ID', 'SUBJECT DESCRIPTION', 'UNITS', '', '', 'Pre-Requisite(s)', 'Hrs/Week'],
      ['', '', 'LEC', 'LAB', 'TOTAL'],
      ['BIT111L', 'Introduction to Computing', '2', '1', '3', '', '5'],
      ['BIT112L', 'Fundamentals of Programming', '2', '1', '3', 'None', ''],
      ['', 'Total', '4', '2', '6', '', '5'],
    ] },
    { name: '(6)Course Description', rows: [
      ['COURSE DESCRIPTIONS'],
      ['bit 111l'],
      ['Introduction to Programming', 'Computer basics.'],
      ['BIT112L Fundamentals of Programming', 'Problem solving.'],
    ] },
  ]);
  assert.equal(course(r, 'BIT111L').description, 'Computer basics.');
  assert.equal(course(r, 'BIT111L').title, 'Introduction to Computing');
  assert.equal(course(r, 'BIT112L').description, 'Problem solving.');
  assert.equal(course(r, 'BIT112L').hrs_per_week, 5, 'no Hrs/Week: the hours rule (2 + 1 × 3)');
  assert.deepEqual(r.semester_totals['1|1'], { lec: 4, lab: 2, total: 6, hrs: 5 });
});

test('the BLIS .docx: curriculum, prerequisites and co-requisites, header from the page header', async () => {
  const r = parseProgramOfStudy(await readDocxTables(fs.readFileSync(path.join(DIR, 'BLIS_CURR_2023.docx'))), { filename: 'BLIS_CURR_2023.docx' });
  assert.equal(r.program_name, 'Bachelor of Library and Information Science');
  assert.equal(r.cmo, 'CMO No. 24 S. 2015');
  assert.equal(r.revision, '03');
  assert.equal(r.counts.curriculum, 53);
  const lis312 = course(r, 'LIS312L');
  assert.deepEqual([lis312.year_level, lis312.semester, lis312.total_units], [3, 1, 3]);
  assert.deepEqual(lis312.corequisites, ['MATH311L']);
});

test('a Program of Study workbook is told apart from a course list', () => {
  assert.equal(looksLikeProgramOfStudyWorkbook(path.join(DIR, 'Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx')), true);
  assert.equal(looksLikeProgramOfStudyWorkbook(path.join(__dirname, '..', '..', '..', '..', 'sample-uploads', 'sample_courses_bsit_1st_sem.xlsx')), false);
});
