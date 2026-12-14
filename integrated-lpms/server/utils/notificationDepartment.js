'use strict';

/**
 * Notifications.dept_id — the department a notification is about, so the VPAA's
 * bell can label and filter notices from every department.
 *
 * The department comes from what the notice links to: its course offering
 * (ProgramCourseOfferings.dept_id), else its program (Programs.dept_id). A notice
 * that links to neither keeps NULL ("Other").
 *
 * The SQL here runs on MariaDB/MySQL (local) and TiDB (deploy): plain
 * information_schema checks, ALTER TABLE ... ADD COLUMN, CREATE INDEX and
 * multi-table UPDATE ... JOIN, which all three support.
 */

const INDEX_NAME = 'ix_notifications_dept';

async function scalar(sequelize, sql, replacements = {}) {
  const [rows] = await sequelize.query(sql, { replacements });
  const row = rows && rows[0];
  return row ? Number(Object.values(row)[0]) : 0;
}

/** Fill dept_id where it is NULL, from the linked offering, else the linked program. Returns rows changed. */
async function backfillNotificationDepartments(sequelize) {
  const [, a] = await sequelize.query(`
    UPDATE Notifications n
    JOIN ProgramCourseOfferings o ON o.pc_offering_id = n.offering_id
    SET n.dept_id = o.dept_id
    WHERE n.dept_id IS NULL AND o.dept_id IS NOT NULL`);
  const [, b] = await sequelize.query(`
    UPDATE Notifications n
    JOIN Programs p ON p.program_id = n.target_program_id
    SET n.dept_id = p.dept_id
    WHERE n.dept_id IS NULL AND p.dept_id IS NOT NULL`);
  const changed = (x) => (x && typeof x === 'object' ? Number(x.affectedRows || 0) : Number(x || 0));
  return changed(a) + changed(b);
}

/**
 * Add Notifications.dept_id (+ its index) when missing, then backfill. Safe to run
 * any number of times. → { added, indexed, backfilled }
 */
async function ensureNotificationDeptColumn(sequelize) {
  const hasColumn = await scalar(sequelize, `
    SELECT COUNT(*) AS c FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND LOWER(TABLE_NAME) = 'notifications' AND LOWER(COLUMN_NAME) = 'dept_id'`);
  let added = false;
  if (!hasColumn) {
    await sequelize.query('ALTER TABLE Notifications ADD COLUMN dept_id INT UNSIGNED NULL');
    added = true;
  }
  const hasIndex = await scalar(sequelize, `
    SELECT COUNT(*) AS c FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND LOWER(TABLE_NAME) = 'notifications' AND INDEX_NAME = :name`, { name: INDEX_NAME });
  let indexed = false;
  if (!hasIndex) {
    await sequelize.query(`CREATE INDEX ${INDEX_NAME} ON Notifications (recipient_user_id, dept_id)`);
    indexed = true;
  }
  // Only when the column is new: later notices get their department when they are created.
  const backfilled = added ? await backfillNotificationDepartments(sequelize) : 0;
  return { added, indexed, backfilled };
}

/** The department of a notice about `offeringId` / `targetProgramId`, or null. */
async function deptIdFor(db, { offeringId, targetProgramId } = {}, transaction = null) {
  const opts = { attributes: ['dept_id'], raw: true, ...(transaction ? { transaction } : {}) };
  if (offeringId) {
    const o = await db.ProgramCourseOffering.findByPk(Number(offeringId), opts);
    if (o && o.dept_id) return Number(o.dept_id);
  }
  if (targetProgramId) {
    const p = await db.Program.findByPk(Number(targetProgramId), opts);
    if (p && p.dept_id) return Number(p.dept_id);
  }
  return null;
}

module.exports = { ensureNotificationDeptColumn, backfillNotificationDepartments, deptIdFor, INDEX_NAME };
