'use strict';

/**
 * Migration 017 — drop DocumentLocks (016).
 *
 * Program Documents feedback (Dec 2026): no "Confirm & lock" button. The documents lock by themselves once the
 * Program Head assigns an instructor in Course Assignment, so the table of manual locks is not used.
 */

async function up({ context: { db } }) {
  await db.sequelize.query('DROP TABLE IF EXISTS `DocumentLocks`;');
}

async function down() {
  // 016 creates it again when rolled back past this point.
}

module.exports = { up, down };
