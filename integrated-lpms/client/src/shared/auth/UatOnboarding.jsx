import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Book,
  BookOpen,
  Briefcase,
  Check,
  Clock,
  Layers,
  RefreshCw,
  Shield,
  Users,
} from 'react-feather';
import unclogo from '../../assets/unclogo.png';
import { prefetchCurrentPeriod } from './AuthSplitLayout.jsx';
import styles from './Login.module.sass';

const cx = (...c) => c.filter(Boolean).join(' ');

const ROLE_ICONS = {
  Instructor: BookOpen,
  'Program Head': Layers,
  Dean: Award,
  'Director of Libraries': Book,
  'Industry Consultant': Briefcase,
  VPAA: Users,
  Superuser: Shield,
};

const UatOnboarding = ({ roleOptions, onComplete, onSkipToLogin }) => {
  const [step, setStep] = React.useState(1);
  const [selectedId, setSelectedId] = React.useState('');
  const [exiting, setExiting] = React.useState(false);
  const exitTimerRef = React.useRef(null);

  // Prefetch the VPAA term calendar while the tester completes steps 1–2 so the Login split view
  // reveals immediately with live dates and no loading flicker.
  React.useEffect(() => {
    prefetchCurrentPeriod();
    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    };
  }, []);

  const selectedOption = roleOptions.find((opt) => opt.id === selectedId) || null;

  const handleNextFromStep1 = () => {
    if (!selectedOption) return;
    setStep(2);
  };

  const handleProceedToLogin = () => {
    if (!selectedOption || exiting) return;
    setExiting(true);
    exitTimerRef.current = setTimeout(() => {
      onComplete(selectedOption);
    }, 240);
  };

  const handleSkipToLogin = () => {
    if (exiting || !onSkipToLogin) return;
    setExiting(true);
    exitTimerRef.current = setTimeout(() => {
      onSkipToLogin();
    }, 240);
  };

  return (
    <div className={cx('lpms-auth-scope', styles.screen)}>
      <main
        className={cx(styles.uatShell, exiting && styles.uatShellExit)}
        aria-label="User Acceptance Testing Setup"
      >
        {/* Top institutional bar & progress */}
        <header className={styles.uatTopBar}>
          <div className={styles.uatBrandRow}>
            <img className={styles.uatLogo} src={unclogo} alt="University of Nueva Caceres logo" />
            <div className={styles.uatBrandText}>
              <span className={styles.uatBrandTitle}>University of Nueva Caceres</span>
              <span className={styles.uatBrandSub}>Learning Plan Management System</span>
            </div>
          </div>

          <div className={styles.uatStepMeta}>
            <span className={styles.uatStepPill}>
              <span className={styles.termDot} aria-hidden="true" />
              Step {step} of 2
            </span>
            <div className={styles.uatStepBar} aria-hidden="true">
              <span className={cx(styles.uatStepSeg, styles.uatStepSegActive)} />
              <span className={cx(styles.uatStepSeg, step >= 2 && styles.uatStepSegActive)} />
            </div>
          </div>
        </header>

        {/* STEP 1: WARM WELCOME & ROLE TILE GRID */}
        {step === 1 ? (
          <div key="step-1" className={styles.uatStepBody}>
            <div className={styles.uatIntro}>
              <span className={styles.eyebrow}>User Acceptance Testing</span>
              <h1 className={styles.uatHeading}>Welcome! Which role would you like to test?</h1>
              <p className={styles.uatLead}>
                Thank you for helping evaluate the UNC Learning Plan Management System. Choose a
                role below to explore the workspace from that perspective.
              </p>
            </div>

            <div className={styles.uatRoleGrid} role="radiogroup" aria-label="Select a role to test">
              {roleOptions.map((opt) => {
                const Icon = ROLE_ICONS[opt.label] || Users;
                const isSelected = opt.id === selectedId;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={cx(styles.uatRoleTile, isSelected && styles.uatRoleTileSelected)}
                    onClick={() => setSelectedId(opt.id)}
                  >
                    <div className={styles.uatTileTop}>
                      <span className={cx(styles.uatTileIcon, isSelected && styles.uatTileIconSelected)}>
                        <Icon size={20} aria-hidden="true" />
                      </span>
                      <span className={cx(styles.uatTileCheck, isSelected && styles.uatTileCheckSelected)}>
                        {isSelected && <Check size={13} strokeWidth={2.75} aria-hidden="true" />}
                      </span>
                    </div>
                    <span className={styles.uatTileLabel}>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <footer className={styles.uatFooter}>
              <div className={styles.uatFooterLeft}>
                <div className={styles.uatSelectionHint}>
                  {selectedOption ? (
                    <>
                      <span className={styles.termDot} aria-hidden="true" />
                      <span>
                        Selected role: <strong>{selectedOption.label}</strong>
                      </span>
                    </>
                  ) : (
                    <span>Select a role tile above to continue</span>
                  )}
                </div>

                {onSkipToLogin && (
                  <div className={styles.uatDirectLoginRow}>
                    <span>Already have an account?</span>
                    <button
                      type="button"
                      className={styles.uatDirectLoginBtn}
                      disabled={exiting}
                      onClick={handleSkipToLogin}
                    >
                      <span>Proceed to Login</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                className={cx(styles.uatBtn, styles.uatBtnPrimary)}
                disabled={!selectedOption}
                onClick={handleNextFromStep1}
              >
                <span>Next</span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>
            </footer>
          </div>
        ) : (
          /* STEP 2: SIMPLE ACADEMIC PERFORMANCE & HOSTING NOTE */
          <div key="step-2" className={styles.uatStepBody}>
            <div className={styles.uatIntro}>
              <div className={styles.uatIntroBadgeRow}>
                <span className={styles.eyebrow}>Before You Begin</span>
                {selectedOption && (
                  <span className={styles.uatRoleChosenPill}>Testing as {selectedOption.label}</span>
                )}
              </div>
              <h1 className={styles.uatHeading}>A Brief Note on System Response Time</h1>
              <p className={styles.uatLead}>
                To make this evaluation easily accessible online, the testing preview is currently
                hosted on free temporary cloud platforms. Please keep two small notes in mind as you
                explore:
              </p>
            </div>

            <div className={styles.uatNoticeGrid}>
              <div className={styles.uatNoticeTile}>
                <div className={styles.uatNoticeIcon}>
                  <Clock size={21} aria-hidden="true" />
                </div>
                <h2 className={styles.uatNoticeTitle}>Brief Database Loading Delays</h2>
                <p className={styles.uatNoticeText}>
                  Because this testing environment runs on free-tier hosting and database services,
                  loading records or saving updates on some pages may occasionally feel a little
                  slower than usual. This is purely a limitation of the free testing platforms and
                  does not reflect how the system performs or how it is built for official
                  university deployment.
                </p>
              </div>

              <div className={styles.uatNoticeTile}>
                <div className={styles.uatNoticeIcon}>
                  <RefreshCw size={21} aria-hidden="true" />
                </div>
                <h2 className={styles.uatNoticeTitle}>Occasional ~50-Second Wake-Up Wait</h2>
                <p className={styles.uatNoticeText}>
                  When the preview site has been left idle for a while, the free hosting service
                  automatically puts the server to sleep. If you happen to visit right after an idle
                  period, the first page load may wait up to around 50 seconds while it wakes back
                  up. This does not happen every time—once awake, normal navigation will resume
                  right away.
                </p>
              </div>
            </div>

            <footer className={styles.uatFooter}>
              <button
                type="button"
                className={cx(styles.uatBtn, styles.uatBtnSecondary)}
                disabled={exiting}
                onClick={() => setStep(1)}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>Back</span>
              </button>

              {onSkipToLogin && (
                <div className={styles.uatDirectLoginRow}>
                  <span>Already have an account?</span>
                  <button
                    type="button"
                    className={styles.uatDirectLoginBtn}
                    disabled={exiting}
                    onClick={handleSkipToLogin}
                  >
                    <span>Proceed to Login</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
              )}

              <button
                type="button"
                className={cx(styles.uatBtn, styles.uatBtnPrimary)}
                disabled={exiting}
                onClick={handleProceedToLogin}
              >
                <span>Next</span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>
            </footer>
          </div>
        )}
      </main>
    </div>
  );
};

export default UatOnboarding;
