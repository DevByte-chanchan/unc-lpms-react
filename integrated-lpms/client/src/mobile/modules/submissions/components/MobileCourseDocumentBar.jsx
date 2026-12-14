import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileText, Lock, Trash2, Upload, Zap } from 'lucide-react';
import { fetchJson, apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import { downloadFromApi } from '../../../../modules/submissions/utils/courseDocuments.js';
import { getSession } from '../../../../modules/submissions/utils/session.js';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MBone, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import { MobileScanReviewSheet } from './MobileScanReviewSheet.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

/**
 * Mobile & Tablet Course Document Upload / Template / Scan / Remove bar.
 * Mirrors CourseDocumentBar.jsx with Program Head edit-gating and lock protection.
 */
export function MobileCourseDocumentBar({
  pcId,
  kind, // 'co-po' | 'coaep'
  label,
  onChange,
  onLoadingChange,
}) {
  const [doc, setDoc] = useState(undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);

  const [scan, setScan] = useState(null); // { file, result }
  const [savingScan, setSavingScan] = useState(false);
  const [scanError, setScanError] = useState('');

  // Confirm dialogs
  const [pendingUploadFile, setPendingUploadFile] = useState(null);
  const [pendingScanData, setPendingScanData] = useState(null);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);

  const fileRef = useRef(null);
  const scanRef = useRef(null);

  const canEdit = getSession()?.role === 'program-head';

  const load = useCallback(
    async ({ refresh = false } = {}) => {
      if (!pcId) return;
      if (!refresh) {
        setDoc(undefined);
        setLoadFailed(false);
      }
      try {
        const info = await fetchJson(`/api/course-documents/${pcId}`);
        setDoc(info[kind] || null);
        setLocked(Boolean(info.locks?.[kind]));
        setLoadFailed(false);
      } catch (err) {
        if (refresh) setError(apiErrorMessage(err, `The ${label} could not be reloaded.`));
        else {
          setDoc(null);
          setLoadFailed(true);
        }
      }
    },
    [pcId, kind, label]
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    onChange?.(doc ?? null);
  }, [doc, onChange]);

  useEffect(() => {
    onLoadingChange?.(Boolean(pcId) && doc === undefined);
  }, [pcId, doc, onLoadingChange]);

  const executeUpload = async (file) => {
    setPendingUploadFile(null);
    if (!file) return;
    setBusy(true);
    setBusyAction('upload');
    setError('');
    try {
      await fetchJson(`/api/course-documents/${pcId}/${kind}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Name': encodeURIComponent(file.name),
        },
        body: file,
      });
      if (fileRef.current) fileRef.current.value = '';
      await load({ refresh: true });
      mobileToast(`${label} uploaded.`);
    } catch (err) {
      setError(apiErrorMessage(err, 'The file could not be uploaded.'));
    } finally {
      setBusy(false);
      setBusyAction('');
    }
  };

  const startScan = async (file) => {
    if (!file) return;
    setBusy(true);
    setBusyAction('scan');
    setError('');
    try {
      const result = await fetchJson(`/api/course-documents/${pcId}/${kind}/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file,
      });
      setScanError('');
      setScan({ file, result });
    } catch (err) {
      setError(apiErrorMessage(err, 'The file could not be scanned.'));
    } finally {
      setBusy(false);
      setBusyAction('');
      if (scanRef.current) scanRef.current.value = '';
    }
  };

  const executeSaveScan = async (data) => {
    setPendingScanData(null);
    setSavingScan(true);
    setScanError('');
    try {
      await fetchJson(`/api/course-documents/${pcId}/${kind}/scanned`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data }),
      });
      setScan(null);
      await load({ refresh: true });
      mobileToast(`${label} saved from scan.`);
    } catch (err) {
      setScanError(apiErrorMessage(err, 'The scan was not saved.'));
    } finally {
      setSavingScan(false);
    }
  };

  const executeRemove = async () => {
    setConfirmRemoveOpen(false);
    setBusy(true);
    setBusyAction('remove');
    setError('');
    try {
      await fetchJson(`/api/course-documents/${pcId}/${kind}`, { method: 'DELETE' });
      await load({ refresh: true });
      mobileToast(`Uploaded ${label} removed.`);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not remove uploaded file.'));
    } finally {
      setBusy(false);
      setBusyAction('');
    }
  };

  if (!pcId) return null;
  if (doc === undefined) {
    return (
      <div className={styles.docBarCard}>
        <MBone w="55%" h={15} />
        <MBone w="80%" h={13} />
      </div>
    );
  }

  const statusText = loadFailed
    ? 'Could not be loaded. Reload to try again.'
    : !doc
      ? 'Not uploaded yet.'
      : doc.parsed
        ? `${doc.fileName} — shown below.`
        : `${doc.fileName} — opened via Export.`;

  return (
    <>
      <div className={styles.docBarCard}>
        <div className={styles.docBarTop}>
          <span className={styles.docBarIcon} aria-hidden="true">
            <FileText size={18} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14.5, color: 'var(--m-ink)' }}>{label}</strong>
              {canEdit && locked && (
                <span className={`${styles.pill} ${styles.pillNeutral}`}>
                  <Lock size={12} aria-hidden="true" />
                  Locked
                </span>
              )}
            </div>
            <div style={{ fontSize: 13.5, color: 'var(--m-ink-muted)', marginTop: 2, overflowWrap: 'anywhere' }}>
              {statusText}
            </div>
          </div>
        </div>

        {canEdit && (
          <div className={styles.docBarActions}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
              onClick={() =>
                downloadFromApi(
                  `/api/course-documents/template/${kind}`,
                  `${kind === 'coaep' ? 'COAEP' : 'CO-PO'}-template.xlsx`
                ).catch(() => setError('The template could not be downloaded.'))
              }
            >
              <Download size={14} aria-hidden="true" />
              <span>Template</span>
            </button>

            {!locked && (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,.xlsx,.xls,application/pdf"
                  hidden
                  aria-label={`${label} file`}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) setPendingUploadFile(f);
                  }}
                />
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                  disabled={busy}
                  onClick={() => fileRef.current?.click()}
                >
                  {busyAction === 'upload' ? (
                    <MShimmerBar inline width={22} label="Uploading…" />
                  ) : (
                    <Upload size={14} aria-hidden="true" />
                  )}
                  <span>{busyAction === 'upload' ? 'Uploading…' : doc ? 'Replace' : 'Upload'}</span>
                </button>

                <input
                  ref={scanRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf,.pdf"
                  hidden
                  aria-label={`Scan ${label}`}
                  onChange={(e) => startScan(e.target.files?.[0])}
                />
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                  disabled={busy}
                  onClick={() => scanRef.current?.click()}
                >
                  {busyAction === 'scan' ? (
                    <MShimmerBar inline width={22} label="Scanning…" />
                  ) : (
                    <Zap size={14} aria-hidden="true" />
                  )}
                  <span>{busyAction === 'scan' ? 'Reading…' : 'Scan'}</span>
                </button>

                {doc && (
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnDangerOutline} ${styles.btnSm}`}
                    disabled={busy}
                    onClick={() => setConfirmRemoveOpen(true)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {error && <MobileAlert tone="error">{error}</MobileAlert>}
      </div>

      <MobileScanReviewSheet
        open={Boolean(scan)}
        kind={kind}
        file={scan?.file}
        result={scan?.result}
        busy={savingScan}
        error={scanError}
        onCancel={() => setScan(null)}
        onUse={(parsedData) => setPendingScanData(parsedData)}
      />

      <MobileConfirmSheet
        open={Boolean(pendingUploadFile)}
        title={`Save ${label}?`}
        message={`Once an instructor is assigned to this course offering, the ${label} locks automatically for the term. Confirm that you want to upload "${pendingUploadFile?.name || ''}".`}
        confirmLabel="Upload"
        cancelLabel="Cancel"
        onCancel={() => {
          setPendingUploadFile(null);
          if (fileRef.current) fileRef.current.value = '';
        }}
        onConfirm={() => executeUpload(pendingUploadFile)}
      />

      <MobileConfirmSheet
        open={Boolean(pendingScanData)}
        title={`Save scanned ${label}?`}
        message={`Once an instructor is assigned to this course offering, the ${label} locks automatically for the term.`}
        confirmLabel="Save"
        cancelLabel="Cancel"
        zIndex={3650}
        onCancel={() => setPendingScanData(null)}
        onConfirm={() => executeSaveScan(pendingScanData)}
      />

      <MobileConfirmSheet
        open={confirmRemoveOpen}
        title={`Remove uploaded ${label}?`}
        message="View and Export will no longer use this uploaded file."
        confirmLabel="Remove"
        cancelLabel="Cancel"
        tone="danger"
        onCancel={() => setConfirmRemoveOpen(false)}
        onConfirm={executeRemove}
      />
    </>
  );
}

export default MobileCourseDocumentBar;
