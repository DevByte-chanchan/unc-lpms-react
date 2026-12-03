'use strict';

/**
 * Past terms are read-only: Course Assignment writes are allowed only in the
 * current term (is_active = true) or an early-opened next term (opened after
 * the current term's final exam ended, with status = 'Active' and rank > current).
 */

const db = require('../models');
const { isEarlyNextPeriod } = require('../utils/nextTermHelper');

async function currentTerm() {
  const active = await db.AcademicPeriod.findOne({
    where: { is_active: true },
    order: [['sort_order', 'DESC'], ['academic_period_id', 'DESC']],
  });
  if (active) return active;
  return db.AcademicPeriod.findOne({
    where: { status: 'Active' },
    order: [['sort_order', 'DESC'], ['academic_period_id', 'DESC']],
  });
}

/** True when writes are permitted for `period` given the current active term. */
function isPeriodWritable(period, current) {
  if (!period || !current) return false;
  if (Number(period.academic_period_id) === Number(current.academic_period_id)) return true;
  return isEarlyNextPeriod(period, current);
}

/**
 * The 403 body when `periodId` is read-only (not the current term and not an
 * early-opened next term), or null when the write may go ahead.
 * A missing periodId means "the current term".
 */
async function pastTermProblem(periodId) {
  const current = await currentTerm();
  if (!current) return { error: 'There is no current term. The VPAA opens one on the Academic Terms page.', code: 'NO_CURRENT_TERM' };
  if (periodId === undefined || periodId === null || periodId === '') return null;
  if (Number(periodId) === Number(current.academic_period_id)) return null;
  const period = await db.AcademicPeriod.findByPk(Number(periodId));
  if (period && isPeriodWritable(period, current)) return null;
  return {
    error: `${period ? period.label : 'That term'} is a past term and is read-only. Changes are allowed only in the current term (${current.label}) or an unlocked next term.`,
    code: 'PAST_TERM_READ_ONLY',
  };
}

module.exports = { currentTerm, isPeriodWritable, pastTermProblem };
