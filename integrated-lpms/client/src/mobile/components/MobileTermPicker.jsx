import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, Calendar, Check, ChevronDown, Lock, Unlock } from 'lucide-react';
import {
  isEarlyNextPeriod,
  isFinalExamEnded,
  nextTermSpec,
  rankPeriod,
  sameTermIdentity,
  termName,
  usePeriod,
} from '../../shared/period.jsx';
import { useAuth } from '../../shared/AuthContext.jsx';
import { termDatesPending } from '../../modules/course-assignment/services/periodLabel.js';
import { manilaToday } from '../../modules/course-assignment/services/termCalendar.js';
import { BottomSheet } from './BottomSheet.jsx';
import { MobileAlert } from './MobileAlert.jsx';
import { MBone, MShimmerBar } from './MobileSkeleton.jsx';
import { mobileToast } from './MobileToast.jsx';
import styles from './MobileTermPicker.module.css';

const TERMS_PAGE = '/vpaa/academic-terms';
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function fmtReadableDate(d) {
  if (!d) return '';
  const s = String(d).slice(0, 10);
  const [y, m, day] = s.split('-').map(Number);
  if (!y || !m || !day || m < 1 || m > 12) return String(d);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
}

/**
 * Shared Mobile & Tablet Academic Term selector backed by PeriodContext.
 * Replicates PeriodSelector's exact option ordering, read-only past-term chips,
 * and Program Head early-open next-term progression inside a touch BottomSheet.
 */
export function MobileTermPicker({ enableNextTerm = false, fullWidth = false, hidePlanned = false }) {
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
  const { activeRole } = useAuth() || {};
  const navigate = useNavigate();
  const location = useLocation();

  const [open, setOpen] = useState(false);
  const [openingNext, setOpeningNext] = useState(false);
  const [openError, setOpenError] = useState('');
  const [today, setToday] = useState(() => manilaToday());

  const isVpaa = activeRole === 'VPAA';
  const onTermsPage = location.pathname === TERMS_PAGE;

  useEffect(() => {
    setToday(manilaToday());
    const timer = setInterval(() => setToday(manilaToday()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (open) {
      setToday(manilaToday());
      setOpenError('');
    }
  }, [open]);

  const filteredPeriods = useMemo(() => {
    const list = Array.isArray(periods) ? periods : [];
    return hidePlanned ? list.filter((p) => p.status !== 'Planned') : list;
  }, [periods, hidePlanned]);

  const empty = filteredPeriods.length === 0;

  const { earlyPeriods, pastPeriods } = useMemo(() => {
    const early = [];
    const past = [];
    for (const p of filteredPeriods) {
      if (activeTerm && p.id === activeTerm.id) continue;
      if (isEarlyNextPeriod(p, activeTerm)) early.push(p);
      else past.push(p);
    }
    early.sort((a, b) => rankPeriod(b) - rankPeriod(a));
    past.sort((a, b) => rankPeriod(b) - rankPeriod(a));
    return { earlyPeriods: early, pastPeriods: past };
  }, [filteredPeriods, activeTerm]);

  const nextTermState = useMemo(() => {
    if (!enableNextTerm || !activeTerm) return null;
    const nextSpec = nextTermSpec(activeTerm);
    if (!nextSpec) return null;
    const existingNext = earlyPeriods.find((p) => sameTermIdentity(p, nextSpec)) || null;
    const unlocked = Boolean(existingNext || isFinalExamEnded(activeTerm, today));

    if (!unlocked) {
      return {
        lockedOption: {
          spec: nextSpec,
          hint: activeTerm.final_exam
            ? `Unlocks after Final Exam (${fmtReadableDate(activeTerm.final_exam)})`
            : "Unlocks after the current term's Final Exam",
        },
        unlockedOption: null,
      };
    }

    const baseForNextLock = existingNext || nextSpec;
    const afterNextSpec = nextTermSpec(baseForNextLock);
    return {
      lockedOption: afterNextSpec
        ? {
            spec: afterNextSpec,
            hint: `Unlocks after ${termName(baseForNextLock)} Final Exam`,
          }
        : null,
      unlockedOption: {
        spec: nextSpec,
        existingPeriod: existingNext,
        hint: existingNext
          ? existingNext.status === 'Planned'
            ? "Open for early setup — OVPAA hasn't set dates yet"
            : 'Upcoming term opened by the OVPAA'
          : activeTerm.final_exam
            ? `Unlocked after Final Exam (${fmtReadableDate(activeTerm.final_exam)})`
            : 'Tap to open next term for early setup',
      },
    };
  }, [enableNextTerm, activeTerm, earlyPeriods, today]);

  const otherEarlyPeriods = useMemo(() => {
    if (!nextTermState?.unlockedOption?.existingPeriod) return earlyPeriods;
    const skipId = nextTermState.unlockedOption.existingPeriod.id;
    return earlyPeriods.filter((p) => p.id !== skipId);
  }, [earlyPeriods, nextTermState]);

  const handlePick = (id) => {
    setCurrentPeriodId(id);
    setOpen(false);
  };

  const handleSelectUnlockedNext = async () => {
    if (!nextTermState?.unlockedOption || openingNext) return;
    if (nextTermState.unlockedOption.existingPeriod) {
      handlePick(nextTermState.unlockedOption.existingPeriod.id);
      return;
    }
    setOpeningNext(true);
    setOpenError('');
    try {
      const opened = await openNextTerm();
      if (opened) {
        mobileToast('Next academic term opened for early preparation.', 'success');
        setOpen(false);
      }
    } catch (err) {
      setOpenError(err?.message || 'Could not open the next academic term.');
    } finally {
      setOpeningNext(false);
    }
  };

  if (empty && !periodsLoaded) {
    return (
      <div className={styles.wrap} role="status" aria-live="polite">
        <MBone w={fullWidth ? '100%' : 220} h={44} radius={12} />
      </div>
    );
  }

  const label = empty
    ? isVpaa
      ? 'No terms yet'
      : "No terms yet — OVPAA hasn't added one"
    : currentPeriod
      ? termName(currentPeriod)
      : 'Select term';

  return (
    <div className={styles.wrap}>
      <button
        type="button"
        className={`${styles.trigger} ${fullWidth ? styles.triggerFull : ''}`}
        disabled={empty}
        onClick={() => !empty && setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Academic term: ${label}`}
      >
        <span className={styles.triggerLeft}>
          <Calendar size={17} color="#4B5563" style={{ flexShrink: 0 }} aria-hidden="true" />
          <span className={styles.triggerLabel}>{label}</span>
        </span>
        <ChevronDown size={17} color="#6B7280" style={{ flexShrink: 0 }} aria-hidden="true" />
      </button>

      {isEarlyNextTerm && (
        <span role="status" className={`${styles.statusChip} ${styles.chipEarly}`}>
          <Unlock size={13} aria-hidden="true" />
          {currentPeriod?.status === 'Planned'
            ? 'Upcoming · not yet set by OVPAA'
            : 'Next term · open early'}
        </span>
      )}

      {!isEarlyNextTerm && currentPeriod && !isCurrentTermActive && (
        <span role="status" className={`${styles.statusChip} ${styles.chipPast}`}>
          <Lock size={13} aria-hidden="true" />
          Past term · view only
        </span>
      )}

      {empty && isVpaa && !onTermsPage && (
        <button type="button" className={styles.createTermBtn} onClick={() => navigate(TERMS_PAGE)}>
          Create a term
        </button>
      )}

      {empty && !isVpaa && (
        <span role="status" className={`${styles.statusChip} ${styles.chipPast}`}>
          <AlertTriangle size={13} aria-hidden="true" />
          Setup needed
        </span>
      )}

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Select Academic Term"
        subtitle="Applies across all UNC-LPMS screens"
        preventDismiss={openingNext}
      >
        <div className={styles.optionList} role="listbox" aria-label="Academic terms">
          {openError && <MobileAlert tone="error">{openError}</MobileAlert>}

          {nextTermState?.lockedOption && (
            <button
              type="button"
              role="option"
              aria-selected={false}
              disabled
              className={`${styles.optionRow} ${styles.optionRowDisabled}`}
            >
              <div className={styles.optionMain}>
                <span className={styles.optionTitle}>
                  {termName(nextTermState.lockedOption.spec)}
                </span>
                <span className={styles.optionSub}>{nextTermState.lockedOption.hint}</span>
              </div>
              <span className={`${styles.badge} ${styles.badgeLocked}`}>
                <Lock size={12} aria-hidden="true" />
                Locked
              </span>
            </button>
          )}

          {nextTermState?.unlockedOption && (() => {
            const existing = nextTermState.unlockedOption.existingPeriod;
            const selected = Boolean(existing && currentPeriod && currentPeriod.id === existing.id);
            return (
              <button
                type="button"
                role="option"
                aria-selected={selected}
                disabled={openingNext}
                className={`${styles.optionRow} ${selected ? styles.optionRowSelected : ''}`}
                onClick={handleSelectUnlockedNext}
              >
                <div className={styles.optionMain}>
                  <div className={styles.optionTitleRow}>
                    {selected && <Check size={16} color="#C81E1E" aria-hidden="true" />}
                    <span className={styles.optionTitle}>
                      {termName(existing || nextTermState.unlockedOption.spec)}
                    </span>
                  </div>
                  <span className={styles.optionSub}>{nextTermState.unlockedOption.hint}</span>
                </div>
                <span className={`${styles.badge} ${styles.badgeEarly}`}>
                  {openingNext ? (
                    <MShimmerBar inline tone="dark" width={26} label="Opening…" />
                  ) : (
                    <>
                      <Unlock size={12} aria-hidden="true" />
                      {existing && existing.status !== 'Planned' ? 'Upcoming' : 'Unlocked'}
                    </>
                  )}
                </span>
              </button>
            );
          })()}

          {otherEarlyPeriods.map((p) => {
            const selected = Boolean(currentPeriod && p.id === currentPeriod.id);
            return (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={selected}
                className={`${styles.optionRow} ${selected ? styles.optionRowSelected : ''}`}
                onClick={() => handlePick(p.id)}
              >
                <div className={styles.optionMain}>
                  <div className={styles.optionTitleRow}>
                    {selected && <Check size={16} color="#C81E1E" aria-hidden="true" />}
                    <span className={styles.optionTitle}>{termName(p)}</span>
                  </div>
                  <span className={styles.optionSub}>
                    {p.status === 'Planned'
                      ? 'Upcoming term — dates not yet set by OVPAA'
                      : 'Upcoming term'}
                  </span>
                </div>
                <span className={`${styles.badge} ${styles.badgeEarly}`}>
                  <Unlock size={12} aria-hidden="true" />
                  Upcoming
                </span>
              </button>
            );
          })}

          {activeTerm && (() => {
            const selected = Boolean(currentPeriod && activeTerm.id === currentPeriod.id);
            return (
              <button
                key={activeTerm.id}
                type="button"
                role="option"
                aria-selected={selected}
                className={`${styles.optionRow} ${selected ? styles.optionRowSelected : ''}`}
                onClick={() => handlePick(activeTerm.id)}
              >
                <div className={styles.optionMain}>
                  <div className={styles.optionTitleRow}>
                    {selected && <Check size={16} color="#C81E1E" aria-hidden="true" />}
                    <span className={styles.optionTitle}>{termName(activeTerm)}</span>
                  </div>
                  {termDatesPending(activeTerm) && (
                    <span className={styles.optionSub}>Calendar dates not set yet</span>
                  )}
                </div>
                <span className={`${styles.badge} ${styles.badgeCurrent}`}>Current</span>
              </button>
            );
          })()}

          {pastPeriods.map((p) => {
            const selected = Boolean(currentPeriod && p.id === currentPeriod.id);
            return (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={selected}
                className={`${styles.optionRow} ${selected ? styles.optionRowSelected : ''}`}
                onClick={() => handlePick(p.id)}
              >
                <div className={styles.optionMain}>
                  <div className={styles.optionTitleRow}>
                    {selected && <Check size={16} color="#C81E1E" aria-hidden="true" />}
                    <span className={styles.optionTitle}>{termName(p)}</span>
                  </div>
                  <span className={styles.optionSub}>Past term — view only</span>
                </div>
                <span className={`${styles.badge} ${styles.badgePast}`}>
                  <Lock size={12} aria-hidden="true" />
                  Past
                </span>
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </div>
  );
}

export default MobileTermPicker;
