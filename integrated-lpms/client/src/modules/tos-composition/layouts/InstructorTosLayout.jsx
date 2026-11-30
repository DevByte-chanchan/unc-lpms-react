import React from 'react';
import styles from '../../composition/styles/Skeleton.module.sass';
import Header from '../../composition/components/Header.jsx';
import NavRail, { NavProvider } from '../../../shared/shell/NavRail.jsx';
import CoreSideNavigation from '../../../shared/shell/CoreSideNavigation.jsx';

/**
 * Unified Instructor shell for TOS Composition pages.
 * Shares the exact same NavRail, CoreSideNavigation, and Composition Header as
 * Learning Plan Composition, while isolating content inside `.lpms-tos-scope`.
 */
export default function InstructorTosLayout({ children }) {
  return (
    <NavProvider>
      <div className={`${styles['main-layout']} lpms-tos-scope`}>
        <NavRail><CoreSideNavigation /></NavRail>
        <div className={styles.right}>
          <div className={styles.up} data-layout-header>
            <Header role="Instructor" />
          </div>
          <div className={styles.down}>
            {children}
          </div>
        </div>
      </div>
    </NavProvider>
  );
}
