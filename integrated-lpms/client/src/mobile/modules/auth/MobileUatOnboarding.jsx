import React, { useEffect, useRef, useState } from 'react';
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
} from 'lucide-react';
import unclogo from '../../../assets/unclogo.png';
import '../../styles/mobileTokens.css';
import { prefetchCurrentPeriod } from './termScheduleData.js';
import styles from './MobileUatOnboarding.module.css';

const ROLE_ICONS = {
  Instructor: BookOpen,
  'Program Head': Layers,
  Dean: Award,
  'Director of Libraries': Book,
  'Industry Consultant': Briefcase,
  VPAA: Users,
  Superuser: Shield,
};

/**
 * Touch-first 2-step UAT Onboarding flow for Mobile & Tablet.
 * Preserves full parity with desktop UatOnboarding (role selection, response-time notice,
 * Proceed to Login skip, and prefetching the live academic term calendar).
 */
export function MobileUatOnboarding({ roleOptions, onComplete, onSkipToLogin }) {
  const [step, setStep] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const [exiting, setExiting] = useState(false);
  const exitTimerRef = useRef(null);
  const scrollRef = useRef(null);

  useEffect(() => {
    prefetchCurrentPeriod();
    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [step]);

  const selectedOption = roleOptions.find((opt) => opt.id === selectedId) || null;

  const handleProceed = () => {
    if (!selectedOption || exiting) return;
    setExiting(true);
    exitTimerRef.current = setTimeout(() => {
      onComplete(selectedOption);
    }, 220);
  };

  const handleSkip = () => {
    if (exiting || !onSkipToLogin) return;
    setExiting(true);
    exitTimerRef.current = setTimeout(() => {
      onSkipToLogin();
    }, 220);
  };

  return (
    <div
      className={`m-lpms-root ${styles.page} ${exiting ? styles.pageExit : ''}`}
      aria-label="User Acceptance Testing Setup"
    >
      <header className={styles.topBar}>
        <div className={styles.brandRow}>
          <img className={styles.logo} src={unclogo} alt="University of Nueva Caceres logo" />
          <div className={styles.brandText}>
            <span className={styles.brandTitle}>University of Nueva Caceres</span>
            <span className={styles.brandSub}>Learning Plan Management System</span>
          </div>
        </div>
        <div className={styles.stepMeta}>
          <span className={styles.stepPill}>
            <span className={styles.dot} aria-hidden="true" />
            Step {step} of 2
          </span>
        </div>
      </header>

      <main ref={scrollRef} className={styles.scrollBody} data-m-scroll-container>
        <div className={styles.inner}>
          {step === 1 ? (
            <>
              <div className={styles.intro}>
                <span className={styles.eyebrow}>User Acceptance Testing</span>
                <h1 className={styles.heading}>Welcome! Which role would you like to test?</h1>
                <p className={styles.lead}>
                  Choose a role below to explore the UNC Learning Plan Management System from that
                  perspective.
                </p>
              </div>

              <div className={styles.roleGrid} role="radiogroup" aria-label="Select a role to test">
                {roleOptions.map((opt) => {
                  const Icon = ROLE_ICONS[opt.label] || Users;
                  const isSelected = opt.id === selectedId;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      className={`${styles.roleTile} ${isSelected ? styles.roleTileSelected : ''}`}
                      onClick={() => setSelectedId(opt.id)}
                    >
                      <div className={styles.tileTop}>
                        <span
                          className={`${styles.tileIcon} ${
                            isSelected ? styles.tileIconSelected : ''
                          }`}
                        >
                          <Icon size={20} aria-hidden="true" />
                        </span>
                        <span
                          className={`${styles.tileCheck} ${
                            isSelected ? styles.tileCheckSelected : ''
                          }`}
                        >
                          {isSelected && <Check size={13} strokeWidth={2.75} aria-hidden="true" />}
                        </span>
                      </div>
                      <span className={styles.tileLabel}>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className={styles.intro}>
                <div className={styles.badgeRow}>
                  <span className={styles.eyebrow}>Before You Begin</span>
                  {selectedOption && (
                    <span className={styles.chosenPill}>Testing as {selectedOption.label}</span>
                  )}
                </div>
                <h1 className={styles.heading}>A Brief Note on System Response Time</h1>
                <p className={styles.lead}>
                  To make this evaluation easily accessible online, the testing preview is hosted on
                  free temporary cloud platforms. Please keep two notes in mind as you explore:
                </p>
              </div>

              <div className={styles.noticeGrid}>
                <div className={styles.noticeTile}>
                  <div className={styles.noticeIcon}>
                    <Clock size={21} aria-hidden="true" />
                  </div>
                  <h2 className={styles.noticeTitle}>Brief Database Loading Delays</h2>
                  <p className={styles.noticeText}>
                    Because this testing environment runs on free-tier hosting and database
                    services, loading records or saving updates on some pages may occasionally feel
                    a little slower than usual. This is purely a limitation of the free testing
                    platforms and does not reflect official university deployment performance.
                  </p>
                </div>

                <div className={styles.noticeTile}>
                  <div className={styles.noticeIcon}>
                    <RefreshCw size={21} aria-hidden="true" />
                  </div>
                  <h2 className={styles.noticeTitle}>Occasional ~50-Second Wake-Up Wait</h2>
                  <p className={styles.noticeText}>
                    When the preview site has been left idle for a while, the free hosting service
                    puts the server to sleep. If you visit right after an idle period, the first
                    load may wait up to around 50 seconds while it wakes up—once awake, normal
                    navigation resumes right away.
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <div className={styles.footerPrimaryRow}>
            {step === 2 && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                disabled={exiting}
                onClick={() => setStep(1)}
              >
                <ArrowLeft size={18} aria-hidden="true" />
                <span>Back</span>
              </button>
            )}
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              disabled={step === 1 ? !selectedOption : exiting}
              onClick={step === 1 ? () => setStep(2) : handleProceed}
            >
              <span>Next</span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </div>

          {onSkipToLogin && (
            <div className={styles.directLoginRow}>
              <span>Already have an account?</span>
              <button
                type="button"
                className={styles.directLoginBtn}
                disabled={exiting}
                onClick={handleSkip}
              >
                <span>Proceed to Login</span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
}

export default MobileUatOnboarding;
