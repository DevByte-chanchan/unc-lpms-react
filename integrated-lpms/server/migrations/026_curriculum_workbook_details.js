'use strict';

/**
 * Migration 026 — what the Program of Study workbook adds to a curriculum revision.
 *
 *   program_curricula.doc_control_no       "UNC-RG-CS-02"
 *   program_curricula.summary_of_changes   (5)Summary of Changes: units per group (CMO minimum,
 *                                          old and new curriculum) and its notes
 *   curriculum_courses.po_mapping          (7A)/(7B) Course Mapping: { PO1: 'I', PO3: 'E', … }
 *   curriculum_courses.corequisites        (2)Prospectus Back's CO-REQUISITES
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, removeColumnIfPresent } = require('../utils/migrationHelpers');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await addColumnIfMissing(qi, 'program_curricula', 'doc_control_no', { type: DataTypes.STRING(40), allowNull: true });
  await addColumnIfMissing(qi, 'program_curricula', 'summary_of_changes', { type: DataTypes.JSON, allowNull: true });
  await addColumnIfMissing(qi, 'curriculum_courses', 'po_mapping', { type: DataTypes.JSON, allowNull: true });
  await addColumnIfMissing(qi, 'curriculum_courses', 'corequisites_text', { type: DataTypes.TEXT, allowNull: true });
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await removeColumnIfPresent(qi, 'curriculum_courses', 'corequisites_text');
  await removeColumnIfPresent(qi, 'curriculum_courses', 'po_mapping');
  await removeColumnIfPresent(qi, 'program_curricula', 'summary_of_changes');
  await removeColumnIfPresent(qi, 'program_curricula', 'doc_control_no');
}

module.exports = { up, down };
