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

// ─── column sizing ───────────────────────────────────────────────────────────

const contentWidth = (cell) => {
  const range = document.createRange();
  range.selectNodeContents(cell);
  const rects = [...range.getClientRects()].filter((r) => r.width > 0);
  if (!rects.length) return 0;
  return Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left));
};

const px = (v) => parseFloat(v) || 0;

/** Text cut off with "…" gets its full text on hover (a title of its own is kept after it). */
const titleCutText = (table) => {
  for (const body of table.tBodies) {
    for (const el of body.querySelectorAll('td, td *')) {
      const cut = el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible';
      if (cut && el.dataset.dtTitle !== '1') {
        const text = el.innerText.trim();
        // Nothing to add when it already shows its full text on hover.
        if (!text || el.title === text) continue;
        if (el.title) el.dataset.dtOwnTitle = el.title;
        el.title = el.dataset.dtOwnTitle ? `${text}\n${el.dataset.dtOwnTitle}` : text;
        el.dataset.dtTitle = '1';
      } else if (!cut && el.dataset.dtTitle === '1') {
        el.title = el.dataset.dtOwnTitle || '';
        if (!el.title) el.removeAttribute('title');
        delete el.dataset.dtTitle;
        delete el.dataset.dtOwnTitle;
      }
    }
  }
};

/**
 * Size a DataTable table: the actions column exactly as wide as its widest
 * buttons, and a min-width (the columns' narrowest widths added up) so on a
 * narrow screen it scrolls sideways inside its card instead of squeezing.
 */
export const fitTable = (table) => {
  const head = table.tHead && table.tHead.rows[0];
  if (!head) return;
  const ths = [...head.cells];
  const actions = ths.findIndex((th) => th.classList.contains(dt.cActions));
  if (actions >= 0) {
    const th = ths[actions];
    const cs = getComputedStyle(th);
    let w = contentWidth(th);
    for (const body of table.tBodies) {
      for (const row of body.rows) {
        const cell = row.cells.length === ths.length ? row.cells[actions] : null;
        if (cell) w = Math.max(w, contentWidth(cell));
      }
    }
    th.style.width = `${Math.ceil(w + px(cs.paddingLeft) + px(cs.paddingRight))}px`;
  }
  const min = ths.reduce((sum, th, i) => {
    if (i === actions) return sum + px(th.style.width);
    const m = px(getComputedStyle(th).getPropertyValue('--dt-min'));
    return sum + (m || th.getBoundingClientRect().width);
  }, 0);
  table.style.minWidth = `${Math.ceil(min)}px`;
  titleCutText(table);
};

/**
 *   const fit = useTableFit();
 *   <table ref={fit} className={dt.table}>…
 * Re-fits after every render, once the web fonts are in, and on resize.
 */
export const useTableFit = () => {
  const ref = React.useRef(null);
  React.useLayoutEffect(() => { if (ref.current) fitTable(ref.current); });
  React.useEffect(() => {
    let alive = true;
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (alive && ref.current) fitTable(ref.current); });
    const ro = typeof ResizeObserver === 'function' && ref.current ? new ResizeObserver(() => { if (ref.current) titleCutText(ref.current); }) : null;
    if (ro) ro.observe(ref.current);
    return () => { alive = false; if (ro) ro.disconnect(); };
  }, []);
  return ref;
};
