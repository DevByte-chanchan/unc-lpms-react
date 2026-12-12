/**
 * The chosen academic term, shared by every page in all three modules.
 *
 *   <PeriodProvider>   (App.jsx) loads the real terms from /api/academic-periods
 *   usePeriod()        → { periods, currentPeriod (the chosen one), activeTerm (THE
 *                        current term), isCurrentTermActive (false = past term,
 *                        view only; true for the current and the upcoming term), setCurrentPeriodId, refreshPeriods, apiReachable,
 *                        periodsLoaded (false until the first /api/academic-periods answer, success or error:
 *                        pages show their skeleton instead of "no term" / empty states until then) }
 *   useTermFilter()    → the chosen term as { year: '2027', sem: '1st Sem' } for the
 *                        lists that ask the server by school year and semester
 *   termName(p)        → "1st Semester 2027–2028"
 *
 * Picking a term on one page keeps it on the next (and across reloads); signing
 * in starts again on the current term. A ?term=<id> link selects that term.
 * ScopedPeriodProvider is kept for the pages that wrap themselves in it; it now
 * shares this one choice instead of keeping its own.
 */
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { prettifyLabel, formatSemester } from '../modules/course-assignment/services/periodLabel.js';
import { manilaToday } from '../modules/course-assignment/services/termCalendar.js';
import { PeriodsAPI, AUTH_SIGNED_IN_EVENT } from '../modules/course-assignment/services/api.js';

const STORAGE_KEY = 'lpms.period_id';

const PeriodContext = React.createContext({
  periods: [],
  currentPeriod: null,
  activeTerm: null,
  isCurrentTermActive: true,
  isEarlyNextTerm: false,
  apiReachable: true,
  periodsLoaded: false,
  setCurrentPeriodId: () => {},
  refreshPeriods: () => {},
  openNextTerm: async () => null,
});

const semesterRank = (sem) => {
  const s = String(sem || '').trim().toLowerCase();
  if (s === 'summer' || s === 'midyear' || s === '3' || /^(summer|mid-?year)\b/.test(s)) return 3;
  if (s === '2' || s === 'second' || s === '2nd' || s === 'sem 2' || s.startsWith('2nd')) return 2;
  if (s === '1' || s === 'first' || s === '1st' || s === 'sem 1' || s.startsWith('1st')) return 1;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};

const parseStartYear = (sy) => {
  const m = String(sy || '').match(/(\d{4})/);
  return m ? Number(m[1]) : 0;
};

const normalizeDay = (value) => {
  if (!value) return null;
  const m = String(value).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
};

export const rankPeriod = (p) => {
  if (!p) return -Infinity;
  const year = parseStartYear(p.school_year || p.label);
  return year * 1e9 + semesterRank(p.semester) * 1e6 + (Number(p.sort_order) || 0) * 1e3 + (Number(p.id ?? p.academic_period_id) || 0);
};

/**
 * The immediate next term after `p`:
 *   1st Semester YYYY-(YYYY+1) → 2nd Semester YYYY-(YYYY+1)
 *   2nd Semester YYYY-(YYYY+1) → 1st Semester (YYYY+1)-(YYYY+2)
 *   Summer       YYYY-(YYYY+1) → 1st Semester (YYYY+1)-(YYYY+2)
 */
export const nextTermSpec = (p) => {
  if (!p) return null;
  const y = parseStartYear(p.school_year || p.label);
  if (!y) return null;
  const r = semesterRank(p.semester);
  if (r === 1) {
    const sy = `${y}-${y + 1}`;
    return { school_year: sy, semester: '2nd Semester', label: `2nd Semester SY ${sy}` };
  }
  const sy = `${y + 1}-${y + 2}`;
  return { school_year: sy, semester: '1st Semester', label: `1st Semester SY ${sy}` };
};

/** True when two period-like objects represent the same (school_year, semester). */
export const sameTermIdentity = (a, b) => {
  if (!a || !b) return false;
  const ya = parseStartYear(a.school_year || a.label);
  const yb = parseStartYear(b.school_year || b.label);
  if (!ya || !yb || ya !== yb) return false;
  const sa = semesterRank(a.semester);
  const sb = semesterRank(b.semester);
  return sa > 0 && sa === sb;
};

/** True strictly after `period.final_exam` (Asia/Manila date). False when unset or today <= final_exam. */
export const isFinalExamEnded = (period, today = manilaToday()) => {
  const finalDay = normalizeDay(period && period.final_exam);
  if (!finalDay) return false;
  const todayDay = normalizeDay(today) || manilaToday();
  return todayDay > finalDay;
};

/**
 * True when `period` is an early-opened next term (opened by Program Head after
 * the current term's final exam ended, before the VPAA officially activates it).
 */
export const isEarlyNextPeriod = (period, activeTerm) => {
  if (!period || !activeTerm) return false;
  const pid = Number(period.id ?? period.academic_period_id);
  const aid = Number(activeTerm.id ?? activeTerm.academic_period_id);
  if (pid && aid && pid === aid) return false;
  if (period.is_active) return false;
  // The next term opened early is status 'Upcoming' (one row, from the VPAA or a Program Head);
  // rows opened before that rule are status 'Active' with is_active false.
  if (period.status !== 'Upcoming' && period.status !== 'Active' && period.status !== 'Planned') return false;
  return rankPeriod(period) > rankPeriod(activeTerm);
};

/** THE current term: prefers is_active === true, else newest status === 'Active'. */
export const currentTermOf = (periods) => {
  const list = Array.isArray(periods) ? periods : [];
  const primary = list.filter((p) => Boolean(p.is_active));
  if (primary.length > 0) {
    return primary.reduce((best, p) => (rankPeriod(p) > rankPeriod(best) ? p : best), primary[0]);
  }
  const actives = list.filter((p) => p.status === 'Active');
  if (actives.length === 0) return null;
  return actives.reduce((best, p) => (rankPeriod(p) > rankPeriod(best) ? p : best), actives[0]);
};

// Writable: the current term, and the upcoming one the VPAA opened early (Program
// Heads prepare it, instructors start composing). Every other term is view only.
const isWritable = (period, periods) => {
  if (!period) return true;
  if (period.status === 'Upcoming' || period.status === 'Planned') return true;
  const current = currentTermOf(periods);
  if (!current) return false;
  return current.id === period.id || isEarlyNextPeriod(period, current);
};

/** "1st Semester 2027–2028" (en dash, no "SY"). */
export const termName = (p) => {
  if (!p) return '';
  const years = String(p.school_year || p.label || '').match(/(\d{4})\D+(\d{4})/);
  const sem = formatSemester(p.semester) || '';
  if (!years) return prettifyLabel(p.label) || sem;
  return `${sem} ${years[1]}–${years[2]}`.trim();
};

/** { year: '2027', sem: '1st Sem' | '2nd Sem' | 'Summer' } for a term, or null. */
export const termFilterOf = (p) => {
  if (!p) return null;
  const year = (String(p.school_year || p.label || '').match(/\d{4}/) || [''])[0];
  const r = semesterRank(p.semester);
  return { year, sem: r === 2 ? '2nd Sem' : r === 3 ? 'Summer' : '1st Sem' };
};

const readStored = () => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? Number(raw) : null;
  } catch {
    return null;
  }
};

export const PeriodProvider = ({ children }) => {
  const [periods, setPeriods] = React.useState([]);
  const [apiReachable, setApiReachable] = React.useState(true);
  const [currentId, setCurrentId] = React.useState(readStored);
  // True once the terms request has answered (success or error). Only read by pages that want to tell "terms still
  // loading" from "there are no terms"; nothing else depends on it.
  const [periodsLoaded, setPeriodsLoaded] = React.useState(false);

  const refreshPeriods = React.useCallback(async () => {
    let rows = [];
    try {
      const raw = await PeriodsAPI.list();
      rows = Array.isArray(raw)
        ? raw.map((p) => ({ ...p, id: p.id ?? p.academic_period_id, label: prettifyLabel(p.label) }))
        : [];
      setApiReachable(true);
    } catch (err) {
      // 401: signed out. 403: this account may not read terms (the Superuser): not an outage.
      if (err && (err.status === 401 || err.status === 403)) { setPeriodsLoaded(true); return; }
      console.warn('[periods] could not reach API:', err && err.message);
      setApiReachable(false);
      setPeriodsLoaded(true);
      return;
    }
    setPeriods(rows);
    setPeriodsLoaded(true);
    // Keep the chosen term while it exists; otherwise the current term.
    setCurrentId((prev) => {
      if (prev && rows.find((p) => p.id === prev)) return prev;
      const current = currentTermOf(rows);
      if (current) return current.id;
      return rows.length ? rows.reduce((best, p) => (rankPeriod(p) > rankPeriod(best) ? p : best), rows[0]).id : null;
    });
  }, []);

  React.useEffect(() => { refreshPeriods(); }, [refreshPeriods]);

  // A new sign-in starts on the current term.
  React.useEffect(() => {
    const onSignIn = () => {
      setCurrentId(null);
      setPeriodsLoaded(false);
      try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* storage unavailable */ }
      refreshPeriods();
    };
    window.addEventListener(AUTH_SIGNED_IN_EVENT, onSignIn);
    return () => window.removeEventListener(AUTH_SIGNED_IN_EVENT, onSignIn);
  }, [refreshPeriods]);

  React.useEffect(() => {
    try {
      if (currentId) window.localStorage.setItem(STORAGE_KEY, String(currentId));
    } catch {
      /* storage unavailable */
    }
  }, [currentId]);

  const openNextTerm = React.useCallback(async () => {
    const opened = await PeriodsAPI.openNext();
    await refreshPeriods();
    const id = opened && (opened.id ?? opened.academic_period_id);
    if (id) setCurrentId(id);
    return opened;
  }, [refreshPeriods]);

  const currentPeriod = periods.find((p) => p.id === currentId) || null;
  const activeTerm = React.useMemo(() => currentTermOf(periods), [periods]);
  const isCurrentTermActive = isWritable(currentPeriod, periods);
  const isEarlyNextTerm = Boolean(currentPeriod && activeTerm && isEarlyNextPeriod(currentPeriod, activeTerm));

  const value = React.useMemo(
    () => ({
      periods,
      currentPeriod,
      activeTerm,
      isCurrentTermActive,
      isEarlyNextTerm,
      apiReachable,
      periodsLoaded,
      setCurrentPeriodId: setCurrentId,
      refreshPeriods,
      openNextTerm,
    }),
    [periods, currentPeriod, activeTerm, isCurrentTermActive, isEarlyNextTerm, apiReachable, periodsLoaded, refreshPeriods, openNextTerm]
  );
  return <PeriodContext.Provider value={value}>{children}</PeriodContext.Provider>;
};

/**
 * Kept for the pages that wrap themselves in it. It no longer keeps a separate
 * choice: it shares the app-wide one, and applies a ?term=<id> link to it.
 */
export const ScopedPeriodProvider = ({ children }) => {
  const parent = React.useContext(PeriodContext);
  const [searchParams] = useSearchParams();
  const linkedTerm = Number(searchParams.get('term')) || null;
  const { periods, setCurrentPeriodId } = parent;
  React.useEffect(() => {
    if (linkedTerm && (Array.isArray(periods) ? periods : []).some((p) => p.id === linkedTerm)) {
      setCurrentPeriodId(linkedTerm);
    }
  }, [linkedTerm, periods, setCurrentPeriodId]);
  return children;
};

export const usePeriod = () => React.useContext(PeriodContext);

/** The chosen term as the year / semester filter some lists send to the server. */
export const useTermFilter = () => {
  const { currentPeriod, activeTerm, isCurrentTermActive, periods, periodsLoaded } = usePeriod();
  const picked = currentPeriod || activeTerm;
  const f = termFilterOf(picked);
  return {
    period: picked,
    year: f ? f.year : null,
    sem: f ? f.sem : null,
    isPastTerm: Boolean(picked) && !isCurrentTermActive,
    ready: Array.isArray(periods) && periods.length > 0 && Boolean(picked),
    periodsLoaded,
  };
};
