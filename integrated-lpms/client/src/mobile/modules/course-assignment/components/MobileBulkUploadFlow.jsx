import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronLeft,
  FileText,
  Filter,
  Upload,
  X,
} from 'lucide-react';
import { ImportsAPI } from '../../../../modules/course-assignment/services/api.js';
import { setUndoToastVisible } from '../../../../modules/course-assignment/services/undoToast.js';
import { uploadMessage } from '../../../../modules/course-assignment/components/UploadPreviewFlow.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MBone, MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

const emailsWaiting = (result) => Number((result && result.invitations && result.invitations.scheduled) || 0);

function MobileStepper({ active }) {
  const steps = ['Upload', 'Review', 'Complete'];
  return (
    <div className={styles.stepper} aria-label={`Step ${active + 1} of 3: ${steps[active]}`}>
      {steps.map((label, i) => {
        const done = i < active;
        const isHere = i === active;
        return (
          <React.Fragment key={label}>
            {i > 0 && <div className={`${styles.stepBar} ${done ? styles.stepBarDone : ''}`} />}
            <div className={styles.stepItem}>
              <span
                className={`${styles.stepDot} ${
                  done ? styles.stepDotDone : isHere ? styles.stepDotActive : ''
                }`}
              >
                {done ? <Check size={13} strokeWidth={2.6} aria-hidden="true" /> : i + 1}
              </span>
              <span className={`${styles.stepLabel} ${isHere || done ? styles.stepLabelActive : ''}`}>
                {label}
              </span>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}

/**
 * Step 1 spreadsheet picker bottom sheet.
 */
export function MobileUploadPickerSheet({
  open,
  title = 'Bulk Upload',
  accept = '.xlsx,.xls,.csv',
  hint = 'Accepts .xlsx, .xls, or .csv spreadsheet',
  note = 'Nothing is saved until you review the rows and confirm.',
  onClose,
  onSelectFile,
}) {
  const inputRef = useRef(null);
  const [selectedFile, setSelectedFile] = useState(null);

  useEffect(() => {
    if (!open) {
      setSelectedFile(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  }, [open]);

  const handleContinue = () => {
    if (!selectedFile) return;
    const f = selectedFile;
    setSelectedFile(null);
    if (inputRef.current) inputRef.current.value = '';
    onSelectFile(f);
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={title}
      subtitle="Step 1 of 3 — Choose a file to review"
      footer={
        <div className={styles.sheetFooterRow}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
            disabled={!selectedFile}
            onClick={handleContinue}
          >
            Review File
          </button>
        </div>
      }
    >
      <MobileStepper active={0} />
      <div
        role="button"
        tabIndex={0}
        className={`${styles.dropzone} ${selectedFile ? styles.dropzoneSelected : ''}`}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer?.files?.[0];
          if (f) setSelectedFile(f);
        }}
      >
        <Upload size={32} color={selectedFile ? '#14171F' : '#6B7280'} aria-hidden="true" />
        <div style={{ fontSize: 15.5, fontWeight: 600, color: '#111827', overflowWrap: 'anywhere' }}>
          {selectedFile ? selectedFile.name : 'Tap to choose a file'}
        </div>
        <div style={{ fontSize: 13.5, color: '#6B7280' }}>{hint}</div>
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setSelectedFile(f);
          }}
        />
      </div>
      <p style={{ margin: '12px 0 0', fontSize: 13.5, color: '#6B7280', lineHeight: 1.45 }}>{note}</p>
    </BottomSheet>
  );
}

/**
 * Step 2 & Post-commit Undo Banner for mobile spreadsheet uploads.
 * Mirrors UploadPreviewFlow's exact preview/commit/recheck/undo contract,
 * rendering parsed rows as readable stacked mobile cards instead of wide tables.
 */
export function MobileBulkUploadFlow({
  file,
  entity,
  periodId,
  title = 'Review Import',
  preview,
  commit,
  onBack,
  onCancel,
  onCommitted,
  onUndone,
  toastNote,
  renderBefore,
  renderAfter,
  fileKindHint = 'Check that the file is a .xlsx, .xls or .csv spreadsheet, then try again.',
}) {
  const [data, setData] = useState(null);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState('');
  const [committing, setCommitting] = useState(false);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [edits, setEdits] = useState({});
  const [checkedEdits, setCheckedEdits] = useState({});
  const [rechecking, setRechecking] = useState(false);
  const [committed, setCommitted] = useState(false);

  // Floating 30s server-synced Undo banner
  const [undoBanner, setUndoBanner] = useState(null);
  const [msLeft, setMsLeft] = useState(0);
  const [undoing, setUndoing] = useState(false);

  const loading = fetching || (Boolean(file) && !data && !error);

  useEffect(() => {
    const reset = () => {
      setData(null);
      setError('');
      setOnlyErrors(false);
      setCommitted(false);
      setEdits({});
      setCheckedEdits({});
    };
    if (!file) {
      reset();
      return undefined;
    }
    let cancelled = false;
    reset();
    setFetching(true);
    Promise.resolve()
      .then(() => preview(file))
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Could not read that file.');
      })
      .finally(() => {
        if (!cancelled) setFetching(false);
      });
    return () => {
      cancelled = true;
    };
    // Keyed strictly on file to mirror desktop UploadPreviewFlow
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  // Coordinate countdown ownership with MobileUndoUploadButton
  useEffect(() => {
    setUndoToastVisible(Boolean(undoBanner && undoBanner.batch));
  }, [undoBanner]);

  useEffect(() => () => setUndoToastVisible(false), []);

  // Countdown tick for post-commit undo banner
  useEffect(() => {
    if (!undoBanner || !undoBanner.expiresAt) return undefined;
    const tick = () => {
      const left = undoBanner.expiresAt - Date.now();
      if (left <= 0) {
        if (undoBanner.emails > 0) {
          mobileToast('Done. Invitations sent.', 'success');
        }
        setUndoBanner(null);
        setMsLeft(0);
        return;
      }
      setMsLeft(left);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [undoBanner]);

  const rows = useMemo(() => (Array.isArray(data?.rows) ? data.rows : []), [data]);
  const columns = useMemo(
    () => (rows.length > 0 ? Object.keys(rows[0].cells || {}) : []),
    [rows]
  );
  const validCount = data ? data.validCount : 0;
  const errorCount = data ? data.errorCount : 0;
  const shown = onlyErrors ? rows.filter((r) => r.level === 'error') : rows;
  const canImport = Boolean(data) && validCount > 0 && !committing && !rechecking;
  const editable = useMemo(() => new Set(data?.editableColumns || []), [data]);
  const options = data?.columnOptions || {};
  const flagsOf = (rowNum) => (data?.cellFlags && data.cellFlags[rowNum]) || {};
  const parseFailed = Boolean(error) && !data;
  const editsPending = JSON.stringify(edits) !== JSON.stringify(checkedEdits);

  const setCell = (rowNum, col, value) =>
    setEdits((prev) => ({ ...prev, [rowNum]: { ...(prev[rowNum] || {}), [col]: value } }));

  const handleRecheck = async () => {
    if (!file || rechecking) return;
    setRechecking(true);
    setError('');
    try {
      const res = await preview(file, edits);
      setData(res);
      setCheckedEdits(edits);
    } catch (err) {
      setError(err?.message || 'Could not check your corrections.');
    } finally {
      setRechecking(false);
    }
  };

  const handleCommit = async () => {
    if (!canImport) return;
    setCommitting(true);
    setError('');
    try {
      const result = await commit(file, data, edits);
      let batch = null;
      try {
        const latest = await ImportsAPI.latest(entity, periodId);
        batch = latest && latest.batch ? latest.batch : null;
      } catch {
        batch = null;
      }
      let note = null;
      try {
        note = toastNote ? toastNote(result) : null;
      } catch {
        note = null;
      }
      const msg = uploadMessage(entity, result);
      const emails = emailsWaiting(result);

      if (batch) {
        setUndoBanner({
          batch,
          message: msg,
          emails,
          note,
          expiresAt: Date.now() + batch.ms_remaining,
          windowMs: Math.max(batch.ms_remaining, 30000),
        });
      } else {
        mobileToast(note ? `${msg}. ${note}` : msg, 'success');
      }

      setCommitted(true);
      if (onCommitted) onCommitted(result);
    } catch (err) {
      setError(err?.message || 'Import failed.');
    } finally {
      setCommitting(false);
    }
  };

  const handleUndo = async () => {
    if (!undoBanner?.batch || undoing) return;
    setUndoing(true);
    try {
      await ImportsAPI.undo(undoBanner.batch.id);
      setUndoBanner(null);
      mobileToast('Upload undone. Nothing was saved or sent.', 'success');
      if (onUndone) await onUndone();
    } catch (err) {
      mobileToast(err?.message || "Couldn't undo the upload.", 'warning');
      setUndoBanner(null);
    } finally {
      setUndoing(false);
    }
  };

  const showOverlay = Boolean(file) && !committed;
  const secsLeft = Math.max(0, Math.ceil(msLeft / 1000));
  const barPct =
    undoBanner && undoBanner.windowMs > 0
      ? Math.max(0, Math.min(100, (msLeft / undoBanner.windowMs) * 100))
      : 0;

  return (
    <>
      <FullScreenSheet
        open={showOverlay}
        onClose={() => !committing && onCancel && onCancel()}
        title={title}
        subtitle={file ? file.name : undefined}
        preventDismiss={committing}
        footer={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
            {error && data && <MobileAlert tone="error">{error}</MobileAlert>}
            {!loading && !error && data && errorCount > 0 && validCount > 0 && (
              <div style={{ fontSize: 13, fontWeight: 600, color: '#B91C1C' }}>
                {errorCount} {errorCount === 1 ? 'row' : 'rows'} with errors will be skipped.
              </div>
            )}
            <div className={styles.sheetFooterRow}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                onClick={() => !committing && onBack && onBack()}
                disabled={committing}
                aria-label="Choose a different file"
              >
                <ChevronLeft size={17} aria-hidden="true" />
                <span>Back</span>
              </button>

              {editable.size > 0 && editsPending && (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
                  onClick={handleRecheck}
                  disabled={rechecking || committing}
                >
                  {rechecking ? (
                    <>
                      <MShimmerBar inline tone="dark" width={24} label="Checking…" />
                      <span>Checking…</span>
                    </>
                  ) : (
                    'Re-check'
                  )}
                </button>
              )}

              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
                onClick={handleCommit}
                disabled={!canImport}
              >
                {committing ? (
                  <>
                    <MShimmerBar inline width={26} label="Importing…" />
                    <span>Importing…</span>
                  </>
                ) : (
                  'Confirm & Import'
                )}
              </button>
            </div>
          </div>
        }
      >
        <div className={styles.pageStack}>
          <MobileStepper active={1} />

          {/* Filename bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '10px 12px',
              background: '#FFFFFF',
              border: '1px solid #E5E7EB',
              borderRadius: 10,
              fontSize: 13.5,
              color: '#374151',
            }}
          >
            <FileText size={16} color="#6B7280" style={{ flexShrink: 0 }} aria-hidden="true" />
            <span style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{file ? file.name : ''}</span>
          </div>

          {loading && (
            <div className={styles.pageStack}>
              <MShimmerBar label={`Reading ${file ? file.name : 'file'}…`} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <MBone h={68} radius={12} />
                <MBone h={68} radius={12} />
              </div>
              <MCardSkeleton count={3} />
            </div>
          )}

          {!loading && parseFailed && (
            <div className={styles.stateCard} role="alert">
              <div className={`${styles.stateIcon} ${styles.stateIconError}`}>
                <AlertCircle size={24} aria-hidden="true" />
              </div>
              <h3 className={styles.stateTitle}>Couldn&apos;t read this file</h3>
              <p className={styles.stateText}>{error}</p>
              <p className={styles.stateText}>{fileKindHint}</p>
            </div>
          )}

          {!loading && !parseFailed && data && (
            <>
              {/* Summary tiles */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div
                  style={{
                    background: '#ECFDF5',
                    border: '1px solid #A7F3D0',
                    borderRadius: 12,
                    padding: '12px 14px',
                  }}
                >
                  <div style={{ fontSize: 22, fontWeight: 700, color: '#047857', lineHeight: 1.2 }}>
                    {validCount}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#065F46', marginTop: 2 }}>
                    {validCount === 1 ? 'Row ready' : 'Rows ready'}
                  </div>
                </div>
                <div
                  style={{
                    background: errorCount > 0 ? '#FEF2F2' : '#FFFFFF',
                    border: `1px solid ${errorCount > 0 ? '#FECACA' : '#E5E7EB'}`,
                    borderRadius: 12,
                    padding: '12px 14px',
                  }}
                >
                  <div
                    style={{
                      fontSize: 22,
                      fontWeight: 700,
                      color: errorCount > 0 ? '#B91C1C' : '#374151',
                      lineHeight: 1.2,
                    }}
                  >
                    {errorCount}
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 600,
                      color: errorCount > 0 ? '#991B1B' : '#6B7280',
                      marginTop: 2,
                    }}
                  >
                    {errorCount === 1 ? 'Row with error' : 'Rows with errors'}
                  </div>
                </div>
              </div>

              {errorCount > 0 && (
                <button
                  type="button"
                  className={`${styles.filterPill} ${onlyErrors ? styles.filterPillActive : ''}`}
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => setOnlyErrors((v) => !v)}
                >
                  <Filter size={15} aria-hidden="true" />
                  <span>{onlyErrors ? 'Showing errors only' : 'Show only errors'}</span>
                </button>
              )}

              {data.termSummary && <MobileAlert tone="info">{data.termSummary}</MobileAlert>}

              {renderBefore && renderBefore(data)}

              {rows.length === 0 ? (
                <div className={styles.stateCard}>
                  <h3 className={styles.stateTitle}>No rows found in this file</h3>
                  {data.detectedColumns && data.detectedColumns.length > 0 && (
                    <p className={styles.stateText}>
                      Columns detected: {data.detectedColumns.join(', ')}
                    </p>
                  )}
                </div>
              ) : (
                <div className={styles.cardGrid}>
                  {shown.map((r) => {
                    const bad = r.level === 'error';
                    const warn = r.level === 'warning';
                    const flagged = new Set((r.errors || []).map((e) => e.field));
                    return (
                      <article
                        key={r.rowNum}
                        className={styles.entityCard}
                        style={{
                          borderColor: bad ? '#FECACA' : warn ? '#FDE68A' : '#E5E7EB',
                          background: bad ? '#FFFDFD' : '#FFFFFF',
                        }}
                      >
                        <div className={styles.cardHeader}>
                          <span className={styles.codeBadge}>Row {r.rowNum}</span>
                          {bad ? (
                            <span
                              className={styles.statusPill}
                              style={{ background: '#FEE2E2', color: '#B91C1C' }}
                            >
                              <AlertCircle size={13} aria-hidden="true" /> Error
                            </span>
                          ) : warn ? (
                            <span
                              className={styles.statusPill}
                              style={{ background: '#FEF3C7', color: '#92400E' }}
                            >
                              <AlertTriangle size={13} aria-hidden="true" /> Notice
                            </span>
                          ) : (
                            <span
                              className={styles.statusPill}
                              style={{ background: '#ECFDF5', color: '#047857' }}
                            >
                              <Check size={13} aria-hidden="true" /> Ready
                            </span>
                          )}
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          {columns.map((c) => {
                            const raw = r.cells?.[c];
                            const blank = raw === '' || raw === null || raw === undefined;
                            const value = blank ? '' : String(raw);
                            const flag = flagsOf(r.rowNum)[c];
                            const isBadCell = bad && flagged.has(c);

                            if (editable.has(c)) {
                              const edited = edits[r.rowNum] && edits[r.rowNum][c] !== undefined;
                              const current = edited ? edits[r.rowNum][c] : value;
                              return (
                                <div key={c} className={styles.fieldGroup} style={{ gap: 4 }}>
                                  <label className={styles.fieldLabel} style={{ fontSize: 12.5 }}>
                                    <span>{c}</span>
                                    {flag === 'generated' && !edited && (
                                      <span
                                        style={{
                                          fontSize: 11.5,
                                          fontWeight: 600,
                                          color: '#6D28D9',
                                          background: '#F5F3FF',
                                          padding: '1px 7px',
                                          borderRadius: 999,
                                        }}
                                      >
                                        generated
                                      </span>
                                    )}
                                  </label>
                                  {options[c] ? (
                                    <select
                                      className={`${styles.select} ${isBadCell ? styles.inputInvalid : ''}`}
                                      value={current}
                                      onChange={(e) => setCell(r.rowNum, c, e.target.value)}
                                    >
                                      {[...new Set([current, ...options[c]].filter(Boolean))].map((o) => (
                                        <option key={o} value={o}>
                                          {o}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      className={`${styles.input} ${isBadCell ? styles.inputInvalid : ''}`}
                                      value={current}
                                      onChange={(e) => setCell(r.rowNum, c, e.target.value)}
                                    />
                                  )}
                                </div>
                              );
                            }

                            return (
                              <div key={c} className={styles.infoRow}>
                                <span className={styles.infoLabel}>{c}</span>
                                <span
                                  className={styles.infoValue}
                                  style={
                                    isBadCell
                                      ? { color: '#B91C1C', fontWeight: 700 }
                                      : flag === 'low'
                                        ? { background: '#FEF3C7', padding: '1px 6px', borderRadius: 4 }
                                        : undefined
                                  }
                                >
                                  {blank ? '—' : value}
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        {(r.errors || []).length > 0 && (
                          <div
                            style={{
                              paddingTop: 8,
                              borderTop: '1px solid #EEF0F3',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 4,
                            }}
                          >
                            {r.errors.map((e, i) => (
                              <div
                                key={i}
                                style={{
                                  display: 'flex',
                                  alignItems: 'flex-start',
                                  gap: 6,
                                  fontSize: 13,
                                  lineHeight: 1.4,
                                  color: bad ? '#B91C1C' : '#92400E',
                                }}
                              >
                                {bad ? (
                                  <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                                ) : (
                                  <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                                )}
                                <span>{e.message}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}

              {renderAfter && renderAfter(data)}

              <p style={{ margin: 0, fontSize: 13, color: '#6B7280', textAlign: 'center' }}>
                You can undo this import for 30 seconds after confirming.
              </p>
            </>
          )}
        </div>
      </FullScreenSheet>

      {undoBanner &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className={`m-lpms-portal ${styles.undoBannerWrap}`} role="status" aria-live="polite">
            <div className={styles.undoBanner}>
              <div className={styles.undoBannerBody}>
                <div className={styles.undoBannerText}>
                  <div className={styles.undoBannerMsg}>{undoBanner.message}</div>
                  <div className={styles.undoBannerDetail}>
                    {[
                      undoBanner.emails
                        ? `Invitations go out in ${secsLeft}s.`
                        : `Undo available for ${secsLeft}s.`,
                      undoBanner.note,
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.undoActionBtn}
                  disabled={undoing}
                  onClick={handleUndo}
                >
                  {undoing ? 'Undoing…' : 'Undo'}
                </button>
                <button
                  type="button"
                  className={styles.undoCloseBtn}
                  onClick={() => setUndoBanner(null)}
                  aria-label="Dismiss banner"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <div className={styles.undoBarTrack}>
                <div className={styles.undoBarFill} style={{ width: `${barPct}%` }} />
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

export default MobileBulkUploadFlow;
