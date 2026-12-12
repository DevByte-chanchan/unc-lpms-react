'use strict';

/**
 * Migration 022 — Notices to Explain (Faculty Compliance, Program Head).
 *
 *   nte_records   one per faculty member, course and overdue item in a term:
 *                 item learning_plan | tos_midterm | tos_final. The unique key makes a
 *                 second NTE for the same item impossible.
 * What follows an NTE (the explanation, any sanction) is administrative and not here.
 */

const { DataTypes } = require('sequelize');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (tables.includes('nte_records')) return;
  await qi.createTable('nte_records', {
    nte_record_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    pc_offering_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    faculty_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    faculty_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    faculty_name: { type: DataTypes.STRING(150), allowNull: false },
    course_code: { type: DataTypes.STRING(32), allowNull: false },
    course_title: { type: DataTypes.STRING(150), allowNull: true },
    item: { type: DataTypes.STRING(30), allowNull: false },
    due_date: { type: DataTypes.DATEONLY, allowNull: true },
    nte_issued_at: { type: DataTypes.DATE, allowNull: false },
    issued_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    issued_by_name: { type: DataTypes.STRING(150), allowNull: true },
    email_status: { type: DataTypes.STRING(20), allowNull: true },
    created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
    updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
  });
  await qi.addIndex('nte_records', ['academic_period_id', 'pc_offering_id', 'item', 'faculty_name'], { unique: true, name: 'uq_nte_item' });
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (tables.includes('nte_records')) await qi.dropTable('nte_records');
}

module.exports = { up, down };
