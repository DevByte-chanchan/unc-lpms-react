'use strict';

/**
 * Migration 005 — Temporary passwords (defense revision, part 2)
 *
 * Users.temp_password_issued_at: when the current temporary password was
 * issued. (Users.must_change_password and Users.temp_password_expires_at
 * already exist.) Each account email is logged as a row in the existing
 * AccountInvitations table (email_source 'temp_password' or 'role_added'),
 * which gives the Access label and the resend limit; an index on
 * (user_id, createdAt) keeps those lookups cheap.
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, removeColumnIfPresent, indexExists } = require('../utils/migrationHelpers');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await addColumnIfMissing(qi, 'Users', 'temp_password_issued_at', { type: DataTypes.DATE, allowNull: true });
  if (!(await indexExists(qi, 'AccountInvitations', 'idx_account_invitations_user_created'))) {
    await qi.addIndex('AccountInvitations', ['user_id', 'createdAt'], { name: 'idx_account_invitations_user_created' });
  }
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  if (await indexExists(qi, 'AccountInvitations', 'idx_account_invitations_user_created')) {
    await qi.removeIndex('AccountInvitations', 'idx_account_invitations_user_created');
  }
  await removeColumnIfPresent(qi, 'Users', 'temp_password_issued_at');
}

module.exports = { up, down };
