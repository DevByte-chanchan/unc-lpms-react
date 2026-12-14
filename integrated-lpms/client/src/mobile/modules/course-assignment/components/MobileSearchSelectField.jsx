import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import ca from '../styles/CourseAssignmentMobile.module.css';

/**
 * Touch-friendly searchable single-select field that opens a FullScreenSheet picker
 * (zIndex 3450 so it stacks cleanly above form sheets at 3300).
 * Supports options: [{ value, label, sub?, group?, disabled?, disabledNote? }]
 */
export function MobileSearchSelectField({
  label,
  required = false,
  placeholder = 'Select…',
  searchPlaceholder = 'Search…',
  value = '',
  options = [],
  allowClear = true,
  disabled = false,
  highlight = false,
  hint,
  error,
  onChange,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selected = useMemo(
    () => options.find((o) => String(o.value) === String(value)) || null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        String(o.label || '').toLowerCase().includes(q) ||
        String(o.value || '').toLowerCase().includes(q) ||
        String(o.sub || '').toLowerCase().includes(q) ||
        String(o.group || '').toLowerCase().includes(q)
    );
  }, [options, query]);

  const grouped = useMemo(() => {
    const hasGroups = filtered.some((o) => o.group);
    if (!hasGroups) return [{ group: null, items: filtered }];
    const map = new Map();
    for (const o of filtered) {
      const g = o.group || 'Other';
      if (!map.has(g)) map.set(g, []);
      map.get(g).push(o);
    }
    return [...map.entries()].map(([group, items]) => ({ group, items }));
  }, [filtered]);

  return (
    <div className={ca.fieldGroup}>
      {label && (
        <span className={ca.fieldLabel}>
          <span>
            {label}
            {required && <span className={ca.requiredStar}>*</span>}
          </span>
          {allowClear && value && !disabled && (
            <button
              type="button"
              onClick={() => onChange('')}
              style={{
                border: 'none',
                background: 'transparent',
                color: '#6B7280',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                padding: '2px 4px',
              }}
            >
              Clear
            </button>
          )}
        </span>
      )}

      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setQuery('');
          setOpen(true);
        }}
        className={`${ca.input} ${error ? ca.inputInvalid : ''}`}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          textAlign: 'left',
          cursor: disabled ? 'not-allowed' : 'pointer',
          borderColor: highlight ? '#F59E0B' : undefined,
          background: highlight ? '#FFFBEB' : undefined,
        }}
      >
        <span
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            color: value ? '#111827' : '#6B7280',
          }}
        >
          {selected ? selected.label : value || placeholder}
        </span>
        <ChevronDown size={17} color="#6B7280" style={{ flexShrink: 0 }} aria-hidden="true" />
      </button>

      {hint && !error && <span className={ca.fieldHint}>{hint}</span>}
      {error && (
        <span className={ca.fieldError} role="alert">
          {error}
        </span>
      )}

      <FullScreenSheet
        open={open}
        onClose={() => setOpen(false)}
        title={label || 'Select option'}
        surface="white"
        zIndex={3450}
      >
        <div className={ca.pageStack}>
          <div className={ca.searchWrap}>
            <span className={ca.searchIcon} aria-hidden="true">
              <Search size={17} />
            </span>
            <input
              type="search"
              className={ca.searchInput}
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className={ca.searchClearBtn}
                onClick={() => setQuery('')}
                aria-label="Clear search"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className={ca.stateCard}>
              <p className={ca.stateText}>No matching options found.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {grouped.map((g) => (
                <div key={g.group || 'all'} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {g.group && (
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        color: '#6B7280',
                        paddingTop: 4,
                      }}
                    >
                      {g.group}
                    </div>
                  )}
                  {g.items.map((opt) => {
                    const isSelected = String(opt.value) === String(value);
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        disabled={opt.disabled}
                        onClick={() => {
                          onChange(opt.value, opt);
                          setOpen(false);
                        }}
                        style={{
                          minHeight: 48,
                          padding: '10px 14px',
                          borderRadius: 10,
                          border: `1px solid ${isSelected ? '#14171F' : '#E5E7EB'}`,
                          background: isSelected ? '#F8FAFC' : '#FFFFFF',
                          opacity: opt.disabled ? 0.55 : 1,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          textAlign: 'left',
                          cursor: opt.disabled ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 15, fontWeight: 600, color: '#111827', overflowWrap: 'anywhere' }}>
                            {opt.label}
                          </div>
                          {(opt.sub || opt.disabledNote) && (
                            <div style={{ fontSize: 13, color: '#6B7280', marginTop: 2 }}>
                              {opt.disabledNote || opt.sub}
                            </div>
                          )}
                        </div>
                        {isSelected && <Check size={18} color="#C81E1E" style={{ flexShrink: 0 }} />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </FullScreenSheet>
    </div>
  );
}

/**
 * Touch-friendly multi-select chip field that opens a FullScreenSheet checklist
 * with search and optional group/year filters.
 */
export function MobileMultiSelectField({
  label,
  placeholder = 'Tap to select…',
  searchPlaceholder = 'Search…',
  values = [],
  options = [],
  filterChips = null, // [{ key, label }]
  disabled = false,
  emptyMessage = 'No options available.',
  onChange,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [chipKey, setChipKey] = useState('all');

  const selectedSet = useMemo(() => new Set(values), [values]);

  const toggle = (val) => {
    if (selectedSet.has(val)) onChange(values.filter((v) => v !== val));
    else onChange([...values, val]);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((o) => {
      if (chipKey !== 'all' && o.filterKey !== chipKey) return false;
      if (!q) return true;
      return (
        String(o.label || '').toLowerCase().includes(q) ||
        String(o.value || '').toLowerCase().includes(q) ||
        String(o.sub || '').toLowerCase().includes(q)
      );
    });
  }, [options, query, chipKey]);

  return (
    <div className={ca.fieldGroup}>
      {label && <span className={ca.fieldLabel}>{label}</span>}

      {values.length > 0 && (
        <div className={ca.chipRow}>
          {values.map((v) => {
            const found = options.find((o) => o.value === v);
            return (
              <span
                key={v}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 8px 5px 12px',
                  borderRadius: 999,
                  background: '#F1F5F9',
                  border: '1px solid #CBD5E1',
                  fontSize: 13.5,
                  fontWeight: 600,
                  color: '#111827',
                }}
              >
                <span>{found ? found.chipLabel || found.label : v}</span>
                {!disabled && (
                  <button
                    type="button"
                    aria-label={`Remove ${v}`}
                    onClick={() => toggle(v)}
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 999,
                      border: 'none',
                      background: '#E2E8F0',
                      color: '#374151',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}

      <button
        type="button"
        disabled={disabled}
        className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFull}`}
        style={{ justifyContent: 'space-between' }}
        onClick={() => {
          setQuery('');
          setChipKey('all');
          setOpen(true);
        }}
      >
        <span>{values.length > 0 ? `${values.length} selected · Edit selection` : placeholder}</span>
        <ChevronDown size={17} color="#6B7280" aria-hidden="true" />
      </button>

      <FullScreenSheet
        open={open}
        onClose={() => setOpen(false)}
        title={label || 'Select items'}
        subtitle={`${values.length} selected`}
        surface="white"
        zIndex={3450}
        footer={
          <button
            type="button"
            className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFull}`}
            onClick={() => setOpen(false)}
          >
            Done ({values.length})
          </button>
        }
      >
        <div className={ca.pageStack}>
          <div className={ca.searchWrap}>
            <span className={ca.searchIcon} aria-hidden="true">
              <Search size={17} />
            </span>
            <input
              type="search"
              className={ca.searchInput}
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className={ca.searchClearBtn}
                onClick={() => setQuery('')}
                aria-label="Clear search"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          {filterChips && filterChips.length > 0 && (
            <div className={ca.pillRail}>
              {filterChips.map((c) => (
                <button
                  key={String(c.key)}
                  type="button"
                  className={`${ca.filterPill} ${chipKey === c.key ? ca.filterPillActive : ''}`}
                  onClick={() => setChipKey(c.key)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}

          {options.length === 0 ? (
            <div className={ca.stateCard}>
              <p className={ca.stateText}>{emptyMessage}</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className={ca.stateCard}>
              <p className={ca.stateText}>No matching items.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {filtered.map((opt) => {
                const isSelected = selectedSet.has(opt.value);
                const isDisabled = Boolean(opt.disabled && !isSelected);
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => !isDisabled && toggle(opt.value)}
                    style={{
                      minHeight: 50,
                      padding: '10px 14px',
                      borderRadius: 10,
                      border: `1px solid ${isSelected ? '#14171F' : '#E5E7EB'}`,
                      background: isSelected ? '#F8FAFC' : '#FFFFFF',
                      opacity: isDisabled ? 0.55 : 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      textAlign: 'left',
                      cursor: isDisabled ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 15, fontWeight: 600, color: '#111827', overflowWrap: 'anywhere' }}>
                        {opt.label}
                      </div>
                      {(opt.sub || opt.disabledNote) && (
                        <div style={{ fontSize: 13, color: '#6B7280', marginTop: 2 }}>
                          {opt.disabledNote || opt.sub}
                        </div>
                      )}
                    </div>
                    <span
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 6,
                        border: `1.5px solid ${isSelected ? '#14171F' : '#CBD5E1'}`,
                        background: isSelected ? '#14171F' : '#FFFFFF',
                        color: '#FFFFFF',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {isSelected && <Check size={14} strokeWidth={2.8} aria-hidden="true" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </FullScreenSheet>
    </div>
  );
}

export default MobileSearchSelectField;
