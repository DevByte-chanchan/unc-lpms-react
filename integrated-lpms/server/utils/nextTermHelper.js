'use strict';

/**
 * Pure helpers for next-term sequence & early-unlock eligibility.
 *
 * Rules:
 *   - 1st Semester YYYY-(YYYY+1)  → 2nd Semester YYYY-(YYYY+1)
 *   - 2nd Semester YYYY-(YYYY+1)  → 1st Semester (YYYY+1)-(YYYY+2)
 *   - Summer       YYYY-(YYYY+1)  → 1st Semester (YYYY+1)-(YYYY+2)
 *
 * Unlock rule:
 *   - Locked before or on the current term's final_exam date (or when final_exam is unset).
 *   - Unlocked strictly after the current term's final_exam date (Asia/Manila date > final_exam).
 *
 * An early-opened next term is stored in academic_periods with:
 *   - is_active: false  (VPAA's current active term keeps is_active: true)
 *   - status: 'Active'  (open / writable, not Closed)
 *   - rankPeriod(period) > rankPeriod(activeTerm)
 */

const MANILA_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today in Asia/Manila as 'YYYY-MM-DD'. */
function manilaToday(now = Date.now()) {
  return MANILA_DAY.format(new Date(now));
}

/** Normalize a DATEONLY string or Date to 'YYYY-MM-DD', or null. */
function normalizeDateOnly(value) {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return MANILA_DAY.format(value);
  }
  const m = String(value).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

/** Semester rank: 1 = 1st Semester, 2 = 2nd Semester, 3 = Summer, 0 = unknown. */
function semesterRank(sem) {
  const s = String(sem || '').trim().toLowerCase();
  if (!s) return 0;
  if (/^(3|summer|mid-?year)\b|\b(summer|mid-?year)\b/.test(s)) return 3;
  if (/^2\b|\b(2nd|second)\b/.test(s)) return 2;
  if (/^1\b|\b(1st|first)\b/.test(s)) return 1;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/** Extract the starting 4-digit year of a school_year string (e.g., '2026-2027' -> 2026). */
function parseSchoolYearStart(schoolYear) {
  const m = String(schoolYear || '').match(/(\d{4})/);
  return m ? Number(m[1]) : 0;
}

/** Chronological rank for sorting / comparing academic periods. */
function rankPeriod(period) {
  if (!period) return -Infinity;
  const y = parseSchoolYearStart(period.school_year || period.label);
  const sem = semesterRank(period.semester);
  const sortOrder = Number(period.sort_order) || 0;
  const id = Number(period.academic_period_id ?? period.id) || 0;
  return y * 1e9 + sem * 1e6 + sortOrder * 1e3 + id;
}

/**
 * Compute the immediate next term after `period`:
 *   1st Semester 2026-2027 → 2nd Semester 2026-2027
 *   2nd Semester 2026-2027 → 1st Semester 2027-2028
 *   Summer       2026-2027 → 1st Semester 2027-2028
 */
function nextTermSpec(period) {
  if (!period) return null;
  const y = parseSchoolYearStart(period.school_year || period.label);
  if (!y) return null;
  const r = semesterRank(period.semester);
  if (r === 1) {
    const sy = `${y}-${y + 1}`;
    return {
      school_year: sy,
      semester: '2nd Semester',
      label: `2nd Semester SY ${sy}`,
    };
  }
  const sy = `${y + 1}-${y + 2}`;
  return {
    school_year: sy,
    semester: '1st Semester',
    label: `1st Semester SY ${sy}`,
  };
}

/** True when two period-like objects represent the exact same (school_year, semester). */
function sameTermIdentity(a, b) {
  if (!a || !b) return false;
  const ya = parseSchoolYearStart(a.school_year || a.label);
  const yb = parseSchoolYearStart(b.school_year || b.label);
  if (!ya || !yb || ya !== yb) return false;
  const sa = semesterRank(a.semester);
  const sb = semesterRank(b.semester);
  return sa > 0 && sa === sb;
}

/**
 * True strictly after the period's final_exam date in Asia/Manila time.
 * False if final_exam is missing or today <= final_exam.
 */
function isFinalExamEnded(period, today = manilaToday()) {
  const finalDay = normalizeDateOnly(period?.final_exam);
  if (!finalDay) return false;
  const todayDay = normalizeDateOnly(today) || manilaToday();
  return todayDay > finalDay;
}

/**
 * True when `period` is an early-opened future term (open for Program Head setup
 * before VPAA officially sets its dates and promotes it to is_active = true).
 */
function isEarlyNextPeriod(period, activeTerm) {
  if (!period || !activeTerm) return false;
  const pid = Number(period.academic_period_id ?? period.id);
  const aid = Number(activeTerm.academic_period_id ?? activeTerm.id);
  if (pid && aid && pid === aid) return false;
  if (period.is_active) return false;
  // The next term opened early is status 'Upcoming' (one row, from the VPAA or a Program Head);
  // rows opened before that rule are status 'Active' with is_active false.
  if (period.status !== 'Upcoming' && period.status !== 'Active' && period.status !== 'Planned') return false;
  return rankPeriod(period) > rankPeriod(activeTerm);
}

/**
 * Authoritative current term picker: prefers `is_active === true` first,
 * falling back to `status === 'Active'` only if none has `is_active === true`.
 */
function pickActiveTerm(periods) {
  const list = Array.isArray(periods) ? periods : [];
  const primary = list.filter((p) => Boolean(p.is_active));
  if (primary.length > 0) {
    return primary.reduce((best, p) => (rankPeriod(p) > rankPeriod(best) ? p : best), primary[0]);
  }
  const fallback = list.filter((p) => p.status === 'Active');
  if (fallback.length === 0) return null;
  return fallback.reduce((best, p) => (rankPeriod(p) > rankPeriod(best) ? p : best), fallback[0]);
}

module.exports = {
  manilaToday,
  normalizeDateOnly,
  semesterRank,
  parseSchoolYearStart,
  rankPeriod,
  nextTermSpec,
  sameTermIdentity,
  isFinalExamEnded,
  isEarlyNextPeriod,
  pickActiveTerm,
};
