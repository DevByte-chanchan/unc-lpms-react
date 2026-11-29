'use strict';

/**
 * Migration 007 — Carry over course assignments into a new term (defense revision, part 7)
 *
 * CourseOfferingAssignments:
 *   carried_over            the row was copied from an earlier term
 *   carried_from_period_id  that term
 *   carry_confirmed_at      when the Program Head confirmed it (or edited it); null = still to review
 *   carry_notified_at       when its people were told (only after confirmation)
 *   dropped_contributors    inactive contributors left out of the copy, for the hint
 *
 * term_carryovers: one row per (term, program) recording that the carry-over
 * ran (or found no source term), so it runs only once.
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, removeColumnIfPresent } = require('../utils/migrationHelpers');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const T = 'CourseOfferingAssignments';
  await addColumnIfMissing(qi, T, 'carried_over', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false });
  await addColumnIfMissing(qi, T, 'carried_from_period_id', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true });
  await addColumnIfMissing(qi, T, 'carry_confirmed_at', { type: DataTypes.DATE, allowNull: true });
  await addColumnIfMissing(qi, T, 'carry_notified_at', { type: DataTypes.DATE, allowNull: true });
  await addColumnIfMissing(qi, T, 'dropped_contributors', { type: DataTypes.JSON, allowNull: true });

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS \`term_carryovers\` (
      \`term_carryover_id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`academic_period_id\` INT UNSIGNED NOT NULL,
      \`program_id\` INT UNSIGNED NOT NULL,
      \`source_period_id\` INT UNSIGNED NULL,
      \`status\` VARCHAR(16) NOT NULL,
      \`offerings_copied\` INT NOT NULL DEFAULT 0,
      \`assignments_copied\` INT NOT NULL DEFAULT 0,
      \`courses_skipped\` JSON NULL,
      \`ran_by_account_id\` INT UNSIGNED NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`term_carryover_id\`),
      UNIQUE KEY \`uq_term_carryovers_period_program\` (\`academic_period_id\`, \`program_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await sequelize.query('DROP TABLE IF EXISTS `term_carryovers`');
  for (const c of ['carried_over', 'carried_from_period_id', 'carry_confirmed_at', 'carry_notified_at', 'dropped_contributors']) {
    await removeColumnIfPresent(qi, 'CourseOfferingAssignments', c);
  }
}

module.exports = { up, down };
