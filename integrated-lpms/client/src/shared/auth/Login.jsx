import React from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, AlertCircle, ChevronRight } from 'react-feather';
import unclogo from '../../assets/unclogo.png';
import { useAuth } from '../AuthContext.jsx';
import {
  ALLOWED_EMAIL_DOMAIN,
  DOMAIN_MESSAGE,
  ROLE_DESCRIPTIONS,
  completeEmail,
  homeFor,
  isAllowedEmail,
  safeNext,
} from './authRules.js';
import AuthSplitLayout from './AuthSplitLayout.jsx';
import UatOnboarding from './UatOnboarding.jsx';
import { buildUatRoleOptions, fetchDemoConfig, getCachedDemoConfig } from './demoConfig.js';
import styles from './Login.module.sass';
import { ShimmerProgressBar } from '../../modules/course-assignment/components/LoadingSkeleton.jsx';

const cx = (...c) => c.filter(Boolean).join(' ');

export const FullPageSpinner = ({ statusMessage = '' }) => {
  const [slowBoot, setSlowBoot] = React.useState(false);

  React.useEffect(() => {
    const t = setTimeout(() => setSlowBoot(true), 3500);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className={cx('lpms-auth-scope', styles.screen)} role="status" aria-label={statusMessage || 'Loading'}>
      <div className={styles.bootCard}>
        <img className={styles.logo} src={unclogo} alt="University of Nueva Caceres logo" />
        <div className={styles.bootTitle}>University of Nueva Caceres</div>
        <div className={styles.bootSub}>Learning Plan Management System</div>
        <div className={styles.bootProgressTrack} aria-hidden="true">
          <div className={styles.bootProgressBar} />
        </div>
        {statusMessage ? (
          <p className={styles.bootSlowHint}>{statusMessage}</p>
        ) : slowBoot ? (
          <p className={styles.bootSlowHint}>
            Waking up the temporary testing server… This can take up to 50 seconds after periods of inactivity.
          </p>
        ) : null}
      </div>
    </div>
  );
};

export const Brand = () => (
  <div className={styles.brand}>
    <img className={styles.logo} src={unclogo} alt="University of Nueva Caceres logo" />
    <h1 className={styles.heading}>University of Nueva Caceres</h1>
    <div className={styles.subheading}>Learning Plan Management System</div>
  </div>
);

export const ContinueAs = ({ roles, onPick, busyRole = null }) => (
  <AuthSplitLayout rightAriaLabel="Choose Role">
    <Brand />
    <div className={styles.pageIntro}>
      <h2 className={styles.title}>Continue as…</h2>
      <p className={styles.lead}>Your account has more than one role. You can switch later from the menu.</p>
    </div>
    <div className={styles.roleList}>
      {roles.map((role) => (
        <button
          key={role}
          type="button"
          className={styles.roleOption}
          disabled={Boolean(busyRole)}
          onClick={() => onPick(role)}
        >
          <span className={styles.roleText}>
            <span className={styles.roleName}>{role}</span>
            <span className={styles.roleDesc}>{ROLE_DESCRIPTIONS[role]}</span>
          </span>
          <ChevronRight size={18} color="#6B7280" />
        </button>
      ))}
    </div>
  </AuthSplitLayout>
);

const Login = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = searchParams.get('next');
  // From an email's "Sign in" button: whose account the link is for.
  const linkEmail = String(searchParams.get('email') || '').trim().toLowerCase();
  const { user, loading, activeRole, login, switchRole, logout } = useAuth();

  const [email, setEmail] = React.useState(linkEmail);
  // Someone else is signed in on this browser: sign them out, then show the form for the link's account.
  const otherUser = Boolean(user && linkEmail && String(user.email || '').toLowerCase() !== linkEmail);
  const [switchedFrom, setSwitchedFrom] = React.useState(null);
  React.useEffect(() => {
    if (!otherUser) return;
    setSwitchedFrom(user.name || user.email);
    setEmail(linkEmail);
    logout({ redirectTo: `/login?email=${encodeURIComponent(linkEmail)}` });
  }, [otherUser]); // eslint-disable-line react-hooks/exhaustive-deps

  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [emailError, setEmailError] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [chooseFrom, setChooseFrom] = React.useState(null);
  const [busyRole, setBusyRole] = React.useState(null);

  // UAT Demo Onboarding state (enabled strictly when backend LPMS_SHOW_DEMO_ACCOUNTS=1)
  const initialDemo = getCachedDemoConfig();
  const [demoConfig, setDemoConfig] = React.useState(initialDemo);
  const [demoLoaded, setDemoLoaded] = React.useState(Boolean(initialDemo));
  const [uatCompleted, setUatCompleted] = React.useState(false);
  const [revealAnimated, setRevealAnimated] = React.useState(false);
  const [autoTarget, setAutoTarget] = React.useState(null); // { id, label, account }
  const [typingStage, setTypingStage] = React.useState(null); // 'preparing' | 'email' | 'password' | 'clicking' | 'submitting' | null

  const passwordRef = React.useRef(null);
  const emailRef = React.useRef(null);
  const performLoginRef = React.useRef(null);

  // The browser's saved login (e.g. an old ovpaa@… entry) must not fill the
  // form by itself after signing out. The fields stay read-only until the user
  // focuses one, which browsers don't autofill into; the email field is focused
  // a moment after the page loads, once the browser's autofill pass is over.
  const [locked, setLocked] = React.useState(true);
  const unlock = () => setLocked(false);

  // Load demo/UAT flag from backend once; if a wipe & reseed is currently in progress,
  // poll until the database finishes reseeding so UAT onboarding opens automatically.
  React.useEffect(() => {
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

  const roleOptions = React.useMemo(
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

  // Focus email/password automatically only when on the normal manual Login view (not during UAT wizard or auto-typing)
  React.useEffect(() => {
    if (loading || !demoLoaded || shouldShowUatOnboarding || autoTarget) return undefined;
    const t = setTimeout(() => {
      const el = linkEmail ? passwordRef.current : emailRef.current;
      if (el) el.focus();
    }, 300);
    return () => clearTimeout(t);
  }, [loading, demoLoaded, shouldShowUatOnboarding, autoTarget, linkEmail]);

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
      passwordRef.current && passwordRef.current.focus();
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
        // Stop auto-login flow here so dual-role accounts (e.g. Program Head/Instructor,
        // Dean/Instructor) manually choose which role to continue as.
        setTypingStage(null);
        setChooseFrom(roles);
      } else {
        navigate(homeFor(u?.activeRole), { replace: true });
      }
    } catch (err) {
      setTypingStage(null);
      setPassword('');
      setError(err.status ? err.message : 'Could not reach the server. Check your connection and try again.');
      if (err.status === 400 && /email/i.test(err.message)) setEmailError(err.message);
    } finally {
      setBusy(false);
    }
  };

  performLoginRef.current = performLogin;

  // Character-by-character auto-typing & auto-sign-in after completing UAT onboarding
  React.useEffect(() => {
    if (!uatCompleted || !autoTarget?.account) return undefined;

    let cancelled = false;
    const timers = [];
    const wait = (ms) =>
      new Promise((resolve) => {
        const id = setTimeout(resolve, ms);
        timers.push(id);
      });

    const targetEmail = String(autoTarget.account.email || '');
    const targetPassword = String(autoTarget.account.demo_password || autoTarget.account.password || '');

    const runSequence = async () => {
      setLocked(false);
      setEmail('');
      setPassword('');
      setEmailError(null);
      setError(null);
      setTypingStage('preparing');

      // Let the login split card entrance animation settle so the user clearly sees the page
      await wait(440);
      if (cancelled) return;

      // Type email character-by-character (~24ms/char)
      setTypingStage('email');
      for (let i = 1; i <= targetEmail.length; i += 1) {
        if (cancelled) return;
        setEmail(targetEmail.slice(0, i));
        await wait(24);
      }

      await wait(140);
      if (cancelled) return;

      // Type password character-by-character (~34ms/char)
      setTypingStage('password');
      for (let i = 1; i <= targetPassword.length; i += 1) {
        if (cancelled) return;
        setPassword(targetPassword.slice(0, i));
        await wait(34);
      }

      await wait(200);
      if (cancelled) return;

      // Brief visual press on the Sign In button before submitting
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

  const handleUatComplete = (selectedOption) => {
    setAutoTarget(selectedOption);
    setRevealAnimated(true);
    setUatCompleted(true);
  };

  const handleSkipToLogin = () => {
    setAutoTarget(null);
    setTypingStage(null);
    setRevealAnimated(true);
    setUatCompleted(true);
  };

  const handleReturnToRolePicker = () => {
    setAutoTarget(null);
    setTypingStage(null);
    setRevealAnimated(false);
    setUatCompleted(false);
    setEmail('');
    setPassword('');
    setEmailError(null);
    setError(null);
  };

  if (loading || otherUser || (!demoLoaded && !linkEmail)) return <FullPageSpinner />;

  if (demoConfig?.resetting) {
    const stageMsg = demoConfig.resetStatus?.message || 'Reseeding database with initial data…';
    return (
      <FullPageSpinner
        statusMessage={`Database reset in progress: ${stageMsg} This page will open automatically once complete.`}
      />
    );
  }

  if (user && !chooseFrom && !busy) {
    if (user.must_change_password) return <Navigate to="/change-password" replace />;
    return <Navigate to={safeNext(next, user.roles) || homeFor(activeRole)} replace />;
  }

  if (chooseFrom) return <ContinueAs roles={chooseFrom} onPick={continueAs} busyRole={busyRole} />;

  if (shouldShowUatOnboarding) {
    return (
      <UatOnboarding
        roleOptions={roleOptions}
        onComplete={handleUatComplete}
        onSkipToLogin={handleSkipToLogin}
      />
    );
  }

  const isAutoInProgress = Boolean(autoTarget && typingStage);

  return (
    <AuthSplitLayout
      scopeClass="lpms-auth-scope"
      rightAriaLabel="Sign In Form"
      animateReveal={revealAnimated}
    >
      <Brand />

      {isAutoInProgress && (
        <div role="status" className={styles.autoLoginBanner}>
          <span className={styles.autoLoginDot} aria-hidden="true" />
          <span>
            Logging in as <strong>{autoTarget.label}</strong>…
          </span>
        </div>
      )}

      {switchedFrom && (
        <div role="status" className={styles.infoBanner}>
          {switchedFrom} was signed out on this browser. Sign in as <strong>{linkEmail}</strong>.
        </div>
      )}

      <form className={styles.form} onSubmit={onSubmit} noValidate autoComplete="off">
        <div className={styles.field}>
          <label className={styles.label} htmlFor="login-email">Email</label>
          <input
            id="login-email"
            className={cx(
              styles.input,
              emailError && styles.inputInvalid,
              typingStage === 'email' && styles.autoTypingActive
            )}
            ref={emailRef}
            type="email"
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
            aria-invalid={!!emailError}
            aria-describedby={emailError ? 'login-email-error' : 'login-email-help'}
          />
          {emailError ? (
            <span id="login-email-error" className={styles.fieldError}>{emailError}</span>
          ) : (
            <span id="login-email-help" className={styles.help}>
              Use your UNC email (@{ALLOWED_EMAIL_DOMAIN}).
            </span>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="login-password">Password</label>
          <div className={styles.inputWrap}>
            <input
              id="login-password"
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
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
        </div>

        {error && (
          <div className={styles.alert} role="alert">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{error}</span>
          </div>
        )}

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
              <ShimmerProgressBar inline label="Signing in…" />
              Signing in…
            </>
          ) : (
            'Sign In'
          )}
        </button>
      </form>

      <div className={styles.loginLinks}>
        {!isAutoInProgress && (
          <button type="button" className={styles.linkBtn} onClick={() => navigate('/forgot-password')}>
            Forgot password?
          </button>
        )}
        {!isAutoInProgress && demoConfig?.demoMode && roleOptions.length > 0 && (
          <button type="button" className={styles.linkBtn} onClick={handleReturnToRolePicker}>
            Back to UAT role selection
          </button>
        )}
      </div>
    </AuthSplitLayout>
  );
};

export default Login;
