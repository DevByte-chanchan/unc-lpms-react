import React, { useState } from 'react';
import { Search } from 'lucide-react';
import {
  completeLink,
  fieldsFor,
  getReferenceTypes,
  localDay,
  YEAR_MIN,
  yearMax,
} from '../../../../modules/submissions/utils/referenceTypes.js';
import { fetchJson, apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/LibraryMobile.module.css';

const PLACEHOLDERS = {
  title: 'e.g. Operating System Concepts (10th Edition)',
  authors: 'e.g. Silberschatz, Galvin & Gagne',
  isbn: 'e.g. 978-1-119-80036-1',
  year: 'YYYY',
  link: 'e.g. https://openstax.org/books/...',
  publisher: 'e.g. Pearson, OpenStax, Mozilla',
  category: 'e.g. Programming, Statistics',
  copies: 'Leave empty if not known',
  received: 'YYYY-MM-DD',
};

const KEEP = {
  isbn: (v) => v.replace(/[^0-9Xx -]/g, ''),
  count: (v) => v.replace(/[^0-9]/g, ''),
};

const INPUT_PROPS = {
  isbn: { inputMode: 'numeric', maxLength: 17, autoComplete: 'off' },
  count: { inputMode: 'numeric', maxLength: 4 },
  url: { type: 'url', inputMode: 'url', autoComplete: 'off' },
};

const yearOptions = () =>
  Array.from({ length: yearMax() - YEAR_MIN + 1 }, (_, i) => String(yearMax() - i));

const optionLabel = (option) => option.charAt(0).toUpperCase() + option.slice(1);

function MobileIsbnLookup({ value, fields, onChange }) {
  const [state, setState] = useState({ busy: false, note: '', error: '' });

  const lookUp = async () => {
    setState({ busy: true, note: '', error: '' });
    try {
      const book = await fetchJson(
        `/api/references/isbn/${encodeURIComponent(String(value.isbn || '').trim())}`
      );
      const filled = fields.filter(
        (f) => f.key !== 'isbn' && book[f.key] && !String(value[f.key] || '').trim()
      );
      filled.forEach((f) => onChange(f.key, book[f.key]));
      setState({
        busy: false,
        error: '',
        note: filled.length
          ? `Filled from Open Library: ${filled.map((f) => f.label.toLowerCase()).join(', ')}. Review before saving.`
          : 'Open Library found the book; every field it knows is already filled.',
      });
    } catch (err) {
      setState({
        busy: false,
        note: '',
        error: apiErrorMessage(err, 'Lookup failed. Fill the fields manually.'),
      });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
      <button
        type="button"
        className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
        style={{ alignSelf: 'flex-start' }}
        onClick={lookUp}
        disabled={state.busy || !String(value.isbn || '').trim()}
      >
        {state.busy ? (
          <MShimmerBar inline width={24} label="Looking up ISBN…" />
        ) : (
          <Search size={15} aria-hidden="true" />
        )}
        <span>{state.busy ? 'Looking up…' : 'Look up by ISBN'}</span>
      </button>
      {state.note && <MobileAlert tone="success">{state.note}</MobileAlert>}
      {state.error && <MobileAlert tone="error">{state.error}</MobileAlert>}
    </div>
  );
}

/**
 * Mobile & Tablet Reference Form Fields driven dynamically by server reference type definitions.
 * All inputs >= 16px (no iOS Safari auto-zoom) and >= 46px height for comfortable touch input.
 */
export function MobileReferenceFields({ value, errors = {}, onChange, onBlur }) {
  const types = getReferenceTypes();
  const fields = fieldsFor(value.type);
  const required = fields.filter((f) => f.required);
  const optional = fields.filter((f) => !f.required);

  const renderField = (field) => {
    const err = errors[field.key];
    const id = `m-ref-field-${field.key}`;
    const val = value[field.key] ?? '';

    return (
      <div key={field.key} className={styles.fieldGroup}>
        <label htmlFor={id} className={styles.fieldLabel}>
          <span>
            {field.label}
            {field.required ? ' *' : ''}
          </span>
        </label>

        {field.kind === 'choice' ? (
          <select
            id={id}
            className={`${styles.selectInput} ${err ? styles.inputInvalid : ''}`}
            value={String(val || field.default || field.options[0]).toLowerCase()}
            onChange={(e) => onChange(field.key, e.target.value)}
          >
            {field.options.map((opt) => (
              <option key={opt} value={opt.toLowerCase()}>
                {optionLabel(opt)}
              </option>
            ))}
          </select>
        ) : field.kind === 'year' ? (
          <select
            id={id}
            className={`${styles.selectInput} ${err ? styles.inputInvalid : ''}`}
            value={String(val)}
            onChange={(e) => {
              onChange(field.key, e.target.value);
              onBlur?.(field.key, e.target.value);
            }}
          >
            <option value="">Select year</option>
            {yearOptions().map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        ) : field.kind === 'date' ? (
          <input
            id={id}
            type="date"
            max={localDay()}
            className={`${styles.textInput} ${err ? styles.inputInvalid : ''}`}
            value={String(val)}
            onChange={(e) => onChange(field.key, e.target.value)}
            onBlur={() => onBlur?.(field.key)}
          />
        ) : (
          <input
            id={id}
            type="text"
            className={`${styles.textInput} ${err ? styles.inputInvalid : ''}`}
            value={String(val)}
            placeholder={PLACEHOLDERS[field.key] || ''}
            maxLength={field.max}
            {...(INPUT_PROPS[field.kind] || {})}
            onChange={(e) =>
              onChange(
                field.key,
                KEEP[field.kind] ? KEEP[field.kind](e.target.value) : e.target.value
              )
            }
            onBlur={(e) => {
              const next = field.kind === 'url' ? completeLink(e.target.value) : e.target.value;
              if (next !== e.target.value) onChange(field.key, next);
              onBlur?.(field.key, next);
            }}
          />
        )}

        {err && (
          <div className={styles.fieldError} role="alert">
            {err}
          </div>
        )}

        {field.key === 'isbn' && (
          <MobileIsbnLookup value={value} fields={fields} onChange={onChange} />
        )}
      </div>
    );
  };

  return (
    <div className={styles.pageStack}>
      <div className={styles.fieldGroup}>
        <label htmlFor="m-ref-field-type" className={styles.fieldLabel}>
          <span>Reference Type *</span>
        </label>
        <select
          id="m-ref-field-type"
          className={`${styles.selectInput} ${errors.type ? styles.inputInvalid : ''}`}
          value={value.type || ''}
          onChange={(e) => onChange('type', e.target.value)}
        >
          <option value="">Select a reference type</option>
          {types.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
        {errors.type && (
          <div className={styles.fieldError} role="alert">
            {errors.type}
          </div>
        )}
      </div>

      {required.map(renderField)}

      {optional.length > 0 && (
        <>
          <div className={styles.formDividerTitle}>Optional Details</div>
          {optional.map(renderField)}
        </>
      )}
    </div>
  );
}

export default MobileReferenceFields;
