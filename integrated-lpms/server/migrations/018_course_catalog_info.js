'use strict';

/**
 * Migration 018 — built-in course classification and description.
 *
 *   course_catalog_info   one row per (program_code, course_code), read from the
 *                         registrar's Program of Study (services/courseCatalog.js).
 *                         program_code NULL = a course every program shares
 *                         (MMW, PC, PE1k, NSTP1k, GEE-LITE …), stored once.
 *
 * MySQL lets a UNIQUE index hold several NULLs, so the shared rows' uniqueness is
 * kept by the one writer (services/courseCatalog.js), not the index.
 * Fill it with `npm run catalog:load` (db:reset does it by itself).
 */

const { DataTypes } = require('sequelize');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (tables.includes('course_catalog_info')) return;
  await qi.createTable('course_catalog_info', {
    course_catalog_info_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    program_code: { type: DataTypes.STRING(20), allowNull: true },
    course_code: { type: DataTypes.STRING(32), allowNull: false },
    classification: { type: DataTypes.STRING(100), allowNull: true },
    classification_group: { type: DataTypes.STRING(100), allowNull: true },
    description: { type: DataTypes.TEXT, allowNull: true },
    source_file: { type: DataTypes.STRING(255), allowNull: true },
    revision: { type: DataTypes.STRING(20), allowNull: true },
    created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
    updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
  });
  await qi.addIndex('course_catalog_info', ['program_code', 'course_code'], { unique: true, name: 'uq_course_catalog_program_course' });
  await qi.addIndex('course_catalog_info', ['course_code'], { name: 'ix_course_catalog_course' });
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (tables.includes('course_catalog_info')) await qi.dropTable('course_catalog_info');
}

module.exports = { up, down };
