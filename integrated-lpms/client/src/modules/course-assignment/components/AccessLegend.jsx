/**
 * AccessLegend — the small "?" button beside the ACCESS column header, and the
 * popup that explains every Access label.
 *
 *   - Icon-only button (HelpCircle, 16px, grey, darker on hover), with an
 *     aria-label, a tooltip and a visible keyboard focus ring. Clicking it never
 *     sorts the column.
 *   - The popup is rendered in a portal (so the table card can't clip it), about
 *     340px wide and at most min(360px, window height − 32px) tall. Its title row
 *     and close button stay put; only the list scrolls.
 *   - It opens below the button, flips above when there's no room, and shifts so
 *     it never passes the right or bottom edge. On a phone it is a centred dialog.
 *   - X, Escape or a click outside closes it, and focus returns to the button.
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, X } from 'react-feather';
import styles from './AccessLegend.module.sass';

const LABEL = 'What do the Access labels mean?';
const WIDTH = 340;
const MAX_HEIGHT = 360;
const EDGE = 16;
const PHONE = 600;

const AccessLegend = ({ states, order }) => {
  const [open, setOpen] = React.useState(false);
  const [pos, setPos] = React.useState(null); // { top, left, width, maxHeight, phone }
  const btnRef = React.useRef(null);
  const popRef = React.useRef(null);
  const titleId = React.useId();

  const close = React.useCallback(() => {
    setOpen(false);
    setPos(null);
    // Back to the "?" button.
    requestAnimationFrame(() => btnRef.current && btnRef.current.focus());
  }, []);

  // Place the popup inside the window: below the button, or above it, shifted off the edges.
  const place = React.useCallback(() => {
    const btn = btnRef.current;
    const pop = popRef.current;
    if (!btn) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const maxHeight = Math.min(MAX_HEIGHT, vh - 2 * EDGE);
    if (vw <= PHONE) {
      const width = Math.min(WIDTH, vw - 2 * EDGE);
      const h = pop ? Math.min(pop.offsetHeight, maxHeight) : maxHeight;
      setPos({ phone: true, width, maxHeight, left: Math.round((vw - width) / 2), top: Math.round(Math.max(EDGE, (vh - h) / 2)) });
      return;
    }
    const r = btn.getBoundingClientRect();
    const width = Math.min(WIDTH, vw - 2 * EDGE);
    const h = pop ? Math.min(pop.offsetHeight, maxHeight) : maxHeight;
    let left = r.left;
    left = Math.max(EDGE, Math.min(left, vw - width - EDGE));
    let top = r.bottom + 6;
    if (top + h > vh - EDGE) {
      const above = r.top - 6 - h;
      top = above >= EDGE ? above : Math.max(EDGE, vh - EDGE - h);
    }
    setPos({ phone: false, width, maxHeight, left: Math.round(left), top: Math.round(top) });
  }, []);

  React.useLayoutEffect(() => {
    if (!open) return;
    place();
    // A second pass once the popup has its real height.
    const id = requestAnimationFrame(place);
    return () => cancelAnimationFrame(id);
  }, [open, place]);

  React.useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (popRef.current && popRef.current.contains(e.target)) return;
      if (btnRef.current && btnRef.current.contains(e.target)) return;
      close();
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const onResize = () => place();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
    };
  }, [open, close, place]);

  // Move focus into the popup when it opens (its close button).
  React.useEffect(() => {
    if (open && pos && popRef.current) {
      const x = popRef.current.querySelector('button');
      if (x && !popRef.current.contains(document.activeElement)) x.focus();
    }
  }, [open, pos]);

  const toggle = (e) => {
    e.preventDefault();
    e.stopPropagation(); // never sorts the column
    if (open) close(); else setOpen(true);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={styles.trigger}
        onClick={toggle}
        onKeyDown={(e) => e.stopPropagation()}
        aria-label={LABEL}
        title={LABEL}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <HelpCircle size={16} aria-hidden="true" />
      </button>
      {open && createPortal(
        <>
          {pos && pos.phone && <div className={styles.backdrop} aria-hidden="true" />}
          <div
            ref={popRef}
            role="dialog"
            aria-modal={pos && pos.phone ? 'true' : undefined}
            aria-labelledby={titleId}
            className={styles.popup}
            style={pos
              ? { top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }
              : { top: -9999, left: -9999, width: WIDTH, maxHeight: MAX_HEIGHT, visibility: 'hidden' }}
          >
            <div className={styles.head}>
              <strong id={titleId}>What the Access labels mean</strong>
              <button type="button" className={styles.close} onClick={close} aria-label="Close">
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <ul className={styles.list}>
              {order.map((key) => {
                const s = states[key];
                return (
                  <li key={key} className={styles.item}>
                    <span className={styles.chip} style={s.tone}>{s.label}</span>
                    <span className={styles.means}>{s.means}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </>,
        document.body
      )}
    </>
  );
};

export default AccessLegend;
