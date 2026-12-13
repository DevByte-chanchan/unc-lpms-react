/**
 * PeriodSelector — the one "Current Term:" selector for every page in all
 * three modules.
 *
 *   Current Term: [ 1st Semester 2027–2028 ▾ ]   (Past term · view only)
 *
 * The list holds the real terms (academic periods): the current term first,
 * marked "Current", then past terms, newest first. The choice is app-wide
 * (shared/period.jsx), so it carries over to the next page. A past term is
 * view only: pages read usePeriod().isCurrentTermActive (or
 * useTermFilter().isPastTerm) to disable their edit and upload buttons.
 */
import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Calendar, AlertTriangle, Lock, Unlock, ChevronDown, Check } from 'react-feather';
import {
  usePeriod,
  rankPeriod,
  termName,
  nextTermSpec,
  sameTermIdentity,
  isFinalExamEnded,
  isEarlyNextPeriod,
} from './period.jsx';
import { useAuth } from './AuthContext.jsx';
import { termDatesPending } from '../modules/course-assignment/services/periodLabel.js';
import { manilaToday } from '../modules/course-assignment/services/termCalendar.js';
import { showToast } from '../modules/course-assignment/services/appToast.js';
import styles from './PeriodSelector.module.sass';
import TermPicker, { TermStatus } from './TermPicker.jsx';
import { Bone } from '../modules/course-assignment/components/LoadingSkeleton.jsx';

const TERMS_PAGE = '/vpaa/academic-terms';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
                'July', 'August', 'September', 'October', 'November', 'December'];

const fmtReadableDate = (d) => {
  if (!d) return '';
  const s = String(d).slice(0, 10);
  const [y, m, day] = s.split('-').map(Number);
  if (!y || !m || !day || m < 1 || m > 12) return String(d);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
};

const linkBtn = {
  background: 'transparent', border: 'none', padding: '4px 6px', fontFamily: 'inherit',
  fontSize: 12, fontWeight: 500, color: '#18191A', cursor: 'pointer', textDecoration: 'underline',
};

/*
 * variant: 'label' (default: "Current Term:" + pill, every module) | 'compact' (the TOS-style pill
 * of shared/TermPicker.jsx, no label; the Course Assignment pages). Same terms, same chips.
 */
const PeriodSelector = ({ prominent = true, enableNextTerm = false, variant = 'label' }) => {
  const {
    periods,
    currentPeriod,
    activeTerm,
    isCurrentTermActive,
    isEarlyNextTerm,
    setCurrentPeriodId,
    openNextTerm,
    periodsLoaded,
  } = usePeriod();
  const empty = !Array.isArray(periods) || periods.length === 0;
  const { activeRole } = useAuth() || {};
  const navigate = useNavigate();
  const location = useLocation();
  const isVpaa = activeRole === 'VPAA';
  const onTermsPage = location.pathname === TERMS_PAGE;

  const [open, setOpen] = React.useState(false);
  const [openingNext, setOpeningNext] = React.useState(false);
  const [today, setToday] = React.useState(() => manilaToday());
  const wrapRef = React.useRef(null);
  const listId = React.useId();

  // Keep Asia/Manila date fresh (when opening the menu and every minute for midnight rollover).
  React.useEffect(() => {
    setToday(manilaToday());
    const t = setInterval(() => setToday(manilaToday()), 60 * 1000);
    return () => clearInterval(t);
  }, []);

  React.useEffect(() => {
    if (open) setToday(manilaToday());
  }, [open]);

  // Real periods split into: early-opened future terms, active current term, and past terms.
  const { earlyPeriods, pastPeriods } = React.useMemo(() => {
    const list = Array.isArray(periods) ? periods : [];
    const early = [];
    const past = [];
    for (const p of list) {
      if (activeTerm && p.id === activeTerm.id) continue;
      if (isEarlyNextPeriod(p, activeTerm)) early.push(p);
      else past.push(p);
    }
    early.sort((a, b) => rankPeriod(b) - rankPeriod(a));
    past.sort((a, b) => rankPeriod(b) - rankPeriod(a));
    return { earlyPeriods: early, pastPeriods: past };
  }, [periods, activeTerm]);

  // Next-term lock/unlock progression (DevByte-chanchan, a9e4cf8):
  //   - Before/on activeTerm.final_exam (or unset): 1 disabled locked next term sits on top of Current.
  //   - After activeTerm.final_exam (or already opened): that next term is unlocked/clickable above Current,
  //     and a new disabled locked option for the term AFTER it takes over on top.
  // Opening it (POST /academic-periods/open-next) makes the one early-opened period (status Planned) the
  // Program Head prepares; the VPAA's Update Term for the same term promotes it in place.
  const nextTermState = React.useMemo(() => {
    if (!enableNextTerm || !activeTerm) return null;
    const nextSpec = nextTermSpec(activeTerm);
    if (!nextSpec) return null;
    const existingNext = earlyPeriods.find((p) => sameTermIdentity(p, nextSpec)) || null;
    const unlocked = Boolean(existingNext || isFinalExamEnded(activeTerm, today));
    if (!unlocked) {
      return {
        lockedOption: {
          spec: nextSpec,
          tooltip: activeTerm.final_exam
            ? `Unlocks after Final Exam (${fmtReadableDate(activeTerm.final_exam)})`
            : "Unlocks after the current term's Final Exam",
        },
        unlockedOption: null,
      };
    }
    const baseForNextLock = existingNext || nextSpec;
    const afterNextSpec = nextTermSpec(baseForNextLock);
    return {
      lockedOption: afterNextSpec ? {
        spec: afterNextSpec,
        tooltip: `Unlocks after ${termName(baseForNextLock)} Final Exam`,
      } : null,
      unlockedOption: {
        spec: nextSpec,
        existingPeriod: existingNext,
        tooltip: existingNext
          ? (existingNext.status === 'Planned'
            ? "Open for early course assignment — OVPAA hasn't set calendar dates yet"
            : 'Upcoming term opened by the OVPAA')
          : (activeTerm.final_exam
            ? `Unlocked after Final Exam (${fmtReadableDate(activeTerm.final_exam)}) — click to open for early course assignment`
            : 'Click to open next term for early course assignment'),
      },
    };
  }, [enableNextTerm, activeTerm, earlyPeriods, today]);

  // Any other early periods not already represented by nextTermState.unlockedOption.
  const otherEarlyPeriods = React.useMemo(() => {
    if (!nextTermState?.unlockedOption?.existingPeriod) return earlyPeriods;
    const skipId = nextTermState.unlockedOption.existingPeriod.id;
    return earlyPeriods.filter((p) => p.id !== skipId);
  }, [earlyPeriods, nextTermState]);

  React.useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (id) => {
    setCurrentPeriodId(id);
    setOpen(false);
  };

  const handleSelectUnlockedNext = async () => {
    if (!nextTermState?.unlockedOption || openingNext) return;
    if (nextTermState.unlockedOption.existingPeriod) {
      pick(nextTermState.unlockedOption.existingPeriod.id);
      return;
    }
    setOpeningNext(true);
    try {
      const opened = await openNextTerm();
      if (opened) setOpen(false);
    } catch (err) {
      showToast((err && err.message) || 'Could not open the next academic term.');
    } finally {
      setOpeningNext(false);
    }
  };

  // Terms not answered yet: a placeholder the size of the picker, not "No terms yet" (which is only true once loaded).
  if (empty && !periodsLoaded) {
    const pill = <Bone w={variant === 'compact' ? 236 : 200} h={variant === 'compact' ? 38 : 34} style={{ borderRadius: 8 }} />;
    return (
      <div className={styles.wrapper} role="status" aria-live="polite">
        <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap' }}>Loading terms…</span>
        {variant !== 'compact' && (
          <span className={styles.label} style={prominent ? { fontWeight: 700, color: '#18191A' } : undefined} aria-hidden="true">
            <Calendar size={prominent ? 16 : 14} color="#374151" aria-hidden="true" />
            Current Term:
          </span>
        )}
        {pill}
      </div>
    );
  }

  const buttonLabel = empty
    ? (isVpaa ? 'No terms yet' : "No terms yet — the OVPAA hasn't added one")
    : (currentPeriod ? termName(currentPeriod) : '— Select —');

  const chips = (
    <>
      {isEarlyNextTerm && (
        <span
          role="status"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#1D4ED8', background: '#DBEAFE', border: '1px solid #BFDBFE', borderRadius: 9999, padding: '2px 10px', fontSize: 12, fontWeight: 500 }}
        >
          <Unlock size={12} aria-hidden="true" /> {currentPeriod && currentPeriod.status === 'Planned' ? 'Upcoming · not yet set by OVPAA' : 'Next term · open early'}
        </span>
      )}

      {!isEarlyNextTerm && currentPeriod && !isCurrentTermActive && (
        <span
          role="status"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#92400E', background: '#FEF3C7', border: '1px solid #FDE68A', borderRadius: 9999, padding: '2px 10px', fontSize: 12, fontWeight: 500 }}
        >
          <Lock size={12} aria-hidden="true" /> Past term · view only
        </span>
      )}

      {empty && isVpaa && !onTermsPage && (
        <button type="button" style={linkBtn} onClick={() => navigate(TERMS_PAGE)}>
          Create a term
        </button>
      )}

      {empty && !isVpaa && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#B45309', fontSize: 12, marginLeft: 4 }} title="No academic terms exist yet">
          <AlertTriangle size={14} /> setup needed
        </span>
      )}
    </>
  );

  if (variant === 'compact') {
    // The same rows, in the same order, as the menu below: a locked next term, the unlocked
    // next term, terms opened early, the current term, past terms. Status in grey on the right.
    const sel = (p) => Boolean(p && currentPeriod && p.id === currentPeriod.id);
    const options = [];
    if (nextTermState?.lockedOption) {
      options.push({
        key: 'locked-' + nextTermState.lockedOption.spec.label,
        label: termName(nextTermState.lockedOption.spec),
        disabled: true,
        title: nextTermState.lockedOption.tooltip,
        right: <TermStatus><Lock size={11} aria-hidden="true" style={{ verticalAlign: -1, marginRight: 3 }} />Locked</TermStatus>,
      });
    }
    if (nextTermState?.unlockedOption) {
      const existing = nextTermState.unlockedOption.existingPeriod;
      options.push({
        key: 'unlocked-' + nextTermState.unlockedOption.spec.label,
        label: termName(existing || nextTermState.unlockedOption.spec),
        selected: sel(existing),
        disabled: openingNext,
        title: nextTermState.unlockedOption.tooltip,
        right: <TermStatus>{openingNext ? 'Opening…' : (existing && existing.status !== 'Planned' ? 'Upcoming' : 'Upcoming · not yet set by OVPAA')}</TermStatus>,
        onSelect: handleSelectUnlockedNext,
      });
    }
    for (const p of otherEarlyPeriods) {
      options.push({
        key: p.id, label: termName(p), selected: sel(p),
        title: p.status === 'Planned' ? 'Upcoming term, not yet set by the OVPAA' : 'Upcoming term',
        right: <TermStatus>{p.status === 'Planned' ? 'Upcoming · not yet set by OVPAA' : 'Upcoming'}</TermStatus>,
        onSelect: () => pick(p.id),
      });
    }
    if (activeTerm) {
      options.push({
        key: activeTerm.id, label: termName(activeTerm), selected: sel(activeTerm),
        title: 'Current term',
        right: <TermStatus>Current{termDatesPending(activeTerm) ? ' · dates not set' : ''}</TermStatus>,
        onSelect: () => pick(activeTerm.id),
      });
    }
    for (const p of pastPeriods) {
      options.push({
        key: p.id, label: termName(p), selected: sel(p),
        title: 'Past term — view only',
        right: <TermStatus>Past</TermStatus>,
        onSelect: () => pick(p.id),
      });
    }
    return (
      <div className={styles.wrapper}>
        <TermPicker size="lg" label={buttonLabel} disabled={empty} options={options} ariaLabel="Current term" listLabel="Terms" />
        {chips}
      </div>
    );
  }

  return (
    <div className={styles.wrapper} ref={wrapRef}>
      <span className={styles.label} style={prominent ? { fontWeight: 700, color: '#18191A' } : undefined}>
        <Calendar size={prominent ? 16 : 14} color="#374151" aria-hidden="true" />
        Current Term:
      </span>

      <div style={{ position: 'relative' }}>
        <button
          type="button"
          className={styles.select}
          onClick={() => !empty && setOpen((v) => !v)}
          disabled={empty}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-label={`Current Term: ${buttonLabel}`}
          style={prominent ? {
            display: 'inline-flex', alignItems: 'center', gap: 8,
            height: 40, padding: '0 14px',
            border: '1px solid #D1D5DB', background: '#F8FAFC',
            borderRadius: 9999, fontSize: 14, fontWeight: 600, color: '#18191A',
            cursor: empty ? 'not-allowed' : 'pointer',
            backgroundImage: 'none', maxWidth: 'none',
          } : {
            display: 'inline-flex', alignItems: 'center', gap: 6,
            border: '1px solid #D1D5DB', background: '#FFFFFF',
            fontSize: 13, color: '#18191A', cursor: empty ? 'not-allowed' : 'pointer',
            backgroundImage: 'none', paddingRight: 10, maxWidth: 'none',
          }}
        >
          <span>{buttonLabel}</span>
          <ChevronDown size={prominent ? 16 : 14} color="#374151" aria-hidden="true" />
        </button>

        {open && !empty && (
          <div
            id={listId}
            role="listbox"
            aria-label="Terms"
            style={{
              position: 'absolute', top: 'calc(100% + 4px)', left: 0,
              minWidth: '100%', maxWidth: 380, maxHeight: 280, overflowY: 'auto',
              background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: 8,
              boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: 4, zIndex: 80, whiteSpace: 'nowrap',
            }}
          >
            {/* 1. Disabled locked future term option (top of menu on Course Assignment) */}
            {nextTermState?.lockedOption && (
              <button
                key={`locked-${nextTermState.lockedOption.spec.label}`}
                type="button"
                role="option"
                aria-selected={false}
                aria-disabled="true"
                disabled
                title={nextTermState.lockedOption.tooltip}
                style={{
                  width: '100%', textAlign: 'left',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                  padding: '8px 10px', borderRadius: 6,
                  background: '#F9FAFB',
                  border: 'none', cursor: 'not-allowed', fontSize: 13,
                  color: '#9CA3AF', fontWeight: 500, opacity: 0.78,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Lock size={13} color="#9CA3AF" aria-hidden="true" />
                  {termName(nextTermState.lockedOption.spec)}
                </span>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4,
                  fontSize: 11, fontWeight: 600, color: '#6B7280', background: '#F3F4F6',
                  border: '1px solid #E5E7EB', borderRadius: 9999, padding: '1px 8px',
                }}>
                  Locked
                </span>
              </button>
            )}

            {/* 2. Unlocked next term option (selectable after Current's Final Exam has ended) */}
            {nextTermState?.unlockedOption && (() => {
              const existing = nextTermState.unlockedOption.existingPeriod;
              const isSelected = Boolean(existing && currentPeriod && currentPeriod.id === existing.id);
              return (
                <button
                  key={`unlocked-${nextTermState.unlockedOption.spec.label}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={openingNext}
                  onClick={handleSelectUnlockedNext}
                  title={nextTermState.unlockedOption.tooltip}
                  style={{
                    width: '100%', textAlign: 'left',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                    padding: '8px 10px', borderRadius: 6,
                    background: isSelected ? '#EFF6FF' : 'transparent',
                    border: 'none', cursor: openingNext ? 'wait' : 'pointer', fontSize: 13,
                    color: '#18191A', fontWeight: isSelected ? 600 : 500,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {isSelected ? <Check size={14} aria-hidden="true" /> : <span style={{ width: 14 }} />}
                    {termName(existing || nextTermState.unlockedOption.spec)}
                  </span>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4,
                    fontSize: 11, fontWeight: 600, color: '#1D4ED8', background: '#DBEAFE',
                    borderRadius: 9999, padding: '1px 8px',
                  }}>
                    <Unlock size={10} aria-hidden="true" />
                    {openingNext ? 'Opening…' : 'Unlocked'}
                  </span>
                </button>
              );
            })()}

            {/* 3. Any real early-open next term on pages without enableNextTerm */}
            {otherEarlyPeriods.map((p) => {
              const isSelected = Boolean(currentPeriod && p.id === currentPeriod.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => pick(p.id)}
                  title="Open for early setup — OVPAA dates not set yet"
                  style={{
                    width: '100%', textAlign: 'left',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                    padding: '8px 10px', borderRadius: 6,
                    background: isSelected ? '#EFF6FF' : 'transparent',
                    border: 'none', cursor: 'pointer', fontSize: 13,
                    color: '#18191A', fontWeight: isSelected ? 600 : 500,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {isSelected ? <Check size={14} aria-hidden="true" /> : <span style={{ width: 14 }} />}
                    {termName(p)}
                  </span>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4,
                    fontSize: 11, fontWeight: 600, color: '#1D4ED8', background: '#DBEAFE',
                    borderRadius: 9999, padding: '1px 8px',
                  }}>
                    <Unlock size={10} aria-hidden="true" />
                    Open early
                  </span>
                </button>
              );
            })}

            {/* 4. Current active term (with green "Current" badge) */}
            {activeTerm && (() => {
              const isSelected = Boolean(currentPeriod && activeTerm.id === currentPeriod.id);
              return (
                <button
                  key={activeTerm.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => pick(activeTerm.id)}
                  title="Current term"
                  style={{
                    width: '100%', textAlign: 'left',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                    padding: '8px 10px', borderRadius: 6,
                    background: isSelected ? '#F3F4F6' : 'transparent',
                    border: 'none', cursor: 'pointer', fontSize: 13,
                    color: '#18191A', fontWeight: isSelected ? 600 : 500,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {isSelected ? <Check size={14} aria-hidden="true" /> : <span style={{ width: 14 }} />}
                    {termName(activeTerm)}
                  </span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: '#166534', background: '#DCFCE7', borderRadius: 9999, padding: '1px 8px' }}>
                    Current{termDatesPending(activeTerm) ? ' · dates not set' : ''}
                  </span>
                </button>
              );
            })()}

            {/* 5. Past terms (newest → oldest, read-only) */}
            {pastPeriods.map((p) => {
              const isSelected = Boolean(currentPeriod && p.id === currentPeriod.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => pick(p.id)}
                  title="Past term — view only"
                  style={{
                    width: '100%', textAlign: 'left',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                    padding: '8px 10px', borderRadius: 6,
                    background: isSelected ? '#F3F4F6' : 'transparent',
                    border: 'none', cursor: 'pointer', fontSize: 13,
                    color: '#4B5563', fontWeight: isSelected ? 600 : 500,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {isSelected ? <Check size={14} aria-hidden="true" /> : <span style={{ width: 14 }} />}
                    {termName(p)}
                  </span>
                  <Lock size={13} color="#9CA3AF" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {chips}
    </div>
  );
};

export default PeriodSelector;
