import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { NavContext } from './NavContext.js';
import styles from './NavRail.module.sass';

/**
 * The side navigation's frame, shared by every layout.
 *
 *   <NavProvider>                 a tiny open/closed store (no React state here,
 *     <NavRail>{nav}</NavRail>    so nothing else in the shell re-renders on hover)
 *     …header (NavMenuButton), page…
 *   </NavProvider>
 *
 * Why it is smooth:
 *   - The nav panel is position: fixed and lies over the page; the layout only
 *     reserves the collapsed width (72px), so the page never moves.
 *   - The nav's contents use ONE layout for both states (NavRail geometry: icons
 *     centred at x = 36px), so opening only reveals more of them — icons and the
 *     seal never move, nothing wraps or mounts.
 *   - One CSS transition on the panel's width (200ms ease-out); `will-change`
 *     only while it runs. Labels fade in 120ms after it starts opening and
 *     disappear at once when it closes (pure CSS on data-nav-collapsed).
 *   - Only this rail and the header's menu button subscribe to the open state;
 *     the nav component itself never re-renders on hover.
 *   - prefers-reduced-motion: no animation at all.
 *
 * Opens on hover where the device can hover (120ms delay; closes 250ms after
 * the mouse leaves), on keyboard focus, and from the menu button on touch screens.
 */
const OPEN_DELAY = 120;
const CLOSE_DELAY = 250;

const canHover = () => {
  try {
    return window.matchMedia('(hover: hover)').matches;
  } catch {
    return true;
  }
};

function createNavStore() {
  let expanded = false;
  const listeners = new Set();
  return {
    get: () => expanded,
    set: (next) => {
      const value = typeof next === 'function' ? next(expanded) : next;
      if (value === expanded) return;
      expanded = value;
      listeners.forEach((l) => l());
    },
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

/** The open/closed state for components that need to show it (the rail, the menu button). */
export const useNavExpanded = (store) => useSyncExternalStore(store ? store.subscribe : () => () => {}, store ? store.get : () => false);

export function NavProvider({ children }) {
  const storeRef = useRef(null);
  if (!storeRef.current) storeRef.current = createNavStore();
  const store = storeRef.current;
  // Stable for the provider's lifetime: changing the open state never changes this value.
  const value = useMemo(() => ({
    available: true,
    store,
    open: () => store.set(true),
    close: () => store.set(false),
    toggle: () => store.set((v) => !v),
  }), [store]);
  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

export default function NavRail({ children, className = '' }) {
  return (
    <NavContext.Consumer>
      {(nav) => <Rail nav={nav} className={className}>{children}</Rail>}
    </NavContext.Consumer>
  );
}

function Rail({ nav, className, children }) {
  const expanded = useNavExpanded(nav.store);
  const panelRef = useRef(null);
  const timer = useRef(null);
  const [animating, setAnimating] = useState(false);
  const shown = useRef(expanded);

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  const setLater = useCallback((value, ms) => {
    clear();
    if (!ms) { nav.store.set(value); return; }
    timer.current = setTimeout(() => { timer.current = null; nav.store.set(value); }, ms);
  }, [nav.store]);

  // will-change only while the width transition runs: set when the state really changes, cleared on
  // transitionend or after 300ms (the end event doesn't always fire, e.g. with reduced motion).
  useEffect(() => {
    if (shown.current === expanded) return undefined;
    shown.current = expanded;
    setAnimating(true);
    const t = setTimeout(() => setAnimating(false), 300);
    return () => clearTimeout(t);
  }, [expanded]);

  // A tap or click outside the open panel, or Escape, closes it.
  useEffect(() => {
    if (!expanded) return undefined;
    const onDown = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target) && !e.target.closest?.('[data-nav-menu-button]')) setLater(false, 0);
    };
    const onKey = (e) => { if (e.key === 'Escape') setLater(false, 0); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [expanded, setLater]);

  return (
    <div className={`${styles.rail} ${className}`.trim()} data-layout-nav>
      <nav
        ref={panelRef}
        aria-label="Main navigation"
        className={`${styles.panel} ${animating ? styles.animating : ''}`.trim()}
        data-nav-collapsed={expanded ? 'false' : 'true'}
        // On the container only: mouseenter/leave don't fire for each item inside.
        onMouseEnter={() => { if (canHover()) setLater(true, OPEN_DELAY); }}
        onMouseLeave={() => { if (canHover()) setLater(false, CLOSE_DELAY); }}
        onFocus={(e) => { if (e.target.matches?.(':focus-visible')) setLater(true, 0); }}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setLater(false, 0); }}
        onTransitionEnd={(e) => { if (e.target === e.currentTarget && e.propertyName === 'width') setAnimating(false); }}
        onClick={(e) => {
          // Touch: a tap on a link closes the overlay.
          if (!canHover() && e.target.closest?.('[role="link"]')) setLater(false, 0);
        }}
      >
        {children}
      </nav>
    </div>
  );
}
