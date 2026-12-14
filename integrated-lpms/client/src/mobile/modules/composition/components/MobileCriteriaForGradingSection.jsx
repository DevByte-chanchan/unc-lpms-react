import React, { useEffect, useState } from 'react';
import { Edit3, Inbox, Save, X } from 'lucide-react';
import { fetchJson as defaultFetchJson } from '../../../../modules/composition/utils/api.js';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/CompositionMobile.module.css';

const GRADING_PERIODS = [
  { key: 'prelim', label: 'Prelim' },
  { key: 'midterm', label: 'Midterm' },
  { key: 'semi', label: 'Semi-Final' },
  { key: 'final', label: 'Final' },
];

const parseWeightValue = (raw) => {
  const cleaned = String(raw ?? '').trim().replace(/%$/, '').trim();
  if (!cleaned || !/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0 || num > 100) return null;
  return num;
};

const formatTotalPercent = (value) => {
  const rounded = Math.round((Number(value) || 0) * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
};

export function MobileCriteriaForGradingSection({
  offeringID,
  revisionNum,
  fetchJson = defaultFetchJson,
  isReadOnly = false,
}) {
  const [criteriaData, setCriteriaData] = useState({ gradingSystem: [] });
  const [loading, setLoading] = useState(Boolean(offeringID && revisionNum));
  const [error, setError] = useState(null);

  const [isEditing, setIsEditing] = useState(false);
  const [editData, setEditData] = useState([]);
  const [showConfirm, setShowConfirm] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!offeringID || !revisionNum) return undefined;
    let mounted = true;
    setLoading(true);
    setError(null);
    fetchJson(`/api/course-criteria/${offeringID}/${revisionNum}`)
      .then((data) => {
        if (!mounted) return;
        setCriteriaData({
          gradingSystem: Array.isArray(data?.gradingSystem) ? data.gradingSystem : [],
        });
      })
      .catch((err) => {
        if (mounted) {
          setError(err?.message || 'Failed to load grading criteria.');
          setCriteriaData({ gradingSystem: [] });
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [offeringID, revisionNum, fetchJson]);

  if (loading) return <MCardSkeleton count={3} />;
  if (error) return <MobileAlert tone="error">{error}</MobileAlert>;

  const normalize = (list) =>
    (Array.isArray(list) ? list : []).map((group) => ({
      ...group,
      ilos: (Array.isArray(group.ilos) ? group.ilos : []).map((ilo) => ({
        ...ilo,
        assessments: Array.isArray(ilo.assessments)
          ? ilo.assessments.join(', ')
          : String(ilo.assessments ?? ''),
        weight: ilo.weight
          ? Object.fromEntries(Object.entries(ilo.weight).map(([k, v]) => [k, String(v ?? '')]))
          : {},
      })),
    }));

  const isWeightCellEditable = (coIndex, iloIndex, periodKey) => {
    const orig = criteriaData.gradingSystem[coIndex]?.ilos?.[iloIndex];
    const origVal = orig?.weight ? orig.weight[periodKey] : '';
    return origVal !== null && origVal !== undefined && String(origVal).trim() !== '';
  };

  const validation = (() => {
    if (!isEditing) return { isValid: true, issues: [], periodStatus: {} };
    const issues = [];
    const periodStatus = {};

    GRADING_PERIODS.forEach(({ key, label }) => {
      let hasEditableCell = false;
      let hasInvalidCell = false;
      let total = 0;

      editData.forEach((group, coIndex) => {
        (group.ilos || []).forEach((ilo, iloIndex) => {
          if (!isWeightCellEditable(coIndex, iloIndex, key)) return;
          hasEditableCell = true;
          const parsed = parseWeightValue(ilo.weight?.[key]);
          if (parsed === null) hasInvalidCell = true;
          else total += parsed;
        });
      });

      const roundedTotal = Math.round(total * 100) / 100;
      const totalOk = !hasEditableCell || (!hasInvalidCell && Math.abs(roundedTotal - 100) < 0.05);
      periodStatus[key] = { hasEditableCell, hasInvalidCell, total: roundedTotal, isValid: totalOk };

      if (hasEditableCell) {
        if (hasInvalidCell) {
          issues.push(`${label} has an empty or invalid weight (enter numbers 0–100 totaling 100%).`);
        } else if (Math.abs(roundedTotal - 100) >= 0.05) {
          issues.push(`${label} total must equal 100% (currently ${formatTotalPercent(roundedTotal)}%).`);
        }
      }
    });

    let emptyMinPassing = 0;
    editData.forEach((group) => {
      (group.ilos || []).forEach((ilo) => {
        if (String(ilo.minPassing ?? '').trim() === '') emptyMinPassing += 1;
      });
    });
    if (emptyMinPassing > 0) {
      issues.push(
        `Minimum Passing cannot be empty (${emptyMinPassing} ${
          emptyMinPassing === 1 ? 'row' : 'rows'
        } missing).`
      );
    }

    return { isValid: issues.length === 0, issues, periodStatus };
  })();

  const hasChanges =
    JSON.stringify(normalize(editData)) !== JSON.stringify(normalize(criteriaData.gradingSystem));
  const canSave = hasChanges && validation.isValid;
  const currentSystem = isEditing ? editData : criteriaData.gradingSystem;

  const calcTotal = (periodKey) => {
    let total = 0;
    currentSystem.forEach((group) => {
      (group.ilos || []).forEach((ilo) => {
        const parsed = parseWeightValue(ilo.weight ? ilo.weight[periodKey] : '');
        if (parsed !== null) total += parsed;
      });
    });
    return Math.round(total * 100) / 100;
  };

  const handleFieldChange = (coIdx, iloIdx, field, val, isWeight = false) => {
    setEditData((prev) =>
      prev.map((group, cIdx) => {
        if (cIdx !== coIdx) return group;
        return {
          ...group,
          ilos: (group.ilos || []).map((ilo, iIdx) => {
            if (iIdx !== iloIdx) return ilo;
            if (isWeight) return { ...ilo, weight: { ...(ilo.weight || {}), [field]: val } };
            return { ...ilo, [field]: val };
          }),
        };
      })
    );
  };

  const handleSaveConfirm = async () => {
    setSaving(true);
    try {
      await fetchJson(`/api/course-criteria/${offeringID}/${revisionNum}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gradingSystem: editData }),
      });
      setCriteriaData({ gradingSystem: editData });
      setIsEditing(false);
      setShowConfirm(false);
      mobileToast('Grading criteria saved.', 'success');
    } catch (err) {
      mobileToast(err?.message || 'Failed to save grading criteria.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.pageStack}>
      {/* Period Totals & Actions Card */}
      <section className={`${styles.card} ${styles.cardCompact}`}>
        <div className={styles.panelHeader}>
          <h2 className={styles.panelTitle}>Period Weight Totals</h2>
          {!isReadOnly && !isEditing && currentSystem.length > 0 && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={() => {
                setEditData(JSON.parse(JSON.stringify(criteriaData.gradingSystem)));
                setIsEditing(true);
              }}
            >
              <Edit3 size={15} aria-hidden="true" />
              <span>Edit Criteria</span>
            </button>
          )}
        </div>

        {currentSystem.length > 0 && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 8,
            }}
          >
            {GRADING_PERIODS.map((p) => {
              const total = calcTotal(p.key);
              const pState = validation.periodStatus[p.key];
              const toneClass =
                isEditing && pState?.hasEditableCell
                  ? pState.isValid
                    ? styles.pillApproved
                    : styles.pillOverdue
                  : styles.pillDue;
              return (
                <div
                  key={p.key}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: '#F8FAFC',
                    border: '1px solid #E5E7EB',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 600, color: '#475569' }}>{p.label}</span>
                  <span className={`${styles.pill} ${toneClass}`}>
                    {formatTotalPercent(total)}%
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {isEditing && (
          <div className={styles.sheetFooterRow}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
              onClick={() => {
                setIsEditing(false);
                setShowConfirm(false);
              }}
            >
              <X size={15} aria-hidden="true" />
              <span>Cancel</span>
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
              disabled={!canSave}
              onClick={() => setShowConfirm(true)}
            >
              <Save size={15} aria-hidden="true" />
              <span>Save Criteria</span>
            </button>
          </div>
        )}
      </section>

      {isEditing && !validation.isValid && (
        <MobileAlert tone="error" title="Please fix before saving">
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
            {validation.issues.map((issue, i) => (
              <li key={i} style={{ marginBottom: 4 }}>
                {issue}
              </li>
            ))}
          </ul>
        </MobileAlert>
      )}

      {currentSystem.length === 0 ? (
        <div className={styles.stateCard}>
          <div className={styles.stateIcon}>
            <Inbox size={24} aria-hidden="true" />
          </div>
          <h2 className={styles.stateTitle}>No grading criteria configured</h2>
          <p className={styles.stateText}>
            No grading weights or assessment strategies were found for this course.
          </p>
        </div>
      ) : (
        <div className={styles.pageStack}>
          {currentSystem.map((group, coIdx) => (
            <section key={group.co || coIdx} className={styles.card}>
              <span className={styles.codeBadge} style={{ alignSelf: 'flex-start' }}>
                {group.co}
              </span>

              <div className={styles.pageStack}>
                {(group.ilos || []).map((ilo, iloIdx) => {
                  const displayAssessments = Array.isArray(ilo.assessments)
                    ? ilo.assessments.join(', ')
                    : String(ilo.assessments ?? '');
                  const minPass = String(ilo.minPassing ?? '');
                  const minPassInvalid = isEditing && minPass.trim() === '';

                  return (
                    <div
                      key={`${group.co}-${ilo.id || iloIdx}`}
                      style={{
                        padding: 12,
                        borderRadius: 12,
                        background: '#F8FAFC',
                        border: '1px solid #E5E7EB',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      <div className={styles.panelHeader}>
                        <strong style={{ fontSize: 14.5, color: '#0F172A' }}>
                          ILO {iloIdx + 1}
                        </strong>
                        {!isEditing && (
                          <span className={`${styles.pill} ${styles.pillDue}`}>
                            Min Passing: {minPass || '—'}
                          </span>
                        )}
                      </div>

                      {/* Assessment Strategy */}
                      <div className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Assessment Strategy</span>
                        {isEditing ? (
                          <input
                            type="text"
                            className={styles.input}
                            value={displayAssessments}
                            onChange={(e) =>
                              handleFieldChange(coIdx, iloIdx, 'assessments', e.target.value, false)
                            }
                            placeholder="Assessment strategy…"
                          />
                        ) : (
                          <div style={{ fontSize: 14.5, color: '#1E293B', lineHeight: 1.45 }}>
                            {displayAssessments || '—'}
                          </div>
                        )}
                      </div>

                      {/* Term Weights Grid */}
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                          gap: 8,
                        }}
                      >
                        {GRADING_PERIODS.map((p) => {
                          const raw = ilo.weight ? ilo.weight[p.key] ?? '' : '';
                          const editable = isEditing && isWeightCellEditable(coIdx, iloIdx, p.key);
                          const cellInvalid = editable && parseWeightValue(raw) === null;
                          return (
                            <div key={p.key} className={styles.fieldGroup}>
                              <span style={{ fontSize: 12.5, fontWeight: 600, color: '#64748B' }}>
                                {p.label}
                              </span>
                              {editable ? (
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  className={`${styles.input} ${
                                    cellInvalid ? styles.inputInvalid : ''
                                  }`}
                                  style={{ textAlign: 'center', fontWeight: 600 }}
                                  value={String(raw)}
                                  onChange={(e) =>
                                    handleFieldChange(coIdx, iloIdx, p.key, e.target.value, true)
                                  }
                                />
                              ) : (
                                <div
                                  style={{
                                    padding: '8px 10px',
                                    borderRadius: 8,
                                    background: '#FFFFFF',
                                    border: '1px solid #E5E7EB',
                                    textAlign: 'center',
                                    fontSize: 14.5,
                                    fontWeight: 600,
                                    color: raw ? '#0F172A' : '#94A3B8',
                                  }}
                                >
                                  {raw || '—'}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {isEditing && (
                        <div className={styles.fieldGroup}>
                          <span className={styles.fieldLabel}>Minimum Passing</span>
                          <input
                            type="text"
                            className={`${styles.input} ${
                              minPassInvalid ? styles.inputInvalid : ''
                            }`}
                            value={minPass}
                            onChange={(e) =>
                              handleFieldChange(coIdx, iloIdx, 'minPassing', e.target.value, false)
                            }
                            placeholder="e.g. 75%"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <MobileConfirmSheet
        open={showConfirm}
        title="Confirm Criteria Changes"
        tone="warning"
        confirmLabel="Yes, Modify Criteria"
        busyLabel="Saving…"
        busy={saving}
        onConfirm={handleSaveConfirm}
        onCancel={() => !saving && setShowConfirm(false)}
      >
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
          <strong>Caution:</strong> Criteria for Grading originates from the baseline TLA
          Assessment mappings. Continuing will update these metrics in the syllabus grading
          configuration.
        </p>
      </MobileConfirmSheet>
    </div>
  );
}

export default MobileCriteriaForGradingSection;
