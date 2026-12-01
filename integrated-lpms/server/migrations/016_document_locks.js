'use strict';

/**
 * Migration 016 — DocumentLocks.
 *
 * Program Documents feedback (Dec 2026): the Program Head checks each of the four documents and locks it with
 * "Confirm & lock"; from then on it cannot be uploaded, replaced, scanned, edited or removed.
 *   kind       'coaep' | 'co-po' (target = pc_offering_id) or 'front' | 'po-peo' (target = program_id)
 *   period_id  the term a program document was locked for (0 for a course document, which is per offering)
 */

async function up({ context: { db } }) {
  await db.sequelize.query(`
    CREATE TABLE IF NOT EXISTS \`DocumentLocks\` (
      \`lock_id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`kind\` VARCHAR(16) NOT NULL,
      \`target_id\` INT UNSIGNED NOT NULL,
      \`period_id\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`locked_by\` INT UNSIGNED NULL,
      \`locked_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`lock_id\`),
      UNIQUE KEY \`document_locks_uq\` (\`kind\`, \`target_id\`, \`period_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
}

async function down({ context: { db } }) {
  await db.sequelize.query('DROP TABLE IF EXISTS `DocumentLocks`;');
}

module.exports = { up, down };
