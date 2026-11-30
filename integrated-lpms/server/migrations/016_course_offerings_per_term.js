'use strict';

/**
 * Migration 016 — Course Offerings belong to their term.
 *
 * A course (Courses) is one catalog row per course code, shared by every term.
 * What a term offers is its ProgramCourseOfferings rows. Until now archiving a
 * course, or an upload changing its details, changed it in EVERY term: the 2nd
 * Semester's Program of Study upload archived the 1st Semester's courses.
 *
 *   ProgramCourseOfferings.archived         archived in THIS term only
 *   ProgramCourseOfferings.course_snapshot  the course as this term has it
 *                                           (title, units, hours, year level,
 *                                           prerequisites), so a later upload
 *                                           in another term never changes it
 *   course_pending_terms                    a file's courses for a semester
 *                                           whose term isn't open yet; they
 *                                           fill that term when the VPAA
 *                                           starts it
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, removeColumnIfPresent } = require('../utils/migrationHelpers');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await addColumnIfMissing(qi, 'ProgramCourseOfferings', 'archived', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false });
  await addColumnIfMissing(qi, 'ProgramCourseOfferings', 'course_snapshot', { type: DataTypes.JSON, allowNull: true });

  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (!tables.includes('course_pending_terms')) {
    await qi.createTable('course_pending_terms', {
      course_pending_term_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
      program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      school_year: { type: DataTypes.STRING(20), allowNull: false },
      semester: { type: DataTypes.INTEGER, allowNull: false },
      courses: { type: DataTypes.JSON, allowNull: false },
      filename: { type: DataTypes.STRING(255), allowNull: true },
      revision_number: { type: DataTypes.INTEGER, allowNull: true },
      uploaded_in_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      applied_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      applied_at: { type: DataTypes.DATE, allowNull: true },
      created_by_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await qi.addIndex('course_pending_terms', ['program_id', 'school_year', 'semester'], { unique: true, name: 'uq_course_pending_term' });
  }
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (tables.includes('course_pending_terms')) await qi.dropTable('course_pending_terms');
  await removeColumnIfPresent(qi, 'ProgramCourseOfferings', 'course_snapshot');
  await removeColumnIfPresent(qi, 'ProgramCourseOfferings', 'archived');
}

module.exports = { up, down };
