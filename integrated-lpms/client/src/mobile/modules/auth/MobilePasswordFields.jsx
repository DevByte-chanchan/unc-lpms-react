import React from 'react';
import { AlertCircle, Check, Circle, Eye, EyeOff } from 'lucide-react';
import styles from './MobileAuth.module.css';

export function MobilePasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  autoFocus,
  show,
  onToggle,
}) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <div className={styles.inputWrap}>
        <input
          id={id}
          className={`${styles.input} ${styles.inputWithToggle}`}
          type={show ? 'text' : 'password'}
          placeholder="••••••••"
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className={styles.toggle}
          onClick={onToggle}
          aria-label={show ? 'Hide passwords' : 'Show passwords'}
          aria-pressed={show}
        >
          {show ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

export function MobilePasswordChecklist({ checks, emailClash = false }) {
  return (
    <ul className={styles.checklist} aria-label="Password requirements">
      {checks.map((c) => (
        <li key={c.label} className={`${styles.check} ${c.ok ? styles.checkOk : ''}`}>
          {c.ok ? <Check size={16} aria-hidden="true" /> : <Circle size={15} aria-hidden="true" />}
          <span>{c.label}</span>
        </li>
      ))}
      {emailClash && (
        <li className={`${styles.check} ${styles.checkBad}`}>
          <AlertCircle size={16} aria-hidden="true" />
          <span>Can&apos;t be your email address</span>
        </li>
      )}
    </ul>
  );
}
