/**
 * UndoToast — the one card for "your upload landed / was undone / failed",
 * used by every upload and Undo.
 *
 *   <UndoToast
 *     tone="success"                       // 'success' (green check) | 'error' (red alert)
 *     message="7 departments added"        // bold, plain: what happened, with the real count
 *     detail={(s) => `You can undo this for ${s} seconds.`}   // grey line; a function gets the seconds left
 *     expiresAt={Date.now() + batch.ms_remaining}   // the server's undo deadline → thin shrinking bar
 *     windowMs={30000}                     // the whole window, for the bar's full width
 *     onExpire={() => …}                   // the window has ended
 *     onUndo={() => …} undoing={false}     // the "Undo" text button (only while the window is open)
 *     onClose={() => …}                    // ✕ or Esc
 *     autoCloseMs={3000}                   // for a final state ("Upload undone…")
 *   />
 *
 * Bottom-right, above everything (so it stays clickable over a dialog's dim).
 * The page doesn't change size while it shows. Hovering it changes nothing: the
 * server's window keeps running, and the card stays until it ends anyway.
 * Only the message is in the live region, so a screen reader announces it once
 * (not every second of the countdown).
 */
import React from 'react';
import { CheckCircle, AlertCircle, X } from 'react-feather';
import styles from './UndoToast.module.sass';

let openCount = 0;
const markOpen = (delta) => {
  openCount = Math.max(0, openCount + delta);
  if (typeof document === 'undefined') return;
  if (openCount > 0) document.body.dataset.undoToast = 'open';
  else delete document.body.dataset.undoToast;
};

export default function UndoToast({
  tone = 'success', message, detail, expiresAt = null, windowMs = 30000,
  onExpire, onUndo, undoing = false, onClose, autoCloseMs = null,
}) {
  const [now, setNow] = React.useState(() => Date.now());
  const expireRef = React.useRef(onExpire);
  const closeRef = React.useRef(onClose);
  expireRef.current = onExpire;
  closeRef.current = onClose;

  React.useEffect(() => { markOpen(1); return () => markOpen(-1); }, []);

  // The countdown is read from the deadline, not accumulated ticks, so a
  // throttled background tab can't promise seconds the server won't honour.
  React.useEffect(() => {
    if (!expiresAt) return undefined;
    setNow(Date.now());
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= expiresAt) {
        clearInterval(id);
        if (expireRef.current) expireRef.current();
      }
    }, 200);
    return () => clearInterval(id);
  }, [expiresAt]);

  React.useEffect(() => {
    if (!autoCloseMs) return undefined;
    const id = setTimeout(() => { if (closeRef.current) closeRef.current(); }, autoCloseMs);
    return () => clearTimeout(id);
  }, [autoCloseMs, message]);

  React.useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && closeRef.current) closeRef.current(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const msLeft = expiresAt ? Math.max(0, expiresAt - now) : 0;
  const seconds = Math.ceil(msLeft / 1000);
  const fraction = expiresAt ? Math.min(1, msLeft / (windowMs || 30000)) : 0;
  const detailText = typeof detail === 'function' ? detail(seconds) : detail;
  const Icon = tone === 'error' ? AlertCircle : CheckCircle;
  const canUndo = Boolean(onUndo) && Boolean(expiresAt) && msLeft > 0;

  return (
    <div className={`${styles.card} ${tone === 'error' ? styles.error : ''}`.trim()}>
      <Icon size={20} className={styles.icon} aria-hidden="true" />
      <div className={styles.text}>
        <div role="status" aria-live="polite" aria-atomic="true">
          <strong key={message} className={styles.message}>{message}</strong>
        </div>
        {detailText && <div className={styles.detail}>{detailText}</div>}
      </div>
      <div className={styles.actions}>
        {canUndo && (
          <button type="button" className={styles.undo} onClick={onUndo} disabled={undoing}>
            {undoing ? 'Undoing…' : 'Undo'}
          </button>
        )}
        {onClose && (
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {expiresAt && (
        <div className={styles.track} aria-hidden="true">
          <div className={styles.bar} style={{ transform: `scaleX(${fraction})` }} />
        </div>
      )}
    </div>
  );
}
