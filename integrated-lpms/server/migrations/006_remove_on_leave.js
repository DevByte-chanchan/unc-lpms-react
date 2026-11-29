'use strict';

/**
 * Migration 006 — Only active faculty in the term's list (defense revision, part 3)
 *
 * "On Leave" is no longer a faculty or course-assignment status. Faculty are
 * Active or Inactive (not teaching this term), plus Emeritus.
 *
 *   1. CourseOfferingAssignments.previous_lead_name: the Lead a row had before
 *      it became Unassigned, shown as "Previously: <name>".
 *   2. faculty On Leave → Inactive.
 *   3. In the current term, every assignment whose Lead is no longer Active
 *      (including former On Leave rows) becomes Unassigned, keeping the old
 *      Lead's name as the hint, so the Program Head picks a new Lead.
 *   4. Any other assignment still marked On Leave (past terms) → Active, its
 *      historical Lead kept as it was.
 *
 * down() restores only the column; the status changes are not reversible.
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, removeColumnIfPresent } = require('../utils/migrationHelpers');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await addColumnIfMissing(qi, 'CourseOfferingAssignments', 'previous_lead_name', {
    type: DataTypes.STRING(150),
    allowNull: true,
  });

  await sequelize.query("UPDATE `faculty` SET `status` = 'Inactive' WHERE `status` = 'On Leave'");

  const [[current]] = await sequelize.query(
    'SELECT `academic_period_id` FROM `academic_periods` WHERE `is_active` = 1 ORDER BY `sort_order` DESC LIMIT 1'
  );
  if (current) {
    await sequelize.query(
      `UPDATE \`CourseOfferingAssignments\` a
         JOIN \`faculty\` f ON f.\`faculty_id\` = a.\`faculty_id\`
          SET a.\`previous_lead_name\` = COALESCE(a.\`faculty_name\`, f.\`name\`),
              a.\`faculty_id\` = NULL, a.\`faculty_name\` = NULL, a.\`stakeholder_id\` = NULL,
              a.\`status\` = 'Unassigned'
        WHERE a.\`academic_period_id\` = :pid
          AND f.\`status\` <> 'Active'
          AND a.\`status\` NOT IN ('Archived')`,
      { replacements: { pid: current.academic_period_id } }
    );
  }
  await sequelize.query("UPDATE `CourseOfferingAssignments` SET `status` = 'Active' WHERE `status` = 'On Leave'");
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await removeColumnIfPresent(qi, 'CourseOfferingAssignments', 'previous_lead_name');
}

module.exports = { up, down };
