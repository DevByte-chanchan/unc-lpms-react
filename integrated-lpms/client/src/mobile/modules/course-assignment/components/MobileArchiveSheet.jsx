import React, { useCallback, useEffect, useState } from 'react';
import { Archive, RotateCcw } from 'lucide-react';
import { ArchiveAPI } from '../../../../modules/course-assignment/services/api.js';
import { statusPillStyle } from '../../../../modules/course-assignment/services/statusPolicy.js';
import { usePeriod } from '../../../../modules/course-assignment/services/period.jsx';
import { prettifyLabel, formatSemester } from '../../../../modules/course-assignment/services/periodLabel.js';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

const MODULES = {
  academic_terms: {
    title: 'Academic Terms',
    entity: 'academicterm',
    primary: 'label',
    secondary: ['school_year', 'semester'],
    hidePeriodNote: true,
    restoreLabel: 'Restore to Active',
    restoreStatus: 'Active',
  },
  departments: {
    title: 'Departments',
    entity: 'department',
    primary: 'name',
    code: 'code',
    meta: [['Dean', 'dean']],
    restoreLabel: 'Restore to Active',
    restoreStatus: 'Active',
  },
  faculty: {
    title: 'Faculty',
    entity: 'faculty',
    primary: 'name',
    meta: [
      ['Role', 'role'],
      ['Department', 'department'],
    ],
    restoreLabel: 'Set Active',
    restoreStatus: 'Active',
  },
  programs: {
    title: 'Programs',
    entity: 'program',
    primary: 'name',
    code: 'code',
    meta: [['Program Head', 'program_head']],
    restoreLabel: 'Restore to Active',
    restoreStatus: 'Active',
  },
  consultants: {
    title: 'Industry Consultants',
    entity: 'consultant',
    primary: 'name',
    meta: [['Assigned Course', 'assigned_course_code']],
    restoreLabel: 'Restore to Active',
    restoreStatus: 'Active',
  },
  course_offering_assignments: {
    title: 'Course Assignments',
    entity: 'courseassign',
    primary: 'course_name',
    code: 'course_code',
    meta: [['Assigned Faculty', 'faculty_name']],
    restoreLabel: 'Restore to Active',
    restoreStatus: 'Active',
  },
};

/**
 * Full-screen mobile/tablet archive viewer & restore sheet.
 * Matches PageArchive's exact ArchiveAPI contract and restore semantics.
 */
export function MobileArchiveSheet({ open, moduleType, onClose, onEditStatus }) {
  const cfg = MODULES[moduleType];
  const { currentPeriod } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;

  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(() => {
    if (!cfg) {
      setError(`Unknown archive module: ${moduleType}`);
      return;
    }
    setRows(null);
    setError('');
    setActionError('');
    ArchiveAPI.list(moduleType, periodId)
      .then((d) => setRows(Array.isArray(d?.rows) ? d.rows : []))
      .catch((e) => setError(e?.message || 'Failed to load archived records.'));
  }, [moduleType, cfg, periodId]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const handleRestore = async (row) => {
    if (!onEditStatus || busyId) return;
    setBusyId(row.id);
    setActionError('');
    try {
      await onEditStatus(row, cfg.restoreStatus || 'Active');
      mobileToast(`${row[cfg.primary] || 'Record'} restored to Active.`, 'success');
      await load();
    } catch (e) {
      setActionError(e?.message || 'Could not update status.');
    } finally {
      setBusyId(null);
    }
  };

  const title = cfg ? `Archived ${cfg.title}` : 'Archive';
  const subtitle = cfg?.hidePeriodNote
    ? 'Closed terms across all academic years'
    : `${currentPeriod ? prettifyLabel(currentPeriod.label) : 'Current period'} · Switch term to view others`;

  return (
    <FullScreenSheet open={open} onClose={onClose} title={title} subtitle={subtitle}>
      <div className={styles.pageStack}>
        {actionError && <MobileAlert tone="error">{actionError}</MobileAlert>}

        {error && (
          <div className={styles.stateCard} role="alert">
            <div className={`${styles.stateIcon} ${styles.stateIconError}`}>
              <Archive size={24} aria-hidden="true" />
            </div>
            <h3 className={styles.stateTitle}>Couldn&apos;t load archive</h3>
            <p className={styles.stateText}>{error}</p>
            <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} onClick={load}>
              Try again
            </button>
          </div>
        )}

        {!error && !rows && <MCardSkeleton count={3} />}

        {!error && rows && rows.length === 0 && (
          <div className={styles.stateCard} role="status">
            <div className={styles.stateIcon}>
              <Archive size={24} aria-hidden="true" />
            </div>
            <h3 className={styles.stateTitle}>No archived {cfg ? cfg.title.toLowerCase() : 'records'}</h3>
            <p className={styles.stateText}>
              Archived or unlisted items for this term will appear here and can be restored anytime.
            </p>
          </div>
        )}

        {!error && rows && rows.length > 0 && (
          <div className={styles.cardGrid}>
            {rows.map((r) => {
              const isBusy = busyId === r.id;
              return (
                <article key={r.id} className={styles.entityCard}>
                  <div className={styles.cardHeader}>
                    <div className={styles.cardTitleGroup}>
                      <h3 className={styles.cardTitle}>{r[cfg.primary] || '—'}</h3>
                      {cfg.secondary && (
                        <p className={styles.cardSub}>
                          {cfg.secondary
                            .map((k) => (k === 'semester' ? formatSemester(r[k]) : r[k]))
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                    {cfg.code && r[cfg.code] && <span className={styles.codeBadge}>{r[cfg.code]}</span>}
                  </div>

                  <div className={styles.chipRow}>
                    <span
                      className={styles.statusPill}
                      style={statusPillStyle(cfg.entity, r.status)}
                    >
                      {r.status}
                    </span>
                  </div>

                  {cfg.meta && cfg.meta.length > 0 && (
                    <div className={styles.infoList}>
                      {cfg.meta.map(([label, key]) => (
                        <div key={key} className={styles.infoRow}>
                          <span className={styles.infoLabel}>{label}</span>
                          <span className={styles.infoValue}>{r[key] || '—'}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {onEditStatus && (
                    <div className={styles.cardFooter}>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
                        disabled={isBusy}
                        onClick={() => handleRestore(r)}
                      >
                        {isBusy ? (
                          <>
                            <MShimmerBar inline tone="dark" width={28} label="Restoring…" />
                            <span>Restoring…</span>
                          </>
                        ) : (
                          <>
                            <RotateCcw size={15} aria-hidden="true" />
                            <span>{cfg.restoreLabel}</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </FullScreenSheet>
  );
}

export default MobileArchiveSheet;
