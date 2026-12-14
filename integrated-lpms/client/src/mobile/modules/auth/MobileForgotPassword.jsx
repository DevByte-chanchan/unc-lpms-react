import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthAPI } from '../../../shared/api.js';
import {
  ALLOWED_EMAIL_DOMAIN,
  DOMAIN_MESSAGE,
  completeEmail,
  isAllowedEmail,
} from '../../../shared/auth/authRules.js';
import { MobileAlert } from '../../components/MobileAlert.jsx';
import { MShimmerBar } from '../../components/MobileSkeleton.jsx';
import { MobileAuthLayout, MobileBrand } from './MobileAuthLayout.jsx';
import styles from './MobileAuth.module.css';

const SENT = 'If that email is registered, we sent a reset link.';

export function MobileForgotPassword() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const full = completeEmail(email);
    if (full !== email) setEmail(full);
    if (!isAllowedEmail(full)) {
      setEmailError(DOMAIN_MESSAGE);
      return;
    }
    setEmailError(null);

    setBusy(true);
    try {
      const { message } = await AuthAPI.forgotPassword(full);
      setSent(message || SENT);
    } catch (err) {
      setError(
        err.status ? err.message : 'Could not reach the server. Check your connection and try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <MobileAuthLayout rightAriaLabel="Forgot Password Form">
      <MobileBrand />
      <div className={styles.pageIntro}>
        <h2 className={styles.title}>Forgot your password?</h2>
        <p className={styles.lead}>
          Enter your UNC email and we&apos;ll send you a link to choose a new one. The link works
          for 1 hour.
        </p>
      </div>

      {sent ? (
        <>
          <MobileAlert tone="success">{sent} Check your inbox (and Spam).</MobileAlert>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            onClick={() => navigate('/login', { replace: true })}
          >
            Back to sign in
          </button>
        </>
      ) : (
        <form className={styles.form} onSubmit={onSubmit} noValidate>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="m-forgot-email">
              Email
            </label>
            <input
              id="m-forgot-email"
              className={`${styles.input} ${emailError ? styles.inputInvalid : ''}`}
              type="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="username"
              placeholder={`name@${ALLOWED_EMAIL_DOMAIN}`}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (emailError) setEmailError(null);
              }}
              onBlur={() => setEmail((v) => completeEmail(v))}
              aria-invalid={Boolean(emailError)}
              aria-describedby={emailError ? 'm-forgot-email-error' : 'm-forgot-email-help'}
            />
            {emailError ? (
              <span id="m-forgot-email-error" className={styles.fieldError}>
                {emailError}
              </span>
            ) : (
              <span id="m-forgot-email-help" className={styles.help}>
                Use your UNC email (@{ALLOWED_EMAIL_DOMAIN}).
              </span>
            )}
          </div>

          {error && <MobileAlert tone="error">{error}</MobileAlert>}

          <button
            type="submit"
            className={`${styles.btn} ${styles.btnPrimary}`}
            disabled={busy}
          >
            {busy ? (
              <>
                <MShimmerBar inline label="Sending…" width={34} />
                <span>Sending…</span>
              </>
            ) : (
              'Send reset link'
            )}
          </button>

          <button
            type="button"
            className={styles.linkBtn}
            onClick={() => navigate('/login')}
          >
            Back to sign in
          </button>
        </form>
      )}
    </MobileAuthLayout>
  );
}

export default MobileForgotPassword;
