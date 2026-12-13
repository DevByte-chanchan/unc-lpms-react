import React from 'react';
import { usePeriod } from '../services/period.jsx';

/**
 * One term's list, and whether it has answered yet — so a page shows its skeleton, not its empty state, until the
 * first response for the chosen term is in.
 *
 *   const list = useTermList(periodId, (id) => DepartmentsAPI.list(id));
 *   list.loading   true while the terms or this term's list are not in yet (and again after switching term)
 *   list.rows      this term's rows ([] while loading, so nothing from the previous term shows)
 *   list.error     the last load failed (rows from an earlier answer for this same term are kept)
 *   list.refresh() refetch; resolves when it has answered. The current rows stay on screen meanwhile, so an import or
 *                  an edit never flashes the empty state or drops counts to 0 between "saved" and "reloaded".
 *   list.setRows   optimistic edits, as a setState
 *
 * `extraKey`: anything else the fetch depends on (a department, a program): changing it also shows the skeleton.
 * A late answer for a term (or key) the user has already left is ignored.
 */
export default function useTermList(periodId, fetcher, extraKey = '') {
  const { periodsLoaded } = usePeriod();
  const key = periodId ? `${periodId}|${extraKey}` : null;
  const [state, setState] = React.useState({ key: undefined, rows: [], error: null });
  const seq = React.useRef(0);
  const fetchRef = React.useRef(fetcher);
  fetchRef.current = fetcher;

  const refresh = React.useCallback(() => {
    const ticket = ++seq.current;
    if (!key) {
      setState({ key: null, rows: [], error: null });
      return Promise.resolve();
    }
    return Promise.resolve()
      .then(() => fetchRef.current(periodId))
      .then((rows) => {
        if (ticket === seq.current) setState({ key, rows: Array.isArray(rows) ? rows : [], error: null });
      })
      .catch((err) => {
        if (ticket !== seq.current) return;
        // Keep what this term already showed; a first load that fails shows the error, not "No … yet".
        setState((prev) => ({ key, rows: prev.key === key ? prev.rows : [], error: err || new Error('Could not load') }));
      });
    // periodId is part of key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  React.useEffect(() => { refresh(); }, [refresh]);

  const setRows = React.useCallback((updater) => {
    setState((prev) => ({ ...prev, rows: typeof updater === 'function' ? updater(prev.rows) : updater }));
  }, []);

  const loading = !periodsLoaded || (key !== null && state.key !== key);
  return {
    rows: loading ? [] : state.rows,
    setRows,
    loading,
    loaded: !loading,
    error: loading ? null : state.error,
    refresh,
  };
}

/** The list could not be loaded (and there is nothing earlier to show): say so, with a retry — not "No … yet". */
export const ListError = ({ what = 'this list', error, onRetry }) => (
  <div role="alert" style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '32px 16px', textAlign: 'center' }}>
    <div style={{ fontSize: 16, fontWeight: 600, color: '#991B1B' }}>Couldn't load {what}</div>
    <div style={{ fontSize: 13, color: '#6B7280', maxWidth: 440 }}>{(error && error.message) || 'The server did not answer.'}</div>
    {onRetry && (
      <button type="button" onClick={onRetry}
        style={{ marginTop: 4, height: 36, padding: '0 16px', background: '#FFFFFF', border: '1px solid #18191A', borderRadius: 8, color: '#18191A', cursor: 'pointer', fontWeight: 500 }}>
        Try again
      </button>
    )}
  </div>
);

/** A load failed but earlier rows are still on screen: a slim notice above the table. */
export const StaleListNotice = ({ what = 'the list', onRetry }) => (
  <div role="status" style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
    <span>Couldn't refresh {what}; showing what was loaded before.</span>
    {onRetry && <button type="button" onClick={onRetry} style={{ background: 'none', border: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer', fontSize: 13 }}>Retry</button>}
  </div>
);
