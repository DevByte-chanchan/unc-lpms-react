import styles from '../styles/Skeleton.module.sass';
import NavRail, { NavProvider } from '../../../shared/shell/NavRail.jsx';
import CoreSideNavigation from '../../../shared/shell/CoreSideNavigation.jsx';

const Skeleton = ({ nav, header, content }) => {
  return (
    // The side nav opens on hover / focus / the header's menu button and overlays the page (shared NavRail).
    <NavProvider>
    <div className={`${styles['main-layout']} lpms-composition-scope`}>
      {/* The one side nav (and its one Sign out) for every role. */}
      <NavRail><CoreSideNavigation /></NavRail>
      <div className={styles.right}>
        <div className={styles.up} data-layout-header>
          {header}
        </div>
        <div className={styles.down}>
          {content}
        </div>
      </div>
    </div>
    </NavProvider>
  );
};

export default Skeleton;