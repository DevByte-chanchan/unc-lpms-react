'use strict';

/**
 * Migration 011 — instructor notices created after migration 009 without a role
 * (e.g. the seeded "Course Assigned" notice) are for the Instructor role too, so
 * a Program Head or Dean who also teaches doesn't see them in those roles.
 * New rows get it from the Notification model's hooks.
 */
const TYPES = ['assignment', 'returned', 'comment', 'approved', 'reminder'];

async function up({ context: { sequelize } }) {
  await sequelize.query(
    `UPDATE Notifications SET recipient_role = 'Instructor' WHERE recipient_role IS NULL AND type IN (${TYPES.map(() => '?').join(',')})`,
    { replacements: TYPES },
  );
}

async function down() { /* nothing to undo: the roles stay correct */ }

module.exports = { up, down };
