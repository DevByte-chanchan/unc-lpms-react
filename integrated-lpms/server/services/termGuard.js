'use strict';

/**
 * Past terms are read-only: Course Assignment writes are allowed only in the
 * current term (the one academic period with is_active = true).
 */

const db = require('../models');

async function currentTerm() {
  return db.AcademicPeriod.findOne({
    where: { is_active: true },
    order: [['sort_order', 'DESC'], ['academic_period_id', 'DESC']],
  });
}

/**
 * The 403 body when `periodId` is not the current term, or null when the
 * write may go ahead. A missing periodId means "the current term".
 */
async function pastTermProblem(periodId) {
  const current = await currentTerm();
  if (!current) return { error: 'There is no current term. The VPAA opens one on the Academic Terms page.', code: 'NO_CURRENT_TERM' };
  if (periodId === undefined || periodId === null || periodId === '') return null;
  if (Number(periodId) === Number(current.academic_period_id)) return null;
  const period = await db.AcademicPeriod.findByPk(Number(periodId));
  return {
    error: `${period ? period.label : 'That term'} is a past term and is read-only. Changes are allowed only in the current term (${current.label}).`,
    code: 'PAST_TERM_READ_ONLY',
  };
}

module.exports = { currentTerm, pastTermProblem };
