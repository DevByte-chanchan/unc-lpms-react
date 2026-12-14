import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../../shared/AuthContext.jsx';
import {
  ALLOWED_EMAIL_DOMAIN,
  DOMAIN_MESSAGE,
  completeEmail,
  homeFor,
  isAllowedEmail,
  safeNext,
} from '../../../shared/auth/authRules.js';
import {
  buildUatRoleOptions,
  fetchDemoConfig,
  getCachedDemoConfig,
} from '../../../shared/auth/demoConfig.js';
import { MobileAlert } from '../../components/MobileAlert.jsx';
import { MShimmerBar } from '../../components/MobileSkeleton.jsx';
import { MobileAuthLayout, MobileBrand } from './MobileAuthLayout.jsx';
import { MobileBootScreen } from './MobileBootScreen.jsx';
import { MobileContinueAs } from './MobileContinueAs.jsx';
import { MobileUatOnboarding } from './MobileUatOnboarding.jsx';
import styles from './MobileAuth.module.css';

const cx = (...parts) => parts.filter(Boolean).join(' ');

export function MobileLogin() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = searchParams.get('next');
  const linkEmail = String(searchParams.get('email') || '').trim().toLowerCase();
  const { user, loading, activeRole, login, switchRole, logout } = useAuth();

  const [email, setEmail] = useState(linkEmail);
  const otherUser = Boolean(user && linkEmail && String(user.email || '').toLowerCase() !== linkEmail);
  const [switchedFrom, setSwitchedFrom] = useState(null);

  useEffect(() => {
    if (!otherUser) return;
    setSwitchedFrom(user.name || user.email);
    setEmail(linkEmail);
    logout({ redirectTo: `/login?email=${encodeURIComponent(linkEmail)}` });
  }, [otherUser]); // eslint-disable-line react-hooks/exhaustive-deps

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailError, setEmailError] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [chooseFrom, setChooseFrom] = useState(null);
  const [busyRole, setBusyRole] = useState(null);

  const initialDemo = getCachedDemoConfig();
  const [demoConfig, setDemoConfig] = useState(initialDemo);
  const [demoLoaded, setDemoLoaded] = useState(Boolean(initialDemo));
  const [uatCompleted, setUatCompleted] = useState(false);
  const [revealAnimated, setRevealAnimated] = useState(false);
  const [autoTarget, setAutoTarget] = useState(null);
  const [typingStage, setTypingStage] = useState(null);

  const passwordRef = useRef(null);
  const emailRef = useRef(null);
  const performLoginRef = useRef(null);

  // Prevent saved browser autofill from mutating inputs right after sign-out
  const [locked, setLocked] = useState(true);
  const unlock = () => setLocked(false);

  useEffect(() => {
    let cancelled = false;
    let pollTimer = null;

    const load = (force = false) => {
      fetchDemoConfig({ force }).then((cfg) => {
        if (cancelled) return;
        setDemoConfig(cfg);
        setDemoLoaded(true);
        if (cfg?.resetting) {
          pollTimer = setTimeout(() => load(true), 3000);
        }
      });
    };

    load(false);
    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, []);

  const roleOptions = useMemo(
    () => buildUatRoleOptions(demoConfig?.accounts || []),
    [demoConfig]
  );

  const shouldShowUatOnboarding = Boolean(
    demoLoaded &&
      demoConfig?.demoMode &&
      roleOptions.length > 0 &&
      !linkEmail &&
      !uatCompleted
  );

  const continueAs = async (role) => {
    setBusyRole(role);
    try {
      await switchRole(role);
      navigate(homeFor(role), { replace: true });
    } catch {
      navigate(homeFor(role), { replace: true });
    } finally {
      setBusyRole(null);
    }
  };

  const performLogin = async (emailInput, passwordInput) => {
    setError(null);
    const full = completeEmail(emailInput);
    if (full !== emailInput) setEmail(full);
    if (!isAllowedEmail(full)) {
      setEmailError(DOMAIN_MESSAGE);
      return;
    }
    setEmailError(null);
    if (!passwordInput) {
      setError('Enter your password.');
      passwordRef.current?.focus();
      return;
    }

    setBusy(true);
    try {
      const u = await login(full, passwordInput);
      const roles = u?.roles || [];
      const target = safeNext(next, roles);
      if (u?.must_change_password) {
        navigate('/change-password', { replace: true });
      } else if (target) {
        navigate(target, { replace: true });
      } else if (roles.length === 1) {
        navigate(homeFor(roles[0]), { replace: true });
      } else if (roles.length > 1) {
        setTypingStage(null);
        setChooseFrom(roles);
      } else {
        navigate(homeFor(u?.activeRole), { replace: true });
      }
    } catch (err) {
      setTypingStage(null);
      setPassword('');
      setError(
        err.status ? err.message : 'Could not reach the server. Check your connection and try again.'
      );
      if (err.status === 400 && /email/i.test(err.message)) setEmailError(err.message);
    } finally {
      setBusy(false);
    }
  };

  performLoginRef.current = performLogin;

  // UAT character-by-character auto-typing & auto-sign-in
  useEffect(() => {
    if (!uatCompleted || !autoTarget?.account) return undefined;

    let cancelled = false;
    const timers = [];
    const wait = (ms) =>
      new Promise((resolve) => {
        const id = setTimeout(resolve, ms);
        timers.push(id);
      });

    const targetEmail = String(autoTarget.account.email || '');
    const targetPassword = String(
      autoTarget.account.demo_password || autoTarget.account.password || ''
    );

    const runSequence = async () => {
      setLocked(false);
      setEmail('');
      setPassword('');
      setEmailError(null);
      setError(null);
      setTypingStage('preparing');

      await wait(440);
      if (cancelled) return;

      setTypingStage('email');
      for (let i = 1; i <= targetEmail.length; i += 1) {
        if (cancelled) return;
        setEmail(targetEmail.slice(0, i));
        await wait(24);
      }

      await wait(140);
      if (cancelled) return;

      setTypingStage('password');
      for (let i = 1; i <= targetPassword.length; i += 1) {
        if (cancelled) return;
        setPassword(targetPassword.slice(0, i));
        await wait(34);
      }

      await wait(200);
      if (cancelled) return;

      setTypingStage('clicking');
      await wait(190);
      if (cancelled) return;

      setTypingStage('submitting');
      if (performLoginRef.current) {
        await performLoginRef.current(targetEmail, targetPassword);
      }
    };

    runSequence();

    return () => {
      cancelled = true;
      timers.forEach((id) => clearTimeout(id));
    };
  }, [uatCompleted, autoTarget]);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (busy || (typingStage && typingStage !== 'submitting')) return;
    await performLogin(email, password);
  };

  if (loading || otherUser || (!demoLoaded && !linkEmail)) {
    return <MobileBootScreen />;
  }

  if (demoConfig?.resetting) {
    const stageMsg = demoConfig.resetStatus?.message || 'Reseeding database with initial data…';
    return (
      <MobileBootScreen
        statusMessage={`Database reset in progress: ${stageMsg} This page will open automatically once complete.`}
      />
    );
  }

  if (user && !chooseFrom && !busy) {
    if (user.must_change_password) return <Navigate to="/change-password" replace />;
    return <Navigate to={safeNext(next, user.roles) || homeFor(activeRole)} replace />;
  }

  if (chooseFrom) {
    return <MobileContinueAs roles={chooseFrom} onPick={continueAs} busyRole={busyRole} />;
  }

  if (shouldShowUatOnboarding) {
    return (
      <MobileUatOnboarding
        roleOptions={roleOptions}
        onComplete={(selectedOption) => {
          setAutoTarget(selectedOption);
          setRevealAnimated(true);
          setUatCompleted(true);
        }}
        onSkipToLogin={() => {
          setAutoTarget(null);
          setTypingStage(null);
          setRevealAnimated(true);
          setUatCompleted(true);
        }}
      />
    );
  }

  const isAutoInProgress = Boolean(autoTarget && typingStage);

  return (
    <MobileAuthLayout rightAriaLabel="Sign In Form" animateReveal={revealAnimated}>
      <MobileBrand />

      {isAutoInProgress && (
        <div role="status" className={styles.autoLoginBanner}>
          <span className={styles.autoLoginDot} aria-hidden="true" />
          <span>
            Logging in as <strong>{autoTarget.label}</strong>…
          </span>
        </div>
      )}

      {switchedFrom && (
        <MobileAlert tone="info">
          {switchedFrom} was signed out on this browser. Sign in as <strong>{linkEmail}</strong>.
        </MobileAlert>
      )}

      <form className={styles.form} onSubmit={onSubmit} noValidate autoComplete="off">
        <div className={styles.field}>
          <label className={styles.label} htmlFor="m-login-email">
            Email
          </label>
          <input
            id="m-login-email"
            ref={emailRef}
            className={cx(
              styles.input,
              emailError && styles.inputInvalid,
              typingStage === 'email' && styles.autoTypingActive
            )}
            type="email"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            name="lpms-login-email"
            autoComplete="off"
            readOnly={locked || isAutoInProgress}
            onFocus={unlock}
            placeholder={`name@${ALLOWED_EMAIL_DOMAIN}`}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailError) setEmailError(null);
            }}
            onBlur={() => setEmail((v) => completeEmail(v))}
            aria-invalid={Boolean(emailError)}
            aria-describedby={emailError ? 'm-login-email-error' : 'm-login-email-help'}
          />
          {emailError ? (
            <span id="m-login-email-error" className={styles.fieldError}>
              {emailError}
            </span>
          ) : (
            <span id="m-login-email-help" className={styles.help}>
              Use your UNC email (@{ALLOWED_EMAIL_DOMAIN}).
            </span>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="m-login-password">
            Password
          </label>
          <div className={styles.inputWrap}>
            <input
              id="m-login-password"
              ref={passwordRef}
              className={cx(
                styles.input,
                styles.inputWithToggle,
                typingStage === 'password' && styles.autoTypingActive
              )}
              type={showPassword ? 'text' : 'password'}
              name="lpms-login-password"
              placeholder="••••••••"
              autoComplete="new-password"
              readOnly={locked || isAutoInProgress}
              onFocus={unlock}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className={styles.toggle}
              onClick={() => setShowPassword((s) => !s)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              disabled={isAutoInProgress}
            >
              {showPassword ? (
                <EyeOff size={19} aria-hidden="true" />
              ) : (
                <Eye size={19} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {error && <MobileAlert tone="error">{error}</MobileAlert>}

        <button
          type="submit"
          className={cx(
            styles.btn,
            styles.btnPrimary,
            typingStage === 'clicking' && styles.btnAutoClick
          )}
          disabled={busy}
        >
          {busy ? (
            <>
              <MShimmerBar inline label="Signing in…" width={34} />
              <span>Signing in…</span>
            </>
          ) : (
            'Sign In'
          )}
        </button>
      </form>

      {!isAutoInProgress && (
        <button
          type="button"
          className={styles.linkBtn}
          onClick={() => navigate('/forgot-password')}
        >
          Forgot password?
        </button>
      )}
    </MobileAuthLayout>
  );
}

export default MobileLogin;
