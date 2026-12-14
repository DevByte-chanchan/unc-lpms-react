import React from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Eye,
  FileText,
  History,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  fmtDate,
  sameItem,
  versionMeta,
  withKeys,
} from '../../../../modules/course-assignment/components/vmgo/vmgoUtils.js';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MBone, MLoading, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import ca from '../styles/CourseAssignmentMobile.module.css';
import vmStyles from '../styles/MobileVmgo.module.css';

/**
 * Editable list of structured items (Core Values, Graduate Attributes, etc.)
 * with >= 44px touch controls and >= 16px inputs.
 */
export function MobileVmgoListEditor({ section, items, current, onChange }) {
  const update = (idx, patch) =>
    onChange(items.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  const move = (idx, dir) => {
    const next = items.slice();
    const [it] = next.splice(idx, 1);
    next.splice(idx + dir, 0, it);
    onChange(next);
  };
  const remove = (idx) => onChange(items.filter((_, i) => i !== idx));
  const add = () => onChange([...items, ...withKeys([{ title: '', description: '' }])]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {items.map((it, i) => {
        const missingTitle = !it.title.trim();
        const changed = current && !sameItem(it, current[i]);
        return (
          <div
            key={it._key}
            className={`${vmStyles.editItemCard} ${changed ? vmStyles.editItemChanged : ''}`}
          >
            <div className={vmStyles.editItemTop}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className={vmStyles.editItemIndex}>
                  {section.numbered ? `#${i + 1}` : `Item ${i + 1}`}
                </span>
                {changed && <span className={vmStyles.changedTag}>Changed</span>}
              </div>
              <div className={vmStyles.editItemBtns}>
                <button
                  type="button"
                  className={vmStyles.miniIconBtn}
                  onClick={() => move(i, -1)}
                  disabled={i === 0}
                  aria-label="Move up"
                >
                  <ChevronUp size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={vmStyles.miniIconBtn}
                  onClick={() => move(i, 1)}
                  disabled={i === items.length - 1}
                  aria-label="Move down"
                >
                  <ChevronDown size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`${vmStyles.miniIconBtn} ${vmStyles.miniIconBtnDanger}`}
                  onClick={() => remove(i)}
                  aria-label="Remove item"
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className={ca.fieldGroup}>
              <input
                type="text"
                className={`${ca.input} ${missingTitle ? ca.inputInvalid : ''}`}
                value={it.title}
                placeholder="Title (required)"
                aria-label={`${section.noun} ${i + 1} title`}
                onChange={(e) => update(i, { title: e.target.value })}
                style={{ fontWeight: 600 }}
              />
              <textarea
                className={ca.textarea}
                value={it.description}
                placeholder="Description"
                aria-label={`${section.noun} ${i + 1} description`}
                rows={2}
                style={{ minHeight: 74 }}
                onChange={(e) => update(i, { description: e.target.value })}
              />
              {it._warning && (
                <div className={ca.fieldError} style={{ color: '#92400E' }}>
                  <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <span>{it._warning}</span>
                </div>
              )}
              {missingTitle && !it._warning && (
                <span className={ca.fieldError}>Every {section.noun} needs a title.</span>
              )}
            </div>
          </div>
        );
      })}

      <button
        type="button"
        className={`${ca.btn} ${ca.btnSecondary}`}
        style={{ alignSelf: 'flex-start' }}
        onClick={add}
      >
        <Plus size={16} aria-hidden="true" />
        <span>Add {section.noun}</span>
      </button>
    </div>
  );
}

export function MobileVmgoEmptyState({ title, description, onUpload }) {
  return (
    <div className={ca.stateCard}>
      <div className={ca.stateIcon}>
        <Upload size={26} aria-hidden="true" />
      </div>
      <h3 className={ca.stateTitle}>{title}</h3>
      <p className={ca.stateText}>{description}</p>
      <button type="button" className={`${ca.btn} ${ca.btnPrimary}`} onClick={onUpload}>
        <Upload size={16} aria-hidden="true" />
        <span>Upload PDF</span>
      </button>
    </div>
  );
}

export function MobileVmgoSkeleton({ sections = 4, label = 'Loading statements…' }) {
  return (
    <MLoading label={label}>
      <div className={vmStyles.docCard} aria-hidden="true">
        <div className={vmStyles.docBanner}>
          <MBone w={160} h={14} style={{ opacity: 0.35 }} />
        </div>
        {Array.from({ length: sections }, (_, i) => (
          <div key={i} className={vmStyles.docSection}>
            <MBone w={120} h={12} />
            <MBone w="96%" h={14} />
            <MBone w={i % 2 ? '72%' : '86%'} h={14} />
          </div>
        ))}
      </div>
    </MLoading>
  );
}

export function MobileVmgoVersionList({ history, restoreError, toRestore, onView, onRestore }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {restoreError && !toRestore && <MobileAlert tone="error">{restoreError}</MobileAlert>}
      {history.length <= 1 && (
        <div className={vmStyles.versionMeta} style={{ padding: '4px 0' }}>
          No earlier versions yet.
        </div>
      )}
      {history.map((v) => {
        const isActive = v.status === 'Active';
        return (
          <div key={v.id} className={vmStyles.versionCard}>
            <div className={vmStyles.versionTop}>
              <span className={vmStyles.versionDate}>{fmtDate(v.createdAt)}</span>
              <span
                className={ca.statusPill}
                style={
                  isActive
                    ? { background: '#ECFDF5', color: '#047857' }
                    : { background: '#F3F4F6', color: '#4B5563' }
                }
              >
                {v.status}
              </span>
            </div>
            <div className={vmStyles.versionMeta}>
              {[v.uploaded_by, v.source_filename].filter(Boolean).join(' · ') || '—'}
            </div>
            <div className={vmStyles.versionActions}>
              <button
                type="button"
                className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFlex}`}
                onClick={() => onView(v)}
              >
                <Eye size={15} aria-hidden="true" />
                <span>View</span>
              </button>
              {!isActive && (
                <button
                  type="button"
                  className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFlex}`}
                  onClick={() => onRestore(v)}
                >
                  <RotateCcw size={15} aria-hidden="true" />
                  <span>Restore</span>
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function MobileVmgoHistorySheet({
  open,
  onClose,
  history,
  restoreError,
  toRestore,
  onView,
  onRestore,
}) {
  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="Version History"
      subtitle={`${history.length} saved ${history.length === 1 ? 'version' : 'versions'}`}
    >
      <MobileVmgoVersionList
        history={history}
        restoreError={restoreError}
        toRestore={toRestore}
        onView={(v) => {
          onClose();
          onView(v);
        }}
        onRestore={(v) => {
          onClose();
          onRestore(v);
        }}
      />
    </FullScreenSheet>
  );
}

export function MobileVmgoPickerSheet({ vm, title }) {
  const { showPicker, setShowPicker, selectedFile, fileInputRef, pickFile, clearPicker, startReview } =
    vm;
  const isPdf = Boolean(selectedFile && /\.pdf$/i.test(selectedFile.name));

  return (
    <BottomSheet
      open={showPicker}
      onClose={() => {
        clearPicker();
        setShowPicker(false);
      }}
      title={title}
      subtitle="Step 1 of 3 — Upload an official PDF"
      footer={
        <div className={ca.sheetFooterRow}>
          <button
            type="button"
            className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFlex}`}
            onClick={() => {
              clearPicker();
              setShowPicker(false);
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFlex}`}
            disabled={!isPdf}
            onClick={startReview}
          >
            Review File
          </button>
        </div>
      }
    >
      <div
        role="button"
        tabIndex={0}
        className={`${ca.dropzone} ${selectedFile ? ca.dropzoneSelected : ''}`}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          pickFile(e.dataTransfer?.files?.[0]);
        }}
      >
        <Upload size={32} color={selectedFile ? '#14171F' : '#6B7280'} aria-hidden="true" />
        <div style={{ fontSize: 15.5, fontWeight: 600, color: '#111827', overflowWrap: 'anywhere' }}>
          {selectedFile ? selectedFile.name : 'Tap to choose a PDF'}
        </div>
        <div style={{ fontSize: 13.5, color: '#6B7280' }}>Upload a .pdf (max 10 MB)</div>
        <input
          type="file"
          ref={fileInputRef}
          accept=".pdf,application/pdf"
          style={{ display: 'none' }}
          onChange={(e) => pickFile(e.target.files?.[0])}
        />
      </div>

      {selectedFile && !isPdf && (
        <div style={{ marginTop: 10 }}>
          <MobileAlert tone="error">Only PDF files can be read here.</MobileAlert>
        </div>
      )}

      <p style={{ margin: '12px 0 0', fontSize: 13.5, color: '#6B7280', lineHeight: 1.45 }}>
        Nothing is saved until you&apos;ve reviewed what was read from the PDF and pressed Confirm &amp;
        Save.
      </p>
    </BottomSheet>
  );
}

export function MobileVmgoReviewSheet({
  vm,
  title,
  canSave,
  invalidHint,
  doneTitle,
  children,
}) {
  const {
    reviewFile,
    saved,
    saving,
    extracting,
    extractError,
    form,
    extracted,
    history,
    closeReview,
    backToPicker,
    doSave,
    saveError,
  } = vm;

  return (
    <FullScreenSheet
      open={Boolean(reviewFile)}
      onClose={closeReview}
      title={saved ? 'Version Saved' : title}
      subtitle={!saved && reviewFile ? reviewFile.name : undefined}
      preventDismiss={saving}
      footer={
        saved ? (
          <button
            type="button"
            className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFull}`}
            onClick={closeReview}
          >
            Done
          </button>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
            {saveError && <MobileAlert tone="error">{saveError}</MobileAlert>}
            {form && !canSave && !saving && (
              <div style={{ fontSize: 13, fontWeight: 600, color: '#B91C1C' }}>{invalidHint}</div>
            )}
            <div className={ca.sheetFooterRow}>
              <button
                type="button"
                className={`${ca.btn} ${ca.btnSecondary}`}
                onClick={backToPicker}
                disabled={saving}
              >
                <ChevronLeft size={17} aria-hidden="true" />
                <span>Back</span>
              </button>
              <button
                type="button"
                className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFlex}`}
                onClick={() => doSave(canSave)}
                disabled={!canSave || saving}
              >
                {saving ? (
                  <>
                    <MShimmerBar inline width={26} label="Saving new version…" />
                    <span>Saving…</span>
                  </>
                ) : (
                  'Confirm & Save'
                )}
              </button>
            </div>
          </div>
        )
      }
    >
      {saved ? (
        <div className={vmStyles.doneBox}>
          <div className={vmStyles.doneCircle}>
            <Check size={30} strokeWidth={2.5} aria-hidden="true" />
          </div>
          <h3 className={ca.stateTitle}>{doneTitle}</h3>
          <p className={ca.stateText}>
            This is now the current active version.
            {history.length > 1
              ? ' The previous version stays in Version History and can be restored anytime.'
              : ''}
          </p>
        </div>
      ) : (
        <div className={ca.pageStack}>
          {reviewFile && (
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
              <span style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{reviewFile.name}</span>
            </div>
          )}

          {extracting && (
            <div className={ca.pageStack}>
              <MShimmerBar label={`Reading ${reviewFile?.name || 'PDF'}…`} />
              <MobileVmgoSkeleton sections={3} label="Extracting statements from PDF…" />
            </div>
          )}

          {!extracting && extractError && (
            <div className={ca.stateCard} role="alert">
              <div className={`${ca.stateIcon} ${ca.stateIconError}`}>
                <AlertTriangle size={24} aria-hidden="true" />
              </div>
              <h3 className={ca.stateTitle}>Could not read this PDF</h3>
              <p className={ca.stateText}>{extractError}</p>
              <p className={ca.stateText}>Use Back to choose a different file.</p>
            </div>
          )}

          {!extracting && form && extracted && children}
        </div>
      )}
    </FullScreenSheet>
  );
}

export function MobileVmgoVersionSheet({ vm, renderDocument }) {
  const { viewing, setViewing, askRestore } = vm;
  const isActive = viewing?.status === 'Active';

  return (
    <FullScreenSheet
      open={Boolean(viewing)}
      onClose={() => setViewing(null)}
      title={viewing ? `Version of ${fmtDate(viewing.createdAt)}` : 'Version'}
      subtitle={viewing ? versionMeta(viewing) : undefined}
      footer={
        viewing && !isActive ? (
          <div className={ca.sheetFooterRow}>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFlex}`}
              onClick={() => setViewing(null)}
            >
              Close
            </button>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFlex}`}
              onClick={() => askRestore(viewing)}
            >
              <RotateCcw size={16} aria-hidden="true" />
              <span>Restore Version</span>
            </button>
          </div>
        ) : undefined
      }
    >
      {viewing && (
        <div className={ca.pageStack}>
          <div>
            <span
              className={ca.statusPill}
              style={
                isActive
                  ? { background: '#ECFDF5', color: '#047857' }
                  : { background: '#F3F4F6', color: '#4B5563' }
              }
            >
              {viewing.status}
            </span>
          </div>
          {renderDocument(viewing)}
        </div>
      )}
    </FullScreenSheet>
  );
}

export function MobileVmgoRestoreConfirm({ vm, subject }) {
  const { toRestore, restoring, restoreError, doRestore, cancelRestore } = vm;

  return (
    <MobileConfirmSheet
      open={Boolean(toRestore)}
      title="Restore this version?"
      busy={restoring}
      confirmLabel="Restore"
      busyLabel="Restoring…"
      onConfirm={doRestore}
      onCancel={cancelRestore}
    >
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
        The version from <strong>{toRestore ? fmtDate(toRestore.createdAt) : ''}</strong> will become
        the current {subject}. It is copied forward as a new version, so the version currently in use
        remains in Version History and can be restored again.
      </p>
      {restoreError && (
        <p style={{ margin: '10px 0 0', fontSize: 14, color: '#B91C1C', fontWeight: 500 }} role="alert">
          {restoreError}
        </p>
      )}
    </MobileConfirmSheet>
  );
}

export function MobileHistoryTriggerButton({ count, onClick }) {
  return (
    <button type="button" className={`${ca.btn} ${ca.btnSecondary}`} onClick={onClick}>
      <History size={16} aria-hidden="true" />
      <span>History{count > 0 ? ` (${count})` : ''}</span>
    </button>
  );
}
