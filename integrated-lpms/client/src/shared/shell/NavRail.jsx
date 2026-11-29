import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavContext, useNav } from './NavContext.js';
import styles from './NavRail.module.sass';

/**
 * The side navigation's frame, shared by every layout.
 *
 *   <NavProvider>          the open/closed state, around the whole layout so the
 *     <NavRail>{nav}</NavRail>   header's NavMenuButton can reach it
 *     …header, page…
 *   </NavProvider>
 *
 * Collapsed (icons and the seal) by default. It opens:
 *   - on hover, where the device can hover: 150 ms after the pointer enters,
 *     closing 300 ms after it leaves, so crossing it quickly doesn't flicker;
 *   - when keyboard focus moves into it, closing when focus leaves;
 *   - from the header's menu button on touch screens (NavMenuButton).
 * Open, it overlays the page: the layout only ever reserves the collapsed width.
 * The nav inside reads `data-nav-collapsed` to hide its labels.
 */
const OPEN_DELAY = 150;
const CLOSE_DELAY = 300;

const canHover = () => {
  try {
    return window.matchMedia('(hover: hover)').matches;
  } catch {
    return true;
  }
};

export function NavProvider({ children }) {
  const [expanded, setExpanded] = useState(false);
  const timer = useRef(null);

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  const setLater = useCallback((value, ms) => {
    clear();
    if (!ms) { setExpanded(value); return; }
    timer.current = setTimeout(() => setExpanded(value), ms);
  }, []);
  const open = useCallback(() => setLater(true, 0), [setLater]);
  const close = useCallback(() => setLater(false, 0), [setLater]);
  const toggle = useCallback(() => { clear(); setExpanded((v) => !v); }, []);

  const value = useMemo(
    () => ({ expanded, collapsed: !expanded, open, close, toggle, setLater, available: true }),
    [expanded, open, close, toggle, setLater]
  );
  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

export default function NavRail({ children, className = '' }) {
  const nav = useNav();
  const panelRef = useRef(null);
  const { expanded, close, open, setLater } = nav;

  // A tap or click outside the open panel, or Escape, closes it.
  useEffect(() => {
    if (!expanded) return undefined;
    const onDown = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target) && !e.target.closest?.('[data-nav-menu-button]')) close();
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [expanded, close]);

  const hoverable = (e) => e.pointerType === 'mouse' && canHover();

  return (
    <div className={`${styles.rail} ${className}`.trim()} data-layout-nav>
      <nav
        ref={panelRef}
        aria-label="Main navigation"
        className={styles.panel}
        data-nav-collapsed={expanded ? 'false' : 'true'}
        onPointerEnter={(e) => { if (hoverable(e)) setLater(true, OPEN_DELAY); }}
        onPointerLeave={(e) => { if (hoverable(e)) setLater(false, CLOSE_DELAY); }}
        onFocus={(e) => { if (e.target.matches?.(':focus-visible')) open(); }}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setLater(false, 0); }}
        onClick={(e) => {
          // Touch: a tap on a link closes the overlay.
          if (!canHover() && e.target.closest?.('[role="link"]')) close();
        }}
      >
        {children}
      </nav>
    </div>
  );
}
