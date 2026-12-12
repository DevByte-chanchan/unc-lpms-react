'use strict';

/**
 * Migration 013 — TermDeadlines.start_date.
 *
 * Panel feedback (Nov 2026): faculty are told when to start their learning plan,
 * not only when it is due. The Program Head may set a start date per program and
 * term; on that day the reminder job tells each instructor with a plan not yet
 * submitted to start, and when it is due.
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, removeColumnIfPresent } = require('../utils/migrationHelpers');

async function up({ context: { sequelize } }) {
  await addColumnIfMissing(sequelize.getQueryInterface(), 'TermDeadlines', 'start_date', { type: DataTypes.DATEONLY, allowNull: true });
}

async function down({ context: { sequelize } }) {
  await removeColumnIfPresent(sequelize.getQueryInterface(), 'TermDeadlines', 'start_date');
}

module.exports = { up, down };
