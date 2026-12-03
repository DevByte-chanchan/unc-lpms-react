'use strict';

/**
 * Migration 021 — the VPAA's deadlines per term, in days, and the dates they give.
 *
 *   term_due_dates   one row per term and item:
 *     item          learning_plan | tos_midterm | tos_final | questionnaire_midterm |
 *                   questionnaire_final | program_head_review (guidance only)
 *     days_before   N days before the anchor
 *     anchor        start_of_classes | midterm | final (null for program_head_review)
 *     due_date      anchor date − N days, from the term's school calendar dates; null
 *                   while that calendar date is missing
 *
 * Named term_due_dates, not term_deadlines: the Submissions module already has a
 * `TermDeadlines` table (a program's own learning-plan due date), and the two names
 * would be the same table on a case-insensitive MySQL. Read it with GET /api/terms/:id/deadlines.
 */

const { DataTypes } = require('sequelize');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (tables.includes('term_due_dates')) return;
  await qi.createTable('term_due_dates', {
    term_due_date_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    item: { type: DataTypes.STRING(40), allowNull: false },
    days_before: { type: DataTypes.INTEGER, allowNull: false },
    anchor: { type: DataTypes.STRING(30), allowNull: true },
    due_date: { type: DataTypes.DATEONLY, allowNull: true },
    set_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
    updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
  });
  await qi.addIndex('term_due_dates', ['academic_period_id', 'item'], { unique: true, name: 'uq_term_due_date_item' });
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (tables.includes('term_due_dates')) await qi.dropTable('term_due_dates');
}

module.exports = { up, down };
