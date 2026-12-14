import React, { useEffect, useState } from 'react';
import unclogo from '../../../assets/unclogo.png';
import '../../styles/mobileTokens.css';
import styles from './MobileAuth.module.css';

/**
 * Mobile & tablet boot / cold-start / DB-reset loading screen.
 * Mirrors desktop FullPageSpinner with indeterminate UNC crimson progress bar.
 */
export function MobileBootScreen({ statusMessage = '' }) {
  const [slowBoot, setSlowBoot] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlowBoot(true), 3500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div
      className={`m-lpms-root ${styles.screen}`}
      role="status"
      aria-label={statusMessage || 'Loading'}
    >
      <div className={styles.bootCard}>
        <img className={styles.logo} src={unclogo} alt="University of Nueva Caceres logo" />
        <div className={styles.heading}>University of Nueva Caceres</div>
        <div className={styles.subheading}>Learning Plan Management System</div>
        <div className={styles.bootProgressTrack} aria-hidden="true">
          <div className={styles.bootProgressBar} />
        </div>
        {statusMessage ? (
          <p className={styles.bootSlowHint}>{statusMessage}</p>
        ) : slowBoot ? (
          <p className={styles.bootSlowHint}>
            Waking up the temporary testing server… This can take up to 50 seconds after periods of
            inactivity.
          </p>
        ) : null}
      </div>
    </div>
  );
}

export default MobileBootScreen;
