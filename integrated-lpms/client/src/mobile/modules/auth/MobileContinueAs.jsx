import React from 'react';
import { ChevronRight } from 'lucide-react';
import { ROLE_DESCRIPTIONS } from '../../../shared/auth/authRules.js';
import { MShimmerBar } from '../../components/MobileSkeleton.jsx';
import { MobileAuthLayout, MobileBrand } from './MobileAuthLayout.jsx';
import styles from './MobileAuth.module.css';

export function MobileContinueAs({ roles, onPick, busyRole = null }) {
  return (
    <MobileAuthLayout rightAriaLabel="Choose Role">
      <MobileBrand />
      <div className={styles.pageIntro}>
        <h2 className={styles.title}>Continue as…</h2>
        <p className={styles.lead}>
          Your account has more than one role. You can switch later from the menu.
        </p>
      </div>
      <div className={styles.roleList}>
        {roles.map((role) => {
          const isSwitching = busyRole === role;
          return (
            <button
              key={role}
              type="button"
              className={styles.roleOption}
              disabled={Boolean(busyRole)}
              onClick={() => onPick(role)}
            >
              <span className={styles.roleText}>
                <span className={styles.roleName}>{role}</span>
                {ROLE_DESCRIPTIONS[role] && (
                  <span className={styles.roleDesc}>{ROLE_DESCRIPTIONS[role]}</span>
                )}
              </span>
              {isSwitching ? (
                <MShimmerBar inline tone="dark" width={28} label={`Switching to ${role}…`} />
              ) : (
                <ChevronRight size={20} color="#6B7280" style={{ flexShrink: 0 }} aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>
    </MobileAuthLayout>
  );
}

export default MobileContinueAs;
