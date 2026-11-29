/**
 * Shared pieces for the one simple-list-table design (DataTable.module.sass).
 *
 *   import dt, { TwoLine, RowButton, TableToolbar, SearchBox, PillFilter, ShowingCount,
 *                PageHeading, EmptyTable, shortDate } from '../../../shared/table/DataTable.jsx';
 *
 *   <div className={dt.card}><table className={dt.table}>…</table></div>
 */
import React from 'react';
import { Search, ChevronDown, ChevronLeft } from 'react-feather';
import dt from './DataTable.module.sass';

export default dt;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Jun 17, 2026" (or '—'). Date-only strings are read as calendar dates, not UTC instants. */
export const shortDate = (value) => {
  if (!value) return '—';
  const s = String(value);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
};

/** A bold first line and a smaller grey second line (code + name, name + email). */
export const TwoLine = ({ primary, secondary, title }) => (
  <span className={dt.twoLine} title={title}>
    <span className={dt.primary}>{primary}</span>
    {secondary ? <span className={dt.secondary}>{secondary}</span> : null}
  </span>
);

/** A small row action: `variant="outline"` (secondary, e.g. View) or `"solid"` (main, UNC red, e.g. Export). */
export const RowButton = ({ variant = 'outline', icon, children, className = '', ...rest }) => (
  <button
    type="button"
    {...rest}
    className={`${dt.btn} ${variant === 'solid' ? dt.btnSolid : dt.btnOutline} ${className}`.trim()}
  >
    {icon}
    {children}
  </button>
);

export const RowActions = ({ children }) => <span className={dt.rowActions}>{children}</span>;

/** The row above a table: search, pill filters, then the count pushed right. */
export const TableToolbar = ({ children }) => <div className={dt.toolbar}>{children}</div>;

export const SearchBox = ({ value, onChange, placeholder = 'Search', label, ...rest }) => (
  <label className={dt.search}>
    <Search size={16} aria-hidden="true" />
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={label || placeholder}
      {...rest}
    />
  </label>
);

/**
 * A rounded "pill" dropdown: icon + "Label: Value". A native <select> sits over
 * it (invisible), so keyboard and screen readers get a real select.
 *   options: [{ value, label }]
 */
export const PillFilter = ({ icon, label, value, onChange, options = [] }) => {
  const current = options.find((o) => String(o.value) === String(value)) || options[0];
  return (
    <span className={dt.pill}>
      {icon}
      <span className={dt.pillLabel}>{label}:</span>
      <span className={dt.pillValue}>{current ? current.label : ''}</span>
      <ChevronDown size={16} className={dt.pillChevron} aria-hidden="true" />
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {options.map((o) => <option key={String(o.value)} value={o.value}>{o.label}</option>)}
      </select>
    </span>
  );
};

/** "Showing 12 plans" with the number in bold. */
export const ShowingCount = ({ count, noun = 'records', singular }) => (
  <span className={dt.count} aria-live="polite">
    Showing <strong>{count}</strong> {count === 1 ? (singular || noun.replace(/s$/, '')) : noun}
  </span>
);

/** "‹ Back" (optional), "Page · Context", and a one-line grey subtitle. */
export const PageHeading = ({ title, context, subtitle, onBack, actions }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
    <div style={{ minWidth: 0 }}>
      {onBack && (
        <button type="button" className={dt.back} onClick={onBack}>
          <ChevronLeft size={16} aria-hidden="true" /> Back
        </button>
      )}
      <h2 className={dt.title}>{context ? `${title} · ${context}` : title}</h2>
      {subtitle && <p className={dt.subtitle}>{subtitle}</p>}
    </div>
    {actions}
  </div>
);

/** An empty table: a row with one centred grey message (each page keeps its own wording). */
export const EmptyTable = ({ colSpan = 1, children }) => (
  <tr>
    <td colSpan={colSpan} className={dt.empty}>{children}</td>
  </tr>
);
