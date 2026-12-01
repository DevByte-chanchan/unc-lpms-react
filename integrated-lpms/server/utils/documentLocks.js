'use strict';

// The Program Head's "Confirm & lock" on the four Program Documents (migration 016). A course document (COAEP, CO-PO)
// is locked per offering; a program document (front pages, PO / PEO) per program and term, so a new term can be
// checked again.

const db = require('../models');
const { currentTerm } = require('../services/termGuard');

const COURSE_KINDS = ['coaep', 'co-po'];
const PROGRAM_KINDS = ['front', 'po-peo'];
const LABEL = { coaep: 'COAEP', 'co-po': 'CO and PO alignment', front: 'front pages', 'po-peo': 'PO and PEO table' };

const periodOf = async (kind) => (PROGRAM_KINDS.includes(kind) ? Number((await currentTerm())?.academic_period_id) || 0 : 0);

// { lockedAt, lockedBy } or null
const lockOf = async (kind, targetId) => {
  const [row] = await db.sequelize.query(
    'SELECT locked_at AS lockedAt, locked_by AS lockedBy FROM DocumentLocks WHERE kind = ? AND target_id = ? AND period_id = ?',
    { replacements: [kind, Number(targetId), await periodOf(kind)], type: db.Sequelize.QueryTypes.SELECT },
  );
  return row || null;
};

const lock = async (kind, targetId, userId) => db.sequelize.query(
  'INSERT IGNORE INTO DocumentLocks (kind, target_id, period_id, locked_by) VALUES (?, ?, ?, ?)',
  { replacements: [kind, Number(targetId), await periodOf(kind), userId || null] },
);

// The refusal for a change to a locked document, or null.
const lockedProblem = async (kind, targetId) => (await lockOf(kind, targetId)
  ? `The Program Head confirmed and locked the ${LABEL[kind]}, so it can no longer be changed.`
  : null);

module.exports = { COURSE_KINDS, PROGRAM_KINDS, lockOf, lock, lockedProblem };
