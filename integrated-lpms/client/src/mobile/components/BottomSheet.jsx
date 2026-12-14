import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import useDialogFocus from '../../shared/shell/useDialogFocus.js';
import { useScrollLock } from '../hooks/useScrollLock.js';
import '../styles/mobileTokens.css';
import styles from './BottomSheet.module.css';

/**
 * Accessible mobile bottom sheet (adapts to a centered card modal on tablets 768px-1024px).
 * Includes sticky header, scrollable body, sticky safe-area footer, focus trap, and scroll lock.
 */
export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  role = 'dialog',
  preventDismiss = false,
  zIndex = 3200,
  ariaLabel,
}) {
  const sheetRef = useRef(null);
  const titleId = useId();

  useScrollLock(open);
  useDialogFocus(sheetRef, open);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !preventDismiss && onClose) {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, preventDismiss, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="m-lpms-portal">
      <div
        role="presentation"
        className={styles.backdrop}
        style={{ zIndex }}
        onClick={() => {
          if (!preventDismiss && onClose) onClose();
        }}
      />
      <div
        ref={sheetRef}
        role={role}
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={!title ? ariaLabel : undefined}
        className={styles.sheet}
        style={{ zIndex: zIndex + 1 }}
      >
        <div className={styles.handleRow} aria-hidden="true">
          <span className={styles.handle} />
        </div>

        {(title || onClose) && (
          <header className={styles.header}>
            <div className={styles.headerText}>
              {title && (
                <h2 id={titleId} className={styles.title}>
                  {title}
                </h2>
              )}
              {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
            </div>
            {onClose && (
              <button
                type="button"
                className={styles.closeBtn}
                onClick={onClose}
                disabled={preventDismiss}
                aria-label="Close"
              >
                <X size={20} strokeWidth={2.1} aria-hidden="true" />
              </button>
            )}
          </header>
        )}

        <div className={`${styles.body} ${footer ? styles.bodyWithFooter : ''}`}>
          {children}
        </div>

        {footer && <footer className={styles.footer}>{footer}</footer>}
      </div>
    </div>,
    document.body
  );
}

export default BottomSheet;
