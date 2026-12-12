'use strict';

/**
 * Migration 008 — Course Assignment uploads (the import pattern, part 1)
 *
 * AccountInvitations.role: the role an account email is about. An upload's
 * account emails wait out the 30-second undo window as 'scheduled' rows; if the
 * upload is undone, this says which role to take back from an account that
 * already existed (the account itself is removed only when the upload made it).
 *
 * Everything else the uploads need already exists: import_batches (Undo),
 * curriculum_documents (kept Program of Study PDFs), school_calendars,
 * course_assignment_history, OfficialOfferings.
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, removeColumnIfPresent } = require('../utils/migrationHelpers');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await addColumnIfMissing(qi, 'AccountInvitations', 'role', { type: DataTypes.STRING(60), allowNull: true });
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await removeColumnIfPresent(qi, 'AccountInvitations', 'role');
}

module.exports = { up, down };
