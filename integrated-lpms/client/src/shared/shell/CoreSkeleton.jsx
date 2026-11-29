import styles from './CoreSkeleton.module.sass';
import NavRail, { NavProvider } from './NavRail.jsx';

const CoreSkeleton = ({ nav, header, content, scopeClass = '' }) => {
  // The side nav opens on hover / focus / the header's menu button and overlays the page (NavRail).
  return (
    <NavProvider>
      <div
        className={`${styles['main-layout']} lpms-core-scope ${scopeClass}`.trim()}
        data-layout-shell
      >
        <NavRail>{nav}</NavRail>
        <div className={styles.right}>
          <div className={styles.up} data-layout-header>
            {header}
          </div>
          <div className={styles.down} data-layout-content>
            {content}
          </div>
        </div>
      </div>
    </NavProvider>
  );
};

export default CoreSkeleton;
