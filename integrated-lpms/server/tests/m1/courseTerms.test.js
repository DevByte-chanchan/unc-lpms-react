'use strict';

/**
 * Course Offerings belong to their term (services/courseTermService.js).
 *
 * The plan (which term each semester's rows go to) is pure and always tested.
 * The rest runs against a throwaway database (unc_lpms_courseterms_test, built
 * by migrate.js) and is skipped when MySQL can't be reached. It drives the real
 * upload and Academic Terms controllers with the BSIT Program of Study PDFs
 * (both semesters in one upload):
 *   - with the 1st Semester current, its courses land now and the 2nd
 *     Semester's wait (pending);
 *   - starting the 2nd Semester fills its Course Offerings from them;
 *   - the past 1st Semester keeps every course, unchanged, after the 2nd
 *     Semester's upload, edits and archiving;
 *   - a past term can't be written;
 *   - Undo takes back the upload and the auto-fill.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');

// Before anything loads the models: this file only ever uses its own database.
const TEST_DB = 'unc_lpms_courseterms_test';
process.env.DB_NAME = TEST_DB;
process.env.CURRICULUM_STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lpms-curriculum-'));
process.env.LPMS_REMINDERS = '0';

const { planTerms, planSummary, semesterNumber, rowSemester } = require('../../services/courseTermService.js');

/* ─── the plan (pure) ─────────────────────────────────────────────────────── */

const P1 = { academic_period_id: 2, label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester' };
const P2 = { academic_period_id: 3, label: '2nd Semester 2026-2027', school_year: '2026-2027', semester: '2' };
const rowsOf = (...sems) => sems.map((s, i) => ({ course_no: `BIT${i}`, semester: s }));

test('a two-semester file splits by semester; a term not open yet is pending', () => {
  const plan = planTerms(rowsOf(1, 1, 2), { periods: [P1], current: P1, schoolYear: '2026-2027' });
  assert.deepEqual(plan.map((t) => [t.semester, t.status, t.rows.length]), [[1, 'current', 2], [2, 'pending', 1]]);
  assert.match(planSummary(plan), /2 courses → 1st Semester 2026–2027 \(current\), 1 course → 2nd Semester 2026–2027 \(will appear when that term starts\)/);
});

test('in the 2nd Semester the 1st Semester is past and never written', () => {
  const plan = planTerms(rowsOf(1, 2, 2), { periods: [P1, P2], current: P2, schoolYear: '2026-2027' });
  assert.deepEqual(plan.map((t) => [t.semester, t.status]), [[1, 'past'], [2, 'current']]);
});

test('a row\'s semester: its Term text, else its code, else the upload term\'s', () => {
  assert.equal(rowSemester({ course_no: 'BIT111L', term: '2nd Semester' }, 1), 2);
  assert.equal(rowSemester({ course_no: 'BIT223L' }, 1), 2);
  assert.equal(rowSemester({ course_no: 'BIT-SPE1' }, 2), 2);
  assert.equal(semesterNumber('1st Semester'), 1);
  assert.equal(semesterNumber('2'), 2);
  assert.equal(semesterNumber('Summer'), 3);
});

/* ─── against a test database ─────────────────────────────────────────────── */

const SERVER = path.resolve(__dirname, '..', '..');
const REPO = path.resolve(SERVER, '..', '..');
const PDFS = ['Rev-2-_BSIT-_-PROGRAM-OF-STUDY-1 (1).pdf', 'Rev-2-_BSIT-_-PROGRAM-OF-STUDY-2 (1).pdf'].map((f) => path.join(REPO, 'sample-uploads', f));

function prepareDatabase() {
  // Opt-in: it creates and empties its own database (never the one in .env).
  if (process.env.LPMS_DB_TESTS !== '1') return 'database tests are off (set LPMS_DB_TESTS=1 to run them)';
  if (!PDFS.every((f) => fs.existsSync(f))) return 'the sample Program of Study PDFs are missing';
  try {
    execFileSync(process.execPath, ['migrate.js'], { cwd: SERVER, env: { ...process.env, DB_NAME: TEST_DB }, stdio: 'pipe', timeout: 180000 });
    return null;
  } catch (err) {
    return `no test database (${String(err.stderr || err.message).split('\n').find((l) => l.trim()) || 'MySQL not reachable'})`;
  }
}

const skip = prepareDatabase();

/** Call an Express handler and return { status, body }. */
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

/** The two PDFs as an upload (copied: the upload deletes its files afterwards). */
function pdfFiles() {
  return PDFS.map((f) => {
    const tmp = path.join(os.tmpdir(), `pos-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`);
    fs.copyFileSync(f, tmp);
    return { path: tmp, originalname: path.basename(f), size: fs.statSync(tmp).size, mimetype: 'application/pdf' };
  });
}

/** A term's page, as counts per year level and each course's details. */
function pageOf(rows) {
  const years = {};
  for (const c of rows) years[c.year_lvl || '?'] = (years[c.year_lvl || '?'] || 0) + 1;
  const details = rows.map((c) => [c.course_no, c.course_title, c.credit, c.contact_hrs, c.year_lvl, (c.prerequisites || []).map((p) => p.prerequisiteCourse && p.prerequisiteCourse.course_no).sort().join(',')].join('|')).sort();
  return { count: rows.length, years, details };
}

test('upload, start a term, upload again, undo: each term keeps its own courses', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const svc = require('../../services/courseTermService.js');
  const { uploadCourses } = require('../../controllers/courseAssignment/uploads/courseUpload.js');
  const { createPeriod } = require('../../controllers/courseAssignment/academicPeriodController.js');
  const { undoBatch } = require('../../controllers/courseAssignment/importController.js');
  t.after(() => db.sequelize.close());

  // A clean slate in the TEST database only: refuse to touch any other.
  const [[{ name: connected }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(connected, TEST_DB, `connected to ${connected}, not the test database: stopping before anything is deleted`);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['import_batches', 'course_pending_terms', 'CourseOfferingAssignments', 'ProgramCourseOfferings', 'Prerequisites', 'Courses', 'Programs', 'Departments', 'academic_periods', 'Users', 'curriculum_documents']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``).catch(() => {});
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  const vpaa = await db.User.create({ name: 'Test VPAA', email: 'vpaa.test@unc.edu.ph', password_hash: 'x', roles: ['VPAA'] });
  const head = await db.User.create({ name: 'Test Head', email: 'head.test@unc.edu.ph', password_hash: 'x', roles: ['Program Head'] });
  const dept = await db.Department.create({ name: 'School of Computer and Information Sciences', code: 'SCIS' });
  const program = await db.Program.create({ name: 'Bachelor of Science in Information Technology', code: 'BSIT', dept_id: dept.dept_id, stakeholder_id: head.user_id });
  // Its end date has passed, so starting the 2nd Semester makes that one current at once
  // (while a term is still running, the next one opens as Upcoming: tests/m1/upcomingTerm.test.js).
  const first = await db.AcademicPeriod.create({ label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1, end_date: new Date(Date.now() - 86400000).toISOString().slice(0, 10) });
  const asHead = { user_id: head.user_id, roles: ['Program Head'], activeRole: 'Program Head' };
  const asVpaa = { user_id: vpaa.user_id, roles: ['VPAA'], activeRole: 'VPAA' };
  const upload = (preview) => call(uploadCourses, { files: pdfFiles(), body: {}, query: preview ? { preview: '1' } : {}, user: asHead });

  // 1. 1st Semester current: one upload, both semesters; the preview says where each goes.
  const preview = await upload(true);
  assert.equal(preview.status, 200, JSON.stringify(preview.body).slice(0, 300));
  const plan = Object.fromEntries(preview.body.termPlan.map((x) => [x.semester, x]));
  assert.equal(plan[1].status, 'current');
  assert.equal(plan[2].status, 'pending');
  assert.match(preview.body.termSummary, /→ 1st Semester 2026–2027 \(current\).*→ 2nd Semester 2026–2027 \(will appear when that term starts\)/);

  const up1 = await upload(false);
  assert.equal(up1.status, 201, JSON.stringify(up1.body).slice(0, 300));
  assert.equal(up1.body.pending, plan[2].count);
  const firstPage = pageOf(await svc.listTermCourses({ periodId: first.academic_period_id, programId: program.program_id }));
  assert.equal(firstPage.count, plan[1].count, '1st-semester courses appear now');
  assert.equal(await db.CoursePendingTerm.count({ where: { applied_at: null } }), 1, '2nd-semester courses wait');

  // 2. The VPAA starts the 2nd Semester: its Course Offerings fill from the upload.
  const started = await call(createPeriod, { body: { school_year: '2026-2027', semester: '2', label: '2nd Semester 2026-2027' }, user: asVpaa });
  assert.equal(started.status, 201);
  assert.equal(started.body.courses_filled.courses, plan[2].count);
  const second = await db.AcademicPeriod.findByPk(started.body.academic_period_id);
  const secondPage = pageOf(await svc.listTermCourses({ periodId: second.academic_period_id, programId: program.program_id }));
  assert.equal(secondPage.count, plan[2].count, '2nd Semester filled automatically');

  // 3. The past 1st Semester is unchanged.
  assert.deepEqual(pageOf(await svc.listTermCourses({ periodId: first.academic_period_id, programId: program.program_id })), firstPage);

  // 4. Upload again in the 2nd Semester; edit and archive there: the 1st Semester is untouched.
  const up2 = await upload(false);
  assert.equal(up2.status, 201);
  assert.equal(up2.body.termPlan.find((x) => x.semester === 1).status, 'past');
  assert.equal(up2.body.notWritten, plan[1].count, 'the 1st-semester rows are not written');
  const shared = (await svc.listTermCourses({ periodId: second.academic_period_id, programId: program.program_id }))[0];
  const course = await db.Course.findByPk(shared.course_id);
  await svc.freezeOtherTerms(course, second.academic_period_id);
  await course.update({ course_title: 'Renamed in the 2nd Semester' });
  await svc.setArchivedInTerm({ course, periodId: second.academic_period_id, programId: program.program_id, archived: true });
  assert.deepEqual(pageOf(await svc.listTermCourses({ periodId: first.academic_period_id, programId: program.program_id })), firstPage);
  await svc.setArchivedInTerm({ course, periodId: second.academic_period_id, programId: program.program_id, archived: false });

  // A past term can't be written.
  await assert.rejects(
    svc.writeCoursesToTerm({ rows: [{ course_no: 'BIT999L', course_title: 'Nope', year_lvl: 'FIRST YEAR' }], program, period: first }),
    /past term/,
  );

  // 5. Undo: the 2nd upload, then the auto-fill (the VPAA started the term).
  const undo2 = await call(undoBatch, { params: { id: up2.body.batch_id }, user: asHead });
  assert.equal(undo2.status, 200, JSON.stringify(undo2.body));
  const fill = await db.ImportBatch.findOne({ where: { action: 'auto_fill', academic_period_id: second.academic_period_id } });
  assert.ok(fill, 'the auto-fill is an import batch');
  const undoFill = await call(undoBatch, { params: { id: fill.import_batch_id }, user: asVpaa });
  assert.equal(undoFill.status, 200, JSON.stringify(undoFill.body));
  assert.equal((await svc.listTermCourses({ periodId: second.academic_period_id, programId: program.program_id })).length, 0, 'the auto-fill is taken back');
  assert.equal(await db.CoursePendingTerm.count({ where: { applied_at: null } }), 1, 'the 2nd-semester courses wait again');
  assert.deepEqual(pageOf(await svc.listTermCourses({ periodId: first.academic_period_id, programId: program.program_id })), firstPage);
});
