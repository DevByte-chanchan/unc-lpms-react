import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Bell, ChevronLeft, Menu } from 'lucide-react';
import unclogo from '../../assets/unclogo.png';
import { useAuth } from '../../shared/AuthContext.jsx';
import { initialsOf } from '../../shared/initials.js';
import { useMobileNotifications } from '../hooks/useMobileNotifications.js';
import { MobileAccountSheet } from '../components/MobileAccountSheet.jsx';
import { MobileNotificationsSheet } from '../components/MobileNotificationsSheet.jsx';
import { MobileSettingsSheet } from '../components/MobileSettingsSheet.jsx';
import { MobileSignOutSheet } from '../components/MobileSignOutSheet.jsx';
import { MobileBottomNav } from './MobileBottomNav.jsx';
import { MobileNavDrawer } from './MobileNavDrawer.jsx';
import { getBottomNavConfig, resolvePageTitle } from './mobileNavConfig.js';
import '../styles/mobileTokens.css';
import styles from './MobileShell.module.css';

/**
 * Unified Mobile & Tablet Application Shell (<= 1024px) for all 7 UNC-LPMS roles.
 * Replaces desktop NavRail + CoreHeader with a compact sticky top bar, role-aware
 * bottom navigation bar, slide-over navigation drawer, and shared mobile sheets.
 */
export function MobileShell({
  title,
  topBarTitle,
  subtitle,
  actions,
  headerRight,
  onBack,
  backLabel = 'Back',
  bleed = false,
  hideBottomNav = false,
  children,
}) {
  const { user, activeRole } = useAuth();
  const location = useLocation();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState(null);
  const [signOutOpen, setSignOutOpen] = useState(false);

  const showBell = Boolean(user && activeRole !== 'Superuser');
  const notifications = useMobileNotifications({
    enabled: showBell,
    activeRole,
    isOpen: notifOpen,
  });

  const resolvedTopTitle = resolvePageTitle(activeRole, location.pathname, topBarTitle || title);
  const hasPageHeading = !bleed && Boolean(title);
  const { showBottomNav } = getBottomNavConfig(activeRole);
  const hasBottomBar = !hideBottomNav && showBottomNav;
  const initials = initialsOf(user?.name);

  return (
    <div className={`m-lpms-root ${styles.shell}`}>
      <header className={styles.topBar}>
        <div className={styles.topLeft}>
          {onBack ? (
            <button
              type="button"
              className={`${styles.iconBtn} ${styles.menuBtn}`}
              onClick={onBack}
              aria-label={backLabel}
            >
              <ChevronLeft size={23} strokeWidth={2.2} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              className={`${styles.iconBtn} ${styles.menuBtn}`}
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              aria-haspopup="dialog"
              aria-expanded={drawerOpen}
            >
              <Menu size={21} strokeWidth={2.1} aria-hidden="true" />
            </button>
          )}

          {!onBack && (
            <img src={unclogo} alt="" aria-hidden="true" className={styles.brandMark} />
          )}

          <div className={styles.topTitleWrap}>
            {hasPageHeading ? (
              onBack ? (
                <>
                  <span className={styles.topTitle}>{backLabel || 'Back'}</span>
                  {activeRole && <span className={styles.topRoleSub}>{activeRole}</span>}
                </>
              ) : (
                <>
                  <span className={styles.topTitle}>UNC-LPMS</span>
                  {activeRole && <span className={styles.topRoleSub}>{activeRole}</span>}
                </>
              )
            ) : (
              <>
                <span className={styles.topTitle}>{resolvedTopTitle}</span>
                {activeRole && <span className={styles.topRoleSub}>{activeRole}</span>}
              </>
            )}
          </div>
        </div>

        <div className={styles.topRight}>
          {headerRight}

          {showBell && (
            <button
              type="button"
              className={styles.iconBtn}
              onClick={() => setNotifOpen(true)}
              aria-label={
                notifications.count > 0
                  ? `Notifications, ${notifications.count} unread`
                  : 'Notifications'
              }
              aria-haspopup="dialog"
              aria-expanded={notifOpen}
            >
              <Bell size={20} strokeWidth={2} aria-hidden="true" />
              {notifications.count > 0 && (
                <span className={styles.bellBadge} aria-hidden="true">
                  {notifications.count > 9 ? '9+' : notifications.count}
                </span>
              )}
            </button>
          )}

          {user && (
            <button
              type="button"
              className={styles.avatarBtn}
              onClick={() => setAccountOpen(true)}
              aria-label="Account and role menu"
              aria-haspopup="dialog"
              aria-expanded={accountOpen}
            >
              <span className={styles.avatarCircle} aria-hidden="true">
                {initials}
              </span>
            </button>
          )}
        </div>
      </header>

      <main
        className={`${styles.content} ${hasBottomBar ? styles.contentWithBottomNav : ''} ${
          bleed ? styles.contentBleed : ''
        }`}
        data-m-scroll-container
      >
        {!bleed && (title || subtitle || actions) && (
          <div className={styles.pageHeader}>
            <div style={{ minWidth: 0, flex: 1 }}>
              {title && <h1 className={styles.pageTitle}>{title}</h1>}
              {subtitle && <p className={styles.pageSubtitle}>{subtitle}</p>}
            </div>
            {actions && <div className={styles.pageActions}>{actions}</div>}
          </div>
        )}
        {children}
      </main>

      {hasBottomBar && (
        <MobileBottomNav activeRole={activeRole} onOpenDrawer={() => setDrawerOpen(true)} />
      )}

      <MobileNavDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onOpenAccount={() => setAccountOpen(true)}
        onOpenSignOut={() => setSignOutOpen(true)}
      />

      <MobileAccountSheet
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        onOpenSettings={(tab) => setSettingsTab(tab || 'account')}
      />

      {showBell && (
        <MobileNotificationsSheet
          open={notifOpen}
          onClose={() => setNotifOpen(false)}
          notifications={notifications}
        />
      )}

      <MobileSettingsSheet
        open={settingsTab !== null}
        initialTab={settingsTab || 'account'}
        onClose={() => setSettingsTab(null)}
      />

      <MobileSignOutSheet open={signOutOpen} onCancel={() => setSignOutOpen(false)} />
    </div>
  );
}

export default MobileShell;
