/**
 * Shared Deadline & Overdue Helpers (Learning Plans + TOS)
 *
 * Rules:
 * - Learning Plan deadline: 7 days (1 week) before `classes_start` set on the VPAA side.
 * - Midterm TOS deadline:   7 days (1 week) before `midterm_exam`.
 * - Final TOS deadline:     7 days (1 week) before `final_exam`.
 * - Overdue rule:           Both Learning Plans and TOS must be APPROVED up to the deadline;
 *                           if not approved and past the deadline (Asia/Manila), it is overdue.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
export const DAYS_BEFORE_DEADLINE = 7;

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

/** End-of-day ISO timestamp in Asia/Manila (+08:00) for a 'YYYY-MM-DD' day. */
export const endOfManilaDayIso = (dateOnly) => {
  const day = toManilaDay(dateOnly);
  if (!day) return null;
  const dt = new Date(`${day}T23:59:59+08:00`);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
};

/** Compute Learning Plan deadline ('YYYY-MM-DD' + ISO) from a term/period record. */
export const deriveLearningPlanDeadline = (term) => {
  const deadlineDate = subtractDays(term?.classes_start, DAYS_BEFORE_DEADLINE);
  return {
    deadlineDate,
    deadline: endOfManilaDayIso(deadlineDate),
  };
};

/** Compute Midterm / Final TOS deadline ('YYYY-MM-DD' + ISO) from a term/period record. */
export const deriveTosDeadline = (term, examPeriod = 'Midterm') => {
  const isFinals = String(examPeriod || '').trim().toLowerCase().startsWith('final');
  const baseDate = isFinals ? term?.final_exam : term?.midterm_exam;
  const deadlineDate = subtractDays(baseDate, DAYS_BEFORE_DEADLINE);
  return {
    deadlineDate,
    deadline: endOfManilaDayIso(deadlineDate),
  };
};

/**
 * Resolve the Learning Plan deadline date ('YYYY-MM-DD') and ISO string for an assignment row,
 * preferring server-enriched fields and falling back to period/term metadata.
 */
export const resolveLearningPlanDeadline = (row, fallbackTerm = null) => {
  if (row?.deadlineDate || row?.learningPlanDeadlineDate) {
    const deadlineDate = toManilaDay(row.deadlineDate || row.learningPlanDeadlineDate);
    return {
      deadlineDate,
      deadline: row.deadline || row.learningPlanDeadline || endOfManilaDayIso(deadlineDate),
    };
  }
  if (row?.deadline || row?.learningPlanDeadline) {
    const iso = row.deadline || row.learningPlanDeadline;
    return {
      deadlineDate: toManilaDay(iso),
      deadline: iso,
    };
  }
  const period = row?.period || row?.ProgramCourseOffering?.period || row?.offering?.period || fallbackTerm;
  return deriveLearningPlanDeadline(period);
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
