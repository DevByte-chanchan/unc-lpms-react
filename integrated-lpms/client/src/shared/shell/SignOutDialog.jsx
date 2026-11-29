/**
 * SignOutDialog — the ONE sign-out confirmation, used by every sign-out button
 * (the side nav's "Sign out", Settings, the change-password screens).
 *
 *   <SignOutDialog open={open} onCancel={() => setOpen(false)} onBeforeSignOut={closeSettings} />
 *
 *   "Sign out?" — "Are you sure you want to sign out of the Learning Plan Management System?"
 *   [Cancel] (outlined)  [Sign out] (solid UNC red)
 *
 * Focus starts on Cancel. Esc and the X close it. While signing out, Sign out
 * reads "Signing out…" and both buttons are disabled, so it can't run twice.
 * Signing out itself is useAuth().logout (shared/AuthContext.jsx), which ends on
 * /login.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useAuth } from '../AuthContext.jsx';
import useDialogFocus from './useDialogFocus.js';
import styles from './DueDateDialog.module.sass';

const UNC_RED = '#B91C1C';

const SignOutDialogWindow = ({ onCancel, onBeforeSignOut }) => {
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);
  // A ref as well as state: two clicks in the same moment must not sign out twice.
  const busyRef = useRef(false);
  const windowRef = useRef(null);
  const cancelRef = useRef(null);
  useDialogFocus(windowRef, true);

  // Focus starts on Cancel (the safe choice).
  useEffect(() => {
    const id = requestAnimationFrame(() => cancelRef.current && cancelRef.current.focus());
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !busy) onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  const confirm = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (onBeforeSignOut) onBeforeSignOut();
      await logout();
    } finally {
      // Normally the app has already moved to /login and this window is gone.
      busyRef.current = false;
      setBusy(false);
    }
  };

  return createPortal(
    <>
      <div role="presentation" className={styles.backdrop} style={{ zIndex: 3500 }} onClick={() => { if (!busy) onCancel(); }} />
      <div ref={windowRef} role="alertdialog" aria-modal="true" aria-labelledby="sign-out-title" aria-describedby="sign-out-message" className={styles.window} style={{ zIndex: 3501 }}>
        <div className="app-window-header">
          <h2 id="sign-out-title" className="app-window-title">Sign out?</h2>
          <button type="button" className="app-icon-close" aria-label="Close" onClick={onCancel} disabled={busy}>
            <X size={16} strokeWidth={2} color="currentColor" />
          </button>
        </div>
        <div className={styles.body}>
          <p id="sign-out-message" style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.5, color: 'var(--ink)' }}>
            Are you sure you want to sign out of the Learning Plan Management System?
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button ref={cancelRef} type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              style={{ background: UNC_RED, borderColor: UNC_RED, color: '#FFFFFF' }}
              onClick={confirm}
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {busy ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </div>
      </div>
    </>,
    document.body
  );
};

const SignOutDialog = ({ open, onCancel, onBeforeSignOut }) =>
  open ? <SignOutDialogWindow onCancel={onCancel} onBeforeSignOut={onBeforeSignOut} /> : null;

export default SignOutDialog;
