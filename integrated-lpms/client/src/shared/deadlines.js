/**
 * Shared Deadline & Overdue Helpers (Learning Plans + TOS)
 *
 * Rules:
 * - Learning Plan submission deadline: 7 days (1 week) before `classes_start`, leaving the
 *   remaining 1 week before start of classes as the approval window.
 * - Learning Plan advance reminder:    14 days (2 weeks) before `classes_start`.
 * - Learning Plan overdue rule:        Marked overdue once current time reaches `classes_start`
 *   (00:00:00+08:00 Asia/Manila) if NOT yet approved — whether submitted (in the approval cycle)
 *   or not submitted.
 * - Midterm TOS submission deadline:   7 days (1 week) before `midterm_exam`, leaving the
 *   remaining 1 week before exam day as the approval window.
 * - Final TOS submission deadline:     7 days (1 week) before `final_exam`.
 * - TOS advance reminder:              14 days (2 weeks) before `midterm_exam` / `final_exam`.
 * - TOS overdue rule:                  Marked overdue once current time reaches `midterm_exam` /
 *   `final_exam` (00:00:00+08:00 Asia/Manila) if NOT yet approved — whether still with the
 *   instructor (`draft`/`returned`) or awaiting Program Head / Dean approval (`pending`).
 */

const DAY_MS = 24 * 60 * 60 * 1000;
export const DAYS_BEFORE_DEADLINE = 7;
export const DAYS_BEFORE_LP_REMINDER = 14;
export const DAYS_BEFORE_TOS_REMINDER = 14;

const MANILA_DAY_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today in Asia/Manila as 'YYYY-MM-DD'. */
export const manilaToday = (now = Date.now()) => MANILA_DAY_FMT.format(new Date(now));

/** Extract 'YYYY-MM-DD' (Manila day for ISO timestamps, verbatim for DATEONLY). */
export const toManilaDay = (raw) => {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) {
    const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : null;
  }
  return MANILA_DAY_FMT.format(dt);
};

/** Subtract `days` calendar days from a 'YYYY-MM-DD' date string. */
export const subtractDays = (dateOnly, days = DAYS_BEFORE_DEADLINE) => {
  const day = toManilaDay(dateOnly);
  if (!day) return null;
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return null;
  const utc = new Date(Date.UTC(y, m - 1, d) - days * DAY_MS);
  if (Number.isNaN(utc.getTime())) return null;
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
};

/** Start-of-day ISO timestamp in Asia/Manila (+08:00) for a 'YYYY-MM-DD' day. */
export const startOfManilaDayIso = (dateOnly) => {
  const day = toManilaDay(dateOnly);
  if (!day) return null;
  const dt = new Date(`${day}T00:00:00+08:00`);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
};

/** End-of-day ISO timestamp in Asia/Manila (+08:00) for a 'YYYY-MM-DD' day. */
export const endOfManilaDayIso = (dateOnly) => {
  const day = toManilaDay(dateOnly);
  if (!day) return null;
  const dt = new Date(`${day}T23:59:59+08:00`);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
};

/**
 * Compute Learning Plan schedule milestones from a term/period record:
 * - `deadlineDate` / `submissionDueDate`: 1 week before `classes_start`
 * - `advanceReminderDate`: 2 weeks before `classes_start`
 * - `classesStartDate` / `overdueDate` / `overdueAt`: start of `classes_start` (00:00:00+08:00)
 */
export const deriveLearningPlanDeadline = (term) => {
  const classesStartDate = toManilaDay(term?.classes_start);
  const deadlineDate = subtractDays(classesStartDate, DAYS_BEFORE_DEADLINE);
  const advanceReminderDate = subtractDays(classesStartDate, DAYS_BEFORE_LP_REMINDER);
  const deadline = endOfManilaDayIso(deadlineDate);
  const overdueAt = startOfManilaDayIso(classesStartDate);
  return {
    deadlineDate,
    deadline,
    submissionDueDate: deadlineDate,
    submissionDeadline: deadline,
    advanceReminderDate,
    classesStartDate,
    overdueDate: classesStartDate,
    overdueAt,
  };
};

/** Compute Midterm / Final TOS schedule milestones ('YYYY-MM-DD' + ISO) from a term/period record. */
export const deriveTosDeadline = (term, examPeriod = 'Midterm') => {
  const isFinals = String(examPeriod || '').trim().toLowerCase().startsWith('final');
  const examDate = toManilaDay(isFinals ? term?.final_exam : term?.midterm_exam);
  const deadlineDate = subtractDays(examDate, DAYS_BEFORE_DEADLINE);
  const advanceReminderDate = subtractDays(examDate, DAYS_BEFORE_TOS_REMINDER);
  const deadline = endOfManilaDayIso(deadlineDate);
  const overdueAt = startOfManilaDayIso(examDate);
  return {
    deadlineDate,
    deadline,
    submissionDueDate: deadlineDate,
    submissionDeadline: deadline,
    advanceReminderDate,
    examDate,
    overdueDate: examDate,
    overdueAt,
  };
};

/**
 * Resolve the Learning Plan submission deadline and start-of-classes overdue threshold for an assignment row,
 * preferring server-enriched fields and falling back to period/term metadata.
 */
export const resolveLearningPlanDeadline = (row, fallbackTerm = null) => {
  const period = row?.period || row?.ProgramCourseOffering?.period || row?.offering?.period || fallbackTerm;
  const fromPeriod = deriveLearningPlanDeadline(period);

  const deadlineDate = toManilaDay(row?.deadlineDate || row?.learningPlanDeadlineDate || row?.deadline || row?.learningPlanDeadline)
    || fromPeriod.deadlineDate;
  const deadline = row?.deadline || row?.learningPlanDeadline || endOfManilaDayIso(deadlineDate) || fromPeriod.deadline;

  const classesStartDate = toManilaDay(row?.classesStartDate || row?.overdueDate || row?.overdueAt)
    || fromPeriod.classesStartDate;
  const overdueAt = row?.overdueAt || startOfManilaDayIso(classesStartDate) || fromPeriod.overdueAt;
  const advanceReminderDate = toManilaDay(row?.advanceReminderDate)
    || subtractDays(classesStartDate, DAYS_BEFORE_LP_REMINDER)
    || fromPeriod.advanceReminderDate;

  return {
    deadlineDate,
    deadline,
    submissionDueDate: deadlineDate,
    submissionDeadline: deadline,
    advanceReminderDate,
    classesStartDate,
    overdueDate: classesStartDate,
    overdueAt,
  };
};

/**
 * Learning Plan overdue rule:
 * Marked overdue once current time reaches `classes_start` (00:00:00+08:00 Asia/Manila)
 * if NOT approved — whether submitted (in the approval cycle) or not submitted.
 */
export const isLearningPlanOverdue = (deadlineInfoOrClassesStart, statusOrApproved, now = Date.now()) => {
  if (!deadlineInfoOrClassesStart) return false;
  const isApproved = typeof statusOrApproved === 'boolean'
    ? statusOrApproved
    : String(statusOrApproved || '').trim().toLowerCase() === 'approved';
  if (isApproved) return false;

  const threshold = (typeof deadlineInfoOrClassesStart === 'object' && !(deadlineInfoOrClassesStart instanceof Date))
    ? (deadlineInfoOrClassesStart.overdueAt
      || deadlineInfoOrClassesStart.overdueDate
      || deadlineInfoOrClassesStart.classesStartDate
      || deadlineInfoOrClassesStart.classes_start
      || null)
    : deadlineInfoOrClassesStart;
  if (!threshold) return false;

  let dueMs;
  if (threshold instanceof Date) {
    dueMs = threshold.getTime();
  } else {
    const raw = String(threshold).trim();
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00+08:00` : raw;
    dueMs = new Date(iso).getTime();
  }
  if (Number.isNaN(dueMs)) return false;

  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  return nowMs >= dueMs;
};

/**
 * TOS overdue rule:
 * Marked overdue once current time reaches the exam date (00:00:00+08:00 Asia/Manila)
 * if NOT approved — whether still with the instructor (draft/returned) or with PH/Dean (pending).
 */
export const isTosOverdue = (tosScheduleOrExamDate, statusOrApproved, now = Date.now()) => {
  if (!tosScheduleOrExamDate) return false;
  const isApproved = typeof statusOrApproved === 'boolean'
    ? statusOrApproved
    : String(statusOrApproved || '').trim().toLowerCase() === 'approved';
  if (isApproved) return false;

  const threshold = (typeof tosScheduleOrExamDate === 'object' && !(tosScheduleOrExamDate instanceof Date))
    ? (tosScheduleOrExamDate.overdueAt
      || tosScheduleOrExamDate.overdueDate
      || tosScheduleOrExamDate.examDate
      || null)
    : tosScheduleOrExamDate;
  if (!threshold) return false;

  let dueMs;
  if (threshold instanceof Date) {
    dueMs = threshold.getTime();
  } else {
    const raw = String(threshold).trim();
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00+08:00` : raw;
    dueMs = new Date(iso).getTime();
  }
  if (Number.isNaN(dueMs)) return false;

  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  return nowMs >= dueMs;
};

/**
 * Unified overdue rule for Learning Plans and TOS:
 * Must be approved up to the deadline; otherwise once past the deadline it is overdue.
 */
export const isDeadlineOverdue = (deadlineOrDay, statusOrApproved, now = Date.now()) => {
  if (!deadlineOrDay) return false;
  const isApproved = typeof statusOrApproved === 'boolean'
    ? statusOrApproved
    : String(statusOrApproved || '').trim().toLowerCase() === 'approved';
  if (isApproved) return false;

  const raw = String(deadlineOrDay).trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T23:59:59+08:00` : raw;
  const dueMs = new Date(iso).getTime();
  if (Number.isNaN(dueMs)) return false;

  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  return nowMs > dueMs;
};

/** True when a non-approved item's deadline is today in Asia/Manila. */
export const isDueToday = (deadlineOrDay, statusOrApproved, now = Date.now()) => {
  if (!deadlineOrDay) return false;
  const isApproved = typeof statusOrApproved === 'boolean'
    ? statusOrApproved
    : String(statusOrApproved || '').trim().toLowerCase() === 'approved';
  if (isApproved) return false;
  const dueDay = toManilaDay(deadlineOrDay);
  if (!dueDay) return false;
  return dueDay === manilaToday(now);
};
