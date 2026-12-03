'use strict';

/**
 * Migration 020 — a term can be "Upcoming".
 *
 * The VPAA may open the next term before the current one ends. It is Upcoming
 * (is_active false) until the current term's end date: then the current term
 * closes and the upcoming one becomes current (services/termGuard.js rollTerms).
 * While upcoming, Program Heads prepare it (Course Offerings, Course Assignment)
 * and instructors can start composing.
 */

async function up({ context: { sequelize } }) {
  await sequelize.query("ALTER TABLE `academic_periods` MODIFY `status` ENUM('Active','Closed','Upcoming') NOT NULL DEFAULT 'Active'");
}

async function down({ context: { sequelize } }) {
  await sequelize.query("UPDATE `academic_periods` SET `status` = 'Closed' WHERE `status` = 'Upcoming'");
  await sequelize.query("ALTER TABLE `academic_periods` MODIFY `status` ENUM('Active','Closed') NOT NULL DEFAULT 'Active'");
}

module.exports = { up, down };
