import styles from './CoreSkeleton.module.sass';
import NavRail, { NavProvider } from './NavRail.jsx';

// The page margin lives on the content area (CoreSkeleton.module.sass .down); `bleed` drops it
// for a page with its own full-screen layout.
const CoreSkeleton = ({ nav, header, content, scopeClass = '', bleed = false }) => {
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
          <div className={styles.down} data-layout-content data-bleed={bleed ? 'true' : undefined}>
            {content}
          </div>
        </div>
      </div>
    </NavProvider>
  );
};

export default CoreSkeleton;
