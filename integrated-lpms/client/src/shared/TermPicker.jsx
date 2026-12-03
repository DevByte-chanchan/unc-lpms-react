/**
 * TermPicker — the compact term selector of the TOS / Learning Plan pages (Page02Header),
 * shared so every module can use the same control:
 *
 *   [ 📅 2nd Semester 2026–2027  ▾ ]
 *     ✓ 2nd Semester 2026–2027        Current
 *       1st Semester 2026–2027           Past
 *
 * Presentational only: the caller gives the button label and the rows.
 *   options  [{ key, label, selected, disabled, title, right, onSelect }]
 *            `right` is what shows at the row's end (a badge, an icon or a status word).
 *   size     'sm' (the TOS / Learning Plan header, default) | 'lg' (Course Assignment pages:
 *            38px tall, 14px semi-bold, the menu opens to the left edge)
 *   align    where the menu opens: 'right' (default for sm) | 'left' (default for lg)
 *
 * Esc or a click outside closes the menu; ↑ ↓ Home End move through the rows, Enter / Space picks.
 * Styles: composition/styles/CoursesTable.module.sass (p02*) and ./TermPicker.module.sass (lg).
 */
import React from 'react';
import { Calendar, ChevronDown, Check } from 'react-feather';
import styles from '../modules/composition/styles/CoursesTable.module.sass';
import lg from './TermPicker.module.sass';

export default function TermPicker({
  label,
  options = [],
  disabled = false,
  size = 'sm',
  align,
  ariaLabel = 'Academic term',
  listLabel = 'Academic terms',
}) {
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);
  // Keyboard focus moves into the menu only once the keyboard is used (a click keeps it on the button).
  const [keyboard, setKeyboard] = React.useState(false);
  const wrapRef = React.useRef(null);
  const triggerRef = React.useRef(null);
  const itemRefs = React.useRef([]);
  const listId = React.useId();
  const big = size === 'lg';
  const menuAlign = align || (big ? 'left' : 'right');
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);

  React.useEffect(() => {
    if (!open) return undefined;
    const onMouseDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    // Keys while the menu is open are handled here, wherever focus is (Safari doesn't focus a
    // clicked button): Esc closes, the arrows / Home / End move, Enter or Space picks.
    const onKeyDown = (e) => keyRef.current(e);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Opening puts the keyboard on the selected row (else the first one that can be picked).
  React.useEffect(() => {
    if (!open) { setActive(-1); setKeyboard(false); return; }
    const sel = options.findIndex((o) => o.selected && !o.disabled);
    setActive(sel >= 0 ? sel : (enabled[0] ?? -1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  React.useEffect(() => {
    if (open && keyboard && active >= 0 && itemRefs.current[active]) itemRefs.current[active].focus();
  }, [open, keyboard, active]);

  const move = (dir) => {
    if (!enabled.length) return;
    if (!keyboard) { setKeyboard(true); if (active >= 0) return; }
    const pos = enabled.indexOf(active);
    if (dir === 'first') setActive(enabled[0]);
    else if (dir === 'last') setActive(enabled[enabled.length - 1]);
    else setActive(enabled[(pos + dir + enabled.length) % enabled.length] ?? enabled[0]);
  };
  const pick = (o) => {
    if (!o || o.disabled) return;
    setOpen(false);
    if (triggerRef.current) triggerRef.current.focus();
    o.onSelect && o.onSelect();
  };
  // Closed: ↓ / ↑ on the button opens the menu on the selected row.
  const onTriggerKey = (e) => {
    if (disabled || open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); setKeyboard(true); }
  };
  const keyRef = React.useRef(() => {});
  keyRef.current = (e) => {
    if (e.key === 'Escape') { setOpen(false); if (triggerRef.current) triggerRef.current.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Home') { e.preventDefault(); move('first'); }
    else if (e.key === 'End') { e.preventDefault(); move('last'); }
    else if ((e.key === 'Enter' || e.key === ' ') && keyboard) { e.preventDefault(); pick(options[active]); }
    else if (e.key === 'Tab') setOpen(false);
  };

  const iconSize = big ? 16 : 12.5;
  return (
    <div className={styles.p02DdWrap} ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.p02SelectTrigger} ${open ? styles.p02SelectTriggerOpen : ''} ${big ? lg.trigger : ''}`}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={onTriggerKey}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`${ariaLabel}: ${label}`}
        title={label}
      >
        <Calendar size={iconSize} className={styles.p02MutedIco} aria-hidden="true" />
        <span className={`${styles.p02TriggerLabel} ${big ? lg.label : ''}`}>{label}</span>
        <ChevronDown size={iconSize} className={styles.p02ChevIco} aria-hidden="true" />
      </button>

      {open && !disabled && (
        <div
          id={listId}
          role="listbox"
          aria-label={listLabel}
          className={`${styles.p02DdMenu} ${big ? lg.menu : ''} ${menuAlign === 'left' ? lg.menuLeft : ''}`}
        >
          {options.map((o, i) => (
            <button
              key={o.key}
              ref={(el) => { itemRefs.current[i] = el; }}
              type="button"
              role="option"
              tabIndex={i === active ? 0 : -1}
              aria-selected={Boolean(o.selected)}
              aria-disabled={o.disabled ? 'true' : undefined}
              disabled={o.disabled}
              className={`${styles.p02DdItem} ${o.selected ? styles.p02DdItemActive : ''} ${lg.itemFocus} ${keyboard && i === active ? lg.itemKeyboard : ''} ${big ? lg.item : ''} ${o.disabled ? lg.itemDisabled : ''}`}
              onClick={() => pick(o)}
              onMouseEnter={() => !o.disabled && keyboard && setActive(i)}
              title={o.title}
            >
              <span className={styles.p02DdItemLeft}>
                {o.selected ? (
                  <Check size={big ? 14 : 13} className={styles.p02DdCheck} aria-hidden="true" />
                ) : (
                  <span className={styles.p02DdCheckSpacer} style={big ? { width: 14 } : undefined} />
                )}
                <span>{o.label}</span>
              </span>
              {o.right}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The small grey status word at the end of a row ("Current", "Upcoming", "Past"). */
export const TermStatus = ({ children }) => <span className={lg.status}>{children}</span>;
