import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import useDialogFocus from '../../shared/shell/useDialogFocus.js';
import { useScrollLock } from '../hooks/useScrollLock.js';
import '../styles/mobileTokens.css';
import styles from './FullScreenSheet.module.css';

/**
 * Full-screen slide-up sheet for multi-field forms, settings, document previews, and comments.
 * Sticky header + independently scrollable body + sticky safe-area footer + background scroll lock.
 */
export function FullScreenSheet({
  open,
  onClose,
  title,
  subtitle,
  headerAction,
  children,
  footer,
  surface = 'canvas', // 'canvas' | 'white'
  noPadding = false,
  tabletMode = 'modal', // 'modal' | 'fullscreen'
  preventDismiss = false,
  zIndex = 3300,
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
          if (tabletMode === 'modal' && !preventDismiss && onClose) onClose();
        }}
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={!title ? ariaLabel : undefined}
        className={`${styles.sheet} ${tabletMode === 'modal' ? styles.sheetTabletModal : ''}`}
        style={{ zIndex: zIndex + 1 }}
      >
        <header className={styles.header}>
          <div className={styles.headerLeft}>
            <div className={styles.headerText}>
              {title && (
                <h2 id={titleId} className={styles.title}>
                  {title}
                </h2>
              )}
              {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
            </div>
          </div>
          <div className={styles.headerRight}>
            {headerAction}
            {onClose && (
              <button
                type="button"
                className={styles.closeBtn}
                onClick={onClose}
                disabled={preventDismiss}
                aria-label="Close"
              >
                <X size={21} strokeWidth={2.1} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>

        <div
          className={`${styles.body} ${surface === 'white' ? styles.bodyWhite : ''} ${
            noPadding ? styles.bodyNoPad : ''
          }`}
        >
          {children}
        </div>

        {footer && <footer className={styles.footer}>{footer}</footer>}
      </div>
    </div>,
    document.body
  );
}

export default FullScreenSheet;
