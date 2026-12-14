'use strict';

/**
 * Notifications carry their department (Notifications.dept_id, migration 031):
 *   - the migration adds the column and backfills it from the offering, else the program;
 *   - createNotification / notifyUsersByRole set it (found from the offering when not given);
 *   - GET /api/notifications returns `department` { id, code, name, logoUrl } and takes ?dept=<code>;
 *   - GET /api/notifications/departments counts per department (by code) and "other";
 *   - PATCH /api/notifications/read-all?dept=<code> marks only that department read;
 *   - other roles' lists are as before.
 * Throwaway database unc_lpms_notifdept_test, LPMS_DB_TESTS=1 (MariaDB/MySQL or TiDB).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = 'unc_lpms_notifdept_test';
process.env.DB_NAME = TEST_DB;
process.env.MAIL_MODE = 'off';
process.env.LPMS_REMINDERS = '0';

const SERVER = path.resolve(__dirname, '..', '..');
function prepareDatabase() {
  if (process.env.LPMS_DB_TESTS !== '1') return 'database tests are off (set LPMS_DB_TESTS=1 to run them)';
  try {
    execFileSync(process.execPath, ['migrate.js'], { cwd: SERVER, env: { ...process.env, DB_NAME: TEST_DB }, stdio: 'pipe', timeout: 300000 });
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
    Promise.resolve(handler({ query: {}, body: {}, params: {}, ...req }, res, (err) => (err ? reject(err) : resolve({ status: res.statusCode, body: null })))).catch(reject);
  });
}

test('notifications: department on each item, ?dept filter, per-department counts, mark one department read', { skip: skip || false }, async (t) => {
  const db = require('../../models');
  const ctl = require('../../controllers/auth/notificationController');
  const { createNotification, notifyUsersByRole } = require('../../services/notifyService');
  const { ensureNotificationDeptColumn } = require('../../utils/notificationDepartment');
  t.after(() => db.sequelize.close());

  // A clean slate in the TEST database only: refuse to touch any other.
  const [[{ name: connected }]] = await db.sequelize.query('SELECT DATABASE() AS name');
  assert.equal(connected, TEST_DB, `connected to ${connected}, not the test database: stopping before anything is deleted`);
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['Notifications', 'ProgramCourseOfferings', 'Courses', 'Programs', 'Departments', 'academic_periods', 'Users']) {
    await db.sequelize.query(`DELETE FROM \`${table}\``).catch(() => {});
  }
  await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

  // ── fixtures: three departments (SCIS also in a second term: one entry by code) ──
  const term1 = await db.AcademicPeriod.create({ label: '1st Semester SY 2026-2027', school_year: '2026-2027', semester: '1st Semester', is_active: true, status: 'Active', sort_order: 1 });
  const term2 = await db.AcademicPeriod.create({ label: '2nd Semester SY 2026-2027', school_year: '2026-2027', semester: '2nd Semester', is_active: false, status: 'Upcoming', sort_order: 2 });
  const scis = await db.Department.create({ name: 'School of Computer and Information Sciences', code: 'SCIS', academic_period_id: term1.academic_period_id });
  const scis2 = await db.Department.create({ name: 'School of Computer and Information Sciences', code: 'SCIS', academic_period_id: term2.academic_period_id });
  const sba = await db.Department.create({ name: 'School of Business and Accountancy', code: 'SBA', academic_period_id: term1.academic_period_id });
  const cea = await db.Department.create({ name: 'College of Engineering and Architecture', code: 'CEA', academic_period_id: term1.academic_period_id });
  const prog = async (code, dept) => db.Program.create({ code, name: code, dept_id: dept.dept_id });
  const bsit = await prog('BSIT', scis);
  const bsit2 = await prog('BSIT2', scis2);
  const bsa = await prog('BSA', sba);
  const bsce = await prog('BSCE', cea);
  const offering = async (no, program, dept, term) => {
    const course = await db.Course.create({ course_no: no, course_title: no });
    return db.ProgramCourseOffering.create({ course_id: course.course_id, program_id: program.program_id, dept_id: dept.dept_id, academic_period_id: term.academic_period_id, revision_number: 1 });
  };
  const oScis = await offering('BIT322L', bsit, scis, term1);
  const oScis2 = await offering('BIT411', bsit2, scis2, term2);
  const oSba = await offering('ACC101', bsa, sba, term1);
  const oCea = await offering('CE201', bsce, cea, term1);

  const vpaa = await db.User.create({ name: 'Test VPAA', email: 'vpaa.notif@unc.edu.ph', password_hash: 'x', roles: ['VPAA'] });
  const dean = await db.User.create({ name: 'Test Dean', email: 'dean.notif@unc.edu.ph', password_hash: 'x', roles: ['Dean'] });
  const asVpaa = { user_id: vpaa.user_id, roles: ['VPAA'], activeRole: 'VPAA' };
  const asDean = { user_id: dean.user_id, roles: ['Dean'], activeRole: 'Dean' };

  // ── 1. migration: an older table without dept_id gets it, and the backfill links rows ──
  await db.sequelize.query('ALTER TABLE Notifications DROP INDEX ix_notifications_dept').catch(() => {});
  await db.sequelize.query('ALTER TABLE Notifications DROP COLUMN dept_id');
  const legacy = async (vals) => {
    const cols = Object.keys(vals);
    await db.sequelize.query(
      `INSERT INTO Notifications (${cols.join(', ')}, is_read, created_at) VALUES (${cols.map(() => '?').join(', ')}, 0, NOW())`,
      { replacements: Object.values(vals) },
    );
  };
  await legacy({ recipient_user_id: vpaa.user_id, recipient_role: 'VPAA', type: 'approved', title: 'Old TOS', message: 'old', offering_id: oScis.pc_offering_id });
  await legacy({ recipient_user_id: vpaa.user_id, recipient_role: 'VPAA', type: 'approved', title: 'Old program notice', message: 'old', target_program_id: bsa.program_id });
  await legacy({ recipient_user_id: vpaa.user_id, recipient_role: 'VPAA', type: 'reminder', title: 'Old unlinked', message: 'old' });
  const first = await ensureNotificationDeptColumn(db.sequelize);
  assert.equal(first.added, true);
  assert.equal(first.indexed, true);
  assert.equal(first.backfilled, 2, 'the offering row and the program row are linked; the unlinked one stays NULL');
  const again = await ensureNotificationDeptColumn(db.sequelize);
  assert.deepEqual(again, { added: false, indexed: false, backfilled: 0 }, 'running it again changes nothing');
  const legacyRows = await db.Notification.findAll({ where: { recipient_user_id: vpaa.user_id }, order: [['id', 'ASC']], raw: true });
  assert.deepEqual(legacyRows.map((r) => r.dept_id), [scis.dept_id, sba.dept_id, null]);

  // ── 2. creating: the department is set (given, or found from the offering) ──
  const lp = await notifyUsersByRole('VPAA', { type: 'approved', title: 'Approved Learning Plan: BIT411', message: 'm', offeringId: oScis2.pc_offering_id });
  assert.equal(lp.length, 1);
  assert.equal(lp[0].dept_id, scis2.dept_id, 'found from the offering');
  const tos = await notifyUsersByRole('VPAA', { type: 'approved', title: 'Approved TOS Ready: CE201 (Finals)', message: 'm', link: '/vpaa/approved-tos?dept=CEA', offeringId: oCea.pc_offering_id, deptId: cea.dept_id });
  assert.equal(tos[0].dept_id, cea.dept_id, 'given');
  await createNotification({ recipientUserId: vpaa.user_id, recipientRole: 'VPAA', type: 'approved', title: 'Approved Learning Plan: ACC101', message: 'm', offeringId: oSba.pc_offering_id });
  // The Dean's own notice (another role): unchanged, and not in the VPAA's list.
  await createNotification({ recipientUserId: dean.user_id, recipientRole: 'Dean', type: 'plan_ready_for_dean', title: 'Ready for the Dean', message: 'm', offeringId: oScis.pc_offering_id });

  // ── 3. GET /api/notifications: department on each item ──
  const all = await call(ctl.listNotifications, { user: asVpaa });
  assert.equal(all.status, 200);
  assert.equal(all.body.notifications.length, 6);
  const byTitle = Object.fromEntries(all.body.notifications.map((n) => [n.title, n.department]));
  assert.deepEqual(byTitle['Approved TOS Ready: CE201 (Finals)'], { id: cea.dept_id, code: 'CEA', name: 'College of Engineering and Architecture', logoUrl: null });
  assert.equal(byTitle['Approved Learning Plan: BIT411'].code, 'SCIS');
  assert.equal(byTitle['Old unlinked'], null, 'no linked record: "Other"');
  assert.equal(all.body.unreadCount, 6);

  // ?dept=SCIS: both terms' SCIS rows; ?dept=other: the unlinked one; an unknown code: none.
  const scisOnly = await call(ctl.listNotifications, { user: asVpaa, query: { dept: 'SCIS' } });
  assert.deepEqual(scisOnly.body.notifications.map((n) => n.title).sort(), ['Approved Learning Plan: BIT411', 'Old TOS']);
  assert.ok(scisOnly.body.notifications.every((n) => n.department.code === 'SCIS'));
  const other = await call(ctl.listNotifications, { user: asVpaa, query: { dept: 'other' } });
  assert.deepEqual(other.body.notifications.map((n) => n.title), ['Old unlinked']);
  const none = await call(ctl.listNotifications, { user: asVpaa, query: { dept: 'NOPE' } });
  assert.equal(none.body.notifications.length, 0);

  // ── 4. counts per department (by code), sorted; "other" apart ──
  const counts = await call(ctl.departmentCounts, { user: asVpaa });
  assert.equal(counts.status, 200);
  assert.deepEqual(counts.body.departments.map((d) => [d.code, d.total, d.unread]), [['CEA', 1, 1], ['SBA', 2, 2], ['SCIS', 2, 2]]);
  assert.equal(counts.body.departments.find((d) => d.code === 'SCIS').name, 'School of Computer and Information Sciences');
  assert.deepEqual(counts.body.other, { total: 1, unread: 1 });
  assert.equal(counts.body.unreadCount, 6);

  // ── 5. mark one department read: only it ──
  const marked = await call(ctl.markAllRead, { user: asVpaa, query: { dept: 'SCIS' } });
  assert.deepEqual(marked.body, { ok: true });
  const after = await call(ctl.departmentCounts, { user: asVpaa });
  assert.deepEqual(after.body.departments.map((d) => [d.code, d.unread]), [['CEA', 1], ['SBA', 2], ['SCIS', 0]]);
  assert.deepEqual(after.body.other, { total: 1, unread: 1 });
  const badge = await call(ctl.getUnreadCount, { user: asVpaa, query: { only: 'notifications' } });
  assert.equal(badge.body.count, 4, 'the bell still counts every unread notice');

  // ── 6. other roles: as before ──
  const deanList = await call(ctl.listNotifications, { user: asDean });
  assert.deepEqual(deanList.body.notifications.map((n) => n.title), ['Ready for the Dean']);
  assert.equal(deanList.body.notifications[0].department.code, 'SCIS', 'additive field; the Dean panel ignores it');
  const deanBadge = await call(ctl.getUnreadCount, { user: asDean, query: { only: 'notifications' } });
  assert.equal(deanBadge.body.count, 1, "the VPAA's mark-read did not touch the Dean's notice");
  await call(ctl.markAllRead, { user: asVpaa });
  const done = await call(ctl.getUnreadCount, { user: asVpaa, query: { only: 'notifications' } });
  assert.equal(done.body.count, 0, 'mark all (no filter) still marks everything');
});
