'use strict';

/**
 * Migration 009 — Notifications belong to one role.
 *
 * Notifications.recipient_role: the role the notification is for (e.g.
 * 'Instructor' for "Course Assigned"). A person with two roles (Program Head +
 * Instructor) only sees it in the bell while acting in that role. NULL means
 * any role. Existing instructor notices are backfilled by type.
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, removeColumnIfPresent } = require('../utils/migrationHelpers');

const INSTRUCTOR_TYPES = ['assignment', 'returned', 'comment', 'approved', 'reminder'];

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await addColumnIfMissing(qi, 'Notifications', 'recipient_role', { type: DataTypes.STRING(60), allowNull: true });
  await sequelize.query(
    `UPDATE Notifications SET recipient_role = 'Instructor' WHERE recipient_role IS NULL AND type IN (${INSTRUCTOR_TYPES.map(() => '?').join(',')})`,
    { replacements: INSTRUCTOR_TYPES },
  );
}

async function down({ context: { sequelize } }) {
  await removeColumnIfPresent(sequelize.getQueryInterface(), 'Notifications', 'recipient_role');
}

module.exports = { up, down };
