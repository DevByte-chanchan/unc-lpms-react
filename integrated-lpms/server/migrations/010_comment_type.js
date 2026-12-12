'use strict';

/**
 * Migration 010 — Comments.comment_type.
 *
 * Why the approver commented (revision, suggestion, clarification,
 * missing-info, alignment, reference-issue, note). What the comment is about
 * stays in comment_for. Old comments carried the type as a leading
 * "[Suggested TLA] " in the message, or a shouty "REVISION REQUIRED: ";
 * those are moved into the new column and taken out of the text.
 * Industry Consultant suggestions become "suggestion".
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, removeColumnIfPresent } = require('../utils/migrationHelpers');
const { splitLegacyMessage } = require('../utils/commentTypes');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  await addColumnIfMissing(qi, 'Comments', 'comment_type', { type: DataTypes.STRING(30), allowNull: true });

  const [rows] = await sequelize.query(
    'SELECT comment_id, message, commenter_role, comment_for FROM Comments WHERE comment_type IS NULL',
  );
  let updated = 0;
  for (const row of rows) {
    const { type, message } = splitLegacyMessage(row.message);
    let next = type;
    if (!next && (row.commenter_role === 'INDUSTRY_CONSULTANT' || String(row.comment_for || '').toLowerCase() === 'suggestion')) {
      next = 'suggestion';
    }
    if (!next) continue;
    await sequelize.query(
      'UPDATE Comments SET comment_type = ?, message = ? WHERE comment_id = ?',
      { replacements: [next, message, row.comment_id] },
    );
    updated += 1;
  }
  console.log(`[010_comment_type] ${updated} of ${rows.length} comment(s) given a type.`);
}

async function down({ context: { sequelize } }) {
  await removeColumnIfPresent(sequelize.getQueryInterface(), 'Comments', 'comment_type');
}

module.exports = { up, down };
