'use strict';

/**
 * Curriculum revisions (services/curriculumService.js): the mapping rules are pure;
 * the revisions, the per-term mapping and each year level's courses run against a
 * throwaway database (unc_lpms_curricula_test) when LPMS_DB_TESTS=1.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_curricula_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';

const { shiftMapping, mappingForNewRevision } = require('../../services/curriculumService');

test('a new revision starts at 1st Year and moves up one year level each school year', () => {
  let map = mappingForNewRevision({ 1: 4, 2: 4, 3: 4, 4: 4 }, 5, 4);
  assert.deepEqual(map, { 1: 5, 2: 4, 3: 4, 4: 4 });
  map = shiftMapping(map);
  assert.deepEqual(map, { 1: 5, 2: 5, 3: 4, 4: 4 });
  map = shiftMapping(map);
  assert.deepEqual(map, { 1: 5, 2: 5, 3: 5, 4: 4 });
  map = shiftMapping(map);
  assert.deepEqual(map, { 1: 5, 2: 5, 3: 5, 4: 5 }, 'the old revision is no longer used');
  assert.deepEqual(mappingForNewRevision({}, 5, 4), { 1: 5, 2: 4, 3: 4, 4: 4 });
});

const SERVER = path.resolve(__dirname, '..', '..');
function prepareDatabase() {
  if (process.env.LPMS_DB_TESTS !== '1') return 'database tests are off (set LPMS_DB_TESTS=1 to run them)';
  try {
    execFileSync(process.execPath, ['migrate.js'], { cwd: SERVER, env: { ...process.env, DB_NAME: TEST_DB }, stdio: 'pipe', timeout: 180000 });
    return null;
  } catch (err) {
    return `no test database (${String(err.stderr || err.message).split('\n').find((l) => l.trim()) || 'MySQL not reachable'})`;
  }
}
const skip = prepareDatabase();

const row = (no, title, year, sem, credit = '3 LEC, 0 LAB') => ({ course_no: no, course_title: title, credit, contact_hrs: '3 Hrs Lec', year_lvl: ['', 'FIRST YEAR', 'SECOND YEAR', 'THIRD YEAR', 'FOURTH YEAR'][year], semester: sem });

test('two revisions side by side; each year level shows its own revision\'s courses', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const cs = require('../../services/curriculumService');
  const { listTermCourses } = require('../../services/courseTermService');
  t.after(() => db.sequelize.close());
  const [[{ name }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(name, TEST_DB);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['curriculum_year_levels', 'curriculum_courses', 'program_curricula', 'CourseOfferingAssignments', 'ProgramCourseOfferings', 'Prerequisites', 'Courses', 'Programs', 'Departments', 'academic_periods']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``);
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  const term = await db.AcademicPeriod.create({ label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1 });
  const dept = await db.Department.create({ name: 'SCIS', code: 'SCIS' });
  const program = await db.Program.create({ code: 'BSIT', name: 'BSIT', dept_id: dept.dept_id });

  // Rev 4 for every year level.
  const rev4 = await cs.recordRevision({ programId: program.program_id, header: { revision: '04', cmo: 'CMO No. 25 s. 2015' }, actor: null, filename: 'rev4.pdf',
    rows: [row('BIT111L', 'Intro to Computing', 1, 1), row('MMW', 'Mathematics in the Modern World', 1, 1), row('BIT211L', 'Database 1', 2, 1), row('BIT314L', 'Information Systems', 3, 1), row('BIT411L', 'IAS 2', 4, 1)] });
  assert.equal(rev4.isNew, true);
  await cs.setMapping(program.program_id, term.academic_period_id, { 1: rev4.curriculum.curriculum_id, 2: rev4.curriculum.curriculum_id, 3: rev4.curriculum.curriculum_id, 4: rev4.curriculum.curriculum_id });
  await cs.applyMappingToTerm({ program, period: term });
  let page = await listTermCourses({ periodId: term.academic_period_id, programId: program.program_id });
  assert.deepEqual(page.map((c) => c.course_no).sort(), ['BIT111L', 'BIT211L', 'BIT314L', 'BIT411L', 'MMW']);

  // Rev 5: a different 1st Year course, BIT314L renamed. Rev 4 is kept; only 1st Year moves.
  const rev5 = await cs.recordRevision({ programId: program.program_id, header: { revision: '05', cmo: 'CMO No. 25 s. 2015' }, actor: null, filename: 'rev5.pdf',
    rows: [row('BIT110L', 'Computing Essentials', 1, 1, '2 LEC, 1 LAB'), row('BIT211L', 'Database 1', 2, 1), row('BIT314L', 'Intelligent Systems', 3, 1), row('BIT411L', 'IAS 2', 4, 1)] });
  assert.equal(rev5.isNew, true);
  assert.equal(await db.ProgramCurriculum.count({ where: { program_id: program.program_id } }), 2);
  assert.equal(await db.CurriculumCourse.count({ where: { curriculum_id: rev4.curriculum.curriculum_id } }), 5, 'Rev 4 untouched');
  const map = cs.mappingForNewRevision(await cs.mappingOf(program.program_id, term.academic_period_id), rev5.curriculum.curriculum_id, rev4.curriculum.curriculum_id);
  await cs.setMapping(program.program_id, term.academic_period_id, map);
  const applied = await cs.applyMappingToTerm({ program, period: term, years: [1] });
  assert.deepEqual(applied.archived, ['BIT111L']);
  page = await listTermCourses({ periodId: term.academic_period_id, programId: program.program_id });
  // MMW is a shared GE course: never archived by a Program of Study revision.
  assert.deepEqual(page.map((c) => c.course_no).sort(), ['BIT110L', 'BIT211L', 'BIT314L', 'BIT411L', 'MMW']);
  assert.equal(page.find((c) => c.course_no === 'BIT110L').credit, '2 LEC, 1 LAB', '1st Year details from Rev 5');
  assert.equal(page.find((c) => c.course_no === 'BIT314L').course_title, 'Information Systems', '3rd Year stays on Rev 4');
  const summary = (await cs.curriculaFor(program.program_id, term.academic_period_id)).summary;
  assert.deepEqual(summary.map((g) => [g.years, g.revision]), [['1st Year', 'Rev 5'], ['2nd–4th Year', 'Rev 4']]);

  // The next school year: Rev 5 moves up to 2nd Year (and the 2nd Semester keeps the 1st's mapping).
  const next = await db.AcademicPeriod.create({ label: '1st Semester SY 2027-2028', school_year: '2027-2028', semester: '1st Semester', is_active: false, status: 'Upcoming', sort_order: 2 });
  const shifted = await cs.ensureMapping(program.program_id, next);
  assert.deepEqual(shifted, { 1: rev5.curriculum.curriculum_id, 2: rev5.curriculum.curriculum_id, 3: rev4.curriculum.curriculum_id, 4: rev4.curriculum.curriculum_id });
  const second = await db.AcademicPeriod.create({ label: '2nd Semester SY 2027-2028', school_year: '2027-2028', semester: '2nd Semester', is_active: false, status: 'Closed', sort_order: 3 });
  assert.deepEqual(await cs.ensureMapping(program.program_id, second), shifted);
});
