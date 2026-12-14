'use strict';

/**
 * Migration 031 — every notification knows its department.
 *
 *   Notifications.dept_id   the department the notice is about (NULL = "Other"), indexed
 *                           with recipient_user_id. Existing notices are backfilled from
 *                           their course offering, else their program.
 *
 * Works on MariaDB/MySQL and TiDB (utils/notificationDepartment.js). Running it again
 * changes nothing; the server also runs the same check when it starts.
 */

const { ensureNotificationDeptColumn, backfillNotificationDepartments, INDEX_NAME } = require('../utils/notificationDepartment');

async function up({ context: { sequelize } }) {
  const r = await ensureNotificationDeptColumn(sequelize);
  // The column may have been added by the server at start-up: backfill anyway (only NULLs change).
  if (!r.added) await backfillNotificationDepartments(sequelize);
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const cols = await qi.describeTable('Notifications');
  try { await qi.removeIndex('Notifications', INDEX_NAME); } catch (_) { /* not there */ }
  if (cols.dept_id) await qi.removeColumn('Notifications', 'dept_id');
}

module.exports = { up, down };
