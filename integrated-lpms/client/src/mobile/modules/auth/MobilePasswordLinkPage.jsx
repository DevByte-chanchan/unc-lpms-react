import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AuthAPI } from '../../../shared/api.js';
import { useAuth } from '../../../shared/AuthContext.jsx';
import { homeFor, newPasswordChecks } from '../../../shared/auth/authRules.js';
import { MobileAlert } from '../../components/MobileAlert.jsx';
import { MShimmerBar } from '../../components/MobileSkeleton.jsx';
import { MobileAuthLayout, MobileBrand } from './MobileAuthLayout.jsx';
import { MobileBootScreen } from './MobileBootScreen.jsx';
import { MobileContinueAs } from './MobileContinueAs.jsx';
import { MobilePasswordChecklist, MobilePasswordField } from './MobilePasswordFields.jsx';
import styles from './MobileAuth.module.css';

const GONE_INVITE =
  'This link has been replaced by a newer one or has expired. Check your inbox for the latest email from LPMS.';
const GONE_RESET =
  'This link has expired or was already used. Ask for a new one from Forgot password.';

const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || name;

export function MobilePasswordLinkPage({ mode = 'invite' }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const { user, loading, activeRole, logout, signIn, switchRole } = useAuth();

  const [info, setInfo] = useState(null);
  const [gone, setGone] = useState(null);
  const [switching, setSwitching] = useState(false);
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [chooseFrom, setChooseFrom] = useState(null);
  const [busyRole, setBusyRole] = useState(null);

  const goneMsg = mode === 'invite' ? GONE_INVITE : GONE_RESET;

  useEffect(() => {
    let cancelled = false;
    if (!token) {
      setGone(goneMsg);
      return undefined;
    }
    if (mode === 'reset') {
      setInfo({ email: searchParams.get('email') || '', display_name: '' });
      return undefined;
    }
    AuthAPI.invitation(token)
      .then((data) => {
        if (!cancelled) setInfo(data?.invitation || data);
      })
      .catch((err) => {
        if (!cancelled) {
          setGone(
            err.status
              ? err.message || goneMsg
              : 'Could not reach the server. Check your connection and reload this page.'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, mode, goneMsg, searchParams]);

  if (chooseFrom) {
    return (
      <MobileContinueAs
        roles={chooseFrom}
        busyRole={busyRole}
        onPick={async (role) => {
          setBusyRole(role);
          try {
            await switchRole(role);
            navigate(homeFor(role), { replace: true });
          } finally {
            setBusyRole(null);
          }
        }}
      />
    );
  }

  if (loading || (!info && !gone)) {
    return <MobileBootScreen />;
  }

  if (gone) {
    return (
      <MobileAuthLayout
        rightAriaLabel={mode === 'reset' ? 'Reset Link Expired' : 'Invitation Link Expired'}
      >
        <MobileBrand />
        <MobileAlert tone="error">{gone}</MobileAlert>
        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary}`}
          onClick={() =>
            navigate(mode === 'reset' ? '/forgot-password' : '/login', { replace: true })
          }
        >
          {mode === 'reset' ? 'Forgot password' : 'Go to login'}
        </button>
      </MobileAuthLayout>
    );
  }

  const someoneElse = Boolean(
    user &&
      info?.email &&
      String(user.email).toLowerCase() !== String(info.email).toLowerCase()
  );

  const checks = newPasswordChecks(next, confirm);
  const emailClash =
    Boolean(info?.email) && next.trim().toLowerCase() === String(info.email).toLowerCase();
  const valid = checks.every((c) => c.ok) && !emailClash;

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!valid || busy || someoneElse) return;
    setBusy(true);
    setError(null);
    try {
      const res =
        mode === 'invite'
          ? await AuthAPI.acceptInvitation(token, next)
          : await AuthAPI.resetPassword(token, next);
      if (res?.user) {
        const u = signIn(res.user, res.token);
        if ((u?.roles || []).length > 1) {
          setChooseFrom(u.roles);
        } else {
          navigate(homeFor(u?.activeRole), { replace: true });
        }
      } else {
        navigate('/login', { replace: true });
      }
    } catch (err) {
      if (err.status === 410) setGone(err.message || goneMsg);
      else
        setError(
          err.status
            ? err.message
            : 'Could not reach the server. Check your connection and try again.'
        );
      setBusy(false);
    }
  };

  const toggle = () => setShow((s) => !s);

  return (
    <MobileAuthLayout
      rightAriaLabel={mode === 'invite' ? 'Account Setup Form' : 'Reset Password Form'}
    >
      <MobileBrand />

      {someoneElse ? (
        <div className={styles.mismatchCard} role="alert">
          <span>
            You&apos;re signed in as <strong>{user.display_name}</strong>. Continue to{' '}
            {mode === 'invite' ? 'set a password' : 'reset the password'} for{' '}
            <strong>{info.display_name || info.email}</strong>? You&apos;ll be signed out of{' '}
            {firstName(user.display_name)}&apos;s account.
          </span>
          <div className={styles.mismatchActions}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              disabled={switching}
              onClick={async () => {
                setSwitching(true);
                try {
                  await logout({ redirectTo: null });
                } finally {
                  setSwitching(false);
                }
              }}
            >
              {switching ? (
                <>
                  <MShimmerBar inline label="Signing out…" width={30} />
                  <span>Signing out…</span>
                </>
              ) : (
                'Continue'
              )}
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              disabled={switching}
              onClick={() => navigate(homeFor(activeRole), { replace: true })}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.pageIntro}>
            <h2 className={styles.title}>
              {mode === 'invite'
                ? `Welcome, ${info.display_name || info.name || info.email}`
                : 'Choose a new password'}
            </h2>
            {mode === 'invite' && (
              <p className={styles.lead}>
                Choose a password to finish setting up your LPMS account.
              </p>
            )}
          </div>

          {info.email && (
            <div className={styles.field}>
              <span className={styles.label}>Email</span>
              <div className={styles.readonly}>{info.email}</div>
            </div>
          )}

          {mode === 'invite' && Array.isArray(info.roles) && info.roles.length > 0 && (
            <div className={styles.field}>
              <span className={styles.label}>Your access</span>
              <div className={styles.chips}>
                {info.roles.map((r) => (
                  <span key={r} className={styles.chip}>
                    {r}
                  </span>
                ))}
              </div>
            </div>
          )}

          <form className={styles.form} onSubmit={onSubmit} noValidate>
            <MobilePasswordField
              id="m-pl-new"
              label="New password"
              value={next}
              onChange={setNext}
              autoComplete="new-password"
              show={show}
              onToggle={toggle}
            />
            <MobilePasswordField
              id="m-pl-confirm"
              label="Confirm new password"
              value={confirm}
              onChange={setConfirm}
              autoComplete="new-password"
              show={show}
              onToggle={toggle}
            />

            <MobilePasswordChecklist checks={checks} emailClash={emailClash} />

            {error && <MobileAlert tone="error">{error}</MobileAlert>}

            <button
              type="submit"
              className={`${styles.btn} ${styles.btnPrimary}`}
              disabled={!valid || busy}
            >
              {busy ? (
                <>
                  <MShimmerBar
                    inline
                    label={mode === 'invite' ? 'Setting password…' : 'Saving…'}
                    width={34}
                  />
                  <span>{mode === 'invite' ? 'Setting password…' : 'Saving…'}</span>
                </>
              ) : mode === 'invite' ? (
                'Set password'
              ) : (
                'Save new password'
              )}
            </button>
          </form>
        </>
      )}
    </MobileAuthLayout>
  );
}

export function MobileResetPassword() {
  return <MobilePasswordLinkPage mode="reset" />;
}

export function MobileSetPassword() {
  return <MobilePasswordLinkPage mode="invite" />;
}

export default MobilePasswordLinkPage;
