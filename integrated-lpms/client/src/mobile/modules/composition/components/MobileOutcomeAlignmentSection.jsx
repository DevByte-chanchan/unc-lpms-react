import React, { useEffect, useState } from 'react';
import { Edit3, Inbox, Save, X } from 'lucide-react';
import { fetchJson as defaultFetchJson } from '../../../../modules/composition/utils/api.js';
import { stripOutcomeBrackets } from '../../../../shared/outcomeText.js';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/CompositionMobile.module.css';

const VALID_LEVELS = new Set(['I', 'E', 'D']);
const LEVEL_STYLES = {
  I: { background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE' },
  E: { background: '#FFFBEB', color: '#B45309', border: '1px solid #FDE68A' },
  D: { background: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0' },
};

export function MobileOutcomeAlignmentSection({
  offeringID,
  revisionNum,
  fetchJson = defaultFetchJson,
  isReadOnly = false,
}) {
  const [cpaData, setCpaData] = useState({
    course: { code: '', title: '' },
    programOutcomes: [],
    courseOutcomes: [],
  });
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
    fetchJson(`/api/course-outcome-alignment/${offeringID}/${revisionNum}`)
      .then((res) => {
        if (!mounted || !res) return;
        setCpaData({
          course: res.course ?? { code: '', title: '' },
          programOutcomes: res.programOutcomes ?? [],
          courseOutcomes: res.courseOutcomes ?? [],
        });
      })
      .catch((err) => {
        if (mounted) setError(err?.message || 'Failed to load outcome alignments.');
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

  const poList =
    cpaData.programOutcomes.length > 0
      ? cpaData.programOutcomes
      : ['PO1', 'PO2', 'PO3', 'PO4', 'PO5', 'PO6', 'PO7', 'PO8', 'PO9'].map((key) => ({ key }));

  const emptyCoNumbers = isEditing
    ? editData
        .map((co, idx) => {
          const mappings = Array.isArray(co.poMappings) ? co.poMappings : [];
          const hasAny = mappings.some((v) => VALID_LEVELS.has(String(v || '').trim().toUpperCase()));
          return hasAny ? null : idx + 1;
        })
        .filter(Boolean)
    : [];

  const totalMapped = isEditing
    ? editData.reduce((sum, co) => {
        const mappings = Array.isArray(co.poMappings) ? co.poMappings : [];
        return (
          sum +
          mappings.filter((v) => VALID_LEVELS.has(String(v || '').trim().toUpperCase())).length
        );
      }, 0)
    : 0;

  const isValid = !isEditing || (editData.length > 0 && totalMapped > 0 && emptyCoNumbers.length === 0);
  const hasChanges = JSON.stringify(editData) !== JSON.stringify(cpaData.courseOutcomes);
  const canSave = hasChanges && isValid;

  const validationMessage = !isEditing || isValid
    ? ''
    : totalMapped === 0
      ? 'CO–PO Alignment matrix cannot be empty. Assign at least one I, E, or D mapping per Course Outcome.'
      : `Every Course Outcome must have at least one Program Outcome mapping (I, E, or D). Missing on: ${emptyCoNumbers
          .map((n) => `CO ${n}`)
          .join(', ')}.`;

  const handleMappingChange = (coIdx, poIdx, val) => {
    setEditData((prev) =>
      prev.map((co, idx) => {
        if (idx !== coIdx) return co;
        const next = Array.isArray(co.poMappings) ? [...co.poMappings] : [];
        next[poIdx] = val;
        return { ...co, poMappings: next };
      })
    );
  };

  const handleSaveConfirm = async () => {
    setSaving(true);
    try {
      await fetchJson(`/api/course-outcome-alignment/${offeringID}/${revisionNum}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseOutcomes: editData,
          programOutcomes: cpaData.programOutcomes,
        }),
      });
      setCpaData((prev) => ({ ...prev, courseOutcomes: editData }));
      setIsEditing(false);
      setShowConfirm(false);
      mobileToast('CO–PO alignments saved.', 'success');
    } catch (err) {
      mobileToast(err?.message || 'Failed to save alignments.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeList = isEditing ? editData : cpaData.courseOutcomes;

  return (
    <div className={styles.pageStack}>
      {/* Legend + Edit Actions Card */}
      <section className={`${styles.card} ${styles.cardCompact}`}>
        <div className={styles.panelHeader}>
          <div className={styles.chipRow}>
            <span className={styles.pill} style={LEVEL_STYLES.I}>
              <strong>I</strong> Introductory
            </span>
            <span className={styles.pill} style={LEVEL_STYLES.E}>
              <strong>E</strong> Enabling
            </span>
            <span className={styles.pill} style={LEVEL_STYLES.D}>
              <strong>D</strong> Demonstrative
            </span>
          </div>

          {!isReadOnly && !isEditing && cpaData.courseOutcomes.length > 0 && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={() => {
                setEditData(JSON.parse(JSON.stringify(cpaData.courseOutcomes)));
                setIsEditing(true);
              }}
            >
              <Edit3 size={15} aria-hidden="true" />
              <span>Edit Alignments</span>
            </button>
          )}
        </div>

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
              <span>Save Alignments</span>
            </button>
          </div>
        )}
      </section>

      {validationMessage && <MobileAlert tone="error">{validationMessage}</MobileAlert>}

      {activeList.length === 0 ? (
        <div className={styles.stateCard}>
          <div className={styles.stateIcon}>
            <Inbox size={24} aria-hidden="true" />
          </div>
          <h2 className={styles.stateTitle}>No alignments found</h2>
          <p className={styles.stateText}>
            No course outcomes or CO–PO alignments are configured for this course yet.
          </p>
        </div>
      ) : (
        <div className={styles.pageStack}>
          {activeList.map((co, coIndex) => {
            const isMissingRow = isEditing && emptyCoNumbers.includes(coIndex + 1);
            return (
              <article
                key={co.id || coIndex}
                className={styles.card}
                style={isMissingRow ? { borderColor: '#DC2626', background: '#FFFDFD' } : undefined}
              >
                <div className={styles.panelHeader}>
                  <span className={styles.codeBadge}>CO {coIndex + 1}</span>
                  {isMissingRow && (
                    <span className={`${styles.pill} ${styles.pillOverdue}`}>
                      Needs at least 1 mapping
                    </span>
                  )}
                </div>

                <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#1E293B' }}>
                  {stripOutcomeBrackets(co.description)}
                </p>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))',
                    gap: 8,
                    paddingTop: 8,
                    borderTop: '1px solid #F1F5F9',
                  }}
                >
                  {poList.map((po, poIndex) => {
                    const val = (co.poMappings && co.poMappings[poIndex]) || '';
                    const upper = String(val).trim().toUpperCase();
                    const tone = LEVEL_STYLES[upper];
                    return (
                      <div
                        key={po.key || poIndex}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 4,
                          padding: 8,
                          borderRadius: 10,
                          background: isEditing ? '#F8FAFC' : tone ? tone.background : '#F8FAFC',
                          border: isEditing
                            ? '1px solid #E2E8F0'
                            : tone
                              ? tone.border
                              : '1px solid #E5E7EB',
                        }}
                      >
                        <span style={{ fontSize: 12.5, fontWeight: 700, color: '#475569' }}>
                          {po.key}
                        </span>
                        {isEditing ? (
                          <select
                            aria-label={`CO ${coIndex + 1} ${po.key}`}
                            value={val}
                            onChange={(e) => handleMappingChange(coIndex, poIndex, e.target.value)}
                            className={styles.select}
                            style={{
                              height: 44,
                              padding: '0 8px',
                              textAlign: 'center',
                              fontWeight: 700,
                            }}
                          >
                            <option value="">—</option>
                            <option value="I">I</option>
                            <option value="E">E</option>
                            <option value="D">D</option>
                          </select>
                        ) : (
                          <span
                            style={{
                              fontSize: 15,
                              fontWeight: 800,
                              color: tone ? tone.color : '#94A3B8',
                            }}
                          >
                            {upper || '—'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <MobileConfirmSheet
        open={showConfirm}
        title="Confirm Alignment Changes"
        tone="warning"
        confirmLabel="Yes, Save Alignment"
        busyLabel="Saving…"
        busy={saving}
        onConfirm={handleSaveConfirm}
        onCancel={() => !saving && setShowConfirm(false)}
      >
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
          <strong>Caution:</strong> Outcome alignments originate from the official curriculum map
          and should generally be maintained securely. Modifying these allocations will update
          outcome chaining for this syllabus.
        </p>
      </MobileConfirmSheet>
    </div>
  );
}

export default MobileOutcomeAlignmentSection;
