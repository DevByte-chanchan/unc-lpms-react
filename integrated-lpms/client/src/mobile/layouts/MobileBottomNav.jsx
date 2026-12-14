import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MoreHorizontal } from 'lucide-react';
import { getBottomNavConfig, isNavItemActive } from './mobileNavConfig.js';
import styles from './MobileShell.module.css';

export function MobileBottomNav({ activeRole, onOpenDrawer }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { showBottomNav, primaryItems, hasMore, overflowItems } = getBottomNavConfig(activeRole);

  if (!showBottomNav) return null;

  const isOverflowActive = overflowItems.some((item) => isNavItemActive(item, location.pathname));

  return (
    <nav className={styles.bottomNav} aria-label="Primary navigation">
      <div className={styles.bottomNavInner}>
        {primaryItems.map((item) => {
          const active = isNavItemActive(item, location.pathname);
          return (
            <button
              key={item.path}
              type="button"
              className={`${styles.bottomTab} ${active ? styles.bottomTabActive : ''}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => navigate(item.path)}
            >
              <span className={styles.bottomTabIconWrap} aria-hidden="true">
                <item.Icon size={20} strokeWidth={active ? 2.25 : 1.9} />
              </span>
              <span className={styles.bottomTabLabel}>{item.shortLabel}</span>
            </button>
          );
        })}

        {hasMore && (
          <button
            type="button"
            className={`${styles.bottomTab} ${isOverflowActive ? styles.bottomTabActive : ''}`}
            aria-haspopup="dialog"
            onClick={onOpenDrawer}
          >
            <span className={styles.bottomTabIconWrap} aria-hidden="true">
              <MoreHorizontal size={20} strokeWidth={isOverflowActive ? 2.25 : 1.9} />
            </span>
            <span className={styles.bottomTabLabel}>More</span>
          </button>
        )}
      </div>
    </nav>
  );
}

export default MobileBottomNav;
