'use strict';

/**
 * utils/m1/programOfStudyWorkbook.js on the registrar's real files
 * (server/seeders/data/program-of-study): classification per course from the
 * "(4)Course Grouping" sheets, description from the "(6)Course Description"
 * sheets, titles from the curriculum.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  parseProgramOfStudyWorkbook, parseProgramOfStudy, readDocxTables, readWorkbookSheets,
  parseCourseGrouping, parseCourseDescriptions, groupLabel, codeKey,
} = require('../../utils/m1/programOfStudyWorkbook');

const DIR = path.join(__dirname, '..', '..', 'seeders', 'data', 'program-of-study');
const file = (f) => path.join(DIR, f);
const byCode = (r) => new Map(r.courses.map((c) => [codeKey(c.course_code), c]));

test('BSIT Rev 2: counts per group, the known courses and descriptions', () => {
  const r = parseProgramOfStudyWorkbook(file('Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx'), { filename: 'Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx' });
  assert.equal(r.revision, '04');
  assert.equal(r.program_title, 'BS Information Technology');
  assert.deepEqual(r.counts.byGroup, {
    'GE Core Courses': 8, 'Mandatory GE': 1, 'GE Electives': 3, 'Common Courses': 6, 'Professional Courses': 15,
    'Professional Electives': 5, 'Additional Professional/Domain Courses': 6, 'Student Value Add': 1,
    'Physical Education': 4, NSTP: 2, 'Social Arts': 2,
  });
  assert.equal(r.counts.courses, 53);
  assert.deepEqual(r.noGroup, []);
  assert.deepEqual(r.noDescription, ['BIT-SPE1', 'BIT-SPE2', 'BIT-SPE3']);

  const m = byCode(r);
  const hci = m.get('BIT313L');
  assert.equal(hci.group, 'Professional Courses');
  assert.equal(hci.parent_group, null);
  assert.match(hci.description, /^This course is to enable students acquire the knowledge/);
  const mmw = m.get('MMW');
  assert.equal(mmw.group, 'GE Core Courses');
  assert.equal(mmw.parent_group, 'General Education');
  assert.match(mmw.description, /^This course deals with nature of mathematics/);
  // Title from the curriculum, not the description sheet ("Introduction to Programming").
  assert.equal(m.get('BIT111L').title, 'Introduction to Computing');
  // PE1 in the description sheet is PE1k; NSTP's title-only line goes to both NSTP courses.
  assert.match(m.get('PE1K').description, /health and skill related fitness/);
  assert.match(m.get('NSTP1K').description, /^The course consists of lectures/);
  assert.equal(m.get('NSTP2K').description, m.get('NSTP1K').description);
  // Several description versions: the one whose title matches the curriculum wins.
  assert.equal(m.get('BIT314L').title, 'Information Systems');
  assert.match(m.get('BIT314L').description, /^This course introduces the student to concepts and fundamentals of Information Systems/);
  // Whole text kept, whitespace normalised.
  assert.ok(m.get('UTS').description.length > 1500);
  assert.doesNotMatch(m.get('UTS').description, /\s{2,}|\n/);
});

test('BSCS Rev 2: both grouping pages are read', () => {
  const r = parseProgramOfStudyWorkbook(file('Rev_2__BSCS___PROGRAM_OF_STUDY.xlsx'));
  assert.equal(r.counts.courses, 54);
  assert.deepEqual(r.counts.byGroup, {
    'GE Core Courses': 8, 'Mandatory GE': 1, 'GE Electives': 3, 'Common Courses': 6, 'Professional Courses': 17,
    'Professional Electives': 3, 'Additional Math Requirement': 1, 'Additional Professional/Domain Courses': 6,
    'Student Value Add': 1, 'Physical Education': 4, NSTP: 2, 'Social Arts': 2,
  });
  const m = byCode(r);
  assert.equal(m.get('BCS216L').group, 'Professional Courses');
  assert.match(m.get('BCS216L').description, /^This course deals with the principles of probability/);
  assert.equal(m.get('MATH311L').group, 'Additional Math Requirement');
  assert.deepEqual(r.noDescription, ['BCS-SPE1', 'BCS-SPE2', 'BCS-SPE3']);
});

test('ACT Rev 2: its own groups, a description cut by a page', () => {
  const r = parseProgramOfStudyWorkbook(file('Rev_2__ACT___PROGRAM_OF_STUDY_1.xlsx'));
  assert.equal(r.counts.courses, 29);
  assert.deepEqual(r.counts.byGroup, {
    'GE Core Courses': 4, 'Mandatory GE': 1, 'GE Electives': 2, 'Core Computing Courses': 5, 'Specialization Courses': 7,
    'Professional Issues in Computing': 1, Internship: 1, 'Physical Education': 4, NSTP: 2, 'Social Arts': 2,
  });
  assert.equal(r.counts.withDescription, 29);
  const m = byCode(r);
  assert.equal(m.get('ACT224L').group, 'Internship');
  assert.match(m.get('ACT224L').description, /^This course is the culmination of the students/);
  assert.match(m.get('NSTP1K').description, /^A program aimed at enhancing civic consciousness/);
  assert.ok(m.get('UTS').description.length > 1500);
});

test('BLIS: the combined workbook\'s grouping sheet and the .docx agree', async () => {
  const sheets = readWorkbookSheets(file('PROGRAM_OF_STUDY.xlsx'));
  const blis = parseCourseGrouping(sheets.find((s) => s.name === 'BLIS').rows);
  assert.equal(blis.length, 53);
  const docx = parseProgramOfStudy(await readDocxTables(fs.readFileSync(file('BLIS_CURR_2023.docx'))));
  assert.equal(docx.counts.courses, 53);
  const m = byCode(docx);
  for (const g of blis) assert.equal(m.get(codeKey(g.course_code)).group, g.group, g.course_code);
  assert.equal(m.get('LIS412L').group, 'Library Practice');
  assert.equal(m.get('PATHFIT1').group, 'Physical Education');
  // Word typos: "MATH 311L Statistics", "MMWMathematics in the Modern World".
  assert.match(m.get('MATH311L').description, /^This course studies the fundamental concepts/);
  assert.match(m.get('MMW').description, /^This course deals with nature of mathematics/);
  assert.deepEqual(m.get('LIS312L').prerequisites, ['3rd Yr Standing']);
  assert.deepEqual(m.get('LIS312L').corequisites, ['MATH311L']);
});

test('reading rules on small inputs', () => {
  assert.equal(groupLabel("ADDT'L PROFESSIONAL/DOMAIN COURSES"), 'Additional Professional/Domain Courses');
  assert.equal(groupLabel('INTERNSHIP (min 320 hours)'), 'Internship');
  assert.equal(groupLabel('GE CORE COURSES'), 'GE Core Courses');
  assert.equal(groupLabel('PROFESSIONAL ISSUES IN COMPUTING'), 'Professional Issues in Computing');

  const g = parseCourseGrouping([
    ['COURSES GROUPING', '', '', 'Units'],
    ['GENERAL EDUCATION', '', '', '', '', '6'],
    ['GE CORE COURSES', '', '', '', '3'],
    ['MMW', '', 'Mathematics in the Modern World', '3'],
    ['GE ELECTIVES', '', '', '', '3'],
    ['GEE-LITE', '', 'Living in the IT Era', '3'],
    ['PROFESSIONAL COURSES', '', '', '', '', '3'],
    ['BIT313L', '', 'Human Computer Interaction', '3'],
    ['TOTAL NO. OF UNITS', '', '', '', '', '9'],
    ['BIT999L', '', 'After the total', '3'],
  ]);
  assert.deepEqual(g.map((c) => [c.course_code, c.group, c.parent_group]), [
    ['MMW', 'GE Core Courses', 'General Education'],
    ['GEE-LITE', 'GE Electives', 'General Education'],
    ['BIT313L', 'Professional Courses', null],
  ]);

  // A code on its own line, then "Title | description".
  const d = parseCourseDescriptions([
    ['COURSE DESCRIPTIONS'],
    ['PROFESSIONAL COURSES'],
    ['BIT313L'],
    ['Human Computer Interaction', '  This   course\nis about HCI. '],
    ['BIT314L Information Systems', 'IS text.'],
    ['continuation of BIT314L Information Systems', 'More IS text.'],
  ]);
  assert.deepEqual(d, [
    { code: 'BIT313L', title: 'Human Computer Interaction', description: 'This course is about HCI.', continuation: false },
    { code: 'BIT314L', title: 'Information Systems', description: 'IS text.', continuation: false },
    { code: 'BIT314L', title: 'Information Systems', description: 'More IS text.', continuation: true },
  ]);
});
