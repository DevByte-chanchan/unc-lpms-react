import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Info, Layers } from 'lucide-react';
import { getIloEffectiveMode } from '../../../../modules/tos-composition/utils/bloomUtils.js';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import styles from '../styles/TosMobile.module.css';

const FINALS_FORMATS = [
  { key: 'written', label: 'Written Exam' },
  { key: 'output', label: 'Output / Project' },
  { key: 'mixed', label: 'Mixed' },
];

export default function MobileTosOverviewTab({
  rows = [],
  examType = 'Midterm',
  tosTotalPoints = '',
  tosTotalError = '',
  assessmentName = '',
  assessmentFormat = 'written',
  iloModes = {},
  readOnly = false,
  onTotalPointsChange,
  onAssessmentNameChange,
  onFinalsFormatChange,
  onApplyMixedPreset,
  onToggleIloMode,
}) {
  const [collapsedCos, setCollapsedCos] = useState(() => new Set());
  const isFinals = examType === 'Finals';
  const effectiveFormat = isFinals && ['written', 'output', 'mixed'].includes(assessmentFormat)
    ? assessmentFormat
    : 'written';

  const toggleCo = (coKey) => {
    setCollapsedCos((prev) => {
      const next = new Set(prev);
      if (next.has(coKey)) next.delete(coKey);
      else next.add(coKey);
      return next;
    });
  };

  const totalHours = rows.reduce((s, co) => s + (Number(co.totalHours) || 0), 0);
  const totalDistributed = rows.reduce((s, co) => s + (Number(co.totalPoints) || 0), 0);

  return (
    <section className={styles.sectionBlock} aria-label="Outcome Overview">
      {/* Configuration Card */}
      <div className={styles.card}>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel} htmlFor="m-tos-total-points">
            <span>Total {examType} Points</span>
            <span className={styles.statChip}>{totalHours} hrs total</span>
          </label>
          <input
            id="m-tos-total-points"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            className={`${styles.input} ${tosTotalError ? styles.inputError : ''}`}
            value={tosTotalPoints}
            disabled={readOnly}
            onChange={(e) => onTotalPointsChange?.(e.target.value)}
            placeholder="e.g. 50 or 100"
          />
          {tosTotalError ? (
            <span className={styles.fieldError}>{tosTotalError}</span>
          ) : (
            <span className={styles.fieldHint}>
              Points are automatically split across Course Outcomes by graded hours and across ILOs by hours × OBE %.
            </span>
          )}
        </div>

        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel} htmlFor="m-tos-assessment-name">
            <span>Assessment Title (Optional)</span>
          </label>
          <input
            id="m-tos-assessment-name"
            type="text"
            className={styles.input}
            value={assessmentName}
            disabled={readOnly}
            onChange={(e) => onAssessmentNameChange?.(e.target.value)}
            placeholder={`${examType} Examination`}
          />
        </div>

        {isFinals && (
          <div className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              <span>Finals Assessment Format</span>
              <Layers size={15} />
            </span>
            <div className={`${styles.segmentedBar} ${styles.segmentedBar3}`} role="tablist" aria-label="Finals assessment format">
              {FINALS_FORMATS.map((opt) => {
                const active = effectiveFormat === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    disabled={readOnly}
                    className={`${styles.segBtn} ${active ? styles.segBtnActive : ''}`}
                    onClick={() => onFinalsFormatChange?.(opt.key)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {effectiveFormat === 'mixed' && !readOnly && (
              <div className={styles.badgeRow} style={{ marginTop: 4 }}>
                <button
                  type="button"
                  className={styles.tabChip}
                  onClick={() => onApplyMixedPreset?.('preset1')}
                >
                  Preset: ILO1 Written · ILO2–3 Output
                </button>
                <button
                  type="button"
                  className={styles.tabChip}
                  onClick={() => onApplyMixedPreset?.('preset2')}
                >
                  Preset: ILO1–2 Written · ILO3 Output
                </button>
              </div>
            )}

            {effectiveFormat === 'mixed' && (
              <span className={styles.fieldHint}>
                Tap any ILO badge below to switch it between Written and Output. Mixed format keeps at least 1 Written ILO and 1 Output ILO.
              </span>
            )}
          </div>
        )}
      </div>

      {!tosTotalError && Number(tosTotalPoints) > 0 && (
        <MobileAlert tone="info">
          Distributed <strong>{totalDistributed} pts</strong> across {rows.length} Course {rows.length === 1 ? 'Outcome' : 'Outcomes'}. Proceed to <strong>Assessments</strong> once ready.
        </MobileAlert>
      )}

      {/* CO & ILO Breakdown Cards */}
      {rows.map((co) => {
        const isCollapsed = collapsedCos.has(co.co);
        return (
          <div key={co.co} className={styles.coCard}>
            <button
              type="button"
              className={styles.coCardHeader}
              aria-expanded={!isCollapsed}
              onClick={() => toggleCo(co.co)}
            >
              <div className={styles.coHeaderLeft}>
                <div className={styles.coBadgeLine}>
                  <span className={styles.coTag}>{co.co}</span>
                  <span className={styles.statChip}>{co.totalHours || 0} hrs</span>
                  <span className={styles.statChip}>{co.totalPercentage || 0}%</span>
                  <span className={`${styles.statChip} ${Number(co.totalPoints) > 0 ? styles.statChipGood : styles.statChipWarn}`}>
                    {co.totalPoints || 0} pts
                  </span>
                </div>
                {co.description && <span className={styles.coDesc}>{co.description}</span>}
              </div>
              {isCollapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
            </button>

            {!isCollapsed && (
              <div className={styles.iloList}>
                {(co.ilos || []).map((ilo) => {
                  const iloMode = getIloEffectiveMode(effectiveFormat, iloModes, ilo);
                  return (
                    <div key={ilo.iloDbId || ilo.id} className={styles.iloRow}>
                      <div className={styles.iloTop}>
                        <div className={styles.codeGroup}>
                          <span className={styles.courseCode}>{ilo.id}</span>
                          {ilo.bloomLevel && (
                            <span className={`${styles.pill} ${styles.pillBloom}`}>{ilo.bloomLevel}</span>
                          )}
                        </div>

                        {isFinals && effectiveFormat === 'mixed' ? (
                          <button
                            type="button"
                            disabled={readOnly}
                            className={`${styles.tabChip} ${iloMode === 'output' ? styles.tabChipActive : ''}`}
                            style={{ minHeight: 38, padding: '4px 12px', fontSize: 12.5 }}
                            onClick={() => onToggleIloMode?.(ilo.iloDbId || ilo.id)}
                          >
                            {iloMode === 'output' ? 'Output' : 'Written'}
                          </button>
                        ) : isFinals ? (
                          <span className={styles.pill}>
                            {iloMode === 'output' ? 'Output' : 'Written'}
                          </span>
                        ) : null}
                      </div>

                      {ilo.description && <div className={styles.coDesc}>{ilo.description}</div>}

                      <div className={styles.iloStats}>
                        <span className={styles.statChip}>{ilo.hours || 0} hrs</span>
                        <span className={styles.statChip}>{ilo.percentage || 0}%</span>
                        <span className={`${styles.statChip} ${Number(ilo.items) > 0 ? styles.statChipGood : styles.statChipWarn}`}>
                          Target: {ilo.items || 0} {Number(ilo.items) === 1 ? 'pt' : 'pts'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {rows.length === 0 && (
        <div className={styles.emptyBox}>
          <Info size={24} />
          <h3 className={styles.emptyTitle}>No Course Outcomes loaded</h3>
          <p className={styles.emptyHint}>
            This offering does not have mapped outcomes for {examType} yet.
          </p>
        </div>
      )}
    </section>
  );
}
