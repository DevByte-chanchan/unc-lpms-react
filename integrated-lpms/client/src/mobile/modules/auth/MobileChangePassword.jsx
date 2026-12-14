import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthAPI } from '../../../shared/api.js';
import { useAuth } from '../../../shared/AuthContext.jsx';
import { homeFor, newPasswordChecks } from '../../../shared/auth/authRules.js';
import { MobileAlert } from '../../components/MobileAlert.jsx';
import { MobileSignOutSheet } from '../../components/MobileSignOutSheet.jsx';
import { MShimmerBar } from '../../components/MobileSkeleton.jsx';
import { MobileAuthLayout, MobileBrand } from './MobileAuthLayout.jsx';
import { MobilePasswordChecklist, MobilePasswordField } from './MobilePasswordFields.jsx';
import styles from './MobileAuth.module.css';

export function MobileChangePassword() {
  const navigate = useNavigate();
  const { user, activeRole, signIn } = useAuth();
  const forced = Boolean(user && user.must_change_password);

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const checks = [
    ...newPasswordChecks(next, confirm),
    { ok: next !== '' && next !== current, label: 'Different from your current password' },
  ];
  const notEmail = !(
    user && next.trim().toLowerCase() === String(user.email || '').toLowerCase()
  );
  const valid = current !== '' && checks.every((c) => c.ok) && notEmail;

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await AuthAPI.changePassword(current, next);
      if (res?.user) signIn(res.user, res.token);
      navigate(homeFor(activeRole), { replace: true });
    } catch (err) {
      setError(err.message || 'Could not change the password.');
      setBusy(false);
    }
  };

  const toggle = () => setShow((s) => !s);

  return (
    <>
      <MobileAuthLayout
        rightAriaLabel={forced ? 'Set Your Password Form' : 'Change Password Form'}
      >
        <MobileBrand />
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>{forced ? 'Set your password' : 'Change password'}</h2>
          <p className={styles.lead}>
            {forced
              ? 'You signed in with a temporary password. Choose your own password before going on.'
              : `Signed in as ${user ? user.email : ''}.`}
          </p>
        </div>

        <form className={styles.form} onSubmit={onSubmit} noValidate>
          <MobilePasswordField
            id="m-cp-current"
            label={forced ? 'Temporary password' : 'Current password'}
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
            show={show}
            onToggle={toggle}
          />
          <MobilePasswordField
            id="m-cp-new"
            label="New password"
            value={next}
            onChange={setNext}
            autoComplete="new-password"
            show={show}
            onToggle={toggle}
          />
          <MobilePasswordField
            id="m-cp-confirm"
            label="Confirm new password"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            show={show}
            onToggle={toggle}
          />

          <MobilePasswordChecklist checks={checks} emailClash={!notEmail} />

          {error && <MobileAlert tone="error">{error}</MobileAlert>}

          <button
            type="submit"
            className={`${styles.btn} ${styles.btnPrimary}`}
            disabled={!valid || busy}
          >
            {busy ? (
              <>
                <MShimmerBar inline label="Saving…" width={34} />
                <span>Saving…</span>
              </>
            ) : (
              'Save new password'
            )}
          </button>

          {forced ? (
            <button
              type="button"
              className={styles.linkBtn}
              onClick={() => setConfirmSignOut(true)}
            >
              Sign out instead
            </button>
          ) : (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={() =>
                window.history.state && window.history.state.idx > 0
                  ? navigate(-1)
                  : navigate(homeFor(activeRole))
              }
            >
              Cancel
            </button>
          )}
        </form>
      </MobileAuthLayout>

      <MobileSignOutSheet open={confirmSignOut} onCancel={() => setConfirmSignOut(false)} />
    </>
  );
}

export default MobileChangePassword;
