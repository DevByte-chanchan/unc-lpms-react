import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import styles from '../styles/TosSuccessModal.module.sass';

export default function TosSuccessModal({
    open = false,
    title = 'Done',
    message = '',
    buttonLabel = 'Continue',
    onAction
}) {
    useEffect(() => {
        if (!open) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                onAction?.();
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [open, onAction]);

    if (!open) return null;

    const modal = (
        <div className={styles.overlay} role="presentation">
            <div
                className={styles.modal}
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="tos-done-modal-title"
                aria-describedby="tos-done-modal-text"
                onClick={e => e.stopPropagation()}
            >
                <div className={styles.successBody}>
                    <div className={styles.successIconRing} aria-hidden="true">
                        <svg
                            viewBox="0 0 24 24"
                            width="28"
                            height="28"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <polyline points="5 12.5 10 17.5 19 7" />
                        </svg>
                    </div>
                    <h3 id="tos-done-modal-title" className={styles.successTitle}>
                        {title}
                    </h3>
                    {message && (
                        <p id="tos-done-modal-text" className={styles.successText}>
                            {message}
                        </p>
                    )}
                    <button
                        type="button"
                        className={styles.successPrimaryBtn}
                        onClick={onAction}
                        autoFocus
                    >
                        {buttonLabel}
                    </button>
                </div>
            </div>
        </div>
    );

    return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
