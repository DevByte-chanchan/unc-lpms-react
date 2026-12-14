import React, { useEffect, useState } from 'react';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

/**
 * Mobile/Tablet reconciliation sheet shown after a bulk upload when DB rows exist
 * that were absent from the uploaded spreadsheet. Mirrors ReconciliationModal verbatim.
 */
export function MobileReconciliationSheet({
  open,
  missing = [],
  onConfirm,
  onKeepAll,
  onClose,
  title = 'Reconcile Departments',
  noun = 'departments',
  archiveLabel = 'Unlisted',
  keepLabel = 'Active',
  renderMeta = (r) => `Code: ${r.code} · Currently: ${r.status || 'Active'}`,
}) {
  const [picks, setPicks] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const init = {};
    (missing || []).forEach((r) => {
      init[r.id] = false;
    });
    setPicks(init);
    setSaving(false);
    setError('');
  }, [open, missing]);

  const toggle = (id) => setPicks((prev) => ({ ...prev, [id]: !prev[id] }));

  const selectedCount = Object.values(picks).filter(Boolean).length;

  const handleConfirm = async () => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const ids = Object.entries(picks)
        .filter(([, v]) => v)
        .map(([k]) => Number(k));
      await onConfirm(ids);
    } catch (err) {
      setError(err?.message || 'Could not update selection.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title={title}
      subtitle={`Absent from uploaded file (${(missing || []).length})`}
      preventDismiss={saving}
      footer={
        <div className={styles.sheetFooterRow}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
            disabled={saving}
            onClick={onKeepAll}
          >
            Keep Everything
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
            disabled={saving}
            onClick={handleConfirm}
          >
            {saving ? (
              <>
                <MShimmerBar inline width={28} label="Saving selection…" />
                <span>Saving…</span>
              </>
            ) : (
              `Confirm${selectedCount > 0 ? ` (${selectedCount})` : ''}`
            )}
          </button>
        </div>
      }
    >
      <div className={styles.pageStack}>
        <MobileAlert tone="info">
          These {noun} exist in the current term but weren&apos;t in the file you uploaded. Switch ON to
          mark as <strong>{archiveLabel}</strong>; leave OFF to keep <strong>{keepLabel}</strong>.
        </MobileAlert>

        {error && <MobileAlert tone="error">{error}</MobileAlert>}

        {missing && missing.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {missing.map((r) => {
              const checked = Boolean(picks[r.id]);
              return (
                <div key={r.id} className={styles.reconcileRow}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15.5, fontWeight: 600, color: '#111827', overflowWrap: 'anywhere' }}>
                      {r.name}
                    </div>
                    <div style={{ fontSize: 13, color: '#6B7280', marginTop: 2 }}>
                      {renderMeta(r)}
                    </div>
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        marginTop: 4,
                        color: checked ? '#B91C1C' : '#047857',
                      }}
                    >
                      Will stay: {checked ? archiveLabel : keepLabel}
                    </div>
                  </div>
                  <label className={styles.toggleLabel} title={`Mark ${r.name} as ${archiveLabel}`}>
                    <input
                      type="checkbox"
                      className={styles.toggleInput}
                      checked={checked}
                      disabled={saving}
                      aria-label={`Mark ${r.name} as ${archiveLabel}`}
                      onChange={() => toggle(r.id)}
                    />
                    <span className={styles.toggleTrack}>
                      <span className={styles.toggleThumb} />
                    </span>
                  </label>
                </div>
              );
            })}
          </div>
        ) : (
          <div className={styles.stateCard}>
            <p className={styles.stateText}>No missing rows — nothing to reconcile.</p>
          </div>
        )}
      </div>
    </FullScreenSheet>
  );
}

export default MobileReconciliationSheet;
