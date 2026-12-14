import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';
import {
  ACCESS_STATES,
  accessAction,
  accessLabel,
} from '../../../../modules/course-assignment/components/AccessChip.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

export { ACCESS_STATES, accessAction, accessLabel };

const ACCESS_DOTS = {
  active: '#16A34A',
  sent: '#2563EB',
  expired: '#D97706',
  failed: '#DC2626',
  none: '#6B7280',
  disabled: '#6B7280',
};

const ACCESS_BORDERS = {
  active: '#BBF7D0',
  sent: '#BFDBFE',
  expired: '#FDE68A',
  failed: '#FECACA',
  none: '#E5E7EB',
  disabled: '#D1D5DB',
};

/**
 * Mobile/Tablet account access status badge reusing exact desktop ACCESS_STATES.
 */
export function MobileAccessChip({ access, emptyLabel = null }) {
  const status = access?.status || 'none';
  if (!access && emptyLabel) {
    return (
      <span
        className={styles.accessPill}
        style={{ background: '#F3F4F6', color: '#6B7280', borderColor: '#E5E7EB', fontStyle: 'italic' }}
      >
        {emptyLabel}
      </span>
    );
  }
  const s = ACCESS_STATES[status] || ACCESS_STATES.none;
  const bg = s.tone?.background || '#F3F4F6';
  const fg = s.tone?.color || '#374151';
  const dot = ACCESS_DOTS[status] || '#6B7280';
  const border = ACCESS_BORDERS[status] || '#E5E7EB';

  return (
    <span
      className={styles.accessPill}
      style={{ background: bg, color: fg, borderColor: border }}
      title={access?.reason || s.means}
    >
      <span className={styles.accessDot} style={{ background: dot }} aria-hidden="true" />
      <span>{accessLabel(access || { status })}</span>
    </span>
  );
}

const LEGEND_ORDER = ['none', 'sent', 'failed', 'expired', 'active', 'disabled'];

/**
 * Touch-friendly "? Access guide" button that opens a clean BottomSheet
 * explaining all 6 account Access states (replaces desktop hover popover).
 */
export function MobileAccessLegendButton({ label = 'Access guide' }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className={styles.legendTrigger}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="What each Access status means"
      >
        <HelpCircle size={15} aria-hidden="true" />
        <span>{label}</span>
      </button>

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Account Access Status"
        subtitle="What each access badge means for sign-in and invitations"
      >
        <div className={styles.legendList}>
          {LEGEND_ORDER.map((key) => {
            const s = ACCESS_STATES[key];
            if (!s) return null;
            return (
              <div key={key} className={styles.legendRow}>
                <MobileAccessChip access={{ status: key }} />
                <p className={styles.legendDesc}>{s.means}</p>
              </div>
            );
          })}
        </div>
      </BottomSheet>
    </>
  );
}

export default MobileAccessChip;
