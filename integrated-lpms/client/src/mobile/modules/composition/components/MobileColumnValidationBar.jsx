import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCheck,
  CheckCircle2,
  Clock,
  Crosshair,
  SpellCheck2,
} from 'lucide-react';
import { addWordsToWhitelist } from '../../../../modules/composition/utils/spellChecker.js';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import styles from '../styles/CompositionMobile.module.css';

const formatHoursCompact = (minutes) => {
  const num = Number(minutes) || 0;
  const hrs = num / 60;
  if (Number.isInteger(hrs)) return String(hrs);
  return Number(hrs.toFixed(2)).toString();
};

/**
 * Touch-friendly validation status bar for weekly planner columns (Topics, TLAs, References).
 * Every status pill is tappable to inspect requirements or jump to & fix spelling issues.
 */
export function MobileColumnValidationBar({
  columnName = 'Column',
  contentIssues = [],
  validItemCount = 0,
  validSummaryText = '',
  timeInfo = null,
  assessmentInfo = null,
  spellItems = null,
  onFixSpellField,
}) {
  const [infoSheet, setInfoSheet] = useState(null); // { title, lines }
  const [spellSheetOpen, setSpellSheetOpen] = useState(false);

  const hasTime = timeInfo !== null && timeInfo !== undefined;
  const hasAssessment = assessmentInfo !== null && assessmentInfo !== undefined;
  const hasSpell = Array.isArray(spellItems);

  const contentValid = contentIssues.length === 0;
  const timeValid = !hasTime || Boolean(timeInfo.isValid);
  const assessmentValid = !hasAssessment || Boolean(assessmentInfo.isValid);

  const allFlaggedWords = useMemo(() => {
    if (!hasSpell) return [];
    const seen = new Set();
    const list = [];
    spellItems.forEach((item) => {
      (item.words || []).forEach((w) => {
        const lower = String(w).toLowerCase();
        if (!seen.has(lower)) {
          seen.add(lower);
          list.push(w);
        }
      });
    });
    return list;
  }, [hasSpell, spellItems]);

  const spellCount = useMemo(() => {
    if (!hasSpell) return 0;
    return spellItems.reduce((acc, item) => acc + (item.words?.length || 0), 0);
  }, [hasSpell, spellItems]);

  const spellValid = !hasSpell || spellCount === 0;

  return (
    <>
      <div className={styles.chipRow} aria-label={`${columnName} validation status`}>
        {/* 1. Content status pill */}
        <button
          type="button"
          className={`${styles.pill} ${contentValid ? styles.pillApproved : styles.pillOverdue}`}
          style={{ minHeight: 38, cursor: 'pointer', fontFamily: 'inherit' }}
          onClick={() =>
            setInfoSheet({
              title: `${columnName} Validation`,
              lines: contentValid
                ? [validSummaryText || 'All required fields are valid.']
                : contentIssues,
            })
          }
        >
          {contentValid ? (
            <CheckCircle2 size={14} aria-hidden="true" />
          ) : (
            <AlertCircle size={14} aria-hidden="true" />
          )}
          <span>
            {validItemCount} {contentValid ? 'valid' : `· ${contentIssues.length} issue${contentIssues.length === 1 ? '' : 's'}`}
          </span>
        </button>

        {/* 2A. Weekly Time Budget pill (Topics) */}
        {hasTime && (
          <button
            type="button"
            className={`${styles.pill} ${timeValid ? styles.pillApproved : styles.pillOverdue}`}
            style={{ minHeight: 38, cursor: 'pointer', fontFamily: 'inherit' }}
            onClick={() =>
              setInfoSheet({
                title: 'Weekly Time Budget',
                lines: [
                  timeInfo.tooltip ||
                    `${formatHoursCompact(timeInfo.usedMinutes)} / ${formatHoursCompact(
                      timeInfo.budgetMinutes
                    )} hrs`,
                ],
              })
            }
          >
            <Clock size={14} aria-hidden="true" />
            <span>
              {formatHoursCompact(timeInfo.usedMinutes)} /{' '}
              {formatHoursCompact(timeInfo.budgetMinutes)} hrs
            </span>
          </button>
        )}

        {/* 2B. Assessment pill (TLAs) */}
        {hasAssessment && (
          <button
            type="button"
            className={`${styles.pill} ${
              assessmentValid ? styles.pillApproved : styles.pillOverdue
            }`}
            style={{ minHeight: 38, cursor: 'pointer', fontFamily: 'inherit' }}
            onClick={() =>
              setInfoSheet({
                title: 'Assessment Validation',
                lines: [
                  assessmentInfo.tooltip ||
                    (assessmentValid
                      ? `${assessmentInfo.count} assessment(s) assigned.`
                      : 'Assign at least 1 assessment across your TLAs.'),
                ],
              })
            }
          >
            <Award size={14} aria-hidden="true" />
            <span>
              {assessmentInfo.count ?? 0}{' '}
              {(assessmentInfo.count ?? 0) === 1 ? 'assessment' : 'assessments'}
            </span>
          </button>
        )}

        {/* 3. Spelling pill (Topics & TLAs) */}
        {hasSpell && (
          <button
            type="button"
            className={`${styles.pill} ${spellValid ? styles.pillDue : styles.pillReturned}`}
            style={{ minHeight: 38, cursor: 'pointer', fontFamily: 'inherit' }}
            onClick={() => {
              if (spellCount === 0) {
                setInfoSheet({
                  title: 'Spell Check',
                  lines: ['No misspelled words detected in this tab.'],
                });
              } else {
                setSpellSheetOpen(true);
              }
            }}
          >
            <SpellCheck2 size={14} aria-hidden="true" />
            <span>{spellCount === 0 ? '0 typos' : `${spellCount} spelling`}</span>
          </button>
        )}
      </div>

      {/* Validation Detail BottomSheet */}
      <BottomSheet
        open={Boolean(infoSheet)}
        onClose={() => setInfoSheet(null)}
        title={infoSheet?.title || 'Validation Status'}
        zIndex={3500}
        footer={
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
            onClick={() => setInfoSheet(null)}
          >
            Got it
          </button>
        }
      >
        {infoSheet && (
          <ul
            style={{
              margin: 0,
              paddingLeft: infoSheet.lines.length > 1 ? 18 : 0,
              listStyle: infoSheet.lines.length > 1 ? 'disc' : 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              fontSize: 14.5,
              lineHeight: 1.5,
              color: '#1E293B',
            }}
          >
            {infoSheet.lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        )}
      </BottomSheet>

      {/* Column Spelling Review BottomSheet */}
      <BottomSheet
        open={spellSheetOpen && spellCount > 0}
        onClose={() => setSpellSheetOpen(false)}
        title={`${columnName} Spelling (${spellCount})`}
        subtitle="Jump to any field to fix, or accept valid terms into your dictionary"
        zIndex={3500}
        footer={
          <div className={styles.sheetFooterRow}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
              onClick={() => setSpellSheetOpen(false)}
            >
              Close
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
              onClick={() => {
                if (allFlaggedWords.length > 0) addWordsToWhitelist(allFlaggedWords);
                setSpellSheetOpen(false);
              }}
            >
              <CheckCheck size={15} aria-hidden="true" />
              <span>Accept All</span>
            </button>
          </div>
        }
      >
        <div className={styles.pageStack}>
          {(spellItems || []).map((item) => (
            <div
              key={item.fieldId}
              style={{
                padding: 12,
                borderRadius: 12,
                background: '#F8FAFC',
                border: '1px solid #E5E7EB',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div className={styles.panelHeader}>
                <strong style={{ fontSize: 13.5, color: '#0F172A' }}>{item.label}</strong>
                {onFixSpellField && (
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSecondary}`}
                    style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                    onClick={() => {
                      setSpellSheetOpen(false);
                      onFixSpellField(item.fieldId);
                    }}
                  >
                    <Crosshair size={13} aria-hidden="true" />
                    <span>Fix</span>
                  </button>
                )}
              </div>
              <div className={styles.chipRow}>
                {(item.words || []).map((word, wIdx) => (
                  <span key={`${word}-${wIdx}`} className={`${styles.pill} ${styles.pillReturned}`}>
                    {word}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </BottomSheet>
    </>
  );
}

export default MobileColumnValidationBar;
