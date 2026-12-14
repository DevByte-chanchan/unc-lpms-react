import React, { useEffect, useState } from 'react';
import unclogo from '../../../assets/unclogo.png';
import { useDeviceViewport } from '../../hooks/useDeviceViewport.js';
import '../../styles/mobileTokens.css';
import {
  AcademicTermSheet,
  AcademicTermSummaryCard,
  AcademicTermTriggerBanner,
} from './AcademicTermSheet.jsx';
import { fetchCurrentPeriodCached, getCachedTermPeriod } from './termScheduleData.js';
import styles from './MobileAuth.module.css';

export function MobileBrand() {
  return (
    <div className={styles.brand}>
      <img className={styles.logo} src={unclogo} alt="University of Nueva Caceres logo" />
      <h1 className={styles.heading}>University of Nueva Caceres</h1>
      <div className={styles.subheading}>Learning Plan Management System</div>
    </div>
  );
}

/**
 * Adaptive Auth shell for Mobile (<= 767px) and Tablet (768px - 1024px).
 * - Phone: Form-first white card + compact Academic Term banner opening a BottomSheet.
 * - Tablet Portrait (768-899px): Centered Auth card stacked above the inline Term Schedule card.
 * - Tablet Landscape (900-1024px): Balanced 2-column split card (Schedule left, Form right).
 */
export function MobileAuthLayout({
  children,
  rightAriaLabel = 'Authentication Form',
  animateReveal = false,
}) {
  const { isMobile, isTablet } = useDeviceViewport();
  const [term, setTerm] = useState(() => {
    const cached = getCachedTermPeriod();
    return cached !== undefined ? cached : null;
  });
  const [loadingTerm, setLoadingTerm] = useState(() => getCachedTermPeriod() === undefined);
  const [termSheetOpen, setTermSheetOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchCurrentPeriodCached({ revalidate: true }).then((data) => {
      if (!cancelled) {
        setTerm(data || null);
        setLoadingTerm(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className={`m-lpms-root ${styles.screen}`} data-m-scroll-container>
      <main
        className={`${styles.container} ${isTablet ? styles.containerSplit : ''} ${
          animateReveal ? styles.containerReveal : ''
        }`}
      >
        {isTablet && <AcademicTermSummaryCard term={term} loadingTerm={loadingTerm} />}

        <section className={styles.authCard} aria-label={rightAriaLabel}>
          {children}
        </section>

        {isMobile && (
          <AcademicTermTriggerBanner
            term={term}
            loadingTerm={loadingTerm}
            onOpen={() => setTermSheetOpen(true)}
          />
        )}
      </main>

      <AcademicTermSheet
        open={termSheetOpen}
        onClose={() => setTermSheetOpen(false)}
        term={term}
        loadingTerm={loadingTerm}
      />
    </div>
  );
}

export default MobileAuthLayout;
