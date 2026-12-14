import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import styles from './MobileAlert.module.css';

const ICONS = {
  error: AlertCircle,
  success: CheckCircle2,
  info: Info,
  warning: AlertTriangle,
};

export function MobileAlert({ tone = 'error', role, children, className = '' }) {
  const Icon = ICONS[tone] || AlertCircle;
  const resolvedRole = role || (tone === 'error' || tone === 'warning' ? 'alert' : 'status');

  return (
    <div role={resolvedRole} className={`${styles.alert} ${styles[tone] || styles.error} ${className}`}>
      <Icon size={18} className={styles.icon} aria-hidden="true" />
      <div className={styles.content}>{children}</div>
    </div>
  );
}

export default MobileAlert;
