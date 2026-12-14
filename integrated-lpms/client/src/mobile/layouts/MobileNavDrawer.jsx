import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { LogOut, X } from 'lucide-react';
import unclogo from '../../assets/unclogo.png';
import { useAuth } from '../../shared/AuthContext.jsx';
import { initialsOf } from '../../shared/initials.js';
import useDialogFocus from '../../shared/shell/useDialogFocus.js';
import { useScrollLock } from '../hooks/useScrollLock.js';
import { getRoleNavItems, isNavItemActive } from './mobileNavConfig.js';
import '../styles/mobileTokens.css';
import styles from './MobileShell.module.css';

export function MobileNavDrawer({
  open,
  onClose,
  onOpenAccount,
  onOpenSignOut,
}) {
  const { user, activeRole, roles = [] } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const drawerRef = useRef(null);

  useScrollLock(open);
  useDialogFocus(drawerRef, open);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const items = getRoleNavItems(activeRole);
  const canSwitch = roles.length > 1;
  const initials = initialsOf(user?.name);

  const goTo = (path) => {
    onClose();
    navigate(path);
  };

  return createPortal(
    <div className="m-lpms-portal">
      <div role="presentation" className={styles.drawerBackdrop} onClick={onClose} />
      <nav
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Main navigation"
        className={styles.drawer}
      >
        <div className={styles.drawerHeader}>
          <div className={styles.drawerBrand}>
            <img src={unclogo} alt="UNC Logo" className={styles.drawerLogo} />
            <div>
              <div className={styles.drawerBrandTitle}>UNC-LPMS</div>
              <div className={styles.drawerBrandSub}>Learning Plan Management</div>
            </div>
          </div>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={onClose}
            aria-label="Close navigation menu"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {user && (
          <div className={styles.drawerUserCard}>
            <span className={styles.avatarCircle} aria-hidden="true">
              {initials}
            </span>
            <div className={styles.drawerUserMeta}>
              <span className={styles.drawerUserName}>{user.name}</span>
              <span className={styles.drawerUserRole}>{activeRole}</span>
            </div>
            {canSwitch && (
              <button
                type="button"
                className={styles.drawerSwitchBtn}
                onClick={() => {
                  onClose();
                  onOpenAccount();
                }}
              >
                Switch
              </button>
            )}
          </div>
        )}

        <div className={styles.drawerScroll}>
          <div className={styles.drawerSectionLabel}>Workspace</div>
          {items.map((item) => {
            const active = isNavItemActive(item, location.pathname);
            return (
              <button
                key={item.path}
                type="button"
                className={`${styles.drawerItem} ${active ? styles.drawerItemActive : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => goTo(item.path)}
              >
                <item.Icon size={19} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.drawerFooter}>
          <button
            type="button"
            className={`${styles.drawerItem} ${styles.drawerSignOut}`}
            onClick={() => {
              onClose();
              onOpenSignOut();
            }}
          >
            <LogOut size={19} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </nav>
    </div>,
    document.body
  );
}

export default MobileNavDrawer;
