import React, { useEffect, useRef } from 'react';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import { BottomSheet } from './BottomSheet.jsx';
import { MShimmerBar } from './MobileSkeleton.jsx';
import styles from './MobileConfirmSheet.module.css';

/**
 * Reusable mobile/tablet confirmation bottom sheet (replaces desktop ConfirmModal / alertdialog).
 */
export function MobileConfirmSheet({
  open,
  title = 'Are you sure?',
  message,
  children,
  confirmLabel = 'Confirm',
  busyLabel = 'Working…',
  cancelLabel = 'Cancel',
  tone = 'default', // 'default' | 'danger' | 'warning'
  busy = false,
  onConfirm,
  onCancel,
  focusCancel = false,
  zIndex = 3500,
}) {
  const cancelRef = useRef(null);

  useEffect(() => {
    if (!open || !focusCancel) return undefined;
    const id = requestAnimationFrame(() => cancelRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open, focusCancel]);

  const confirmClass =
    tone === 'danger'
      ? `${styles.btn} ${styles.btnDanger}`
      : `${styles.btn} ${styles.btnPrimary}`;

  return (
    <BottomSheet
      open={open}
      onClose={onCancel}
      title={title}
      role="alertdialog"
      preventDismiss={busy}
      zIndex={zIndex}
      footer={
        <div className={styles.footerRow}>
          {cancelLabel && (
            <button
              ref={cancelRef}
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={onCancel}
              disabled={busy}
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            className={confirmClass}
            onClick={onConfirm}
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {busy ? (
              <>
                <MShimmerBar inline label={busyLabel} width={30} />
                <span>{busyLabel}</span>
              </>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      }
    >
      <div className={styles.messageWrap}>
        {tone === 'danger' && (
          <span className={`${styles.iconCircle} ${styles.iconDanger}`} aria-hidden="true">
            <AlertCircle size={20} />
          </span>
        )}
        {tone === 'warning' && (
          <span className={`${styles.iconCircle} ${styles.iconWarning}`} aria-hidden="true">
            <AlertTriangle size={20} />
          </span>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          {message && <p className={styles.message}>{message}</p>}
          {children}
        </div>
      </div>
    </BottomSheet>
  );
}

export default MobileConfirmSheet;
