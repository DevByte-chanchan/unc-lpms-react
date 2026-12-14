import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronRight, Settings, User } from 'lucide-react';
import { useAuth } from '../../shared/AuthContext.jsx';
import { initialsOf } from '../../shared/initials.js';
import { ROLE_DESCRIPTIONS, getDefaultRouteForRole } from '../../shared/navConfig.js';
import { BottomSheet } from './BottomSheet.jsx';
import { MShimmerBar } from './MobileSkeleton.jsx';
import styles from './MobileAccountSheet.module.css';

const SIGNATURE_ROLES = new Set([
  'Instructor',
  'Industry Consultant',
  'Program Head',
  'Director of Libraries',
  'Dean',
]);

export function MobileAccountSheet({ open, onClose, onOpenSettings }) {
  const { user, activeRole, roles = [], switchRole } = useAuth();
  const navigate = useNavigate();
  const [busyRole, setBusyRole] = useState(null);

  if (!user) return null;

  const userRoles = roles.length ? roles : [activeRole].filter(Boolean);
  const canSwitch = userRoles.length > 1;

  const handleSwitch = async (role) => {
    if (role === activeRole) {
      onClose();
      return;
    }
    setBusyRole(role);
    try {
      await switchRole(role);
    } finally {
      setBusyRole(null);
      onClose();
      React.startTransition(() => {
        navigate(getDefaultRouteForRole(role), { replace: true });
      });
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={canSwitch ? 'Account & Role' : 'Account'}
      preventDismiss={Boolean(busyRole)}
    >
      <div className={styles.wrap}>
        <div className={styles.profileHeader}>
          <span className={styles.avatarLg} aria-hidden="true">
            {initialsOf(user.name)}
          </span>
          <div className={styles.profileMeta}>
            <span className={styles.name}>{user.name}</span>
            <span className={styles.email}>{user.email}</span>
            {!canSwitch && activeRole && <span className={styles.roleChip}>{activeRole}</span>}
          </div>
        </div>

        {canSwitch && (
          <div>
            <h3 className={styles.sectionTitle}>Switch Role</h3>
            <div className={styles.roleList} role="radiogroup" aria-label="Switch role">
              {userRoles.map((role) => {
                const isActive = role === activeRole;
                const isSwitching = busyRole === role;
                return (
                  <button
                    key={role}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    disabled={Boolean(busyRole)}
                    className={`${styles.roleCard} ${isActive ? styles.roleCardActive : ''}`}
                    onClick={() => handleSwitch(role)}
                  >
                    <span className={styles.roleCardText}>
                      <span className={styles.roleCardName}>{role}</span>
                      {ROLE_DESCRIPTIONS[role] && (
                        <span className={styles.roleCardDesc}>{ROLE_DESCRIPTIONS[role]}</span>
                      )}
                    </span>
                    {isSwitching ? (
                      <MShimmerBar inline tone="dark" width={28} label={`Switching to ${role}…`} />
                    ) : isActive ? (
                      <span className={styles.checkBadge} aria-hidden="true">
                        <Check size={14} strokeWidth={2.75} />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className={styles.actionsList}>
          <button
            type="button"
            className={styles.actionRow}
            onClick={() => {
              onClose();
              onOpenSettings('account');
            }}
          >
            <span className={styles.actionLeft}>
              <Settings size={18} color="#4B5563" aria-hidden="true" />
              <span>Settings</span>
            </span>
            <ChevronRight size={18} color="#9CA3AF" aria-hidden="true" />
          </button>

          <button
            type="button"
            className={styles.actionRow}
            onClick={() => {
              onClose();
              navigate('/profile');
            }}
          >
            <span className={styles.actionLeft}>
              <User size={18} color="#4B5563" aria-hidden="true" />
              <span>My Profile</span>
            </span>
            <ChevronRight size={18} color="#9CA3AF" aria-hidden="true" />
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}

export default MobileAccountSheet;
