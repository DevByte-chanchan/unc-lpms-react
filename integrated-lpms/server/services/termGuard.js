'use strict';

/**
 * Which terms can be written.
 *
 *   current    the one academic period with is_active = true (else, for older data,
 *              the newest with status 'Active')
 *   next       the next term opened early, status 'Upcoming' and is_active = false.
 *              ONE row, however it was opened: by the VPAA (Academic Terms, any time
 *              during the current term) or by a Program Head from the Course
 *              Assignment term picker once the current term's final exam has passed
 *              (POST /academic-periods/open-next). Program Heads prepare it (Course
 *              Offerings, Course Assignment) and instructors can start composing.
 *              The VPAA's Update Term promotes that same row.
 *   planned    the next term prepared by a Program Head before the OVPAA created it (status
 *              'Planned', migration 028): writable, no calendar, seen only by Program Heads; the
 *              VPAA's Update Term for the same school year + semester completes it in place
 *   past       everything else: read-only
 *
 * An early-opened row from before this rule (status 'Active', is_active false, after the
 * current term: utils/nextTermHelper.js isEarlyNextPeriod) is still writable.
 *
 * rollTerms() is the auto-close: once the current term's end date has passed it is
 * closed, and the next term (if any) becomes current. It runs when the server starts,
 * every hour, and whenever the terms are listed.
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

async function upcomingTerm() {
  return db.AcademicPeriod.findOne({
    where: { status: 'Upcoming', is_active: false },
    order: [['sort_order', 'DESC'], ['academic_period_id', 'DESC']],
  });
}

/** True for the current term and the next one opened early (the terms that can be written). */
const isWritableTerm = (period) => Boolean(period) && (Boolean(period.is_active) || period.status === 'Upcoming' || period.status === 'Planned');

/**
 * A term a Program Head prepared before the OVPAA created it (status 'Planned', migration 028):
 * no calendar, so no deadlines, Overdue labels or NTEs, and no notices to instructors yet.
 */
const isPlannedTerm = (period) => Boolean(period) && period.status === 'Planned';

/** The Planned term, if any (there is at most one: the term after the current one). */
async function plannedTerm() {
  return db.AcademicPeriod.findOne({ where: { status: 'Planned' }, order: [['sort_order', 'DESC'], ['academic_period_id', 'DESC']] });
}

/** True when writes are permitted for `period` given the current term. */
function isPeriodWritable(period, current) {
  if (!period) return false;
  if (isWritableTerm(period)) return true;
  if (!current) return false;
  if (Number(period.academic_period_id) === Number(current.academic_period_id)) return true;
  return isEarlyNextPeriod(period, current);
}

/**
 * The 403 body when `periodId` is read-only (not the current term and not the next term
 * opened early), or null when the write may go ahead. A missing periodId means "the current term".
 */
async function pastTermProblem(periodId) {
  const current = await currentTerm();
  const asked = periodId === undefined || periodId === null || periodId === '' ? null : Number(periodId);
  if (asked) {
    const period = await db.AcademicPeriod.findByPk(asked);
    if (period && isPeriodWritable(period, current)) return null;
    if (!current) {
      return { error: 'There is no current term. The VPAA opens one on the Academic Terms page.', code: 'NO_CURRENT_TERM' };
    }
    return {
      error: `${period ? period.label : 'That term'} is a past term and is read-only. Changes are allowed only in the current term (${current.label}) and the next term once it is opened.`,
      code: 'PAST_TERM_READ_ONLY',
    };
  }
  if (!current) return { error: 'There is no current term. The VPAA opens one on the Academic Terms page.', code: 'NO_CURRENT_TERM' };
  return null;
}

/** Today in Manila as YYYY-MM-DD (term dates are calendar days there). */
function manilaToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: process.env.LPMS_TIMEZONE || 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
const dateOnly = (d) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : null);

/** True when the term's end date is before `today` (a term without an end date never ends by itself). */
const hasEnded = (period, today = manilaToday()) => Boolean(period && dateOnly(period.end_date) && dateOnly(period.end_date) < today);

/**
 * True when `today` falls within the term's date scope: start_date (if set) <= today <= end_date.
 * Used when editing a closed past term whose dates are extended so today is back inside its scope.
 */
function coversDate(period, today = manilaToday()) {
  if (!period) return false;
  const start = dateOnly(period.start_date);
  const end = dateOnly(period.end_date);
  if (!end) return false;
  if (today > end) return false;
  if (start && today < start) return false;
  return true;
}

/**
 * Auto-close: a current term whose end date has passed is closed; the next term
 * becomes current. → { closed: label | null, started: period | null }
 */
async function rollTerms({ now = new Date() } = {}) {
  const today = manilaToday(now);
  const current = await currentTerm();
  if (!current || !current.is_active || !hasEnded(current, today)) return { closed: null, started: null };
  const next = await upcomingTerm();
  await db.sequelize.transaction(async (transaction) => {
    await current.update({ status: 'Closed', is_active: false, closed_at: new Date() }, { transaction });
    if (next) await next.update({ status: 'Active', is_active: true, closed_at: null }, { transaction });
  });
  return { closed: current.label, started: next || null };
}

module.exports = { currentTerm, upcomingTerm, plannedTerm, isPlannedTerm, isWritableTerm, isPeriodWritable, pastTermProblem, rollTerms, hasEnded, coversDate, manilaToday };
