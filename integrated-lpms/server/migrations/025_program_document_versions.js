'use strict';

/**
 * Migration 025 — Program Documents keep every version.
 *
 *   program_document_versions   each uploaded COAEP / CO–PO (per course offering) and each
 *                               saved PO–PEO table (per program): the file or content, who
 *                               uploaded it and when. The latest applies (CourseDocuments /
 *                               ProgramOutcomes hold it, as before); older versions stay.
 * Existing documents become each one's first version.
 */

const { DataTypes } = require('sequelize');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (!tables.includes('program_document_versions')) {
    await qi.createTable('program_document_versions', {
      program_document_version_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
      kind: { type: DataTypes.STRING(20), allowNull: false },
      pc_offering_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      file_name: { type: DataTypes.STRING(255), allowNull: true },
      content_type: { type: DataTypes.STRING(100), allowNull: true },
      data: { type: DataTypes.BLOB('long'), allowNull: true },
      content_json: { type: DataTypes.TEXT('long'), allowNull: true },
      uploaded_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      uploaded_by_name: { type: DataTypes.STRING(150), allowNull: true },
      uploaded_at: { type: DataTypes.DATE, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await qi.addIndex('program_document_versions', ['kind', 'pc_offering_id'], { name: 'ix_pdv_course' });
    await qi.addIndex('program_document_versions', ['kind', 'program_id'], { name: 'ix_pdv_program' });
  }
  if (tables.includes('CourseDocuments')) {
    await sequelize.query(`INSERT INTO program_document_versions (kind, pc_offering_id, program_id, version, file_name, content_type, data, content_json, uploaded_by, uploaded_by_name, uploaded_at, created_at, updated_at)
      SELECT d.kind, d.pc_offering_id, o.program_id, 1, d.file_name, d.content_type, d.data, d.parsed_json, d.uploaded_by, u.name, COALESCE(d.updatedAt, NOW()), NOW(), NOW()
      FROM CourseDocuments d
      LEFT JOIN ProgramCourseOfferings o ON o.pc_offering_id = d.pc_offering_id
      LEFT JOIN Users u ON u.user_id = d.uploaded_by
      WHERE NOT EXISTS (SELECT 1 FROM program_document_versions v WHERE v.kind = d.kind AND v.pc_offering_id = d.pc_offering_id)`);
  }
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (tables.includes('program_document_versions')) await qi.dropTable('program_document_versions');
}

module.exports = { up, down };
