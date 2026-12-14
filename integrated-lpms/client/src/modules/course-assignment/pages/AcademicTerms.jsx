/**
 * Academic Terms — OVPAA dashboard.
 *
 * Four-panel grid:
 *   ┌───────────────────────┬───────────────────────────────┐
 *   │ Current Term          │ Submitted Learning Plan chart │
 *   ├───────────────────────┼───────────────────────────────┤
 *   │ Past Terms (white)    │ TOS chart                     │
 *   └───────────────────────┴───────────────────────────────┘
 *
 * Theme:
 *   - Canvas is slate-50, panels are white with fine borders + soft
 *     shadows. The institutional red is reserved as an accent — kept
 *     only on the Current Term card and the chart data bars.
 *   - Year / Semester / Details inside the Current Term card are
 *     center-aligned per spec.
 *
 * Focus mechanic:
 *   - One focus token at a time (current-edit, current-update,
 *     past-edit-<id>, past-view-<id>). The active panel stays bright
 *     and interactive; the others render a translucent slate overlay
 *     with backdrop-blur so they fade out without a heavy mask.
 *
 * Auto-close: the backend's listPeriods marks an Active period as
 * Closed when its end_date has passed, so a refresh after the term
 * ends naturally moves the row into the Past list.
 */
import React from 'react';
import { Plus, Lock, AlertTriangle, ChevronRight, ChevronDown, ChevronUp, Edit2, RefreshCw, X, Save, Calendar, Check, CheckCircle, Maximize2, Minimize2 } from 'react-feather';
import { PeriodsAPI, TermDashboardAPI } from '../services/api.js';
import { prettifyLabel } from '../services/periodLabel.js';
import { usePeriod, currentTermOf, isEarlyNextPeriod, sameTermIdentity } from '../services/period.jsx';
import { formatSemester, formatPeriodLabel, termDatesPending } from '../services/periodLabel.js';
import {
  BLANK_TERM_DATES, calendarOrderIssue, termDatesOf, termDatesPayload,
} from '../services/schoolCalendar.js';
import {
  calendarChecks, calendarRows, manilaToday, nextCalendarDate, progressText, termProgress, termWeeks,
} from '../services/termCalendar.js';
import SchoolCalendarFill, { SchoolCalendarLink } from '../components/SchoolCalendarFill.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import { deptColor, tint } from '../../../shared/deptColors.js';
import PlannedTermNote from '../components/PlannedTermNote.jsx';
import { Bone, Loading, ShimmerProgressBar } from '../components/LoadingSkeleton.jsx';
import { titleClass, subtitleClass } from '../../../shared/PageTitle.jsx';
// The Current Term card wears the Instructor Dashboard card's styles (the reference look, one source).
import tc from '../../composition/styles/Dashboard.module.sass';
// The VPAA dashboard's own layout, cards, tiles and thin scrollbars (this page only).
import vd from '../styles/VpaaDashboard.module.sass';

const thisYear = new Date().getFullYear();
const YEARS = Array.from({ length: 16 }, (_, i) => thisYear - 5 + i);

// The two charts plot REAL counts for the current term, per Active department
// (GET /api/term-submission-counts). A term with no submissions shows zero bars
// and "No submissions yet for <term>." — never sample numbers.

// ────────────────────────────── helpers ──────────────────────────────

const ACCENT = '#18191A';
// Lighter, not darker: ACCENT is already all but black, so darkening it on hover
// is a change nobody can see. (It briefly WAS the same value as ACCENT, which is
// a hover state that does nothing at all.)
const ACCENT_HOVER = '#33353A';
const FOCUS_RING = 'rgba(24, 25, 26, 0.18)';
const SLATE_900 = '#0F172A';
const SLATE_700 = '#334155';
const SLATE_600 = '#475569';
const SLATE_500 = '#64748B';
const SLATE_400 = '#94A3B8';
const SLATE_300 = '#CBD5E1';
const SLATE_200 = '#E2E8F0';
const SLATE_100 = '#F1F5F9';
const SLATE_50  = '#F8FAFC';

// Stored as '1' / '2' or as '1st Semester' / '2nd Semester' / 'Summer'.
const semRank = (s) => {
  const v = String(s || '').trim().toLowerCase();
  if (v === 'summer' || v === 'midyear' || v === '3' || /^(summer|mid-?year)\b/.test(v)) return 3;
  const m = v.match(/^(\d)/);
  return m ? Number(m[1]) : 0;
};
const startYear = (sy) => {
  const m = String(sy || '').match(/(\d{4})/);
  return m ? Number(m[1]) : 0;
};
const rank = (p) => startYear(p.school_year) * 1000 + semRank(p.semester);

// The Semester dropdown's choices, in term order. There is no Summer / Midyear
// term in the form, so the term after the 2nd Semester is the next school
// year's 1st Semester.
const SEMESTER_CHOICES = [
  { value: '1', label: '1st Semester' },
  { value: '2', label: '2nd Semester' },
];

/**
 * The term after `p` ({ school_year, semester }), as the New Term form's fields
 * { year_from, year_to, semester }, or null when `p` has no school year.
 *   1st Semester 2026-2027 → 2nd Semester 2026-2027
 *   2nd Semester 2026-2027 → 1st Semester 2027-2028
 *   Summer 2026-2027 (older data) → 1st Semester 2027-2028
 */
function nextTermAfter(p) {
  const y = startYear(p && p.school_year);
  if (!y) return null;
  const i = SEMESTER_CHOICES.findIndex((c) => semRank(c.value) === semRank(p.semester));
  if (i >= 0 && i < SEMESTER_CHOICES.length - 1) return { year_from: y, year_to: y + 1, semester: SEMESTER_CHOICES[i + 1].value };
  return { year_from: y + 1, year_to: y + 2, semester: SEMESTER_CHOICES[0].value };
}

/** The school year running today (it starts in June): 2026-2027 from June 2026 to May 2027. */
const currentSchoolYearStart = () => {
  const d = new Date();
  return d.getMonth() >= 5 ? d.getFullYear() : d.getFullYear() - 1;
};

// Formal public-document date format: "February 12, 2028".
// Falls back to dash when the value is missing or unparseable.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
                'July', 'August', 'September', 'October', 'November', 'December'];
const fmtDate = (d) => {
  if (!d) return '—';
  const s = String(d).slice(0, 10);
  const [y, m, day] = s.split('-').map(Number);
  if (!y || !m || !day || m < 1 || m > 12) return String(d);
  return MONTHS[m - 1] + ' ' + day + ', ' + y;
};
// "Dec 9" for a KPI tile.
const fmtShortDate = (d) => {
  const [, m, day] = String(d || '').slice(0, 10).split('-').map(Number);
  return m >= 1 && m <= 12 && day ? MONTHS[m - 1].slice(0, 3) + ' ' + day : '—';
};

// MM/DD/YYYY for the input field overlay (forces US format regardless
// of browser locale, since native <input type="date"> uses the OS locale
// by default).
const pad2 = (n) => (n < 10 ? '0' + n : '' + n);
const fmtMMDDYYYY = (d) => {
  if (!d) return '';
  const s = String(d).slice(0, 10);
  const [y, m, day] = s.split('-').map(Number);
  if (!y || !m || !day) return '';
  return pad2(m) + '/' + pad2(day) + '/' + y;
};

// Two date fields side by side, one per line when the form is too narrow.
const FIELD_GRID = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14 };

// The cards size to their content and the page scrolls: none of them has a
// fixed height or clips what's inside, so no button can end up out of reach.

// Current Term card — a white card with black type, wearing the SAME border as
// every other card on this page (VpaaDashboard.module.sass .card): 1px slate, same radius, same
// shadow. It was a solid red slab, then briefly a red outline; the dashboard is
// monochrome now and the card carries its own emphasis through the 64px year.
// Edit / Update modes morph to formCard so the dense form reads cleanly.
const displayCard = {
  background: '#FFFFFF', color: SLATE_900, borderRadius: 12,
  padding: '12px 20px 28px', display: 'flex', flexDirection: 'column',
  border: '1px solid ' + SLATE_200,
  boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 1px 3px rgba(15,23,42,0.04)',
  position: 'relative',
};
// While it shows the term card: room for the binder rings on top and the stacked-paper edge below.
const termCardShell = { display: 'flex', flexDirection: 'column', position: 'relative', padding: '6px 0 10px' };

// The chevron that swaps the Current Term front and the School Calendar view:
// an arrow that bobs up and down (vd.chevronDown / chevronUp), focusable, Enter/Space via <button>.
const TermChevron = ({ open, onToggle, buttonRef }) => (
  <button
    type="button"
    ref={buttonRef}
    className={open ? vd.chevronUp : vd.chevronDown}
    onClick={onToggle}
    aria-expanded={open}
    aria-label={open ? 'Hide term dates' : 'Show term dates'}
    title={open ? 'Hide term dates' : 'Show term dates'}
    style={{
      alignSelf: 'center', background: 'transparent', border: 'none', color: SLATE_900,
      cursor: 'pointer', padding: 2, borderRadius: 9999, lineHeight: 0,
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    }}
  >
    {open ? <ChevronUp size={22} color={SLATE_900} strokeWidth={2.5} /> : <ChevronDown size={22} color={SLATE_900} strokeWidth={2.5} />}
  </button>
);

const formCard = {
  background: '#FFFFFF', color: SLATE_700, borderRadius: 16,
  padding: 24, display: 'flex', flexDirection: 'column',
  border: '1px solid ' + SLATE_200,
  boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 1px 3px rgba(15,23,42,0.06)',
  position: 'relative',
};

const eyebrow = (color = SLATE_400) => ({
  // Mirror styles.label from AddRecordModal: 13px / 500 / slate-500.
  fontSize: 13, fontWeight: 500, color, letterSpacing: 0,
});

// A term's semester as '1' / '2' (stored as '1', '1st', '1st Semester', 'Second Semester'…),
// and a picked '1' / '2' written back in the stored format.
const semNumOf = (s) => (/(^|\b)(2|2nd|second)/i.test(String(s || '')) ? '2' : '1');
const semInFormatOf = (n, like) => {
  const l = String(like || '');
  if (/semester/i.test(l)) return n === '2' ? '2nd Semester' : '1st Semester';
  if (/^\d(st|nd)$/i.test(l)) return n === '2' ? '2nd' : '1st';
  return n;
};

// Soft dim overlay — slate tint + backdrop blur. Sits inside its panel
// to fade just that one out without affecting the rest of the screen.
const DimOverlay = ({ onClick, radius = 16 }) => (
  <div onClick={onClick} className="dashDimIn" style={{
    cursor: onClick ? 'pointer' : 'default',
    position: 'absolute', inset: 0, borderRadius: radius, overflow: 'hidden',
    background: 'rgba(15, 23, 42, 0.10)',
    backdropFilter: 'blur(2px)', WebkitBackdropFilter: 'blur(2px)',
    transition: 'opacity 0.3s ease', zIndex: 5,
  }} />
);

// Buttons — three variants tuned for white vs. red surfaces.
const Btn = ({ onClick, children, variant = 'outline', disabled, surface = 'light' }) => {
  const base = {
    height: 36, padding: '0 16px', borderRadius: 10,
    fontWeight: 600, fontSize: 13.5, cursor: disabled ? 'not-allowed' : 'pointer',
    display: 'inline-flex', alignItems: 'center', gap: 6,
    opacity: disabled ? 0.55 : 1, transition: 'background 0.15s ease, border-color 0.15s ease',
  };
  let style;
  if (surface === 'red') {
    style = variant === 'solid'
      ? { background: '#FFFFFF', color: ACCENT, border: 'none' }
      : { background: 'transparent', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.55)' };
  } else {
    style = variant === 'solid'
      ? { background: SLATE_900, color: '#FFFFFF', border: 'none' }
      : variant === 'accent'
        ? { background: ACCENT, color: '#FFFFFF', border: 'none' }
        : { background: '#FFFFFF', color: SLATE_700, border: '1px solid ' + SLATE_200 };
  }
  return <button disabled={disabled} onClick={onClick} style={{ ...base, ...style }}>{children}</button>;
};

// The one footer of the dashboard's term forms (Edit, Start a New Term, Edit Past Term):
// pinned to the bottom of the card, Cancel (text) and Save (dark), the same size as every
// dashboard button.
const BTN_H = 36;
const FormFooter = ({ onCancel, onSave, saving, valid = true, label = 'Save' }) => {
  const off = saving || !valid;
  return (
    <div style={{
      display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10,
      marginTop: 'auto', paddingTop: 14, borderTop: '1px solid ' + SLATE_100,
      position: 'sticky', bottom: 0, background: '#FFFFFF', zIndex: 2, flexShrink: 0,
    }}>
      <button type="button" onClick={onCancel} disabled={saving}
        style={{
          background: '#FFFFFF', border: '1px solid ' + SLATE_200, cursor: saving ? 'not-allowed' : 'pointer',
          padding: '0 16px', height: BTN_H, borderRadius: 10, fontSize: 13.5, fontWeight: 600, color: SLATE_700,
          opacity: saving ? 0.6 : 1, transition: 'background 0.15s ease, border-color 0.15s ease',
        }}
        onMouseEnter={(e) => { if (!saving) { e.currentTarget.style.background = '#F8FAFC'; e.currentTarget.style.borderColor = SLATE_300; } }}
        onMouseLeave={(e) => { e.currentTarget.style.background = '#FFFFFF'; e.currentTarget.style.borderColor = SLATE_200; }}>
        Cancel
      </button>
      <button type="button" onClick={onSave} disabled={off}
        style={{
          background: off ? '#D1D5DB' : ACCENT, color: '#FFFFFF', border: 'none', cursor: off ? 'not-allowed' : 'pointer',
          padding: '0 18px', height: BTN_H, borderRadius: 10, fontSize: 13.5, fontWeight: 600,
          display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap',
          transition: 'background 0.15s ease',
        }}
        onMouseEnter={(e) => { if (!off) e.currentTarget.style.background = ACCENT_HOVER; }}
        onMouseLeave={(e) => { if (!off) e.currentTarget.style.background = ACCENT; }}>
        {saving ? <ShimmerProgressBar inline label="Saving the term" /> : <Save size={14} />} {saving ? 'Saving…' : label}
      </button>
    </div>
  );
};

// SelectField — custom branded dropdown. The trigger keeps DateField's
// SaaS look (soft fill, focus morphs to white bg + red border + red ring);
// opening it reveals a custom popup list (rounded panel, hover states, red
// active highlight + check mark) instead of the native OS option list, so
// it matches the Faculty "Role:" filter. Callers still pass <option>
// children — we read {value,label} off them, so call sites need no change.
const SelectField = ({ label, value, onChange, disabled, children, hideLabel }) => {
  const [open, setOpen]       = React.useState(false);
  const [focused, setFocused] = React.useState(false);

  // Lift {value,label} out of the <option> children to render our own list.
  const items = React.Children.toArray(children)
    .filter((c) => c && c.props)
    .map((c) => ({ value: c.props.value, label: c.props.children }));
  const selected = items.find((it) => String(it.value) === String(value));

  const baseBg      = '#F8FAFC';
  const active      = open || focused;
  const borderColor = active ? ACCENT : SLATE_200;
  const ringShadow  = active ? '0 0 0 4px ' + FOCUS_RING : 'none';

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13,
      color: '#6B7280', fontWeight: 500, letterSpacing: 0, minWidth: 0,
    }}>
      {hideLabel ? <span style={{ visibility: 'hidden' }}>&nbsp;</span> : label}
      <div style={{ position: 'relative', minWidth: 0 }}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setOpen((v) => !v)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={{
            width: '100%', height: 44,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 8, padding: '0 14px',
            background: active ? '#FFFFFF' : baseBg,
            border: '1px solid ' + borderColor,
            borderRadius: 12,
            boxShadow: ringShadow,
            color: SLATE_900, fontSize: 14, fontWeight: 500,
            textAlign: 'left', outline: 'none',
            cursor: disabled ? 'not-allowed' : 'pointer',
            transition: 'background 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease',
          }}
        >
          <span style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
            {selected ? selected.label : ''}
          </span>
          <span style={{
            display: 'inline-flex', flexShrink: 0,
            color: active ? ACCENT : SLATE_400,
            transform: open ? 'rotate(180deg)' : 'none',
            transition: 'transform 0.2s ease, color 0.2s ease',
          }}>
            <ChevronDown size={16} />
          </span>
        </button>

        {open && !disabled && (
          <>
            {/* Click-away catcher */}
            <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
            <div style={{
              position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0,
              background: '#FFFFFF',
              border: '1px solid ' + SLATE_200, borderRadius: 12,
              boxShadow: '0 12px 28px rgba(15,23,42,0.14)',
              padding: 6, zIndex: 41,
              maxHeight: 260, overflowY: 'auto',
            }}>
              {items.map((it) => {
                const isActive = String(it.value) === String(value);
                return (
                  <button
                    key={String(it.value)}
                    type="button"
                    onClick={() => { onChange(it.value); setOpen(false); }}
                    onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = SLATE_100; }}
                    onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = 'transparent'; }}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      gap: 12, width: '100%', textAlign: 'left',
                      border: 'none', borderRadius: 8, padding: '9px 12px',
                      outline: 'none', cursor: 'pointer',
                      background: isActive ? ACCENT : 'transparent',
                      color: isActive ? '#FFFFFF' : SLATE_700,
                      fontSize: 14, fontWeight: isActive ? 600 : 500,
                    }}
                  >
                    <span>{it.label}</span>
                    {isActive && <Check size={15} color="#FFFFFF" />}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

// Modern inline date field — calendar icon prefix, focus ring, optional
// min/max bounds for cross-field validation, and an invalid state that
// surfaces a red border + inline hint when the value violates min/max.
// Field body is always white with black text + light color scheme so the
// native calendar picker pops up in a clean light theme regardless of
// the surrounding card surface.
// The small "from calendar" tag under a date filled from the uploaded school
// calendar; it goes as soon as the date is changed by hand. (Under the field,
// not beside the label: there a long label would wrap and push its input down.)
const FromCalendarTag = () => (
  <span style={{
    alignSelf: 'flex-start', marginTop: 2, padding: '0 7px', borderRadius: 9999, background: SLATE_100, border: '1px solid ' + SLATE_200,
    color: SLATE_600, fontSize: 10.5, fontWeight: 600, lineHeight: '16px', whiteSpace: 'nowrap',
    display: 'inline-flex', alignItems: 'center', gap: 3,
  }}>
    <Check size={10} aria-hidden="true" /> from calendar
  </span>
);

const DateField = ({ label, value, onChange, disabled, surface = 'light', min, max, invalid, hint, fromCalendar }) => {
  const isRed  = surface === 'red';
  const isEdit = surface === 'edit';
  const [focused, setFocused] = React.useState(false);

  // Surface palettes:
  //  - light: default white card; subtle slate borders
  //  - red:   on red surface (display mode); translucent
  //  - edit:  soft slate-50 fill, slate-200 border, focus morphs to
  //           white bg + red border + red ring (SaaS form style)
  const baseBg      = isEdit ? '#F8FAFC' : '#FFFFFF';
  const focusBg     = '#FFFFFF';
  const baseBorder  = isEdit ? SLATE_200 : SLATE_200;
  const focusBorder = isEdit ? ACCENT   : SLATE_900;
  const labelColor  = isRed ? 'rgba(255,255,255,0.85)' : SLATE_500;
  const iconColor   = focused ? (isEdit ? ACCENT : SLATE_700) : SLATE_400;
  const borderColor = invalid ? ACCENT : focused ? focusBorder : baseBorder;
  const ringShadow  = focused
    ? (isEdit ? '0 0 0 4px ' + FOCUS_RING
       : isRed ? '0 0 0 3px rgba(255,255,255,0.25)'
       : '0 0 0 3px rgba(15,23,42,0.08)')
    : 'none';

  return (
    <label style={{
      display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13,
      color: labelColor,
      fontWeight: 500, letterSpacing: 0,
    }}>
      {label}
      <div style={{
        position: 'relative',
        display: 'flex', alignItems: 'center',
        height: 44,
        background: focused ? focusBg : baseBg,
        border: '1px solid ' + borderColor,
        borderRadius: 12,
        boxShadow: ringShadow,
        transition: 'background 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease',
      }}>
        <span style={{
          position: 'absolute', left: 14, pointerEvents: 'none',
          color: iconColor, display: 'inline-flex',
          transition: 'color 0.2s ease',
        }}>
          <Calendar size={16} />
        </span>
        <input
          type="date"
          className="dashDateInput"
          lang="en-US"
          value={value || ''}
          min={min || undefined}
          max={max || undefined}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          disabled={disabled}
          style={{
            flex: 1, height: '100%',
            padding: '0 14px 0 40px',
            border: 'none', outline: 'none', background: 'transparent',
            color: 'transparent',           /* hide the native locale-formatted text */
            caretColor: 'transparent',
            fontSize: 14, fontWeight: 500,
            colorScheme: 'light',
            borderRadius: 12,
            textTransform: 'none', letterSpacing: 'normal',
          }}
        />
        {/* Overlay text — forces MM/DD/YYYY display across every browser/locale.
            pointer-events: none lets clicks fall through to the input below. */}
        <span style={{
          position: 'absolute', left: 40, right: 36,
          fontSize: 14, fontWeight: 500,
          color: value ? SLATE_900 : SLATE_400,
          pointerEvents: 'none', userSelect: 'none',
          overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
        }}>
          {value ? fmtMMDDYYYY(value) : 'mm/dd/yyyy'}
        </span>
      </div>
      {invalid && hint && (
        <span style={{
          marginTop: 2, fontSize: 11, fontWeight: 500, textTransform: 'none',
          letterSpacing: 'normal',
          color: isRed ? '#D1D5DB' : ACCENT,
          display: 'inline-flex', alignItems: 'center', gap: 4,
        }}>
          <AlertTriangle size={12} /> {hint}
        </span>
      )}
      {fromCalendar && <FromCalendarTag />}
    </label>
  );
};

/**
 * The School calendar group, shared by the three term forms (edit current,
 * start new, edit past). The VPAA can change these at any time.
 *
 *   buf / setBuf  the form buffer (BLANK_TERM_DATES keys)
 *   checks        fieldChecks(buf) — carries the order issue
 *   min / max     the school-year window for the pickers
 *   fromCalendar  the keys filled from the school calendar (tagged); onManual(key)
 *                 is called when one is changed by hand
 */
const TermCalendarFields = ({ buf, setBuf, checks, min, max, disabled, fromCalendar, onManual }) => {
  const set = (key) => (v) => { setBuf((b) => ({ ...b, [key]: v })); if (onManual) onManual(key); };
  const issue = checks.orderIssue;
  const orderHint = (key) => (issue && issue.key === key ? issue.message : undefined);
  const field = (key, label) => (
    <DateField surface="edit" label={label}
      value={buf[key]}
      min={buf.start_date || min}
      max={buf.end_date || max}
      invalid={!!orderHint(key)}
      hint={orderHint(key)}
      onChange={set(key)}
      fromCalendar={!!(fromCalendar && fromCalendar.has(key))}
      disabled={disabled} />
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ ...eyebrow(SLATE_500), textAlign: 'left' }}>School calendar</div>
      <div style={FIELD_GRID}>
        {field('classes_start', 'Start of classes')}
        {field('prelim_exam', 'Prelim exam')}
        {field('midterm_exam', 'Midterm exam')}
        {field('semifinal_exam', 'Semi-final exam')}
        {field('final_exam', 'Final exam')}
      </div>
    </div>
  );
};

// ── Read-only term summary (the expanded Current Term card, past terms) ──

// The 13px grey label with a small icon that every detail row on the card uses.
const DetailLabel = ({ children }) => (
  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: SLATE_500, fontSize: 13, fontWeight: 500 }}>
    <Calendar size={12} /> {children}
  </div>
);

// "Week 3 of 17 · 82 days left" over a thin bar for start → end of semester.
const ProgressStrip = ({ term, today }) => {
  const p = termProgress(term, today);
  const text = progressText(p);
  if (!p) return null;
  const pct = Math.round(p.ratio * 100);
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 13, color: SLATE_600 }}>
        <strong style={{ color: SLATE_900, fontWeight: 600 }}>{text.strong}</strong>
        {text.rest && <> {p.phase === 'ended' ? '—' : '·'} {text.rest}</>}
      </div>
      <div role="progressbar" aria-label="Semester progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
        style={{ marginTop: 6, height: 6, borderRadius: 9999, background: SLATE_200, overflow: 'hidden' }}>
        <div style={{ width: pct + '%', height: '100%', borderRadius: 9999, background: SLATE_900, transition: 'width 0.3s ease' }} />
      </div>
    </div>
  );
};

// The five calendar dates as a vertical timeline. `past` greys everything and
// drops the chips and Add links: closed terms are read-only.
const CalendarTimeline = ({ term, today, past = false, onAdd }) => {
  const rows = calendarRows(term, today);
  return (
    <ol aria-label="School calendar" style={{ listStyle: 'none', margin: '6px 0 0', padding: 0 }}>
      {rows.map((r, i) => {
        const isNext = !past && r.state === 'next';
        const muted = past || r.state === 'done' || r.state === 'unset';
        const dotColor = isNext ? SLATE_900 : (r.state === 'upcoming' && !past) ? SLATE_500 : SLATE_300;
        return (
          <li key={r.key} style={{ position: 'relative', display: 'flex', alignItems: 'flex-start', gap: 10, padding: '4px 0' }}>
            {i < rows.length - 1 && (
              <span aria-hidden="true" style={{ position: 'absolute', left: 3.5, top: 16, bottom: -6, width: 1, background: SLATE_200 }} />
            )}
            <span aria-hidden="true" style={{
              flexShrink: 0, width: 8, height: 8, marginTop: 6, borderRadius: '50%', background: dotColor,
              boxShadow: isNext ? '0 0 0 3px ' + SLATE_200 : 'none', position: 'relative',
            }} />
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10, rowGap: 0 }}>
              <span style={{ flex: '1 1 110px', fontSize: 13, fontWeight: isNext ? 700 : 500, color: muted ? SLATE_500 : SLATE_900 }}>
                {r.label}
                {isNext && (
                  <span style={{ marginLeft: 6, padding: '1px 7px', borderRadius: 9999, background: SLATE_900, color: '#FFFFFF', fontSize: 10.5, fontWeight: 600, verticalAlign: 1 }}>
                    Next
                  </span>
                )}
              </span>
              {r.state === 'unset' ? (
                <span style={{ fontSize: 13, color: SLATE_400, fontStyle: 'italic' }}>
                  Not set
                  {!past && onAdd && (
                    <>
                      {' · '}
                      <button type="button" onClick={onAdd} aria-label={'Add ' + r.label}
                        style={{ padding: 0, border: 'none', background: 'transparent', font: 'inherit', fontStyle: 'normal', fontWeight: 600, color: SLATE_900, textDecoration: 'underline', cursor: 'pointer' }}>
                        Add
                      </button>
                    </>
                  )}
                </span>
              ) : (
                <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 10, fontSize: 13 }}>
                  <span style={{ fontWeight: isNext ? 700 : 500, color: muted ? SLATE_500 : SLATE_900, whiteSpace: 'nowrap' }}>{fmtDate(r.day)}</span>
                  {!past && (
                    <span title={r.hint} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 12, color: r.state === 'done' ? SLATE_400 : SLATE_600, whiteSpace: 'nowrap' }}>
                      {r.state === 'done' && <Check size={11} aria-hidden="true" />}
                      {r.hint}
                    </span>
                  )}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
};

// Amber note, only when the calendar has something to say.
const CalendarChecks = ({ term }) => {
  const lines = calendarChecks(term);
  if (lines.length === 0) return null;
  return (
    <div role="note" style={{
      marginTop: 12, padding: '8px 12px', borderRadius: 10,
      background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E',
      fontSize: 12.5, lineHeight: 1.45, display: 'flex', gap: 8,
    }}>
      <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
      <div>{lines.map((l) => <div key={l}>{l}</div>)}</div>
    </div>
  );
};

// ─────────────────────── VPAA dashboard: tiles and charts ───────────────────────

// A KPI tile: short label, big number, optional status line. All tiles share one height.
// The Current Term card on this page: the Instructor Dashboard's card (tc), trimmed so it
// shrinks with its share of the side column instead of making the page taller.
const VPAA_STRIP = { padding: '18px 20px 12px' };
const VPAA_FRONT_BODY = { padding: '12px 20px 14px', overflowY: 'auto' };
const VPAA_TERM_YEAR = { fontSize: 'clamp(30px, 5.6vh, 56px)' };

const KpiTile = ({ label, value, status, statusColor }) => (
  <div className={vd.tile}>
    <div className={vd.tileLabel} title={label}>{label}</div>
    <div className={vd.tileValue} title={typeof value === 'string' || typeof value === 'number' ? String(value) : undefined}>{value}</div>
    <div className={vd.tileStatus} style={statusColor ? { color: statusColor } : undefined} title={typeof status === 'string' ? status : undefined}>{status || ' '}</div>
  </div>
);

const LABEL_W = 56;   // department code column
const VALUE_W = 92;   // room after a full bar for its "12 / 16 · 75%" label
const ROW_MAX = 40;   // a bar row never grows past this; the chart centres in a tall card
const AXIS_TICKS = [0, 25, 50, 75, 100];
const CHART_BONES = [78, 64, 52, 40, 30, 20];   // bar lengths (%) of the chart's loading skeleton   // percent of the department's assigned courses

// Submitted out of assigned, per department, as horizontal bars: sorted by count, the
// department on the left, "count / assigned · percent" at the end of each bar, the
// department's colour as a light-to-full gradient (shared/deptColors.js). The axis is a
// fixed 0–100%, so a bar is full only when everything assigned is in.
// `data` is [{ dept, name, count, assigned }], exactly as the API returned it.
const DeptBarChart = ({ title, subtitle, data, loading, error = false, emptyText, noun }) => {
  const [hover, setHover] = React.useState(null);
  const rows = [...data].sort((a, b) => (b.count - a.count) || String(a.dept).localeCompare(String(b.dept)));
  const total = rows.reduce((s, d) => s + d.count, 0);
  // Share of assigned, 0 when nothing is assigned. The bar stops at 100% (a plan submitted
  // before its assignment was archived can push count past assigned); the label stays exact.
  const percentOf = (d) => (d.assigned > 0 ? Math.round((d.count / d.assigned) * 100) : 0);
  const barPct = (d) => (d.assigned > 0 ? Math.min(100, (d.count / d.assigned) * 100) : 0);
  // "1 learning plan", "2 learning plans"; an acronym (TOS) stays as it is.
  const nouns = (n) => noun + (n === 1 || /S$/.test(noun) ? '' : 's');
  const plural = (n) => n + ' ' + nouns(n);
  const track = { position: 'absolute', top: 0, bottom: 0, left: LABEL_W + 8, right: VALUE_W };

  return (
    <div className={vd.card}>
      <div className={vd.cardHead}>
        <div style={{ minWidth: 0 }}>
          <h3 className={vd.cardTitle}>{title}</h3>
          <div style={{ fontSize: 12, color: SLATE_500, marginTop: 2 }}>Submitted out of assigned courses</div>
          {subtitle && <div className={vd.cardSub}>{subtitle}</div>}
        </div>
        {!loading && !error && total > 0 && <div className={vd.cardTotal}><strong>{total}</strong> total</div>}
      </div>

      {loading ? (
        // Bars of falling length where the department bars will be, so the card keeps its size.
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <Loading label={'Loading ' + title.toLowerCase()}>
            <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '8px 0' }}>
              {CHART_BONES.map((w, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Bone w={LABEL_W - 16} h={12} />
                  <Bone w={w + '%'} h={14} />
                </div>
              ))}
            </div>
          </Loading>
        </div>
      ) : error ? (
        // The counts request failed: say so, not "nothing submitted".
        <div className={vd.empty} role="alert">
          <strong>Couldn't load these numbers.</strong>
          <span>Reload the page to try again.</span>
        </div>
      ) : total === 0 ? (
        <div className={vd.empty} role="status">
          <strong>{emptyText}</strong>
          {rows.length > 0 && <span>{rows.length} departments · {plural(0)}</span>}
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 auto', minHeight: 0, maxHeight: rows.length * ROW_MAX }}>
            {/* Light guide lines at each tick of the value axis. */}
            <div aria-hidden="true" style={track}>
              {AXIS_TICKS.map((t) => (
                <span key={t} style={{ position: 'absolute', top: 0, bottom: 0, left: t + '%', width: 1, background: t === 0 ? '#E2E8F0' : '#F1F5F9' }} />
              ))}
            </div>
            <ul aria-label={title} style={{ listStyle: 'none', margin: 0, padding: 0, position: 'relative', height: '100%', display: 'grid', gridTemplateRows: `repeat(${rows.length}, minmax(0, 1fr))` }}>
              {rows.map((d, i) => {
                const hasAssigned = d.assigned > 0;
                const share = percentOf(d);
                const w = barPct(d);
                const tip = d.dept + ': ' + (hasAssigned
                  ? `${d.count} of ${plural(d.assigned)} submitted (${share}%)`
                  : `no courses assigned${d.count ? ` (${plural(d.count)} submitted)` : ''}`);
                const color = deptColor(d.dept);
                const on = hover === i;
                return (
                  <li key={d.dept} tabIndex={0} aria-label={tip}
                    onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                    onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                    style={{ position: 'relative', minHeight: 0, outline: 'none', borderRadius: 4, background: on ? '#F8FAFC' : 'transparent' }}>
                    <span style={{ position: 'absolute', left: 0, width: LABEL_W, top: '50%', transform: 'translateY(-50%)', fontSize: 12, fontWeight: d.count ? 600 : 500, color: d.count ? SLATE_900 : SLATE_500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {d.dept}
                    </span>
                    <div style={track}>
                      {!hasAssigned ? (
                        <span style={{ position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)', fontSize: 12, fontStyle: 'italic', color: SLATE_400, whiteSpace: 'nowrap' }}>
                          No courses assigned
                        </span>
                      ) : (<>
                        {d.count > 0 && (
                          <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)', height: '64%', maxHeight: 18, minHeight: 4, width: w + '%', minWidth: 3, background: `linear-gradient(90deg, ${tint(color, 0.55)} 0%, ${color} 100%)`, boxShadow: `0 1px 3px ${tint(color, 0.6)}`, borderRadius: '0 4px 4px 0', opacity: hover === null || on ? 1 : 0.55, transition: 'opacity 0.15s ease' }} />
                        )}
                        <span style={{ position: 'absolute', top: '50%', transform: 'translateY(-50%)', left: `calc(${w}% + 6px)`, fontSize: 12, fontWeight: 600, color: d.count ? SLATE_900 : SLATE_400, whiteSpace: 'nowrap' }}>
                          {d.count} / {d.assigned} · {share}%
                        </span>
                      </>)}
                      {on && (
                        <span role="tooltip" style={{
                          position: 'absolute', zIndex: 3, bottom: 'calc(50% + 12px)',
                          // Kept inside the card: a short bar's tooltip starts at the bar's end;
                          // a long bar's tooltip is pinned to the right edge and grows leftwards.
                          ...(w <= 50 ? { left: w + '%' } : { right: 0 }),
                          maxWidth: 'min(320px, 100%)', width: 'max-content',
                          padding: '5px 9px', borderRadius: 6, background: SLATE_900, color: '#FFFFFF', fontSize: 12, fontWeight: 500, lineHeight: 1.35,
                          whiteSpace: 'normal', pointerEvents: 'none', boxShadow: '0 4px 12px rgba(15,23,42,0.18)' }}>
                          <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: `linear-gradient(90deg, ${tint(color, 0.55)}, ${color})`, marginRight: 6 }} />
                          {tip}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
          {/* Value axis: 0–100% of each department's assigned courses. */}
          <div aria-hidden="true" style={{ position: 'relative', height: 16, marginTop: 4, marginLeft: LABEL_W + 8, marginRight: VALUE_W, flexShrink: 0 }}>
            {AXIS_TICKS.map((t) => (
              <span key={t} style={{ position: 'absolute', left: t + '%', transform: 'translateX(-50%)', fontSize: 12, color: SLATE_400 }}>{t}%</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// ────────────────────────────── page ──────────────────────────────

const useMediaQuery = (query) => {
  const [matches, setMatches] = React.useState(() => window.matchMedia(query).matches);
  React.useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
};

const AcademicTerms = () => {
  const { periods, refreshPeriods, setCurrentPeriodId, apiReachable, periodsLoaded } = usePeriod();

  const [focus, setFocus] = React.useState(null);
  const isFocused = (token) => focus === token;
  const anyFocus = focus !== null;

  // Collapsed/expanded toggle for the Current Term card's details panel.
  const [isExpanded, setIsExpanded] = React.useState(false);
  // Taller view of the Past Academic Terms card: it takes the whole side column
  // (the Current Term card steps aside; the charts stay) until it's closed (button or Esc).
  const [pastFull, setPastFullRaw] = React.useState(false);
  // Which animation the last toggle plays ('grow' / 'shrink'), so each toggle animates.
  const [pastAnim, setPastAnim] = React.useState(null);
  const setPastFull = React.useCallback((next) => {
    setPastFullRaw((prev) => {
      const v = typeof next === 'function' ? next(prev) : next;
      if (v !== prev) setPastAnim(v ? 'grow' : 'shrink');
      return v;
    });
  }, []);
  React.useEffect(() => {
    if (!pastFull) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setPastFull(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pastFull, setPastFull]);
  // Opening/closing the details animates: the pane fades and slides out (termClosing),
  // then the other pane fades in. While the details are open, the other panels dim + blur.
  const [termClosing, setTermClosing] = React.useState(false);
  const termToggleTimer = React.useRef(null);
  const toggleTermDetails = React.useCallback((open) => {
    if (termToggleTimer.current) return;
    const reduce = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setIsExpanded(open); return; }
    setTermClosing(true);
    termToggleTimer.current = setTimeout(() => {
      termToggleTimer.current = null;
      setTermClosing(false);
      setIsExpanded(open);
    }, 180);
  }, []);
  React.useEffect(() => () => { if (termToggleTimer.current) clearTimeout(termToggleTimer.current); }, []);
  // Keep keyboard focus on the chevron after the two views swap.
  const termChevronRef = React.useRef(null);
  const refocusChevron = React.useRef(false);
  React.useEffect(() => {
    if (refocusChevron.current && termChevronRef.current) { termChevronRef.current.focus(); refocusChevron.current = false; }
  }, [isExpanded]);
  // Past terms whose calendar is shown (the Show calendar toggle).
  const [pastCalendars, setPastCalendars] = React.useState(() => new Set());
  const togglePastCalendar = (id) => setPastCalendars((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  // Today in Manila; re-read each minute so the page rolls over at midnight.
  const [today, setToday] = React.useState(() => manilaToday());
  React.useEffect(() => {
    const t = setInterval(() => setToday(manilaToday()), 60 * 1000);
    return () => clearInterval(t);
  }, []);

  // Below this the two-column grid has no room: stack the cards.
  // Under 1100px the cards stack and the page scrolls (VpaaDashboard.module.sass).
  const isNarrow = useMediaQuery('(max-width: 1100px)');


  const [editBuf,     setEditBuf]     = React.useState({ semester: '1', ...BLANK_TERM_DATES });
  const [updateBuf,   setUpdateBuf]   = React.useState({ mode: 'term', year_from: thisYear, year_to: thisYear + 1, semester: '1', ...BLANK_TERM_DATES });
  const [pastEditBuf, setPastEditBuf] = React.useState({ semester: '1', ...BLANK_TERM_DATES });
  const [saving, setSaving] = React.useState(false);
  const [error,  setError]  = React.useState(null);
  const [confirmPastSave, setConfirmPastSave] = React.useState(null);
  // Dates filled from the uploaded school calendar ("from calendar" tags), per form.
  const [editFromCal,   setEditFromCal]   = React.useState(() => new Set());
  const [updateFromCal, setUpdateFromCal] = React.useState(() => new Set());
  // Set when the New Term form opens pre-filled: SchoolCalendarFill scans that term's calendar once.
  const [updateAutoScan, setUpdateAutoScan] = React.useState(null);
  const dropTag = (setTags) => (key) => setTags((s) => {
    if (!s.has(key)) return s;
    const n = new Set(s);
    n.delete(key);
    return n;
  });
  // "Use these dates": fill the form (found dates only) and tag them.
  const applyCalendar = (setBuf, setTags) => (values) => {
    setBuf((b) => ({ ...b, ...values }));
    setTags(new Set(Object.keys(values)));
    setError(null);
  };

  // Date-range validity; lexicographic compare works on YYYY-MM-DD.
  const fieldChecks = (buf) => {
    const s = buf.start_date || '';
    const e = buf.end_date   || '';
    const endBadOrder = !!(s && e && e < s);
    // start ≤ classes ≤ prelim ≤ midterm ≤ semi-final ≤ final ≤ end (blanks skipped).
    const orderIssue  = calendarOrderIssue(buf);
    return { endBadOrder, orderIssue };
  };
  const datesValid = (buf) => {
    const c = fieldChecks(buf);
    return !c.endBadOrder && !c.orderIssue;
  };
  // The order message when it's the End of Semester that's out of place.
  const endOrderHint  = (c) => (c.orderIssue && c.orderIssue.key === 'end_date' ? c.orderIssue.message : undefined);
  const editChecks    = fieldChecks(editBuf);
  const updateChecks  = fieldChecks(updateBuf);
  const pastChecks    = fieldChecks(pastEditBuf);
  const editValid     = datesValid(editBuf);
  const updateValid   = datesValid(updateBuf);
  const pastEditValid = datesValid(pastEditBuf);

  // Until the term list has answered (shared/period.jsx periodsLoaded), show skeletons, not "No active term yet".
  const periodsPending = !periodsLoaded;

  const currentTerm = React.useMemo(() => currentTermOf(periods), [periods]);
  const earlyNextTerm = React.useMemo(
    () => (Array.isArray(periods) ? periods.find((p) => isEarlyNextPeriod(p, currentTerm)) || null : null),
    [periods, currentTerm],
  );

  // Real chart counts for the current term (re-read when the term changes).
  const [termCounts, setTermCounts] = React.useState(null);
  const [countsLoading, setCountsLoading] = React.useState(true);
  const [countsError, setCountsError] = React.useState(false);
  const currentTermId = currentTerm ? currentTerm.id : null;
  React.useEffect(() => {
    if (!currentTermId) { setTermCounts(null); setCountsError(false); setCountsLoading(false); return undefined; }
    let live = true;
    setCountsLoading(true);
    TermDashboardAPI.counts(currentTermId)
      .then((r) => { if (live) { setTermCounts(r); setCountsError(false); } })
      .catch(() => { if (live) { setTermCounts(null); setCountsError(true); } })
      .finally(() => { if (live) setCountsLoading(false); });
    return () => { live = false; };
  }, [currentTermId]);
  const chartTermLabel = currentTerm ? prettifyLabel(currentTerm.label) : 'this term';
  const lpData = termCounts ? termCounts.learning_plans.by_department.map((d) => ({ dept: d.code, name: d.name, count: d.count, assigned: d.assigned || 0 })) : [];
  const tosData = termCounts ? termCounts.tos.by_department.map((d) => ({ dept: d.code, name: d.name, count: d.count, assigned: d.assigned || 0 })) : [];

  // Every term that ISN'T the current one is a past term — regardless of what its
  // status column says.
  //
  // This used to filter on status === 'Closed', which meant a period that was
  // Active but NOT the newest Active one belonged to neither list: not the
  // current term, not a past term. It appeared nowhere on this page, so the one
  // person who could close it couldn't see it — while every other page in the app
  // happily let users edit it. Deriving the list from "not current" makes a
  // stranded term impossible to hide.
  const pastTerms = React.useMemo(() => (
    periods
      // The next term opened early (status Upcoming) is listed here, first; an older-style
      // early row (status Active, not current) is not.
      .filter((p) => (!currentTerm || p.id !== currentTerm.id) && (p.status === 'Upcoming' || !isEarlyNextPeriod(p, currentTerm)))
      .sort((a, b) => rank(b) - rank(a))
  ), [periods, currentTerm]);

  // The next term the VPAA opened early (status Upcoming): listed first, dates editable.
  const upcomingTerm = React.useMemo(() => periods.find((p) => p.status === 'Upcoming') || null, [periods]);
  const mostRecentPast = pastTerms.find((p) => p.status !== 'Upcoming');
  const mostRecentPastId = mostRecentPast && mostRecentPast.id;

  // True while the current term hasn't ended yet (today ≤ end_date).
  const isWithinTerm = React.useMemo(() => {
    if (!currentTerm || !currentTerm.end_date) return false;
    const end   = String(currentTerm.end_date).slice(0, 10);
    return today <= end;
  }, [currentTerm, today]);

  // Next action the user can take:
  //   'sem'  → there's still room in this school year (current term is
  //            1st sem AND the term hasn't ended yet) — they can add
  //            the 2nd semester to the same year.
  //   'term' → no more sems left in this year (current is 2nd) OR the
  //            term has already ended — they must start a whole new
  //            academic term (new year + new semester).
  const nextAction = React.useMemo(() => {
    if (!currentTerm) return 'term';
    if (!isWithinTerm) return 'term';
    if (String(currentTerm.semester) === '1') return 'sem';
    return 'term';
  }, [currentTerm, isWithinTerm]);

  // ── Current term: Edit ───────────────────────────────────────────
  const startEdit = () => {
    if (!currentTerm) return;
    setEditBuf({ semester: currentTerm.semester || '1', ...termDatesOf(currentTerm) });
    setEditFromCal(new Set());
    setError(null);
    setFocus('current-edit');
  };
  const saveEdit = async () => {
    if (!currentTerm) return;
    if (editBuf.start_date && editBuf.end_date && editBuf.end_date < editBuf.start_date) {
      setError('End date must be on or after start date.'); return;
    }
    if (editChecks.orderIssue) { setError(editChecks.orderIssue.message); return; }
    setSaving(true); setError(null);
    try {
      // Edit only adjusts the current sem's dates (incl. the school calendar) —
      // semester/year are left as-is so the period's identity (and label) stay stable.
      await PeriodsAPI.update(currentTerm.id, termDatesPayload(editBuf));
      await refreshPeriods();
      setFocus(null);
    } catch (err) { setError(err.message || 'Save failed'); }
    finally { setSaving(false); }
  };

  // ── Current term: Update (create a new period) ───────────────────
  // mode='sem'  → Update Sem (next semester in the SAME school year as
  //               the current term; school-year selector hidden)
  // mode='term' → Start a New Term (pick a fresh school year + sem)
  // The form opens on the term after the current one (nextTermAfter), skipping
  // terms that already exist; with no current term, after the latest term; with
  // no terms at all, the 1st Semester of the school year running today.
  const startUpdate = (mode = 'term') => {
    const officialPeriods = periods.filter((p) => !isEarlyNextPeriod(p, currentTerm));
    const latest = officialPeriods.length
      ? officialPeriods.reduce((best, p) => (rank(p) > rank(best) ? p : best), officialPeriods[0])
      : null;
    const base = currentTerm || latest;
    const first = (base && nextTermAfter(base))
      || { year_from: currentSchoolYearStart(), year_to: currentSchoolYearStart() + 1, semester: SEMESTER_CHOICES[0].value };
    const exists = (t) => officialPeriods.some((p) => startYear(p.school_year) === t.year_from && semRank(p.semester) === semRank(t.semester));
    let pick = first;
    let taken = exists(first);
    // "Start a New Term" moves on to the next free term; "Update Sem" stays in the current school year.
    if (taken && mode === 'term') {
      for (let t = nextTermAfter({ school_year: first.year_from + '-' + first.year_to, semester: first.semester });
        t && YEARS.includes(t.year_to); t = nextTermAfter({ school_year: t.year_from + '-' + t.year_to, semester: t.semester })) {
        if (!exists(t)) { pick = t; taken = false; break; }
      }
    }
    setUpdateBuf({ mode, ...pick, ...BLANK_TERM_DATES });
    setUpdateFromCal(new Set());
    setError(taken ? formatPeriodLabel({ school_year: pick.year_from + '-' + pick.year_to, semester: pick.semester }) + ' already exists.' : null);
    // Scan the school calendar for the pre-filled term, as if it had been picked by hand.
    setUpdateAutoScan(taken ? null : Date.now());
    setFocus('current-update');
  };

  // Calendar-day bounds derived from the chosen school year. Start/End
  // of Semester pickers can only resolve inside this window.
  const yearBounds = React.useMemo(() => ({
    min: updateBuf.year_from ? (updateBuf.year_from + '-01-01') : undefined,
    max: updateBuf.year_to   ? (updateBuf.year_to   + '-12-31') : undefined,
  }), [updateBuf.year_from, updateBuf.year_to]);

  // Same idea for the Edit flow: lock pickers to the term's existing
  // school year (e.g. "2026-2027" → Jan 1 2026 → Dec 31 2027).
  const editYearBounds = React.useMemo(() => {
    if (!currentTerm || !currentTerm.school_year) return { min: undefined, max: undefined };
    const m = String(currentTerm.school_year).match(/(\d{4})\s*-\s*(\d{4})/);
    if (!m) return { min: undefined, max: undefined };
    return { min: m[1] + '-01-01', max: m[2] + '-12-31' };
  }, [currentTerm]);

  const saveUpdate = async () => {
    const { year_from, year_to, semester, start_date, end_date } = updateBuf;
    if (!year_from || !year_to || year_to <= year_from) { setError('End year must be after start year.'); return; }
    if (!start_date)                                    { setError('Pick a Start of Semester date.'); return; }
    if (!end_date)                                      { setError('Pick an End of Semester date.'); return; }
    if (start_date && end_date && end_date < start_date) { setError('End date must be on or after start date.'); return; }
    if (!semester)                                      { setError('Pick a Semester.'); return; }
    if (updateChecks.orderIssue)                        { setError(updateChecks.orderIssue.message); return; }
    setSaving(true); setError(null);
    try {
      const school_year = year_from + '-' + year_to;
      const label = formatPeriodLabel({ school_year, semester });
      const created = await PeriodsAPI.create({
        label, school_year, semester, sort_order: 50,
        ...termDatesPayload(updateBuf),
      });
      // Move the prior current term into the Past Academic Terms list
      // by closing it. Done after the new term is successfully created
      // so a failure here doesn't strand the user without an active term.
      // Not for an UPCOMING term (opened while the current one is still running):
      // the current term stays current until its end date.
      if (currentTerm && currentTerm.id !== created.id && created.status !== 'Upcoming') {
        try { await PeriodsAPI.close(currentTerm.id); }
        catch (e) { console.warn('[period] could not auto-close prior term:', e && e.message); }
      }
      await refreshPeriods();
      if (created.status !== 'Upcoming') setCurrentPeriodId(created.id);
      setFocus(null);
    } catch (err) { setError(err.message || 'Save failed'); }
    finally { setSaving(false); }
  };

  // ── Past term: Edit (most recent only) / View ────────────────────
  const willReopenPastTerm = (p, buf) => {
    if (!p || p.status !== 'Closed' || p.is_active) return false;
    const end = buf.end_date ? String(buf.end_date).slice(0, 10) : '';
    const start = buf.start_date ? String(buf.start_date).slice(0, 10) : '';
    if (!end || today > end) return false;
    if (start && today < start) return false;
    return true;
  };
  const startPastEdit = (p) => {
    setPastEditBuf({ semester: p.semester || '1', ...termDatesOf(p) });
    setConfirmPastSave(null);
    setError(null);
    setFocus('past-edit-' + p.id);
  };
  const requestPastSave = (p) => {
    if (pastEditBuf.start_date && pastEditBuf.end_date && pastEditBuf.end_date < pastEditBuf.start_date) {
      setError('End date must be on or after start date.'); return;
    }
    if (pastChecks.orderIssue) { setError(pastChecks.orderIssue.message); return; }
    // Require confirmation when saving edits to a past term (especially if extended).
    if (p.status !== 'Upcoming') {
      setConfirmPastSave(p);
      return;
    }
    savePastEdit(p);
  };
  const savePastEdit = async (p) => {
    if (pastEditBuf.start_date && pastEditBuf.end_date && pastEditBuf.end_date < pastEditBuf.start_date) {
      setConfirmPastSave(null);
      setError('End date must be on or after start date.'); return;
    }
    if (pastChecks.orderIssue) { setConfirmPastSave(null); setError(pastChecks.orderIssue.message); return; }
    setSaving(true); setError(null);
    try {
      const newSem   = pastEditBuf.semester || p.semester;
      const newLabel = formatPeriodLabel({ school_year: p.school_year, semester: newSem });
      const updated = await PeriodsAPI.update(p.id, {
        semester:         newSem,
        label:            newLabel,
        ...termDatesPayload(pastEditBuf),
      });
      await refreshPeriods();
      if (updated && (updated.is_active || updated.reopened)) {
        setCurrentPeriodId(p.id);
      }
      setConfirmPastSave(null);
      setFocus(null);
    } catch (err) {
      setConfirmPastSave(null);
      setError(err.message || 'Save failed');
    } finally { setSaving(false); }
  };
  const startPastView = (p) => { setFocus('past-view-' + p.id); };

  const cancelFocus = () => { setFocus(null); setConfirmPastSave(null); setError(null); };

  // Dim helpers per panel.
  const dimCurrent = anyFocus && !(isFocused('current-edit') || isFocused('current-update'));
  // The open Current Term details (School Calendar view) leave the other panels clear: no dim, no blur.
  const detailsOpen = isExpanded && !termClosing && !anyFocus;
  const dimPast    = anyFocus && !(focus && focus.startsWith('past-'));
  const dimCharts  = anyFocus;

  // ─────────────────────────── render ───────────────────────────
  // Layout (VpaaDashboard.module.sass): a side column (Current Term over Past Terms)
  // and a main column (KPI tiles over the two charts), filling the height below the
  // title. Nothing makes the page taller: each card shrinks and scrolls inside itself.
  // The side column shares its height by focus: an open form or past term gets more.
  const formOpen = isFocused('current-edit') || isFocused('current-update');
  const updateOpen = isFocused('current-update');
  const pastViewOpen = Boolean(focus && focus.startsWith('past-view-'));
  const pastEditOpen = Boolean(focus && focus.startsWith('past-edit-'));
  // The open School Calendar view (detailsOpen; the rest is dimmed) takes most of the column too.
  const currentFlex = isNarrow ? 'none' : formOpen ? '2.6 1 0' : isExpanded && !anyFocus ? '1 1 0' : pastViewOpen ? '1 1 0' : '2 1 0';  // the calendar card gets about two thirds of the side column
  const pastFlex = isNarrow ? 'none' : pastEditOpen ? '1 1 0' : pastViewOpen ? '1.5 1 0' : '1 1 0';

  // KPI tiles: the same numbers the charts draw (TermDashboardAPI.counts), plus the next
  // calendar date. (The term itself is the Current Term card beside them.)
  const lpTotal = termCounts ? termCounts.learning_plans.total : null;
  const lpAssigned = termCounts ? termCounts.learning_plans.total_assigned || 0 : 0;
  const deptCount = lpData.length;
  const deptsWithPlans = lpData.filter((d) => d.count > 0);
  const tosTotal = termCounts ? termCounts.tos.total : null;
  const tosTracked = !termCounts || termCounts.tos.tracked !== false;
  const kpiNext = currentTerm ? nextCalendarDate(currentTerm, today) : null;
  const kpiLoading = (countsLoading && !termCounts) || periodsPending;
  const kpiBone = <Bone w={96} h={30} style={{ margin: '4px 0' }} />;

  return (
    // Wide screens: the page fits the window (nothing should overflow; `auto` is only a
    // safety net). Under 1100px the cards stack and the page scrolls here.
    <div className={vd.thinScroll} style={{ boxSizing: 'border-box', background: '#FFFFFF', height: '100%', overflowX: 'hidden', overflowY: 'auto', display: 'flex', flexDirection: 'column', paddingBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16, flexShrink: 0 }}>
        <div>
          <h1 className={titleClass}>Dashboard</h1>
          <div className={subtitleClass}>
            Manage the current academic term and review past terms. Terms auto-close when their end date passes.
          </div>
          <PlannedTermNote />
        </div>
      </div>
      {/* The same hairline under the page title as the other pages (TermBar). */}
      <div aria-hidden="true" data-termbar-line style={{ height: 1, background: '#E5E7EB', margin: '0 0 16px', flexShrink: 0 }} />

      {!apiReachable && (
        <div style={{ marginBottom: 12, padding: '12px 16px', background: '#F3F4F6', border: '1px solid #D1D5DB', borderRadius: 8, color: ACCENT, fontSize: 13 }}>
          <strong>Cannot reach the API.</strong> Restart <code>npm run dev</code> in the <code>server</code> folder.
        </div>
      )}

      {/* An open form (Edit / Update / a past term's Edit) widens the side column; the charts are dimmed meanwhile. */}
      <div className={vd.layout} style={!isNarrow && (formOpen || pastEditOpen) ? { gridTemplateColumns: 'minmax(360px, 1.5fr) minmax(0, 1fr)' } : undefined}>
        <div className={vd.side}>

        {/* ───── Current term ─────
            The desk-calendar card; Edit / Update New Term turn it into a white form
            card that scrolls inside itself. Hidden while a past term is edited (the
            Past Academic Terms card takes the whole column). */}
        <div className={[formOpen ? vd.thinScroll : '', pastAnim === 'shrink' && !anyFocus ? vd.currentBack : ''].filter(Boolean).join(' ') || undefined} style={{
          ...(formOpen ? { ...formCard, padding: 20, overflowY: 'auto' } : (currentTerm ? termCardShell : displayCard)),
          flex: currentFlex, minHeight: isNarrow ? undefined : 0,
          // Past terms in full view stay full while a past term is viewed or edited.
          ...(pastEditOpen || (pastFull && !isNarrow && (!anyFocus || String(focus || '').startsWith('past-'))) ? { display: 'none' } : null),
        }}>
          {!currentTerm && !isFocused('current-update') && periodsPending && (
            // The Current Term card's shape (title and pill, the year, the term, progress, milestones) while terms load.
            <Loading label="Loading the current term">
              <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><Bone w={110} h={14} /><Bone w={60} h={22} style={{ borderRadius: 999 }} /></div>
                <Bone w={170} h={48} />
                <Bone w="60%" h={16} />
                <Bone h={8} style={{ borderRadius: 999 }} />
                {[45, 39, 33].map((w) => (
                  <div key={w} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><Bone w={w + '%'} h={12} /><Bone w={72} h={12} /></div>
                ))}
              </div>
            </Loading>
          )}

          {/* The terms request failed: the "Cannot reach the API" banner above says so; no "No active term yet" here. */}
          {!currentTerm && !isFocused('current-update') && !periodsPending && apiReachable && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, textAlign: 'center' }}>
              <div style={{ fontSize: 20, fontWeight: 600, color: SLATE_900 }}>No active term yet</div>
              <div style={{ fontSize: 13, color: SLATE_500 }}>Click <strong>Update Term</strong> to create the first one.</div>
              <button
                onClick={() => startUpdate('term')}
                style={{
                  background: ACCENT, color: '#FFFFFF', border: 'none', cursor: 'pointer',
                  padding: '0 18px', height: 36, borderRadius: 10, fontSize: 13.5, fontWeight: 600,
                  display: 'inline-flex', alignItems: 'center', gap: 8,
                  boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                }}
              >
                <Plus size={14} /> Update Term
              </button>
            </div>
          )}

          {currentTerm && !isFocused('current-edit') && !isFocused('current-update') && (() => {
            // The Instructor Dashboard's desk-calendar card look (its styles, imported as
            // tc); the chevron at the bottom swaps the front and the School Calendar view.
            const year = String(currentTerm.school_year || '').replace('-', '–');
            const progress = termProgress(currentTerm, today);
            const pText = progressText(progress);
            const pct = progress ? Math.round(progress.ratio * 100) : 0;
            const badge = progress?.daysLeft != null
              ? (progress.daysLeft === 0 ? 'Last day' : progress.daysLeft + ' days left')
              : (pText?.rest || null);
            // Milestones without a date are left out.
            const rows = calendarRows(currentTerm, today).filter((r) => r.state !== 'unset');
            const checks = calendarChecks(currentTerm);
            const weeks = termWeeks(currentTerm);
            const chevron = (
              <TermChevron open={isExpanded} onToggle={() => { refocusChevron.current = true; toggleTermDetails(!isExpanded); }} buttonRef={termChevronRef} />
            );
            return (
              <div key={isExpanded ? 'expanded' : 'collapsed'} data-term-card
                className={`${tc.cardFace} termCardPane${isExpanded ? ' termCardPaneExpand' : ''}${termClosing ? ' termCardPaneOut' : ''}`}
                style={{ position: 'relative', height: 'auto', flex: 1, minHeight: 0 }}>
                <div className={tc.binderRingLeft} />
                <div className={tc.binderHoleLeft} />
                <div className={tc.binderRingRight} />
                <div className={tc.binderHoleRight} />

                {!isExpanded ? (
                  <>
                    <div className={tc.calendarHeaderStrip} style={VPAA_STRIP}>
                      <div className={tc.headerTitleGroup}>
                        <Calendar size={14} className={tc.headerCalendarIcon} />
                        <span className={tc.headerTitle}>Current Term</span>
                      </div>
                      {currentTerm.status === 'Active' && (
                        <div className={tc.activePill}>
                          <span className={tc.activeDot} />
                          <span>Active</span>
                        </div>
                      )}
                    </div>
                    <div className={`${tc.frontBody} ${vd.thinScroll}`} style={VPAA_FRONT_BODY}>
                      <div className={tc.centerpiece} style={{ padding: '4px 0' }}>
                        <div className={tc.termYear} style={VPAA_TERM_YEAR}>{year}</div>
                        <div className={tc.semesterPill}>{formatSemester(currentTerm.semester)}</div>
                          {termDatesPending(currentTerm) && (
                            <button type="button" onClick={startEdit}
                              title="This term opened when the last semester ended. Set its Start and End of Semester."
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 12px', borderRadius: 9999, border: '1px solid #FCD34D', background: '#FFFBEB', color: '#92400E', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
                              <AlertTriangle size={13} /> Dates not set yet · Set dates
                            </button>
                          )}
                      </div>
                      {/* The next milestone is the "Next milestone" KPI tile on this page. */}
                      <div className={tc.frontBottom} style={{ alignItems: 'center' }}>
                        {chevron}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className={tc.calendarHeaderStrip} style={VPAA_STRIP}>
                      <div className={tc.headerTitleGroup}>
                        <Calendar size={14} className={tc.headerCalendarIcon} />
                        <span className={tc.headerTitle}>School Calendar</span>
                      </div>
                      <span className={tc.backTermBadge}>{year}</span>
                    </div>
                    <div className={`${tc.calendarScrollArea} ${vd.thinScroll}`} style={{ maxHeight: isNarrow ? 'min(56vh, 460px)' : 'none' }}>
                      <div className={tc.progressSummaryCard}>
                        <div className={tc.progressHeaderRow}>
                          <span className={tc.progressWeekText}>
                            {pText?.strong || (progress?.week ? `Week ${progress.week} of ${progress.weeks}` : 'Term Progress')}
                          </span>
                          {badge && <span className={tc.daysLeftBadge}>{badge}</span>}
                        </div>
                        <div className={tc.progressBarOuter} role="progressbar" aria-label="Semester progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                          <div className={tc.progressBarInner} style={{ width: pct + '%' }} />
                        </div>
                        <div className={tc.summaryHairline} />
                        <div className={tc.durationRow}>
                          <div className={tc.durationLabel}>
                            <Calendar size={12} />
                            <span>Semester Duration</span>
                          </div>
                          <div className={tc.durationValue}>
                            {termDatesPending(currentTerm)
                              ? <span style={{ color: '#92400E', fontWeight: 500 }}>Not set yet. This term opened when the last semester ended.</span>
                              : <>{fmtDate(currentTerm.start_date)} &nbsp;—&nbsp; {fmtDate(currentTerm.end_date)}</>}
                            {weeks != null && <span className={tc.durationWeeks}> · {weeks} weeks</span>}
                          </div>
                        </div>
                      </div>

                      {rows.length > 0 && (
                        <div className={tc.timelineSection}>
                          <ol aria-label="School calendar milestones" className={tc.milestoneList}>
                            {rows.map((r, i) => {
                              const isLast = i === rows.length - 1;
                              if (r.state === 'next') {
                                return (
                                  <li key={r.key} className={tc.milestoneItemStandout}>
                                    {!isLast && <span aria-hidden="true" className={tc.milestoneConnector} />}
                                    <div className={tc.milestoneMarkerCol}><span className={tc.nextDotPulse} /></div>
                                    <div className={tc.standoutCard}>
                                      <div className={tc.standoutHeader}>
                                        <span className={tc.standoutLabel}>{r.label}</span>
                                        <span className={tc.standoutNextBadge}>Next</span>
                                      </div>
                                      <div className={tc.standoutDateRow}>
                                        <strong>{fmtDate(r.day)}</strong>
                                        {r.hint && <span className={tc.standoutHint}> · {r.hint}</span>}
                                      </div>
                                    </div>
                                  </li>
                                );
                              }
                              const isDone = r.state === 'done';
                              return (
                                <li key={r.key} className={`${tc.milestoneItem} ${isDone ? tc.milestoneDone : ''}`}>
                                  {!isLast && <span aria-hidden="true" className={tc.milestoneConnector} />}
                                  <div className={tc.milestoneMarkerCol}>
                                    {isDone ? <CheckCircle size={15} className={tc.doneCheckIcon} /> : <span className={tc.milestoneDot} />}
                                  </div>
                                  <div className={tc.milestoneBody}>
                                    <div className={tc.milestoneTextCol}>
                                      <span className={tc.milestoneLabel}>{r.label}</span>
                                      <span className={tc.milestoneDateText}>
                                        {fmtDate(r.day)}
                                        {!isDone && r.hint && <span className={tc.timelineHint}> ({r.hint})</span>}
                                      </span>
                                    </div>
                                    {isDone && <span className={tc.doneTag}>Done</span>}
                                  </div>
                                </li>
                              );
                            })}
                          </ol>
                        </div>
                      )}

                      {checks.length > 0 && (
                        <div role="note" className={tc.calendarChecksNote}>
                          <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                          <div>{checks.map((l) => <div key={l}>{l}</div>)}</div>
                        </div>
                      )}
                      <SchoolCalendarLink schoolYear={currentTerm.school_year} onEdit={termDatesPending(currentTerm) ? undefined : startEdit} />
                    </div>

                    <div className={tc.backBottom} style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 8, padding: '10px 20px 14px' }}>
                      {/* Action row — two distinct forms:
                          - Edit (outlined) → edits the current sem's dates only.
                          - Update Sem / Update Term (primary) → opens the
                            new-term creation form. Label dynamically swaps:
                            "Update Sem" while the current term is still active
                            (you're adding the next sem), "Update Term" once
                            the current term has ended (you're moving to the
                            next school year). Both go to startUpdate. */}
                      <div style={{
                        display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center',
                        gap: 10,
                      }}>
                        {termDatesPending(currentTerm) ? <span /> : (
                        <button
                          onClick={startEdit}
                          style={{
                            background: 'transparent', color: SLATE_900,
                            border: '1px solid ' + SLATE_300,
                            cursor: 'pointer', padding: '0 16px', height: 36, borderRadius: 10,
                            fontSize: 13.5, fontWeight: 600,
                            display: 'inline-flex', alignItems: 'center', gap: 6,
                            transition: 'background 0.15s ease, border-color 0.15s ease',
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(15,23,42,0.06)'; e.currentTarget.style.borderColor = SLATE_500; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.borderColor = SLATE_300; }}
                        >
                          <Edit2 size={13} /> Edit
                        </button>
                        )}
                        {termDatesPending(currentTerm) ? (
                        <button
                          onClick={startEdit}
                          style={{
                            background: ACCENT, color: '#FFFFFF', border: 'none', cursor: 'pointer',
                            padding: '0 16px', height: 36, borderRadius: 10,
                            fontSize: 13.5, fontWeight: 600,
                            display: 'inline-flex', alignItems: 'center', gap: 6,
                            boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
                          }}
                        >
                          <Calendar size={13} /> Set dates
                        </button>
                        ) : (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {/* An upcoming term doesn't hide Update Term: the VPAA can still start a new term. */}
                        {upcomingTerm && (
                          <span title="It becomes the current term when this one ends." style={{ fontSize: 12.5, color: SLATE_600, fontWeight: 500 }}>
                            Next: {formatPeriodLabel(upcomingTerm)}
                          </span>
                        )}
                        <button
                          onClick={() => startUpdate(nextAction)}
                          title={isWithinTerm ? 'Open the next term now as Upcoming: Program Heads can prepare it, and it becomes current when this term ends.' : undefined}
                          style={{
                            background: ACCENT, color: '#FFFFFF', border: 'none', cursor: 'pointer',
                            padding: '0 16px', height: 36, borderRadius: 10,
                            fontSize: 13.5, fontWeight: 600,
                            display: 'inline-flex', alignItems: 'center', gap: 6,
                            boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
                            transition: 'background 0.15s ease, color 0.15s ease',
                          }}
                          // Inverts on hover: light background, BLACK text. The handlers
                          // used to only touch the background — a leftover from when this
                          // was a white pill on a red card — so hovering a black button
                          // with white text turned it white-on-white and the label vanished.
                          // Whatever the background does, the text has to follow it.
                          onMouseEnter={(e) => { e.currentTarget.style.background = '#F3F4F6'; e.currentTarget.style.color = SLATE_900; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = ACCENT; e.currentTarget.style.color = '#FFFFFF'; }}
                        >
                          <RefreshCw size={13} /> {upcomingTerm ? 'Update Term' : isWithinTerm ? 'Open Next Term Early' : (nextAction === 'sem' ? 'Update Sem' : 'Update Term')}
                        </button>
                        </span>
                        )}
                      </div>
                      {chevron}
                    </div>
                  </>
                )}
              </div>
            );
          })()}

          {currentTerm && isFocused('current-edit') && (
            <div className="termCardPane" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div>
                  <div style={{ ...eyebrow(SLATE_500), textAlign: 'left' }}>{termDatesPending(currentTerm) ? 'Set Dates' : 'Edit Current Sem'}</div>
                  <div style={{ marginTop: 4, fontSize: 18, fontWeight: 600, color: SLATE_900, lineHeight: 1.3 }}>
                    {currentTerm.school_year} · {formatSemester(currentTerm.semester)}
                  </div>
                </div>

                <SchoolCalendarFill
                  schoolYear={currentTerm.school_year}
                  semester={currentTerm.semester}
                  purpose="edit"
                  disabled={saving}
                  onApply={applyCalendar(setEditBuf, setEditFromCal)} />

                <div style={FIELD_GRID}>
                  <DateField surface="edit" label="Start of Semester"
                    value={editBuf.start_date}
                    min={editYearBounds.min}
                    max={editBuf.end_date || editYearBounds.max}
                    fromCalendar={editFromCal.has('start_date')}
                    onChange={(v) => { setEditBuf((b) => ({ ...b, start_date: v })); dropTag(setEditFromCal)('start_date'); }}
                    disabled={saving} />
                  <DateField surface="edit" label="End of Semester"
                    value={editBuf.end_date}
                    min={editBuf.start_date || editYearBounds.min}
                    max={editYearBounds.max}
                    invalid={editChecks.endBadOrder || endOrderHint(editChecks) != null}
                    hint={editChecks.endBadOrder ? 'End date must be on or after start date' : endOrderHint(editChecks)}
                    fromCalendar={editFromCal.has('end_date')}
                    onChange={(v) => { setEditBuf((b) => ({ ...b, end_date: v })); dropTag(setEditFromCal)('end_date'); }}
                    disabled={saving} />
                </div>

                <TermCalendarFields buf={editBuf} setBuf={setEditBuf} checks={editChecks}
                  min={editYearBounds.min} max={editYearBounds.max} disabled={saving}
                  fromCalendar={editFromCal} onManual={dropTag(setEditFromCal)} />

                {error && (
                  <div style={{ fontSize: 12, color: ACCENT, background: '#F9FAFB', border: '1px solid #E5E7EB', padding: '10px 12px', borderRadius: 10, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <AlertTriangle size={12} /> {error}
                  </div>
                )}
              </div>

              <FormFooter onCancel={cancelFocus} onSave={saveEdit} saving={saving} valid={editValid} />
            </div>
          )}

          {isFocused('current-update') && (() => {
            const isSemMode = updateBuf.mode === 'sem';
            const headerEyebrow = isSemMode ? 'Update Sem' : 'Start a New Term';
            const headerTitle   = isSemMode
              ? ('Next semester · ' + updateBuf.year_from + '-' + updateBuf.year_to)
              : 'Term details';
            const primaryLabel  = isSemMode ? 'Save Semester' : 'Save Term';
            return (
              <div className="termCardPane" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div>
                    <div style={{ ...eyebrow(SLATE_500), textAlign: 'left' }}>{headerEyebrow}</div>
                    <div style={{ marginTop: 4, fontSize: 18, fontWeight: 600, color: SLATE_900, lineHeight: 1.3 }}>
                      {headerTitle}
                    </div>
                  </div>
                  {isWithinTerm && currentTerm && (
                    <div role="note" style={{ fontSize: 13, lineHeight: 1.5, color: '#1E3A8A', background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 10, padding: '8px 12px' }}>
                      Opens as <strong>Upcoming</strong>: {formatPeriodLabel(currentTerm)} stays the current term until it ends on {fmtDate(currentTerm.end_date)}.
                      Program Heads can prepare the new term now (Course Offerings, Course Assignment), and instructors can start their learning plans.
                    </div>
                  )}

                  {earlyNextTerm && sameTermIdentity(earlyNextTerm, {
                    school_year: updateBuf.year_from + '-' + updateBuf.year_to,
                    semester: updateBuf.semester,
                  }) && (
                    <div role="status" style={{
                      padding: '10px 12px', borderRadius: 10,
                      background: '#EFF6FF', border: '1px solid #BFDBFE',
                      color: '#1E3A8A', fontSize: 12.5, lineHeight: 1.45,
                    }}>
                      <strong>Already opened early:</strong>{' '}
                      <strong>{prettifyLabel(earlyNextTerm.label)}</strong> is open for course assignment.
                      Saving here updates that term and keeps all existing assignments.
                    </div>
                  )}

                  {/* School Year — only when creating a brand new term */}
                  {!isSemMode && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', columnGap: 12, alignItems: 'end' }}>
                      <SelectField
                        label="School Year"
                        value={updateBuf.year_from}
                        onChange={(v) => { setUpdateBuf((b) => ({ ...b, year_from: Number(v), year_to: Number(v) + 1, ...BLANK_TERM_DATES })); setUpdateFromCal(new Set()); setUpdateAutoScan(null); }}
                        disabled={saving}
                      >
                        {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
                      </SelectField>
                      <span style={{ marginBottom: 12, color: SLATE_400, fontSize: 13, fontWeight: 500 }}>to</span>
                      <SelectField
                        label="School Year"
                        hideLabel
                        value={updateBuf.year_to}
                        onChange={(v) => { setUpdateBuf((b) => ({ ...b, year_to: Number(v), ...BLANK_TERM_DATES })); setUpdateFromCal(new Set()); setUpdateAutoScan(null); }}
                        disabled={saving}
                      >
                        {YEARS.filter((y) => y > updateBuf.year_from).map((y) => <option key={y} value={y}>{y}</option>)}
                      </SelectField>
                    </div>
                  )}

                  {/* 1. Semester */}
                  <SelectField
                    label="Semester"
                    value={updateBuf.semester}
                    onChange={(v) => {
                      if (v !== updateBuf.semester) { setUpdateFromCal(new Set()); setUpdateAutoScan(null); }
                      setUpdateBuf((b) => (
                        v === b.semester
                          ? b
                          : { ...b, semester: v, ...BLANK_TERM_DATES }
                      ));
                    }}
                    disabled={saving}
                  >
                    {SEMESTER_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </SelectField>

                  {/* 2. Fill the dates from the uploaded school calendar (reviewed first) */}
                  <SchoolCalendarFill
                    schoolYear={updateBuf.year_from + '-' + updateBuf.year_to}
                    semester={updateBuf.semester}
                    purpose="create"
                    disabled={saving}
                    autoScanKey={updateAutoScan}
                    onApply={applyCalendar(setUpdateBuf, setUpdateFromCal)} />

                  {/* 3. Start + End — strictly bounded by the school year window */}
                  <div style={FIELD_GRID}>
                    <DateField surface="edit" label="Start of Semester"
                      value={updateBuf.start_date}
                      min={yearBounds.min}
                      max={updateBuf.end_date || yearBounds.max}
                      fromCalendar={updateFromCal.has('start_date')}
                      onChange={(v) => { setUpdateBuf((b) => ({ ...b, start_date: v })); dropTag(setUpdateFromCal)('start_date'); }}
                      disabled={saving} />
                    <DateField surface="edit" label="End of Semester"
                      value={updateBuf.end_date}
                      min={updateBuf.start_date || yearBounds.min}
                      max={yearBounds.max}
                      invalid={updateChecks.endBadOrder || endOrderHint(updateChecks) != null}
                      hint={updateChecks.endBadOrder ? 'End date must be on or after start date' : endOrderHint(updateChecks)}
                      fromCalendar={updateFromCal.has('end_date')}
                      onChange={(v) => { setUpdateBuf((b) => ({ ...b, end_date: v })); dropTag(setUpdateFromCal)('end_date'); }}
                      disabled={saving} />
                  </div>

                  {/* 4. School calendar — bounded by the picked semester window */}
                  <TermCalendarFields buf={updateBuf} setBuf={setUpdateBuf} checks={updateChecks}
                    min={yearBounds.min} max={yearBounds.max} disabled={saving}
                    fromCalendar={updateFromCal} onManual={dropTag(setUpdateFromCal)} />

                  {error && (
                    <div style={{ fontSize: 12, color: ACCENT, background: '#F9FAFB', border: '1px solid #E5E7EB', padding: '10px 12px', borderRadius: 10, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <AlertTriangle size={12} /> {error}
                    </div>
                  )}
                </div>

                <FormFooter onCancel={cancelFocus} onSave={saveUpdate} saving={saving} valid={updateValid} label={primaryLabel} />
              </div>
            );
          })()}

          {dimCurrent && <DimOverlay />}
        </div>

        {/* ───── Past terms ─────
            Shares the side column with the Current Term card; its list scrolls inside
            the card. While a past term is edited it takes the whole column. */}
        <div className={[vd.card, pastAnim === 'grow' ? vd.pastGrow : pastAnim === 'shrink' ? vd.pastShrink : ''].filter(Boolean).join(' ')}
          onAnimationEnd={(e) => { if (e.target === e.currentTarget) setPastAnim(null); }}
          style={{ flex: pastFlex, ...(isNarrow ? { maxHeight: 420 } : null),
          // Full view, the School Calendar view (down arrow), or the add/update term form open: the term list steps aside
          // so the calendar gets the whole column.
          ...(!isNarrow && ((!anyFocus && isExpanded) || formOpen) ? { display: 'none' } : null) }}>
          <div className={vd.cardHead} style={{ marginBottom: 8, ...(pastEditOpen ? { display: 'none' } : null) }}>
            <div>
              <h3 className={vd.cardTitle}>{upcomingTerm ? 'Upcoming & Past Academic Terms' : 'Past Academic Terms'}</h3>
              <div className={vd.cardSub}>{periodsPending ? <Bone w={90} h={12} style={{ marginTop: 3 }} /> : <>History · {pastTerms.length} {pastTerms.length === 1 ? 'term' : 'terms'}</>}</div>
            </div>
            {!isNarrow && !anyFocus && (
              <button type="button" onClick={() => setPastFull((v) => !v)}
                title={pastFull ? 'Show less (Esc)' : 'Expand'} aria-label={pastFull ? 'Show less of the past terms' : 'Expand the past terms list'} aria-pressed={pastFull}
                style={{ flexShrink: 0, width: 32, height: 32, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 8, color: SLATE_600, cursor: 'pointer', boxShadow: '0 1px 2px rgba(15,23,42,0.06)' }}
                onMouseEnter={(e) => { e.currentTarget.style.background = '#F3F4F6'; e.currentTarget.style.color = SLATE_900; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = '#FFFFFF'; e.currentTarget.style.color = SLATE_600; }}>
                {pastFull ? <Minimize2 size={15} style={{ flexShrink: 0 }} /> : <Maximize2 size={15} style={{ flexShrink: 0 }} />}
              </button>
            )}
          </div>

          {/* ── Past-edit dedicated body — fills the card, buttons at bottom ── */}
          {focus && focus.startsWith('past-edit-') && (() => {
            const editingId = Number(focus.slice('past-edit-'.length));
            const p = pastTerms.find((x) => x.id === editingId);
            if (!p) return null;
            const reopens = willReopenPastTerm(p, pastEditBuf);
            return (
              <div className={vd.pastEditIn} style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div>
                    <div style={{ ...eyebrow(SLATE_500), textAlign: 'left' }}>{p.status === 'Upcoming' ? 'Edit Upcoming Term' : 'Edit Past Term'}</div>
                    <div style={{ marginTop: 4, fontSize: 18, fontWeight: 600, color: SLATE_900, lineHeight: 1.3 }}>
                      {p.school_year}
                    </div>
                  </div>

                  <SelectField
                    label="Semester"
                    value={semNumOf(pastEditBuf.semester)}
                    onChange={(v) => setPastEditBuf((b) => (
                      v === semNumOf(b.semester)
                        ? b
                        : { ...b, semester: semInFormatOf(v, p.semester), ...BLANK_TERM_DATES }
                    ))}
                    disabled={saving}
                  >
                    <option value="1">1st Semester</option>
                    <option value="2">2nd Semester</option>
                  </SelectField>

                  <div style={FIELD_GRID}>
                    <DateField surface="edit" label="Start of Semester"
                      value={pastEditBuf.start_date}
                      max={pastEditBuf.end_date || undefined}
                      onChange={(v) => setPastEditBuf((b) => ({ ...b, start_date: v }))}
                      disabled={saving} />
                    <DateField surface="edit" label="End of Semester"
                      value={pastEditBuf.end_date}
                      min={pastEditBuf.start_date || undefined}
                      invalid={pastChecks.endBadOrder || endOrderHint(pastChecks) != null}
                      hint={pastChecks.endBadOrder ? 'End date must be on or after start date' : endOrderHint(pastChecks)}
                      onChange={(v) => setPastEditBuf((b) => ({ ...b, end_date: v }))}
                      disabled={saving} />
                  </div>

                  <TermCalendarFields buf={pastEditBuf} setBuf={setPastEditBuf} checks={pastChecks}
                    disabled={saving} />

                  {reopens && (
                    <div role="note" style={{
                      fontSize: 12.5, lineHeight: 1.45, color: '#92400E',
                      background: '#FFFBEB', border: '1px solid #FDE68A',
                      borderRadius: 10, padding: '9px 12px', display: 'flex', gap: 8, alignItems: 'flex-start',
                    }}>
                      <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>
                        Today ({fmtDate(today)}) falls within this date range. Saving will reopen this term as the <strong>Current Term</strong>
                        {currentTerm && currentTerm.id !== p.id
                          ? (rank(currentTerm) > rank(p) && !upcomingTerm
                            ? ` and move ${formatPeriodLabel(currentTerm)} to Upcoming.`
                            : ` and replace ${formatPeriodLabel(currentTerm)} as the active term.`)
                          : '.'}
                      </span>
                    </div>
                  )}

                  {error && (
                    <div style={{ fontSize: 12, color: ACCENT, background: '#F9FAFB', border: '1px solid #E5E7EB', padding: '10px 12px', borderRadius: 10, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <AlertTriangle size={12} /> {error}
                    </div>
                  )}
                </div>

                <FormFooter onCancel={cancelFocus} onSave={() => requestPastSave(p)} saving={saving} valid={pastEditValid} />
              </div>
            );
          })()}

          {/* ── Normal list (hidden during past-edit) ── */}
          {!(focus && focus.startsWith('past-edit-')) && (<>


          {periodsPending && (
            // Past-term rows (label and dates, then the status) while terms load.
            <Loading label="Loading past terms">
              <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', border: '1px solid ' + SLATE_200, borderRadius: 10 }}>
                    <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}><Bone w="55%" h={13} /><Bone w="38%" h={11} /></span>
                    <Bone w={56} h={20} style={{ borderRadius: 999 }} />
                  </div>
                ))}
              </div>
            </Loading>
          )}

          {pastTerms.length === 0 && !periodsPending && apiReachable && (
            <div style={{ fontSize: 13, color: SLATE_600 }}>
              No past terms yet. Once the current term's end date passes, it will appear here.
            </div>
          )}

          <div
            className={`dashPastScrollList ${vd.thinScroll}`}
            style={{ overflowY: 'auto', flex: 1, minHeight: 0, marginRight: -6, paddingRight: 6 }}
          >
            {pastTerms.map((p) => {
              const isMostRecent = p.id === mostRecentPastId;
              // THE MOST RECENT PAST TERM IS ALWAYS EDITABLE — the rest are locked.
              //
              // The term that just ended is the one the OVPAA most often needs to
              // correct (a wrong end date), and the backend is
              // built around exactly that: autoCloseSupersededTerms spares the term
              // immediately before the current one, and updatePeriod imposes no
              // status check, so a Closed period can still be patched.
              //
              // We previously also required `!isClosed`, but creating a new term
              // explicitly closes the one it supersedes (saveUpdate → PeriodsAPI.close),
              // so the most recent past term is essentially always Closed — and the
              // Edit button vanished the moment it landed in this list. Gating on
              // position alone matches the backend's intent: newest past term →
              // editable; every older term → locked and read-only.
              const isClosed  = p.status === 'Closed';
              const isUpcoming = p.status === 'Upcoming';
              const canEdit   = isMostRecent || isUpcoming;
              const editing = focus === 'past-edit-' + p.id;
              const viewing = focus === 'past-view-' + p.id;
              return (
                <div key={p.id} style={{
                  padding: '10px 12px', marginBottom: 8,
                  borderRadius: 8, background: '#FFFFFF',
                  border: '1px solid ' + SLATE_100,
                  transition: 'background 0.15s ease, box-shadow 0.15s ease',
                  display: 'flex', flexDirection: 'column', gap: 12,
                }}
                onMouseEnter={(e) => { if (!editing && !viewing) e.currentTarget.style.background = '#F8FAFC'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = '#FFFFFF'; }}
                >
                  {!editing && !viewing && (
                    /* Compact row — year + sem on left, action buttons on right */
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: SLATE_900, lineHeight: 1.2 }}>
                          {p.school_year}
                        </span>
                        <span style={{ fontSize: 12, fontWeight: 500, color: SLATE_500, marginTop: 2 }}>
                          {formatSemester(p.semester)}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {isUpcoming && (
                          <span title={'Opened early: becomes the current term when ' + (currentTerm ? formatPeriodLabel(currentTerm) : 'the current term') + ' ends. Program Heads can prepare it now.'}
                            style={{ padding: '2px 10px', borderRadius: 9999, fontSize: 11, fontWeight: 600, background: '#EFF6FF', color: '#1D4ED8' }}>
                            Upcoming
                          </span>
                        )}
                        {isClosed && !isMostRecent && (
                          <span title="This term is closed — read-only."
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: SLATE_400, fontSize: 12 }}>
                            <Lock size={12} /> locked
                          </span>
                        )}
                        <button onClick={() => startPastView(p)} style={{
                          background: 'transparent', border: 'none', color: SLATE_700,
                          cursor: 'pointer', fontSize: 13, fontWeight: 500,
                          display: 'inline-flex', alignItems: 'center', gap: 2,
                        }}>
                          View <ChevronRight size={14} />
                        </button>
                      </div>
                    </div>
                  )}

                  {viewing && (
                    <>
                      {/* Header row — year + sem on left, status badge on right */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          <span style={{ fontSize: 14, fontWeight: 700, color: SLATE_900, lineHeight: 1.2 }}>
                            {p.school_year}
                          </span>
                          <span style={{ fontSize: 12, fontWeight: 500, color: SLATE_500, marginTop: 2 }}>
                            {formatSemester(p.semester)}
                          </span>
                        </div>
                        <span style={{
                          padding: '2px 10px', borderRadius: 9999,
                          fontSize: 11, fontWeight: 600,
                          background: SLATE_100, color: SLATE_600,
                          letterSpacing: '0.02em', whiteSpace: 'nowrap',
                        }}>
                          {p.status || 'Closed'}
                        </span>
                      </div>

                      {/* Duration row */}
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: SLATE_700, display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span>{fmtDate(p.start_date)}</span>
                          <span style={{ color: SLATE_400 }}>→</span>
                          <span>{fmtDate(p.end_date)}</span>
                        </div>
                        <div style={{ marginTop: 4, fontSize: 12, fontWeight: 500, color: SLATE_500 }}>
                          Semester Duration
                          {termWeeks(p) != null && <> · {termWeeks(p)} weeks</>}
                        </div>
                        <button type="button" onClick={() => togglePastCalendar(p.id)}
                          aria-expanded={pastCalendars.has(p.id)}
                          style={{
                            marginTop: 8, padding: 0, border: 'none', background: 'transparent',
                            fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600, color: SLATE_700,
                            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4,
                          }}>
                          {pastCalendars.has(p.id) ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          {pastCalendars.has(p.id) ? 'Hide calendar' : 'Show calendar'}
                        </button>
                        {pastCalendars.has(p.id) && <CalendarTimeline term={p} today={today} past />}
                      </div>

                      {/* Footer actions — Edit only for the previous term, and only
                          while it is still open. A Closed term is read-only, and
                          offering Edit on one was the page contradicting itself. */}
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
                        <Btn variant="outline" onClick={cancelFocus}><X size={12} /> Close</Btn>
                        {canEdit && (
                          <Btn variant="accent" onClick={() => startPastEdit(p)}><Edit2 size={12} /> Edit</Btn>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
          </>)}

          {dimPast && <DimOverlay onClick={detailsOpen ? () => toggleTermDetails(false) : undefined} />}
        </div>

        </div>{/* side */}

        {/* ───── Main: KPI tiles over the charts ───── */}
        <div className={vd.main}>
          <div className={vd.kpis}>
            <KpiTile label="Learning plans submitted"
              value={kpiLoading ? kpiBone : (lpTotal == null ? '—' : lpAssigned > 0 ? `${lpTotal} of ${lpAssigned}` : lpTotal)}
              status={currentTerm ? chartTermLabel : null} />
            <KpiTile label="Departments with plans"
              value={kpiLoading ? kpiBone : (termCounts ? `${deptsWithPlans.length} / ${deptCount}` : '—')}
              status={termCounts ? (deptsWithPlans.length ? deptsWithPlans.map((d) => d.dept).join(', ') : 'None yet') : null} />
            <KpiTile label="TOS submitted"
              value={kpiLoading ? kpiBone : (tosTotal ?? '—')}
              status={termCounts ? (tosTracked ? chartTermLabel : 'Not counted on the dashboard yet') : null} />
            <KpiTile label="Next milestone"
              value={periodsPending ? kpiBone : (kpiNext ? fmtShortDate(kpiNext.day) : '—')}
              status={periodsPending ? null : (kpiNext ? [kpiNext.label, kpiNext.hint].filter(Boolean).join(' · ') : (currentTerm ? 'No upcoming date' : null))} />
          </div>

          <div className={vd.charts}>
            <DeptBarChart title="Learning plans submitted, by department" noun="learning plan"
              subtitle={currentTerm ? chartTermLabel : null} data={lpData} loading={kpiLoading} error={countsError}
              emptyText={currentTerm ? 'No learning plans submitted yet this term' : 'No current term'} />
            <DeptBarChart title="TOS submitted, by department" noun="TOS"
              subtitle={currentTerm ? chartTermLabel : null} data={tosData} loading={kpiLoading} error={countsError}
              emptyText={currentTerm ? 'No TOS submitted yet this term' : 'No current term'} />
          </div>
          {dimCharts && <DimOverlay radius={16} onClick={detailsOpen ? () => toggleTermDetails(false) : undefined} />}
        </div>
      </div>

      {(() => {
        const p = confirmPastSave;
        const reopening = Boolean(p && willReopenPastTerm(p, pastEditBuf));
        const extended = Boolean(p && pastEditBuf.end_date && p.end_date && pastEditBuf.end_date > String(p.end_date).slice(0, 10));
        const termLabel = p ? formatPeriodLabel({ school_year: p.school_year, semester: pastEditBuf.semester || p.semester }) : '';
        const rangeStr = `${fmtDate(pastEditBuf.start_date)} — ${fmtDate(pastEditBuf.end_date)}`;
        const otherActiveNote = reopening && currentTerm && p && currentTerm.id !== p.id
          ? (rank(currentTerm) > rank(p) && !upcomingTerm
            ? ` ${formatPeriodLabel(currentTerm)} will move to Upcoming until this term ends.`
            : ` ${formatPeriodLabel(currentTerm)} will no longer be the current term.`)
          : '';
        return (
          <ConfirmModal
            open={!!p}
            title={
              reopening
                ? 'Reopen past term as Current Term?'
                : extended
                  ? 'Save extended dates for past term?'
                  : 'Save changes to past term?'
            }
            message={
              reopening
                ? `You updated ${termLabel} to ${rangeStr}. Because today (${fmtDate(today)}) falls within this date range, saving will reopen it as the Current Term and make it editable again.${otherActiveNote} Are you sure you want to proceed?`
                : `You are about to save changes to ${termLabel} (${rangeStr}). It will remain closed in Past Academic Terms. Are you sure you want to save?`
            }
            confirmLabel={reopening ? 'Yes, Reopen Term' : 'Save Changes'}
            busyLabel="Saving…"
            busy={saving}
            onConfirm={() => p && savePastEdit(p)}
            onCancel={() => { if (!saving) setConfirmPastSave(null); }}
          />
        );
      })()}

    </div>
  );
};

export default AcademicTerms;
