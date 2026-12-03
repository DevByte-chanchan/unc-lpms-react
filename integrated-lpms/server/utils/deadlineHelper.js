'use strict';

/**
 * Shared Academic Period Deadline & Overdue Helpers (Learning Plans + TOS)
 *
 * Rules:
 * - Learning Plan deadline: 7 days (1 week) before `classes_start` of the academic period.
 * - Midterm TOS deadline:   7 days (1 week) before `midterm_exam` (unless overridden).
 * - Final TOS deadline:     7 days (1 week) before `final_exam` (unless overridden).
 * - Overdue rule:           Both Learning Plans and TOS must be APPROVED up to the deadline.
 *                           If not approved and current time is past the deadline (end of deadline
 *                           day 23:59:59+08:00 in Asia/Manila), the item is overdue.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_BEFORE_DEADLINE = 7;

const MANILA_DAY_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: process.env.LPMS_TIMEZONE || 'Asia/Manila',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Extract 'YYYY-MM-DD' from a DATEONLY string, ISO string, or Date object. */
function normalizeDateOnly(raw) {
  if (!raw) return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    return MANILA_DAY_FMT.format(raw);
  }
  const str = String(raw).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return MANILA_DAY_FMT.format(parsed);
}

/** Subtract `days` calendar days from a 'YYYY-MM-DD' string (timezone-safe). */
function subtractCalendarDays(dateOnly, days = DAYS_BEFORE_DEADLINE) {
  const day = normalizeDateOnly(dateOnly);
  if (!day) return null;
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return null;
  const utc = new Date(Date.UTC(y, m - 1, d) - days * DAY_MS);
  if (Number.isNaN(utc.getTime())) return null;
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** Convert a 'YYYY-MM-DD' date to end-of-day ISO string in Asia/Manila (+08:00). */
function endOfManilaDayIso(dateOnly) {
  const day = normalizeDateOnly(dateOnly);
  if (!day) return null;
  const dt = new Date(`${day}T23:59:59+08:00`);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

/** Today in Asia/Manila as 'YYYY-MM-DD'. */
function manilaToday(now = new Date()) {
  const dt = now instanceof Date ? now : new Date(now);
  return MANILA_DAY_FMT.format(dt);
}

/**
 * Derive a deadline 7 days prior to a base calendar date.
 * Returns { deadline: ISOString | null, deadlineDate: 'YYYY-MM-DD' | null }.
 */
function deriveDeadlineFromDate(rawBaseDate, daysBefore = DAYS_BEFORE_DEADLINE) {
  const deadlineDate = subtractCalendarDays(rawBaseDate, daysBefore);
  if (!deadlineDate) return { deadline: null, deadlineDate: null };
  return {
    deadline: endOfManilaDayIso(deadlineDate),
    deadlineDate,
  };
}

/** Derive Learning Plan deadline (1 week before classes_start). */
function deriveLearningPlanDeadline(periodRecord) {
  if (!periodRecord?.classes_start) {
    return { deadline: null, deadlineDate: null };
  }
  return deriveDeadlineFromDate(periodRecord.classes_start, DAYS_BEFORE_DEADLINE);
}

/** Derive TOS deadline (1 week before midterm_exam or final_exam, respecting deadline_override). */
function deriveTosDeadline(periodRecord, examPeriod, statusRow = null) {
  if (statusRow?.deadline_override) {
    const dt = new Date(statusRow.deadline_override);
    if (!Number.isNaN(dt.getTime())) {
      return {
        deadline: dt.toISOString(),
        deadlineDate: MANILA_DAY_FMT.format(dt),
      };
    }
  }
  const s = String(examPeriod || 'Midterm').trim().toLowerCase();
  const rawDate = (s === 'finals' || s === 'final')
    ? periodRecord?.final_exam
    : periodRecord?.midterm_exam;
  return deriveDeadlineFromDate(rawDate, DAYS_BEFORE_DEADLINE);
}

/**
 * Compute all term deadlines from an AcademicPeriod record.
 */
function computeTermDeadlines(periodRecord) {
  const lp = deriveLearningPlanDeadline(periodRecord);
  const midtermTos = deriveTosDeadline(periodRecord, 'Midterm');
  const finalTos = deriveTosDeadline(periodRecord, 'Finals');
  return {
    learningPlan: lp,
    midtermTos,
    finalTos,
  };
}

/**
 * Unified overdue rule for both Learning Plans and TOS:
 * Must be approved up to the deadline; otherwise once current time passes the deadline, it is overdue.
 *
 * @param {string|Date|null} deadline - ISO timestamp or 'YYYY-MM-DD' date string
 * @param {string|boolean} statusOrApproved - status string ('Approved', 'approved', 'Draft', 'Pending', 'Returned') or boolean isApproved
 * @param {Date|number} [now=new Date()]
 * @returns {boolean}
 */
function isDeadlineOverdue(deadline, statusOrApproved, now = new Date()) {
  if (!deadline) return false;
  const isApproved = typeof statusOrApproved === 'boolean'
    ? statusOrApproved
    : String(statusOrApproved || '').trim().toLowerCase() === 'approved';
  if (isApproved) return false;

  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (Number.isNaN(nowMs)) return false;

  // If given a pure 'YYYY-MM-DD' date, treat deadline as end-of-day Asia/Manila
  const raw = String(deadline).trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T23:59:59+08:00` : raw;
  const dueMs = new Date(iso).getTime();
  if (Number.isNaN(dueMs)) return false;

  return nowMs > dueMs;
}

module.exports = {
  DAYS_BEFORE_DEADLINE,
  normalizeDateOnly,
  subtractCalendarDays,
  endOfManilaDayIso,
  manilaToday,
  deriveDeadlineFromDate,
  deriveLearningPlanDeadline,
  deriveTosDeadline,
  computeTermDeadlines,
  isDeadlineOverdue,
};
