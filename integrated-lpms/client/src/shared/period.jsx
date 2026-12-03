/**
 * The chosen academic term, shared by every page in all three modules.
 *
 *   <PeriodProvider>   (App.jsx) loads the real terms from /api/academic-periods
 *   usePeriod()        → { periods, currentPeriod (the chosen one), activeTerm (THE
 *                        current term), isCurrentTermActive (false = past term,
 *                        view only; true for the current and the upcoming term), setCurrentPeriodId, refreshPeriods, apiReachable }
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
import { PeriodsAPI, AUTH_SIGNED_IN_EVENT } from '../modules/course-assignment/services/api.js';

const STORAGE_KEY = 'lpms.period_id';

const PeriodContext = React.createContext({
  periods: [],
  currentPeriod: null,
  activeTerm: null,
  isCurrentTermActive: true,
  apiReachable: true,
  setCurrentPeriodId: () => {},
  refreshPeriods: () => {},
});

const semesterRank = (sem) => {
  const s = String(sem || '').trim().toLowerCase();
  if (s === 'summer' || s === '3') return 3;
  if (s === '2' || s === 'second' || s === '2nd' || s === 'sem 2' || s.startsWith('2nd')) return 2;
  if (s === '1' || s === 'first' || s === '1st' || s === 'sem 1' || s.startsWith('1st')) return 1;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};

export const rankPeriod = (p) => {
  if (!p) return -Infinity;
  const m = String(p.school_year || '').match(/(\d{4})/);
  const year = m ? Number(m[1]) : 0;
  return year * 1e9 + semesterRank(p.semester) * 1e6 + (Number(p.sort_order) || 0) * 1e3 + (Number(p.id) || 0);
};

/** THE current term: the newest Active one. */
export const currentTermOf = (periods) => {
  const list = Array.isArray(periods) ? periods : [];
  const actives = list.filter((p) => p.status === 'Active' || p.is_active);
  if (actives.length === 0) return null;
  return actives.reduce((best, p) => (rankPeriod(p) > rankPeriod(best) ? p : best), actives[0]);
};

// Writable: the current term, and the upcoming one the VPAA opened early (Program
// Heads prepare it, instructors start composing). Every other term is view only.
const isWritable = (period, periods) => {
  if (!period) return true;
  if (period.status === 'Upcoming') return true;
  const current = currentTermOf(periods);
  return !!current && current.id === period.id;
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

  const refreshPeriods = React.useCallback(async () => {
    let rows = [];
    try {
      const raw = await PeriodsAPI.list();
      rows = Array.isArray(raw)
        ? raw.map((p) => ({ ...p, id: p.id ?? p.academic_period_id, label: prettifyLabel(p.label) }))
        : [];
      setApiReachable(true);
    } catch (err) {
      if (err && err.status === 401) return;
      console.warn('[periods] could not reach API:', err && err.message);
      setApiReachable(false);
      return;
    }
    setPeriods(rows);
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

  const currentPeriod = periods.find((p) => p.id === currentId) || null;
  const activeTerm = React.useMemo(() => currentTermOf(periods), [periods]);
  const isCurrentTermActive = isWritable(currentPeriod, periods);

  const value = React.useMemo(
    () => ({ periods, currentPeriod, activeTerm, isCurrentTermActive, apiReachable, setCurrentPeriodId: setCurrentId, refreshPeriods }),
    [periods, currentPeriod, activeTerm, isCurrentTermActive, apiReachable, refreshPeriods]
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
  const { currentPeriod, activeTerm, isCurrentTermActive, periods } = usePeriod();
  const picked = currentPeriod || activeTerm;
  const f = termFilterOf(picked);
  return {
    period: picked,
    year: f ? f.year : null,
    sem: f ? f.sem : null,
    isPastTerm: Boolean(picked) && !isCurrentTermActive,
    ready: Array.isArray(periods) && periods.length > 0 && Boolean(picked),
  };
};
