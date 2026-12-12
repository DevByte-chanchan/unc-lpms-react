'use strict';

/**
 * Migration 019 — the registrar's curriculum/block codes per program.
 *
 *   program_registrar_codes   one row per code in the registrar system's Course list:
 *                             registrar_id "OB", registrar_course "BSIT-4" → program BSIT.
 *                             Section codes start with the ID (BIT213L-OBa → OB → BSIT),
 *                             so reading a Teaching Assignment / Subject Offerings file
 *                             uses them to tell which program a section belongs to.
 * Filled by the Dean's Programs upload (controllers/courseAssignment/uploads/programUpload.js).
 */

const { DataTypes } = require('sequelize');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (tables.includes('program_registrar_codes')) return;
  await qi.createTable('program_registrar_codes', {
    program_registrar_code_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    registrar_id: { type: DataTypes.STRING(8), allowNull: true },
    registrar_course: { type: DataTypes.STRING(40), allowNull: false },
    description: { type: DataTypes.STRING(200), allowNull: true },
    created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
    updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
  });
  await qi.addIndex('program_registrar_codes', ['registrar_course'], { unique: true, name: 'uq_program_registrar_course' });
  await qi.addIndex('program_registrar_codes', ['program_id'], { name: 'ix_program_registrar_program' });
  await qi.addIndex('program_registrar_codes', ['registrar_id'], { name: 'ix_program_registrar_id' });
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (tables.includes('program_registrar_codes')) await qi.dropTable('program_registrar_codes');
}

module.exports = { up, down };
