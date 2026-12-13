import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, RotateCcw, X, AlertCircle } from 'react-feather';
import { AuthAPI } from './api.js';
import { useAuth } from './AuthContext.jsx';
import { clearDemoConfigCache, fetchDemoConfig, getCachedDemoConfig } from './auth/demoConfig.js';

/**
 * Secret keyboard shortcut to wipe the database and reseed all initial seeders.
 *
 * Shortcut: Ctrl + Alt + Shift + W  (Cmd + Option + Shift + W on macOS)
 * (Uses Alt alongside Ctrl+Shift+W because browsers hard-bind Ctrl+Shift+W to close the window.)
 *
 * Automatically enabled whenever:
 *  - Running in Vite development mode (import.meta.env.DEV), OR
 *  - The backend has LPMS_SHOW_DEMO_ACCOUNTS=1 enabled (for deployed UAT testing).
 * Automatically disabled in production once LPMS_SHOW_DEMO_ACCOUNTS=0.
 * No visible button is rendered.
 */
const DevResetShortcut = () => {
  const { logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');
  const [serverAllowsReset, setServerAllowsReset] = useState(
    () => Boolean(getCachedDemoConfig()?.canDevReset)
  );
  const confirmBtnRef = useRef(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const isDev = import.meta.env.DEV;
  const isEnabled = isDev || serverAllowsReset;

  // Query backend demo/UAT flag once on mount so deployed UAT builds (LPMS_SHOW_DEMO_ACCOUNTS=1)
  // automatically unlock the secret shortcut without needing a separate frontend env var.
  useEffect(() => {
    let cancelled = false;
    fetchDemoConfig().then((cfg) => {
      if (!cancelled) {
        setServerAllowsReset(Boolean(cfg?.canDevReset));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const closeModal = useCallback(() => {
    if (resetting) return;
    setOpen(false);
    setError('');
  }, [resetting]);

  // Global keyboard listener: Ctrl + Alt + Shift + W (Cmd + Option + Shift + W on macOS)
  useEffect(() => {
    if (!isEnabled) return undefined;

    const onKeyDown = (e) => {
      if (e.repeat) return;

      const isWipeShortcut =
        (e.ctrlKey || e.metaKey) &&
        e.altKey &&
        e.shiftKey &&
        (e.code === 'KeyW' || String(e.key || '').toLowerCase() === 'w');

      if (isWipeShortcut) {
        e.preventDefault();
        e.stopPropagation();
        if (!resetting) {
          setError('');
          setOpen(true);
        }
        return;
      }

      if (e.key === 'Escape' && open && !resetting) {
        e.preventDefault();
        closeModal();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isEnabled, open, resetting, closeModal]);

  useEffect(() => {
    if (open && confirmBtnRef.current) {
      confirmBtnRef.current.focus();
    }
  }, [open]);

  const handleConfirm = async () => {
    if (resetting) return;
    setError('');
    setStatusMessage('Starting database reset…');
    setResetting(true);

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    try {
      const startRes = await AuthAPI.devResetDatabase({ async: true });
      if (startRes?.status?.message && mountedRef.current) {
        setStatusMessage(startRes.status.message);
      }

      // If the server accepted an async background job (202), poll status until completion
      // so Cloudflare / Render HTTP proxy timeouts (~100s) can never interrupt remote TiDB reseeding.
      if (startRes?.accepted) {
        let consecutiveErrors = 0;
        for (;;) {
          await sleep(2500);
          if (!mountedRef.current) return;
          try {
            const st = await AuthAPI.devResetStatus();
            consecutiveErrors = 0;
            if (!mountedRef.current) return;
            if (st?.message) setStatusMessage(st.message);
            if (st?.stage === 'error') {
              throw new Error(st.error || 'Database wipe & reseed failed on the server.');
            }
            if (!st?.inProgress && (st?.stage === 'done' || st?.stage === 'idle')) {
              break;
            }
          } catch (pollErr) {
            if (pollErr?.message && pollErr.message.includes('failed on the server')) {
              throw pollErr;
            }
            consecutiveErrors += 1;
            if (consecutiveErrors >= 12) {
              throw new Error('Lost connection to the server while checking reset progress. Please refresh in a moment.');
            }
          }
        }
      }

      clearDemoConfigCache();
      try {
        window.localStorage.removeItem('lpms.period_id');
      } catch {
        // Ignore storage errors
      }
      try {
        await logout();
      } catch {
        // Session cookie was already cleared by the server
      }
      window.location.assign('/login');
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err?.message || 'Failed to wipe and reseed the database.');
      setStatusMessage('');
      setResetting(false);
    }
  };

  if (!isEnabled || !open) return null;

  return createPortal(
    <>
      <div
        role="presentation"
        onClick={closeModal}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.45)',
          backdropFilter: 'blur(2px)',
          zIndex: 3600,
        }}
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dev-reset-title"
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          width: 'min(460px, calc(100vw - 32px))',
          background: '#FFFFFF',
          border: '1px solid #E2E8F0',
          borderRadius: 14,
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.22)',
          zIndex: 3601,
          overflow: 'hidden',
          fontFamily: "'Poppins', 'Inter', system-ui, -apple-system, sans-serif",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '16px 20px',
            borderBottom: '1px solid #F1F5F9',
            background: '#FAFAFA',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <AlertTriangle size={18} color="#DC2626" aria-hidden="true" />
            <h2
              id="dev-reset-title"
              style={{
                margin: 0,
                fontSize: 15.5,
                fontWeight: 700,
                color: '#0F172A',
                letterSpacing: '-0.01em',
              }}
            >
              Wipe &amp; Reseed Database?
            </h2>
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                letterSpacing: '0.05em',
                color: '#9B1C1C',
                background: '#FEF2F2',
                border: '1px solid #FECACA',
                padding: '2px 7px',
                borderRadius: 9999,
                textTransform: 'uppercase',
              }}
            >
              {isDev ? 'DEV' : 'UAT'}
            </span>
          </div>
          <button
            type="button"
            onClick={closeModal}
            disabled={resetting}
            aria-label="Close dialog"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 28,
              height: 28,
              borderRadius: 7,
              border: 'none',
              background: 'transparent',
              color: '#64748B',
              cursor: resetting ? 'not-allowed' : 'pointer',
              opacity: resetting ? 0.5 : 1,
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '18px 20px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: '#334155' }}>
            This will permanently wipe all database tables, re-run migrations, and reseed all initial
            seeders for a fresh start. Your current session will be cleared and you will be redirected
            to the login page.
          </p>

          {resetting && statusMessage && (
            <div
              role="status"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                padding: '10px 12px',
                borderRadius: 8,
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                color: '#1E293B',
                fontSize: 12.5,
                lineHeight: 1.45,
              }}
            >
              <strong style={{ fontWeight: 600 }}>{statusMessage}</strong>
              <span style={{ color: '#64748B', fontSize: 12 }}>
                On remote cloud databases this can take 2–4 minutes. Please keep this tab open until it redirects automatically.
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                padding: '9px 12px',
                borderRadius: 8,
                background: '#FEF2F2',
                border: '1px solid #FECACA',
                color: '#B91C1C',
                fontSize: 12.5,
                lineHeight: 1.45,
              }}
            >
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Footer actions */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
            <button
              type="button"
              onClick={closeModal}
              disabled={resetting}
              style={{
                height: 36,
                padding: '0 14px',
                borderRadius: 8,
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                color: '#334155',
                fontSize: 13,
                fontWeight: 500,
                cursor: resetting ? 'not-allowed' : 'pointer',
                opacity: resetting ? 0.55 : 1,
              }}
            >
              Cancel
            </button>
            <button
              ref={confirmBtnRef}
              type="button"
              onClick={handleConfirm}
              disabled={resetting}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                height: 36,
                padding: '0 16px',
                borderRadius: 8,
                border: '1px solid #DC2626',
                background: '#DC2626',
                color: '#FFFFFF',
                fontSize: 13,
                fontWeight: 600,
                cursor: resetting ? 'wait' : 'pointer',
                opacity: resetting ? 0.8 : 1,
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
              {resetting ? 'Wiping & Reseeding…' : 'Yes, Wipe & Reseed'}
            </button>
          </div>
        </div>
      </div>
    </>,
    document.body
  );
};

export default DevResetShortcut;
