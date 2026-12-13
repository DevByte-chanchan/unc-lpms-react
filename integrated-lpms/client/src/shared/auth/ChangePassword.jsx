import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle } from 'react-feather';
import { AuthAPI } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { homeFor, newPasswordChecks } from './authRules.js';
import AuthSplitLayout from './AuthSplitLayout.jsx';
import { Brand } from './Login.jsx';
import { PasswordField, PasswordChecklist } from './PasswordFields.jsx';
import styles from './Login.module.sass';
import SignOutDialog from '../shell/SignOutDialog.jsx';

const cx = (...c) => c.filter(Boolean).join(' ');

// "Sign out instead" opens the one sign-out confirmation (shared/shell/SignOutDialog.jsx).
const ChangePassword = () => {
  const navigate = useNavigate();
  const { user, activeRole, signIn } = useAuth();
  const forced = !!(user && user.must_change_password);

  const [current, setCurrent] = React.useState('');
  const [next, setNext] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [show, setShow] = React.useState(false);
  const [error, setError] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [confirmSignOut, setConfirmSignOut] = React.useState(false);

  const checks = [
    ...newPasswordChecks(next, confirm),
    { ok: next !== '' && next !== current, label: 'Different from your current password' },
  ];
  const notEmail = !(user && next.trim().toLowerCase() === String(user.email || '').toLowerCase());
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
      <AuthSplitLayout rightAriaLabel={forced ? 'Set Your Password Form' : 'Change Password Form'}>
        <Brand />
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>{forced ? 'Set your password' : 'Change password'}</h2>
          <p className={styles.lead}>
            {forced
              ? 'You signed in with a temporary password. Choose your own password before going on.'
              : `Signed in as ${user ? user.email : ''}.`}
          </p>
        </div>
        <form className={styles.form} onSubmit={onSubmit} noValidate>
          <PasswordField
            id="cp-current"
            label={forced ? 'Temporary password' : 'Current password'}
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
            autoFocus
            show={show}
            onToggle={toggle}
          />
          <PasswordField
            id="cp-new"
            label="New password"
            value={next}
            onChange={setNext}
            autoComplete="new-password"
            show={show}
            onToggle={toggle}
          />
          <PasswordField
            id="cp-confirm"
            label="Confirm new password"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            show={show}
            onToggle={toggle}
          />

          <PasswordChecklist checks={checks} emailClash={!notEmail} />

          {error && (
            <div className={styles.alert} role="alert">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{error}</span>
            </div>
          )}

          <button type="submit" className={cx(styles.btn, styles.btnPrimary)} disabled={!valid || busy}>
            {busy ? (
              <>
                <span className={styles.spinner} aria-hidden="true" />
                Saving…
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
              className={cx(styles.btn, styles.btnSecondary)}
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
      </AuthSplitLayout>
      <SignOutDialog open={confirmSignOut} onCancel={() => setConfirmSignOut(false)} />
    </>
  );
};

export default ChangePassword;
