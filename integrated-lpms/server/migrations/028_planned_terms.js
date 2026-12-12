'use strict';

/**
 * Migration 028 — a term can be "Planned".
 *
 * The next term, prepared by a Program Head before the OVPAA has created it (Course
 * Offerings, Course Assignment, Industry Consultants, Program Documents). It holds that
 * term's data under its own academic_period_id, never the current term's. It has no
 * calendar, so no deadlines, Overdue labels, NTEs or reminders, and assignment notices
 * wait. When the VPAA creates the same school year + semester (Academic Terms), this row
 * is completed in place: status Upcoming or Active, with the VPAA's dates.
 * Only Program Heads see it in their term lists (academicPeriodController.listPeriods).
 */

async function up({ context: { sequelize } }) {
  await sequelize.query("ALTER TABLE `academic_periods` MODIFY `status` ENUM('Active','Closed','Upcoming','Planned') NOT NULL DEFAULT 'Active'");
}

async function down({ context: { sequelize } }) {
  await sequelize.query("UPDATE `academic_periods` SET `status` = 'Closed' WHERE `status` = 'Planned'");
  await sequelize.query("ALTER TABLE `academic_periods` MODIFY `status` ENUM('Active','Closed','Upcoming') NOT NULL DEFAULT 'Active'");
}

module.exports = { up, down };
