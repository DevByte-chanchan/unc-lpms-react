import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  Upload,
} from 'lucide-react';
import { useReferenceForm } from '../../../../modules/submissions/components/useReferenceForm.js';
import { fetchJson, apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import {
  refreshCatalogSettings,
  setCatalogSettings,
  settingsFromApi,
} from '../../../../modules/submissions/utils/referenceCatalog.js';
import { importReferences } from '../../../../modules/submissions/utils/referenceStore.js';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { MobileReferenceFields } from './MobileReferenceFields.jsx';
import styles from '../styles/LibraryMobile.module.css';

/**
 * Full-screen mobile/tablet Add or Edit Reference sheet (replaces AddReferenceModal).
 */
export function MobileAddEditReferenceSheet({
  open,
  onClose,
  refToEdit = null,
  prefill = null,
  onSaved,
}) {
  const isEditMode = Boolean(refToEdit);
  const [saveError, setSaveError] = useState('');
  const [discardOpen, setDiscardOpen] = useState(false);
  const form = useReferenceForm(refToEdit, open, prefill);

  useEffect(() => {
    if (!open) {
      setSaveError('');
      setDiscardOpen(false);
    }
  }, [open]);

  const requestClose = () => {
    if (form.saving) return;
    if (form.dirty) setDiscardOpen(true);
    else onClose();
  };

  const handleSave = async () => {
    setSaveError('');
    const result = await form.save();
    if (!result.ok) {
      setSaveError(result.message);
      return;
    }
    onSaved?.({
      message: isEditMode ? 'Reference updated.' : 'Reference added.',
      created: result.created || null,
    });
    onClose();
  };

  return (
    <>
      <FullScreenSheet
        open={open}
        onClose={requestClose}
        title={isEditMode ? 'Edit Reference' : 'Add Reference'}
        subtitle={
          isEditMode
            ? refToEdit?.title || 'Update reference details'
            : 'Add a title to the library catalog'
        }
        preventDismiss={form.saving}
        footer={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {saveError && <MobileAlert tone="error">{saveError}</MobileAlert>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                style={{ flex: 1 }}
                disabled={form.saving}
                onClick={requestClose}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                style={{ flex: 1.4 }}
                disabled={form.saving || !form.typesReady || !form.values?.type}
                onClick={handleSave}
              >
                {form.saving ? <MShimmerBar inline width={26} label="Saving…" /> : null}
                <span>{form.saving ? 'Saving…' : isEditMode ? 'Update' : 'Save'}</span>
              </button>
            </div>
          </div>
        }
      >
        <div className={styles.pageStack}>
          {form.typesError && <MobileAlert tone="error">{form.typesError}</MobileAlert>}
          {!form.typesReady && !form.typesError && (
            <MCardSkeleton count={3} label="Loading reference fields…" />
          )}
          {form.typesReady && (
            <MobileReferenceFields
              value={form.values}
              errors={form.errors}
              onChange={form.change}
              onBlur={form.check}
            />
          )}
        </div>
      </FullScreenSheet>

      <MobileConfirmSheet
        open={discardOpen}
        title="Discard unsaved changes?"
        message="The reference details you entered will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="danger"
        zIndex={3600}
        onCancel={() => setDiscardOpen(false)}
        onConfirm={() => {
          setDiscardOpen(false);
          onClose();
        }}
      />
    </>
  );
}

const formatDay = (at) =>
  at ? new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';

/**
 * Full-screen mobile/tablet Title Requests sheet (replaces TitleRequestsPanel).
 */
export function MobileTitleRequestsSheet({
  open,
  onClose,
  requests: given = [],
  error = '',
  onAdd,
  onDecline,
}) {
  const loading = given === null;
  const requests = given || [];
  const [decliningId, setDecliningId] = useState(null);
  const [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);
  const [answeredOpen, setAnsweredOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      setDecliningId(null);
      setReason('');
    }
  }, [open]);

  const pending = requests.filter((r) => r.status === 'pending');
  const answered = requests.filter((r) => r.status !== 'pending');

  const sendDecline = async (request) => {
    setSending(true);
    const ok = await onDecline(request, reason);
    setSending(false);
    if (ok) {
      setDecliningId(null);
      setReason('');
    }
  };

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="Title Requests"
      subtitle={
        loading
          ? 'Loading requests…'
          : `${pending.length} open request${pending.length === 1 ? '' : 's'}`
      }
      preventDismiss={sending}
      footer={
        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary} ${styles.btnBlock}`}
          onClick={onClose}
          disabled={sending}
        >
          Close
        </button>
      }
    >
      <div className={styles.pageStack}>
        {loading ? (
          <MCardSkeleton count={3} label="Loading title requests…" />
        ) : error && requests.length === 0 ? (
          <MobileAlert tone="error">{error}</MobileAlert>
        ) : pending.length === 0 ? (
          <div className={styles.emptyBox}>
            <span className={styles.emptyIcon} aria-hidden="true">
              <BookOpen size={22} />
            </span>
            <h3 className={styles.emptyTitle}>No open requests</h3>
            <p className={styles.emptyHint}>
              Instructor requests for missing library titles appear here.
            </p>
          </div>
        ) : (
          pending.map((request) => (
            <article key={request.id} className={styles.card}>
              <div className={styles.refTitle}>{request.title}</div>
              {request.authors && <div className={styles.refAuthors}>{request.authors}</div>}
              <div style={{ fontSize: 13, color: 'var(--m-ink-muted)' }}>
                {[request.requestedBy, request.courseCode, formatDay(request.createdAt)]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              {request.note && (
                <div
                  style={{
                    fontSize: 14,
                    color: 'var(--m-ink-soft)',
                    background: 'var(--m-canvas)',
                    padding: '8px 10px',
                    borderRadius: 'var(--m-radius-sm)',
                    border: '1px solid var(--m-border)',
                  }}
                >
                  {request.note}
                </div>
              )}

              {decliningId === request.id ? (
                <div className={styles.pageStack} style={{ marginTop: 4 }}>
                  <div className={styles.fieldGroup}>
                    <label htmlFor={`m-decline-${request.id}`} className={styles.fieldLabel}>
                      Reason for declining (shown to instructor)
                    </label>
                    <textarea
                      id={`m-decline-${request.id}`}
                      className={styles.textArea}
                      rows={3}
                      maxLength={1000}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Explain why this title cannot be added…"
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                      style={{ flex: 1 }}
                      disabled={sending}
                      onClick={() => {
                        setDecliningId(null);
                        setReason('');
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`}
                      style={{ flex: 1 }}
                      disabled={sending || reason.trim().length < 5}
                      onClick={() => sendDecline(request)}
                    >
                      {sending ? <MShimmerBar inline width={22} label="Sending…" /> : null}
                      <span>{sending ? 'Sending…' : 'Send reply'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      setDecliningId(request.id);
                      setReason('');
                    }}
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`}
                    style={{ flex: 1.3 }}
                    onClick={() => onAdd(request)}
                  >
                    Add to library
                  </button>
                </div>
              )}
            </article>
          ))
        )}

        {answered.length > 0 && (
          <div className={styles.accordionCard}>
            <button
              type="button"
              className={styles.accordionBtn}
              aria-expanded={answeredOpen}
              onClick={() => setAnsweredOpen((v) => !v)}
            >
              <span>Answered ({answered.length})</span>
              {answeredOpen ? (
                <ChevronUp size={18} aria-hidden="true" />
              ) : (
                <ChevronDown size={18} aria-hidden="true" />
              )}
            </button>
            {answeredOpen && (
              <div className={styles.accordionBody}>
                {answered.map((req) => (
                  <div
                    key={req.id}
                    style={{
                      paddingBottom: 8,
                      borderBottom: '1px solid var(--m-hairline)',
                    }}
                  >
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--m-ink)' }}>
                      {req.title}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--m-ink-muted)', marginTop: 2 }}>
                      {req.status === 'added'
                        ? `Added${req.referenceTitle ? `: ${req.referenceTitle}` : ''}`
                        : `Declined: ${req.reason}`}
                      {req.decidedAt ? ` · ${formatDay(req.decidedAt)}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </FullScreenSheet>
  );
}

/**
 * Reference Rules BottomSheet (replaces CatalogRulesDialog).
 */
export function MobileCatalogRulesSheet({ open, onClose, onSaved }) {
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    setError('');
    setForm(null);
    let live = true;
    refreshCatalogSettings(fetchJson).then((latest) => {
      if (live) setForm(latest);
    });
    return () => {
      live = false;
    };
  }, [open]);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setError('');
    try {
      const saved = setCatalogSettings(
        settingsFromApi(
          await fetchJson('/api/catalog-settings', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              recencyYears: Number(form.recencyYears),
              enforceRecency: form.enforceRecency,
              requireLibraryAvailability: form.requireLibraryAvailability,
            }),
          })
        )
      );
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, 'The rules were not saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Reference Rules"
      subtitle="Applies system-wide and to reviewer flags"
      preventDismiss={saving}
      footer={
        <div style={{ display: 'flex', gap: 10, width: '100%' }}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary}`}
            style={{ flex: 1 }}
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            style={{ flex: 1 }}
            disabled={saving || !form}
            onClick={save}
          >
            {saving ? <MShimmerBar inline width={24} label="Saving…" /> : null}
            <span>{saving ? 'Saving…' : 'Save'}</span>
          </button>
        </div>
      }
    >
      <div className={styles.pageStack}>
        {!form ? (
          <MCardSkeleton count={2} label="Loading reference rules…" />
        ) : (
          <>
            <div className={styles.fieldGroup}>
              <label htmlFor="m-rules-years" className={styles.fieldLabel}>
                Books older than this are flagged outdated
              </label>
              <select
                id="m-rules-years"
                className={styles.selectInput}
                value={String(form.recencyYears)}
                onChange={(e) => setForm({ ...form, recencyYears: e.target.value })}
              >
                {Array.from({ length: 30 }, (_, i) => String(i + 1)).map((n) => (
                  <option key={n} value={n}>
                    {n === '1' ? '1 year' : `${n} years`}
                  </option>
                ))}
              </select>
            </div>

            <label className={styles.checkRow}>
              <input
                type="checkbox"
                className={styles.checkInput}
                checked={Boolean(form.enforceRecency)}
                onChange={(e) => setForm({ ...form, enforceRecency: e.target.checked })}
              />
              <span>Hide outdated books when instructors add references</span>
            </label>

            <label className={styles.checkRow}>
              <input
                type="checkbox"
                className={styles.checkInput}
                checked={Boolean(form.requireLibraryAvailability)}
                onChange={(e) =>
                  setForm({ ...form, requireLibraryAvailability: e.target.checked })
                }
              />
              <span>Instructors can only add books from the library catalog</span>
            </label>
          </>
        )}
        {error && <MobileAlert tone="error">{error}</MobileAlert>}
      </div>
    </BottomSheet>
  );
}

const TEMPLATE_HEADER = 'Type,Title,Author(s),ISBN,Publication Year,Link,Publisher';
const CSV_TYPE_RULES = [
  { type: 'Textbook', needs: 'Title, Author(s), ISBN, Year', may: 'Publisher' },
  { type: 'OER', needs: 'Title, Author(s), Year, Link', may: 'Publisher' },
  { type: 'Online Resource', needs: 'Title, Author(s), Link', may: 'Year, Publisher' },
];

const downloadCsvTemplate = () => {
  const blob = new Blob([`${TEMPLATE_HEADER}\r\n`], { type: 'text/csv' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'references-template.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};

/**
 * Bulk CSV Upload BottomSheet (replaces ReferenceUploadDialog).
 */
export function MobileReferenceUploadSheet({ open, onClose, onReview }) {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const close = () => {
    if (busy) return;
    setFile(null);
    setError('');
    onClose();
  };

  const pickFile = (files) => {
    const picked = files?.[0];
    if (!picked) return;
    if (!/\.csv$/i.test(picked.name)) {
      setError('Choose a .csv file.');
      setFile(null);
      return;
    }
    setError('');
    setFile(picked);
  };

  const review = async () => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      await onReview(file);
      setFile(null);
      onClose();
    } catch (err) {
      setError(err?.message || 'The CSV file could not be read. Check its format.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={close}
      title="Upload References (CSV)"
      subtitle="Check rows before anything is saved"
      preventDismiss={busy}
      footer={
        <div style={{ display: 'flex', gap: 10, width: '100%' }}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary}`}
            style={{ flex: 1 }}
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            style={{ flex: 1.3 }}
            disabled={!file || busy}
            onClick={review}
          >
            {busy ? <MShimmerBar inline width={24} label="Reading…" /> : null}
            <span>{busy ? 'Reading…' : 'Review file'}</span>
          </button>
        </div>
      }
    >
      <div className={styles.pageStack}>
        <button
          type="button"
          className={styles.dropzoneBtn}
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          <Upload size={28} color="var(--m-ink-muted)" aria-hidden="true" />
          <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--m-ink)', overflowWrap: 'anywhere' }}>
            {file ? file.name : 'Tap to pick a .csv file'}
          </span>
          <span style={{ fontSize: 13, color: 'var(--m-ink-muted)' }}>
            One .csv file, up to 2 MB
          </span>
        </button>

        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={(e) => {
            pickFile(e.target.files);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          className={`${styles.btn} ${styles.btnSecondary} ${styles.btnBlock}`}
          onClick={downloadCsvTemplate}
        >
          <Download size={16} aria-hidden="true" />
          <span>Download CSV template</span>
        </button>

        <div className={styles.card} style={{ background: 'var(--m-canvas)', gap: 6 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--m-ink)' }}>
            Required Columns by Type
          </div>
          {CSV_TYPE_RULES.map((r) => (
            <div key={r.type} style={{ fontSize: 13, color: 'var(--m-ink-soft)', lineHeight: 1.45 }}>
              <strong>{r.type}:</strong> {r.needs}
              <span style={{ color: 'var(--m-ink-muted)' }}> (Optional: {r.may})</span>
            </div>
          ))}
        </div>

        {error && <MobileAlert tone="error">{error}</MobileAlert>}
      </div>
    </BottomSheet>
  );
}

/**
 * Full-screen Import Preview Sheet (replaces ImportPreviewModal).
 */
export function MobileImportPreviewSheet({ source, onClose, onImported }) {
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!source) return undefined;
    let live = true;
    setPreview(null);
    setResult(null);
    setError('');
    importReferences(source.rows, { dryRun: true })
      .then((data) => {
        if (live) setPreview(data);
      })
      .catch((err) => {
        if (live) setError(apiErrorMessage(err, 'The file could not be checked.'));
      });
    return () => {
      live = false;
    };
  }, [source]);

  if (!source) return null;

  const commit = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await importReferences(source.rows);
      setResult(data);
      onImported?.(data);
    } catch (err) {
      setError(apiErrorMessage(err, 'The import failed.'));
    } finally {
      setBusy(false);
    }
  };

  const shown = result || preview;
  const problems = (shown?.rows || []).filter(
    (row) => row.status === 'invalid' || row.status === 'duplicate'
  );

  const sub = result
    ? `${result.created} of ${result.total} row${result.total === 1 ? '' : 's'} imported.`
    : preview
      ? 'Checked against library. Nothing is saved until you tap Import.'
      : `Checking ${source.rows.length} row${source.rows.length === 1 ? '' : 's'}…`;

  return (
    <FullScreenSheet
      open={Boolean(source)}
      onClose={onClose}
      title={source.title}
      subtitle={sub}
      preventDismiss={busy}
      footer={
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary}`}
            style={{ flex: 1 }}
            disabled={busy}
            onClick={onClose}
          >
            {result ? 'Close' : 'Cancel'}
          </button>
          {!result && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              style={{ flex: 1.4 }}
              disabled={busy || !preview || preview.valid === 0}
              onClick={commit}
            >
              {busy || !preview ? (
                <MShimmerBar inline width={24} label={busy ? 'Importing…' : 'Checking…'} />
              ) : (
                <Upload size={16} aria-hidden="true" />
              )}
              <span>
                {busy
                  ? 'Importing…'
                  : !preview
                    ? 'Checking…'
                    : preview.valid === 0
                      ? 'Nothing to import'
                      : `Import ${preview.valid} valid`}
              </span>
            </button>
          )}
        </div>
      }
    >
      <div className={styles.pageStack}>
        {error && <MobileAlert tone="error">{error}</MobileAlert>}

        {!shown && !error && <MShimmerBar label="Checking CSV rows against the library…" />}

        {shown && (
          <div className={styles.statGrid}>
            {result ? (
              <>
                <div className={styles.statCard}>
                  <div className={styles.statNum} style={{ color: 'var(--m-good)' }}>
                    {result.created}
                  </div>
                  <div className={styles.statLabel}>Imported</div>
                </div>
                <div className={styles.statCard}>
                  <div className={styles.statNum} style={{ color: 'var(--m-warn)' }}>
                    {result.total - result.created}
                  </div>
                  <div className={styles.statLabel}>Skipped</div>
                </div>
              </>
            ) : (
              <>
                <div className={styles.statCard}>
                  <div className={styles.statNum} style={{ color: 'var(--m-good)' }}>
                    {preview.valid}
                  </div>
                  <div className={styles.statLabel}>Ready</div>
                </div>
                <div className={styles.statCard}>
                  <div className={styles.statNum} style={{ color: 'var(--m-ink-soft)' }}>
                    {preview.duplicates}
                  </div>
                  <div className={styles.statLabel}>Duplicates</div>
                </div>
                <div className={styles.statCard}>
                  <div className={styles.statNum} style={{ color: 'var(--m-crimson)' }}>
                    {preview.invalid}
                  </div>
                  <div className={styles.statLabel}>Invalid</div>
                </div>
              </>
            )}
            <div className={styles.statCard}>
              <div className={styles.statNum} style={{ color: 'var(--m-ink)' }}>
                {shown.total}
              </div>
              <div className={styles.statLabel}>Total rows</div>
            </div>
          </div>
        )}

        {shown && problems.length === 0 && !result && (
          <MobileAlert tone="success">
            Every row is valid and new to the library.
          </MobileAlert>
        )}

        {problems.length > 0 && (
          <div className={styles.sectionBlock}>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--m-ink)' }}>
              Rows Needing Attention ({problems.length})
            </div>
            {problems.map((row) => (
              <article key={row.row} className={styles.card}>
                <div className={styles.cardTopRow}>
                  <strong style={{ fontSize: 14, color: 'var(--m-ink)' }}>Row {row.row}</strong>
                  <span
                    className={`${styles.pill} ${styles.pillNoWrap} ${
                      row.status === 'invalid' ? styles.pillDanger : styles.pillNeutral
                    }`}
                  >
                    {row.status === 'invalid' ? 'Invalid' : 'Already in library'}
                  </span>
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--m-ink-soft)', lineHeight: 1.45 }}>
                  {row.errors
                    ? Object.values(row.errors).join(' ')
                    : row.reason === 'isbn'
                      ? 'Same ISBN as an existing reference.'
                      : 'Same title and authors as an existing reference.'}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </FullScreenSheet>
  );
}
