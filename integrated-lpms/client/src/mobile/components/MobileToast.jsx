import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import '../styles/mobileTokens.css';
import styles from './MobileToast.module.css';

const MAX_TOASTS = 2;
const DURATIONS = { success: 3500, info: 4000, warning: 5200 };

let seq = 0;
let listeners = [];
let queue = [];
let hostMounted = false;

function emit() {
  for (const fn of listeners) fn([...queue]);
}

function dismissToast(id) {
  queue = queue.filter((t) => t.id !== id);
  emit();
}

function MobileToasterHost() {
  const [items, setItems] = useState(queue);

  useEffect(() => {
    listeners.push(setItems);
    return () => {
      listeners = listeners.filter((fn) => fn !== setItems);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div className={`m-lpms-portal ${styles.stack}`} role="region" aria-label="Notifications">
      {items.map((item) => {
        const Icon =
          item.tone === 'warning'
            ? AlertTriangle
            : item.tone === 'info'
              ? Info
              : CheckCircle2;
        const toneClass =
          item.tone === 'warning'
            ? styles.toastWarning
            : item.tone === 'info'
              ? styles.toastInfo
              : styles.toastSuccess;
        return (
          <div
            key={item.id}
            role={item.tone === 'warning' ? 'alert' : 'status'}
            className={`${styles.toast} ${toneClass}`}
          >
            <Icon size={18} className={styles.icon} aria-hidden="true" />
            <span className={styles.message}>{item.message}</span>
            <button
              type="button"
              className={styles.closeBtn}
              onClick={() => dismissToast(item.id)}
              aria-label="Dismiss notification"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function ensureHost() {
  if (hostMounted || typeof document === 'undefined') return;
  hostMounted = true;
  const el = document.createElement('div');
  el.setAttribute('data-m-toast-host', 'true');
  document.body.appendChild(el);
  createRoot(el).render(<MobileToasterHost />);
}

/**
 * Imperative mobile toast positioned safely above the bottom navigation bar.
 * tone: 'success' | 'info' | 'warning' | 'error'
 */
export function mobileToast(message, tone = 'success') {
  if (!message) return;
  ensureHost();
  const normalized = tone === 'error' ? 'warning' : tone;
  const id = ++seq;
  queue = [...queue.slice(-(MAX_TOASTS - 1)), { id, message: String(message), tone: normalized }];
  emit();
  setTimeout(() => dismissToast(id), DURATIONS[normalized] || 3800);
}

export default mobileToast;
