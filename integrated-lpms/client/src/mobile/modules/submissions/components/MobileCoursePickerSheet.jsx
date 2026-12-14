import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MBone } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

const FILTERS = [
  ['all', 'All'],
  ['complete', 'Uploaded'],
  ['incomplete', 'Not uploaded'],
];

const termOf = (o) => String(o.label || '').split(' · ').slice(1).join(' · ');

/**
 * Mobile/Tablet searchable Course Picker backed by a BottomSheet.
 * Mirrors desktop CoursePicker.jsx including optional COAEP status badges & filters.
 */
export function MobileCoursePickerSheet({
  options = [],
  value,
  onChange,
  status = null,
  loading = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');

  const current = options.find((o) => o.id === value);

  const stateOf = (o) =>
    !status ? null : status[o.id] ? (status[o.id].complete ? 'complete' : 'incomplete') : null;

  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return options.filter(
      (o) =>
        (filter === 'all' || stateOf(o) === filter) &&
        words.every((w) => `${o.label} ${o.name}`.toLowerCase().includes(w))
    );
  }, [options, query, filter, status]); // eslint-disable-line react-hooks/exhaustive-deps

  const count = (key) => options.filter((o) => key === 'all' || stateOf(o) === key).length;

  return (
    <>
      <button
        type="button"
        className={styles.pickerTrigger}
        disabled={loading && !options.length}
        onClick={() => {
          setQuery('');
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className={styles.pickerTriggerText}>
          <span className={styles.pickerPrefix}>Course</span>
          {current ? (
            <span className={styles.pickerValue}>
              {current.code} — {current.name}
            </span>
          ) : loading ? (
            <MBone w={190} h={15} style={{ marginTop: 3 }} />
          ) : (
            <span className={styles.pickerValue} style={{ color: 'var(--m-ink-muted)' }}>
              Select a course…
            </span>
          )}
        </span>
        <ChevronDown size={19} color="var(--m-ink-muted)" aria-hidden="true" />
      </button>

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Select Course"
        subtitle={`${options.length} course${options.length === 1 ? '' : 's'} in this term`}
      >
        <div className={styles.pageStack}>
          <div className={styles.searchWrap}>
            <span className={styles.searchIcon} aria-hidden="true">
              <Search size={17} />
            </span>
            <input
              type="search"
              className={styles.searchInput}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search course code or title…"
              aria-label="Search courses"
            />
            {query && (
              <button
                type="button"
                className={styles.searchClearBtn}
                onClick={() => setQuery('')}
                aria-label="Clear search"
              >
                <X size={17} aria-hidden="true" />
              </button>
            )}
          </div>

          {status && (
            <div className={styles.segmentedBar} role="group" aria-label="Filter by upload status">
              {FILTERS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={filter === key}
                  className={`${styles.segTab} ${filter === key ? styles.segTabActive : ''}`}
                  onClick={() => setFilter(key)}
                >
                  <span>{label}</span>
                  <span className={styles.segBadge}>{count(key)}</span>
                </button>
              ))}
            </div>
          )}

          {shown.length === 0 ? (
            <div className={styles.fieldHint} style={{ textAlign: 'center', padding: '16px 0' }}>
              No matching courses.
            </div>
          ) : (
            <div className={styles.sheetActionList} role="listbox" aria-label="Courses">
              {shown.map((o) => {
                const state = stateOf(o);
                const selected = o.id === value;
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={styles.sheetActionItem}
                    style={
                      selected
                        ? { borderColor: 'var(--m-primary)', background: 'var(--m-canvas)' }
                        : undefined
                    }
                    onClick={() => {
                      onChange(o.id);
                      setOpen(false);
                    }}
                  >
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', overflowWrap: 'anywhere' }}>
                        <strong>{o.code}</strong> · {o.name}
                      </span>
                      {termOf(o) && (
                        <span className={styles.sheetActionDesc}>{termOf(o)}</span>
                      )}
                      {state && (
                        <span
                          className={`${styles.pill} ${
                            state === 'complete' ? styles.pillApproved : styles.pillReturned
                          }`}
                          style={{ marginTop: 4 }}
                        >
                          {state === 'complete'
                            ? 'Uploaded'
                            : status[o.id].source === 'none'
                              ? 'Not uploaded'
                              : `${status[o.id].missing} missing`}
                        </span>
                      )}
                    </span>
                    {selected && <Check size={18} color="var(--m-crimson)" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </BottomSheet>
    </>
  );
}

export default MobileCoursePickerSheet;
