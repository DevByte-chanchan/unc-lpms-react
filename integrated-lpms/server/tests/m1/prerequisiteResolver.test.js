'use strict';

/**
 * Prerequisite chips resolve across terms, the curriculum and the catalog
 * (services/prerequisiteResolver.js). Throwaway database unc_lpms_prereq_test, LPMS_DB_TESTS=1.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_prereq_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';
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

test('text requirements split from course codes (no database)', () => {
  const { splitRequisites, CODE_SHAPE } = require('../../services/prerequisiteResolver');
  assert.deepEqual(splitRequisites('BIT111L, BIT112L; 3rd Year Standing'), ['BIT111L', 'BIT112L', '3rd Year Standing']);
  assert.ok(CODE_SHAPE.test('BIT 111L') && CODE_SHAPE.test('MATH311L') && CODE_SHAPE.test('NSTP1k') && CODE_SHAPE.test('BIT-SPE1'));
  assert.ok(!CODE_SHAPE.test('3rd Year Standing') && !CODE_SHAPE.test('4th YR Standing') && !CODE_SHAPE.test('Consent of Instructor'));
});

test('a prerequisite resolves across terms, the curriculum and the catalog', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const { resolveRequisites, referenceCourse } = require('../../services/prerequisiteResolver');
  t.after(() => db.sequelize.close());
  const [[{ name }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(name, TEST_DB);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['Prerequisites', 'ProgramCourseOfferings', 'Courses', 'course_catalog_info', 'curriculum_courses', 'program_curricula', 'Programs', 'Departments', 'academic_periods']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``).catch(() => {});
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  const dept = await db.Department.create({ name: 'SCIS', code: 'SCIS' });
  const program = await db.Program.create({ code: 'BSIT', name: 'BS Information Technology', dept_id: dept.dept_id });
  const first = await db.AcademicPeriod.create({ label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: false, status: 'Closed', sort_order: 1 });
  const second = await db.AcademicPeriod.create({ label: '2nd Semester SY 2026-2027', school_year: '2026-2027', semester: '2nd Semester', is_active: true, status: 'Active', sort_order: 2 });
  const mk = async (no, title, period, prereq) => {
    const c = await db.Course.create({ course_no: no, course_title: title, credit: '2 LEC, 1 LAB', prerequisites_text: prereq || null, semester: 1 });
    if (period) await db.ProgramCourseOffering.create({ course_id: c.course_id, program_id: program.program_id, dept_id: dept.dept_id, academic_period_id: period.academic_period_id, semester: period.semester, school_year: period.school_year });
    return c;
  };
  await mk('BIT111L', 'Introduction to Computing', first);
  const bit121 = await mk('BIT121L', 'Discrete Structures', second, 'BIT111L, BIT211L, MMW, 3rd Year Standing, ZZZ999');
  const cur = await db.ProgramCurriculum.create({ program_id: program.program_id, revision: '04', cmo: 'CMO No. 25 S. 2015' });
  await db.CurriculumCourse.create({ curriculum_id: cur.curriculum_id, course_no: 'BIT211L', course_title: 'Information Management', credit: '2 LEC, 1 LAB', year_level: 2, semester: 1 });
  await db.CurriculumCourse.create({ curriculum_id: cur.curriculum_id, course_no: 'BIT121L', course_title: 'Discrete Structures', year_level: 1, semester: 2, corequisites_text: 'BIT111L' });
  await db.CourseCatalogInfo.create({ program_code: null, course_code: 'MMW', classification: 'GE Core Courses', course_title: 'Mathematics in the Modern World', credit: '3 LEC, 0 LAB' });

  const r = await resolveRequisites({ courseId: bit121.course_id, periodId: second.academic_period_id, programId: program.program_id });
  const by = Object.fromEntries(r.prerequisites.map((p) => [p.code, p]));
  // An earlier term's course: found in that term, opens there.
  assert.equal(by.BIT111L.source, 'other-term');
  assert.equal(by.BIT111L.period.id, first.academic_period_id);
  assert.equal(by.BIT111L.period.writable, false, 'a past term opens view only');
  // In the curriculum only: a read-only page.
  assert.equal(by.BIT211L.source, 'curriculum');
  assert.equal(by.BIT211L.title, 'Information Management');
  const ref = await referenceCourse({ code: 'BIT211L', programId: program.program_id });
  assert.deepEqual([ref.source, ref.course_title, ref.credit, ref.year_lvl], ['curriculum', 'Information Management', '2 LEC, 1 LAB', 'SECOND YEAR']);
  // A GE course: its title from the catalog.
  assert.deepEqual([by.MMW.source, by.MMW.title, by.MMW.credit, by.MMW.shared], ['catalog', 'Mathematics in the Modern World', '3 LEC, 0 LAB', true]);
  // Text is not a link; an unknown code is "not in the system".
  const text = r.prerequisites.find((p) => p.code === '3rd Year Standing');
  assert.equal(text.kind, 'text');
  assert.equal(by.ZZZ999.source, 'none');
  // Co-requisites from the curriculum.
  assert.deepEqual(r.corequisites.map((p) => [p.code, p.source]), [['BIT111L', 'other-term']]);

  // "None": no prerequisites.
  const none = await mk('BIT112L', 'Fundamentals of Programming', second, 'None');
  assert.equal((await resolveRequisites({ courseId: none.course_id, periodId: second.academic_period_id, programId: program.program_id })).none, true);
});
