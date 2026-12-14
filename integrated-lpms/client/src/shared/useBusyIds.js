import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Per-item busy state for list actions (Export, Create account, Issue NTE, …): only the item that was clicked shows
 * its progress, the others stay as they are and can be used at the same time.
 *
 *   const busy = useBusyIds();
 *   busy.isBusy(row.id)                       → true while that row's action runs
 *   busy.run(row.id, async () => { … })       → runs it; a second click on the same row while it runs does nothing
 *                                               (returns undefined); the id is removed when it ends, even on error
 *   busy.alive()                              → false once the list is gone: check it before setting state after an await
 *   busy.count                                → how many run now
 *
 * Ids are compared as strings, so 12 and '12' are the same row. Nothing is set after the component unmounts.
 */
export default function useBusyIds() {
  const [ids, setIds] = useState(() => new Set());
  const running = useRef(new Set()); // in step at once, before React re-renders (a fast double click)
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const isBusy = useCallback((id) => ids.has(String(id)), [ids]);
  const alive = useCallback(() => mounted.current, []);

  const run = useCallback(async (id, fn) => {
    const key = String(id);
    if (running.current.has(key)) return undefined;
    running.current.add(key);
    setIds((prev) => new Set(prev).add(key));
    try {
      return await fn();
    } finally {
      running.current.delete(key);
      if (mounted.current) {
        setIds((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    }
  }, []);

  return { isBusy, run, alive, count: ids.size };
}
