'use strict';

/**
 * Migration 024 — who edited a course's description in a term, and when.
 *
 * Only the course description may change after a Program of Study upload (the
 * rest is fixed by the revision). The description is kept per term on the
 * offering (ProgramCourseOfferings.course_description); these say who last
 * edited it and when. The original stays in course_catalog_info.
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, removeColumnIfPresent } = require('../utils/migrationHelpers');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await addColumnIfMissing(qi, 'ProgramCourseOfferings', 'description_edited_by', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true });
  await addColumnIfMissing(qi, 'ProgramCourseOfferings', 'description_edited_by_name', { type: DataTypes.STRING(150), allowNull: true });
  await addColumnIfMissing(qi, 'ProgramCourseOfferings', 'description_edited_at', { type: DataTypes.DATE, allowNull: true });
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  for (const c of ['description_edited_at', 'description_edited_by_name', 'description_edited_by']) await removeColumnIfPresent(qi, 'ProgramCourseOfferings', c);
}

module.exports = { up, down };
