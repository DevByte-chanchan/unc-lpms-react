'use strict';

/**
 * Course Offerings → Bulk Upload with the whole Program of Study workbook
 * (controllers/courseAssignment/uploads/courseUpload.js). Throwaway database
 * unc_lpms_posworkbook_test, LPMS_DB_TESTS=1.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_posworkbook_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';
process.env.CURRICULUM_STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lpms-curriculum-'));

const SERVER = path.resolve(__dirname, '..', '..');
const WORKBOOK = path.join(SERVER, 'seeders', 'data', 'program-of-study', 'Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx');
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

function call(handler, req) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, body }); return this; },
    };
    Promise.resolve(handler(req, res, (err) => (err ? reject(err) : resolve({ status: res.statusCode, body: null })))).catch(reject);
  });
}
const upload = () => {
  const tmp = path.join(os.tmpdir(), `pos-${Date.now()}-${Math.random().toString(36).slice(2)}.xlsx`);
  fs.copyFileSync(WORKBOOK, tmp);
  return [{ path: tmp, originalname: 'Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx', size: fs.statSync(tmp).size }];
};

test('the BSIT workbook: preview, Confirm, Undo; a wrong file gets one clear message', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const { uploadCourses } = require('../../controllers/courseAssignment/uploads/courseUpload');
  const { undoBatch } = require('../../controllers/courseAssignment/importController');
  const { listTermCourses } = require('../../services/courseTermService');
  t.after(() => db.sequelize.close());
  const [[{ name }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(name, TEST_DB);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['import_batches', 'course_pending_terms', 'course_catalog_info', 'curriculum_year_levels', 'curriculum_courses', 'program_curricula', 'CourseOfferingAssignments', 'ProgramCourseOfferings', 'Prerequisites', 'Courses', 'Programs', 'Departments', 'academic_periods', 'Users']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``).catch(() => {});
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  const head = await db.User.create({ name: 'Test Head', email: 'head.pos@unc.edu.ph', password_hash: 'x', roles: ['Program Head'] });
  const dept = await db.Department.create({ name: 'SCIS', code: 'SCIS' });
  const program = await db.Program.create({ code: 'BSIT', name: 'Bachelor of Science in Information Technology', dept_id: dept.dept_id, stakeholder_id: head.user_id });
  const term = await db.AcademicPeriod.create({ label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1 });
  const asHead = { user_id: head.user_id, name: head.name, roles: ['Program Head'], activeRole: 'Program Head' };

  const preview = await call(uploadCourses, { user: asHead, files: upload(), body: { period_id: term.academic_period_id }, query: { preview: '1' } });
  assert.equal(preview.status, 200, JSON.stringify(preview.body).slice(0, 300));
  assert.equal(preview.body.errorCount, 0);
  assert.equal(preview.body.validCount, 31, 'only BSIT courses');
  assert.equal(preview.body.leftOut.courses.length, 22, 'shared and other programs\' courses are left out');
  const pos = preview.body.programOfStudy;
  assert.equal(pos.source, 'workbook');
  assert.match(pos.overview, /^Rev 4 · CMO No\. 25 S\. 2015 · 31 BIT courses \(1st Sem: 15 → 1st Semester 2026–2027; 2nd Sem: 16 → 2nd Semester 2026–2027 \(when it starts\)\) · 22 left out \(not BSIT\)$/);
  assert.ok(pos.notes.some((n) => /Prospectus Front/.test(n)));
  const bit111 = preview.body.rows.find((r) => r.cells['Course No.'] === 'BIT111L').cells;
  assert.deepEqual([bit111['Year Level'], bit111.Term, bit111.Credit, bit111.Classification, bit111.CMO], ['1st Year', '1st Semester', '2 LEC + 1 LAB = 3', 'Common Courses', 'CMO No. 25 S. 2015']);
  assert.match(bit111.Description, /^This course is an introduction/);

  // Neither a course list nor a Program of Study: one clear message, not a row of errors.
  const XLSX = require('xlsx');
  const odd = path.join(os.tmpdir(), `odd-${Date.now()}.xlsx`);
  const oddBook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(oddBook, XLSX.utils.aoa_to_sheet([['Name', 'Address'], ['A', 'B']]), 'People');
  XLSX.writeFile(oddBook, odd);
  const bad = await call(uploadCourses, { user: asHead, files: [{ path: odd, originalname: 'people.xlsx', size: 10 }], body: { period_id: term.academic_period_id }, query: { preview: '1' } });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.error.includes('No curriculum sheet was found (expected "(3)Curriculum" or "(1)Prospectus Front")'), bad.body.error);

  const commit = await call(uploadCourses, { user: asHead, files: upload(), body: { period_id: term.academic_period_id }, query: {} });
  assert.equal(commit.status, 201, JSON.stringify(commit.body).slice(0, 300));
  assert.equal(commit.body.pending, 16, '2nd-semester courses wait for their term');
  const page = await listTermCourses({ periodId: term.academic_period_id, programId: program.program_id });
  assert.equal(page.length, 15);
  const bit213 = page.find((c) => c.course_no === 'BIT213L');
  assert.deepEqual([bit213.year_lvl, bit213.credit, bit213.prerequisites_text], ['SECOND YEAR', '2 LEC, 2 LAB', 'BIT122L']);
  const rev = await db.ProgramCurriculum.findOne({ where: { program_id: program.program_id } });
  assert.deepEqual([rev.revision, rev.cmo, rev.doc_control_no], ['04', 'CMO No. 25 S. 2015', 'UNC-RG-CS-02']);
  assert.ok(rev.summary_of_changes && rev.summary_of_changes.rows.length > 5);
  const mapped = await db.CurriculumCourse.findOne({ where: { curriculum_id: rev.curriculum_id, course_no: 'BIT111L' } });
  assert.equal((typeof mapped.po_mapping === 'string' ? JSON.parse(mapped.po_mapping) : mapped.po_mapping).PO1, 'I');
  const cat = await db.CourseCatalogInfo.findOne({ where: { program_code: 'BSIT', course_code: 'BIT313L' } });
  assert.equal(cat.classification, 'Professional Courses');

  const undo = await call(undoBatch, { params: { id: commit.body.batch_id }, user: asHead });
  assert.equal(undo.status, 200, JSON.stringify(undo.body));
  assert.equal((await listTermCourses({ periodId: term.academic_period_id, programId: program.program_id })).length, 0);
  assert.equal(await db.ProgramCurriculum.count(), 0);
  assert.equal(await db.CourseCatalogInfo.count(), 0);
});

