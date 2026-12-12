'use strict';

/**
 * Migration 004 — Faculty ID (defense revision, part 1)
 *
 * Adds `faculty.faculty_no`: the official Faculty ID, unique, up to 30
 * characters. Existing rows stay NULL until someone fills them in (MySQL
 * allows many NULLs under a UNIQUE index). Not to be confused with
 * `faculty_id`, the internal primary key.
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, uniqueIndexOn, removeColumnIfPresent } = require('../utils/migrationHelpers');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await addColumnIfMissing(qi, 'faculty', 'faculty_no', {
    type: DataTypes.STRING(30),
    allowNull: true,
  });
  if (!(await uniqueIndexOn(qi, 'faculty', 'faculty_no'))) {
    await qi.addIndex('faculty', ['faculty_no'], { unique: true, name: 'uq_faculty_faculty_no' });
  }
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await removeColumnIfPresent(qi, 'faculty', 'faculty_no');
}

module.exports = { up, down };
