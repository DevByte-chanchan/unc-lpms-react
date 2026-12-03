'use strict';

/**
 * Shared Academic Period Deadline & Overdue Helpers (Learning Plans + TOS)
 *
 * Rules:
 * - Learning Plan submission deadline: 7 days (1 week) before `classes_start` of the academic period,
 *   leaving the remaining 1 week before start of classes as the approval window.
 * - Learning Plan advance reminder:    14 days (2 weeks) before `classes_start`.
 * - Learning Plan overdue rule:        Marked overdue once current time reaches `classes_start`
 *   (00:00:00+08:00 Asia/Manila) if NOT yet approved — whether submitted (in the approval cycle)
 *   or not submitted.
 * - Midterm TOS deadline:              7 days (1 week) before `midterm_exam` (unless overridden).
 * - Final TOS deadline:                7 days (1 week) before `final_exam` (unless overridden).
 * - TOS overdue rule:                  Must be APPROVED up to the TOS deadline (end of deadline
 *   day 23:59:59+08:00 in Asia/Manila); otherwise overdue.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_BEFORE_DEADLINE = 7;
const DAYS_BEFORE_LP_REMINDER = 14;

/*
 * The VPAA's deadlines per term (Academic Terms → Deadlines; services/termDueDates.js keeps
 * this registry filled from term_due_dates): days before Start of classes for the learning
 * plan, before the Midterm / Final exam for the TOS. A term without them uses the defaults
 * above. A period record may also carry them itself (lp_days_before, tos_days_before).
 */
const termDays = new Map();   // academic_period_id → { learning_plan, tos_midterm, tos_final }
function setTermDays(map) {
  termDays.clear();
  for (const [id, days] of map) termDays.set(Number(id), days);
}
function daysFor(periodRecord, item) {
  const own = item === 'learning_plan' ? periodRecord?.lp_days_before : periodRecord?.tos_days_before;
  if (own !== undefined && own !== null && own !== '' && Number.isFinite(Number(own))) return Number(own);
  const id = Number(periodRecord?.academic_period_id ?? periodRecord?.id);
  const set = id ? termDays.get(id) : null;
  const v = set ? set[item] : undefined;
  return Number.isFinite(Number(v)) && v !== null ? Number(v) : DAYS_BEFORE_DEADLINE;
}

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

/** Convert a 'YYYY-MM-DD' date to start-of-day ISO string in Asia/Manila (+08:00). */
function startOfManilaDayIso(dateOnly) {
  const day = normalizeDateOnly(dateOnly);
  if (!day) return null;
  const dt = new Date(`${day}T00:00:00+08:00`);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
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

/**
 * Derive Learning Plan schedule milestones from an AcademicPeriod's `classes_start`:
 * - submission due date (`deadlineDate` / `submissionDueDate`): 1 week (7 days) before `classes_start`
 * - advance reminder date (`advanceReminderDate`): 2 weeks (14 days) before `classes_start`
 * - overdue threshold (`overdueDate` / `overdueAt`): start of `classes_start` (00:00:00+08:00)
 */
function deriveLearningPlanDeadline(periodRecord) {
  const classesStartDate = normalizeDateOnly(periodRecord?.classes_start);
  if (!classesStartDate) {
    return {
      deadline: null,
      deadlineDate: null,
      submissionDeadline: null,
      submissionDueDate: null,
      advanceReminderDate: null,
      classesStartDate: null,
      overdueDate: null,
      overdueAt: null,
    };
  }
  const submissionDueDate = subtractCalendarDays(classesStartDate, daysFor(periodRecord, 'learning_plan'));
  const advanceReminderDate = subtractCalendarDays(classesStartDate, DAYS_BEFORE_LP_REMINDER);
  const submissionDeadline = endOfManilaDayIso(submissionDueDate);
  const overdueAt = startOfManilaDayIso(classesStartDate);
  return {
    deadline: submissionDeadline,
    deadlineDate: submissionDueDate,
    submissionDeadline,
    submissionDueDate,
    advanceReminderDate,
    classesStartDate,
    overdueDate: classesStartDate,
    overdueAt,
  };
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
  return deriveDeadlineFromDate(rawDate, daysFor(periodRecord, (s === 'finals' || s === 'final') ? 'tos_final' : 'tos_midterm'));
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

/**
 * Learning Plan overdue rule:
 * Learning plans must be submitted 1 week before `classes_start`, leaving the remaining 1 week
 * for approval. A learning plan is marked overdue once current time reaches `classes_start`
 * (00:00:00+08:00 Asia/Manila) if it is NOT yet approved — whether submitted (in the approval cycle)
 * or not submitted.
 *
 * @param {object|string|Date|null} deadlineInfoOrClassesStart - result of deriveLearningPlanDeadline, period record, or classes_start date/ISO
 * @param {string|boolean} statusOrApproved - status string ('Approved', 'Draft', 'Pending', 'Returned') or boolean isApproved
 * @param {Date|number} [now=new Date()]
 * @returns {boolean}
 */
function isLearningPlanOverdue(deadlineInfoOrClassesStart, statusOrApproved, now = new Date()) {
  if (!deadlineInfoOrClassesStart) return false;
  const isApproved = typeof statusOrApproved === 'boolean'
    ? statusOrApproved
    : String(statusOrApproved || '').trim().toLowerCase() === 'approved';
  if (isApproved) return false;

  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (Number.isNaN(nowMs)) return false;

  let threshold = null;
  if (typeof deadlineInfoOrClassesStart === 'object' && !(deadlineInfoOrClassesStart instanceof Date)) {
    threshold = deadlineInfoOrClassesStart.overdueAt
      || deadlineInfoOrClassesStart.overdueDate
      || deadlineInfoOrClassesStart.classesStartDate
      || deadlineInfoOrClassesStart.classes_start
      || null;
  } else {
    threshold = deadlineInfoOrClassesStart;
  }
  if (!threshold) return false;

  let overdueMs;
  if (threshold instanceof Date) {
    overdueMs = threshold.getTime();
  } else {
    const raw = String(threshold).trim();
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00+08:00` : raw;
    overdueMs = new Date(iso).getTime();
  }
  if (Number.isNaN(overdueMs)) return false;

  return nowMs >= overdueMs;
}

module.exports = {
  DAYS_BEFORE_DEADLINE,
  DAYS_BEFORE_LP_REMINDER,
  normalizeDateOnly,
  subtractCalendarDays,
  startOfManilaDayIso,
  endOfManilaDayIso,
  manilaToday,
  deriveDeadlineFromDate,
  deriveLearningPlanDeadline,
  deriveTosDeadline,
  setTermDays,
  daysFor,
  computeTermDeadlines,
  isDeadlineOverdue,
  isLearningPlanOverdue,
};
