import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

/**
 * Reusable mobile/tablet Add & Edit record sheet for Course Assignment entities.
 * Mirrors desktop AddRecordModal & EditEntityModal field schemas (including `deriveFrom`/`derive`).
 */
const EMPTY_INITIAL = Object.freeze({});

export function MobileEntityFormSheet({
  open,
  title,
  subtitle,
  fields = [],
  initialValues = EMPTY_INITIAL,
  submitLabel = 'Save',
  busyLabel = 'Saving…',
  onClose,
  onSubmit,
}) {
  const [values, setValues] = useState({});
  const [touchedDerived, setTouchedDerived] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [saving, setSaving] = useState(false);
  const wasOpenRef = useRef(false);
  const lastRecordIdRef = useRef(undefined);

  const recordId = initialValues && initialValues !== EMPTY_INITIAL ? initialValues.id : null;

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    const recordChanged = open && recordId !== lastRecordIdRef.current;
    wasOpenRef.current = open;
    lastRecordIdRef.current = open ? recordId : undefined;
    if (!justOpened && !recordChanged) return;

    const init = {};
    for (const f of fields) {
      const v = initialValues?.[f.key];
      init[f.key] = v !== undefined && v !== null ? String(v) : (f.defaultValue ?? '');
    }
    setValues(init);
    setTouchedDerived({});
    setFieldErrors({});
    setSubmitError('');
    setSaving(false);
    // Only re-initialize when sheet opens or switches to a different record id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, recordId]);

  const handleChange = (field, nextVal) => {
    setFieldErrors((prev) => (prev[field.key] ? { ...prev, [field.key]: '' } : prev));
    setSubmitError('');

    setValues((prev) => {
      const updated = { ...prev, [field.key]: nextVal };

      // Auto-populate any dependent derived fields (e.g., dean -> dean_email) unless manually edited
      for (const dep of fields) {
        if (dep.deriveFrom === field.key && typeof dep.derive === 'function' && !touchedDerived[dep.key]) {
          updated[dep.key] = dep.derive(nextVal, updated) || '';
        }
      }
      return updated;
    });

    if (field.deriveFrom) {
      setTouchedDerived((prev) => ({ ...prev, [field.key]: true }));
    }
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (saving) return;

    const errs = {};
    for (const f of fields) {
      const val = String(values[f.key] ?? '').trim();
      if (f.required && !val) {
        errs[f.key] = `${f.label} is required.`;
      } else if (f.validate) {
        const msg = f.validate(val, values);
        if (msg) errs[f.key] = msg;
      }
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    const payload = {};
    for (const f of fields) {
      const raw = values[f.key];
      payload[f.key] = typeof raw === 'string' ? raw.trim() : raw;
    }

    setSaving(true);
    setSubmitError('');
    try {
      await onSubmit(payload);
    } catch (err) {
      setSubmitError(err?.message || 'Could not save changes. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      surface="white"
      preventDismiss={saving}
      footer={
        <div className={styles.sheetFooterRow}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
            onClick={handleSubmit}
            disabled={saving}
            aria-busy={saving || undefined}
          >
            {saving ? (
              <>
                <MShimmerBar inline width={28} label={busyLabel} />
                <span>{busyLabel}</span>
              </>
            ) : (
              submitLabel
            )}
          </button>
        </div>
      }
    >
      <form className={styles.formStack} onSubmit={handleSubmit} noValidate>
        {submitError && <MobileAlert tone="error">{submitError}</MobileAlert>}

        {fields.map((f) => {
          const val = values[f.key] ?? '';
          const err = fieldErrors[f.key];
          const inputId = `m-entity-${f.key}`;

          return (
            <div key={f.key} className={styles.fieldGroup}>
              <label htmlFor={inputId} className={styles.fieldLabel}>
                <span>
                  {f.label}
                  {f.required && <span className={styles.requiredStar} aria-hidden="true">*</span>}
                </span>
              </label>

              {f.type === 'select' ? (
                <select
                  id={inputId}
                  className={`${styles.select} ${err ? styles.inputInvalid : ''}`}
                  value={val}
                  disabled={saving || f.readOnly}
                  onChange={(e) => handleChange(f, e.target.value)}
                >
                  {(f.options || []).map((opt) => {
                    const oVal = typeof opt === 'object' ? opt.value : opt;
                    const oLabel = typeof opt === 'object' ? opt.label : opt;
                    return (
                      <option key={String(oVal)} value={oVal}>
                        {oLabel}
                      </option>
                    );
                  })}
                </select>
              ) : f.type === 'textarea' ? (
                <textarea
                  id={inputId}
                  className={`${styles.textarea} ${err ? styles.inputInvalid : ''}`}
                  value={val}
                  placeholder={f.placeholder || ''}
                  disabled={saving || f.readOnly}
                  rows={f.rows || 3}
                  onChange={(e) => handleChange(f, e.target.value)}
                />
              ) : (
                <input
                  id={inputId}
                  type={f.type || 'text'}
                  className={`${styles.input} ${err ? styles.inputInvalid : ''}`}
                  value={val}
                  placeholder={f.placeholder || ''}
                  disabled={saving || f.readOnly}
                  autoComplete="off"
                  onChange={(e) => handleChange(f, e.target.value)}
                />
              )}

              {f.hint && !err && <span className={styles.fieldHint}>{f.hint}</span>}
              {err && (
                <span className={styles.fieldError} role="alert">
                  <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <span>{err}</span>
                </span>
              )}
            </div>
          );
        })}
      </form>
    </FullScreenSheet>
  );
}

export default MobileEntityFormSheet;
