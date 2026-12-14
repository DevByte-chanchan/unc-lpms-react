import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  Edit3,
  FileText,
  GraduationCap,
  Plus,
  Search,
  Send,
  Upload,
  X,
} from 'lucide-react';
import {
  ScopedPeriodProvider,
  usePeriod,
} from '../../../../modules/course-assignment/services/period.jsx';
import {
  CurriculumDocumentsAPI,
  FacultyAPI,
  ProgramsAPI,
} from '../../../../modules/course-assignment/services/api.js';
import {
  STATUS_OPTIONS,
  defaultArchiveStatus,
  partitionByArchive,
  statusPillStyle,
} from '../../../../modules/course-assignment/services/statusPolicy.js';
import { useProgramOfStudy } from '../../../../modules/course-assignment/services/programOfStudy.js';
import useTermList from '../../../../modules/course-assignment/components/useTermList.jsx';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import {
  MobileAccessChip,
  MobileAccessLegendButton,
} from '../components/MobileAccessChip.jsx';
import { MobileArchiveSheet } from '../components/MobileArchiveSheet.jsx';
import { MobileUndoUploadButton } from '../components/MobileUndoUploadButton.jsx';
import {
  MobileBulkUploadFlow,
  MobileUploadPickerSheet,
} from '../components/MobileBulkUploadFlow.jsx';
import { MobileSearchSelectField } from '../components/MobileSearchSelectField.jsx';
import { MobileProgramOfStudySheet } from '../components/MobileProgramOfStudySheet.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

const normalizeFacultyName = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/\b(dr|prof|professor|engr|engineer|atty|mr|mrs|ms|sir|maam|ma'?am)\.?\s+/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const ACTION_LABEL = { new: 'New', rename: 'Name updated', unchanged: 'No change', skip: 'Skipped' };

function RegistrarSummaryCards({ programs }) {
  if (!Array.isArray(programs) || programs.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: 13.5, fontWeight: 700, color: '#111827' }}>
        {programs.length} {programs.length === 1 ? 'program' : 'programs'} found
      </div>
      {programs.map((p) => (
        <div key={p.code} className={styles.entityCard} style={{ padding: 12, gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span className={styles.codeBadge}>{p.code}</span>
            <span
              className={styles.statusPill}
              style={{
                background: p.action === 'new' ? '#ECFDF5' : p.action === 'skip' ? '#FEE2E2' : '#F3F4F6',
                color: p.action === 'new' ? '#047857' : p.action === 'skip' ? '#B91C1C' : '#374151',
              }}
            >
              {ACTION_LABEL[p.action] || p.action}
            </span>
          </div>
          <div style={{ fontSize: 14.5, fontWeight: 600, color: '#111827' }}>{p.name}</div>
          {p.note && <div style={{ fontSize: 13, color: '#92400E' }}>{p.note}</div>}
        </div>
      ))}
    </div>
  );
}

function ProgramFormSheet({
  open,
  mode, // 'add' | 'edit'
  record,
  facultyOptions,
  onClose,
  onSave,
}) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [programHead, setProgramHead] = useState('');
  const [status, setStatus] = useState('Active');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCode(record?.code || '');
    setName(record?.name || '');
    setProgramHead(record?.program_head || '');
    setStatus(record?.status || 'Active');
    setError('');
    setSaving(false);
  }, [open, record?.id, mode]);

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (saving) return;
    if (!code.trim() || !name.trim()) {
      setError('Program code and name are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        code: code.trim(),
        name: name.trim(),
        program_head: programHead.trim(),
        status: mode === 'edit' ? status : 'Active',
      });
    } catch (err) {
      setError(err?.message || 'Could not save program.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title={mode === 'add' ? 'Add Program' : 'Edit Program'}
      subtitle={mode === 'edit' ? record?.code : 'Create a degree program for this term'}
      surface="white"
      preventDismiss={saving}
      footer={
        <div className={styles.sheetFooterRow}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
            disabled={saving}
            onClick={handleSubmit}
          >
            {saving ? (
              <>
                <MShimmerBar inline width={26} label="Saving…" />
                <span>Saving…</span>
              </>
            ) : mode === 'add' ? (
              'Add Program'
            ) : (
              'Save Changes'
            )}
          </button>
        </div>
      }
    >
      <form className={styles.formStack} onSubmit={handleSubmit} noValidate>
        {error && <MobileAlert tone="error">{error}</MobileAlert>}

        <div className={styles.fieldGroup}>
          <label htmlFor="m-prog-code" className={styles.fieldLabel}>
            <span>
              Program Code<span className={styles.requiredStar}>*</span>
            </span>
          </label>
          <input
            id="m-prog-code"
            className={styles.input}
            value={code}
            placeholder="e.g. BSIT"
            disabled={saving}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>

        <div className={styles.fieldGroup}>
          <label htmlFor="m-prog-name" className={styles.fieldLabel}>
            <span>
              Program Name<span className={styles.requiredStar}>*</span>
            </span>
          </label>
          <input
            id="m-prog-name"
            className={styles.input}
            value={name}
            placeholder="e.g. Bachelor of Science in Information Technology"
            disabled={saving}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <MobileSearchSelectField
          label="Program Head"
          placeholder="Search active faculty…"
          searchPlaceholder="Search active faculty…"
          value={programHead}
          options={facultyOptions}
          disabled={saving}
          hint="Choose one Active faculty member to head this program."
          onChange={(v) => setProgramHead(v)}
        />

        {mode === 'edit' && (
          <div className={styles.fieldGroup}>
            <label htmlFor="m-prog-status" className={styles.fieldLabel}>
              Status
            </label>
            <select
              id="m-prog-status"
              className={styles.select}
              value={status}
              disabled={saving}
              onChange={(e) => setStatus(e.target.value)}
            >
              {STATUS_OPTIONS.program.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )}
      </form>
    </FullScreenSheet>
  );
}

function MobileDeanProgramsContent() {
  const { currentPeriod, isCurrentTermActive } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;

  const programsState = useTermList(periodId, (id) => ProgramsAPI.list(id));
  const facultyState = useTermList(periodId, (id) => FacultyAPI.list(id));

  const [posProgramIds, setPosProgramIds] = useState(() => new Set());
  const [posProgram, setPosProgram] = useState(null);
  const posState = useProgramOfStudy({ programId: posProgram?.id });

  const loadPosIds = useCallback(
    () =>
      CurriculumDocumentsAPI.programsWithDocuments()
        .then(setPosProgramIds)
        .catch(() => setPosProgramIds(new Set())),
    []
  );

  useEffect(() => {
    loadPosIds();
  }, [loadPosIds, periodId]);

  const refresh = useCallback(() => {
    loadPosIds();
    return Promise.all([programsState.refresh(), facultyState.refresh()]);
  }, [loadPosIds, programsState, facultyState]);

  const [searchQuery, setSearchQuery] = useState('');
  const [notice, setNotice] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState(null);
  const [archiving, setArchiving] = useState(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [showArchive, setShowArchive] = useState(false);

  const [replaceAsk, setReplaceAsk] = useState(null);
  const askReplace = (message) => new Promise((resolve) => setReplaceAsk({ message, resolve }));

  const [confirmUpload, setConfirmUpload] = useState(false);
  const [showUploadPicker, setShowUploadPicker] = useState(false);
  const [pendingFile, setPendingFile] = useState(null);
  const [unmatchedReview, setUnmatchedReview] = useState(null);
  const [uploadCount, setUploadCount] = useState(0);
  const [invitingId, setInvitingId] = useState(null);

  const programs = programsState.rows;
  const faculty = facultyState.rows;
  const loading = programsState.loading || facultyState.loading;

  const facultyNameSet = useMemo(() => {
    const s = new Set();
    faculty.forEach((f) => {
      if (f?.name && (f.status === 'Active' || !f.status)) s.add(normalizeFacultyName(f.name));
    });
    return s;
  }, [faculty]);

  const facultyOptions = useMemo(
    () =>
      faculty
        .filter((f) => f?.name && (f.status === 'Active' || !f.status))
        .map((f) => ({ value: f.name, label: f.name, sub: f.role || '' })),
    [faculty]
  );

  const mainPrograms = useMemo(() => partitionByArchive(programs, 'program').main, [programs]);

  const visiblePrograms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return mainPrograms;
    return mainPrograms.filter((p) =>
      [p.code, p.name, p.program_head]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [mainPrograms, searchQuery]);

  const programsMissingHead = useMemo(
    () => mainPrograms.filter((p) => p.status === 'Active' && !p.program_head),
    [mainPrograms]
  );

  const handleAdd = async (record) => {
    const created = await ProgramsAPI.create(record, periodId);
    setShowAdd(false);
    const msg = created?.message || `${record.code} added.`;
    setNotice({ tone: 'success', text: msg });
    mobileToast(msg, 'success');
    setUploadCount((n) => n + 1);
    await refresh();
  };

  const handleEdit = async (patch) => {
    if (!editing) return;
    let saved;
    try {
      saved = await ProgramsAPI.update(editing.id, patch);
    } catch (err) {
      if (err.status !== 409 || err.code !== 'REPLACE_PROGRAM_HEAD') throw err;
      const ok = await askReplace(err.message);
      if (!ok) throw new Error('The Program Head was not changed.');
      saved = await ProgramsAPI.update(editing.id, { ...patch, confirm_replace: true });
    }
    setEditing(null);
    const msg = saved?.message || `${patch.code} updated.`;
    setNotice({ tone: 'success', text: msg });
    mobileToast(msg, 'success');
    await refresh();
  };

  const handleArchiveConfirm = async () => {
    if (!archiving || archiveBusy) return;
    setArchiveBusy(true);
    try {
      await ProgramsAPI.update(archiving.id, { status: defaultArchiveStatus('program') });
      mobileToast(`${archiving.code} moved to Archive.`, 'success');
      setArchiving(null);
      await refresh();
    } catch (err) {
      setNotice({ tone: 'error', text: err?.message || 'Could not archive program.' });
      setArchiving(null);
    } finally {
      setArchiveBusy(false);
    }
  };

  const handleInvite = async (row) => {
    if (invitingId) return;
    setInvitingId(row.id);
    setNotice(null);
    try {
      const r = await ProgramsAPI.sendTempPassword(row.id);
      const ok = r.mail && ['sent', 'captured'].includes(r.mail.status);
      setNotice({ tone: ok ? 'success' : 'warning', text: r.message || 'Temporary password sent.' });
      mobileToast(r.message || 'Email sent.', ok ? 'success' : 'warning');
      await refresh();
    } catch (err) {
      setNotice({ tone: 'error', text: err?.message || 'Could not send email.' });
    } finally {
      setInvitingId(null);
    }
  };

  const advanceUnmatched = () =>
    setUnmatchedReview((r) => {
      if (!r) return null;
      const next = r.index + 1;
      return next >= r.warnings.length ? null : { ...r, index: next };
    });

  const rejectUnmatched = async () => {
    if (!unmatchedReview) return;
    const w = unmatchedReview.warnings[unmatchedReview.index];
    try {
      await ProgramsAPI.remove(w.id);
      await refresh();
    } catch (err) {
      mobileToast(err?.message || 'Could not discard program.', 'warning');
    }
    advanceUnmatched();
  };

  const hasFatalError = Boolean(programsState.error) && mainPrograms.length === 0;

  return (
    <MobileShell
      title="Programs"
      topBarTitle="Programs"
      subtitle="Degree programs under your department and their assigned Program Heads."
    >
      <div className={styles.pageStack}>
        <MobileTermPicker fullWidth />

        {!isCurrentTermActive && currentPeriod && (
          <MobileAlert tone="warning">
            Read-only: {currentPeriod.label} is a past term. Switch to the current term to make changes.
          </MobileAlert>
        )}

        {periodId && !loading && !facultyState.error && facultyOptions.length === 0 && (
          <MobileAlert tone="warning">
            No Active faculty yet.{' '}
            <Link to="/dean/faculty" style={{ color: 'inherit', fontWeight: 700 }}>
              Upload the Faculty list
            </Link>{' '}
            first so you can assign Program Heads.
          </MobileAlert>
        )}

        {periodId && !loading && facultyOptions.length > 0 && programsMissingHead.length > 0 && (
          <MobileAlert tone="info">
            <strong>{programsMissingHead.map((p) => p.code).join(', ')}</strong>{' '}
            {programsMissingHead.length === 1 ? 'has' : 'have'} no Program Head yet. Tap Edit on a
            program to assign one.
          </MobileAlert>
        )}

        {notice && (
          <MobileAlert tone={notice.tone === 'error' ? 'error' : notice.tone === 'warning' ? 'warning' : 'success'}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 4 }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </MobileAlert>
        )}

        {/* Toolbar & Search */}
        <section className={`${styles.sectionBlock} ${styles.controlsCard}`} aria-label="Program actions">
          <div className={styles.actionRow}>
            {isCurrentTermActive && (
              <>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  disabled={!periodId}
                  onClick={() => setShowAdd(true)}
                >
                  <Plus size={16} aria-hidden="true" />
                  <span>Add</span>
                </button>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSecondary}`}
                  disabled={!periodId}
                  onClick={() => (programs.length > 0 ? setConfirmUpload(true) : setShowUploadPicker(true))}
                >
                  <Upload size={16} aria-hidden="true" />
                  <span>Bulk Upload</span>
                </button>
                <MobileUndoUploadButton
                  entity="programs"
                  periodId={periodId}
                  disabled={!periodId || !isCurrentTermActive}
                  refreshKey={uploadCount}
                  onUndone={refresh}
                  hideWhenEmpty
                />
              </>
            )}
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={() => setShowArchive(true)}
            >
              <Archive size={16} aria-hidden="true" />
              <span>Archived</span>
            </button>
          </div>

          <div className={styles.searchWrap}>
            <span className={styles.searchIcon} aria-hidden="true">
              <Search size={17} />
            </span>
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Search code, program name, or head…"
              aria-label="Search programs"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className={styles.searchClearBtn}
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </section>

        <div className={styles.metaRow}>
          <span className={styles.metaCount}>
            {loading
              ? 'Loading programs…'
              : `Showing ${visiblePrograms.length} of ${mainPrograms.length} ${
                  mainPrograms.length === 1 ? 'program' : 'programs'
                }`}
          </span>
          <MobileAccessLegendButton />
        </div>

        {loading && <MCardSkeleton count={3} />}

        {!loading && hasFatalError && (
          <div className={styles.stateCard} role="alert">
            <div className={`${styles.stateIcon} ${styles.stateIconError}`}>
              <GraduationCap size={24} aria-hidden="true" />
            </div>
            <h2 className={styles.stateTitle}>Couldn&apos;t load programs</h2>
            <p className={styles.stateText}>{programsState.error?.message || 'The server did not answer.'}</p>
            <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} onClick={refresh}>
              Try again
            </button>
          </div>
        )}

        {!loading && !hasFatalError && visiblePrograms.length === 0 && (
          <div className={styles.stateCard} role="status">
            <div className={styles.stateIcon}>
              <GraduationCap size={24} aria-hidden="true" />
            </div>
            <h2 className={styles.stateTitle}>
              {mainPrograms.length === 0 ? 'No programs yet' : 'No matching programs'}
            </h2>
            <p className={styles.stateText}>
              {mainPrograms.length === 0
                ? 'Add a program or upload the registrar Course list to populate this term.'
                : 'Try clearing your search term.'}
            </p>
          </div>
        )}

        {!loading && !hasFatalError && visiblePrograms.length > 0 && (
          <div className={styles.cardGrid}>
            {visiblePrograms.map((p) => {
              const status = p.status || 'Active';
              const headUnmatched =
                Boolean(p.program_head) &&
                facultyNameSet.size > 0 &&
                !facultyNameSet.has(normalizeFacultyName(p.program_head));
              const canResend =
                isCurrentTermActive &&
                Boolean(p.program_head) &&
                p.access &&
                ['sent', 'expired', 'failed'].includes(p.access.status);
              const hasPos = posProgramIds.has(Number(p.id));

              return (
                <article key={p.id} className={styles.entityCard}>
                  <div className={styles.cardHeader}>
                    <div className={styles.cardTitleGroup}>
                      <h2 className={styles.cardTitle}>{p.name || '—'}</h2>
                    </div>
                    {p.code && <span className={styles.codeBadge}>{p.code}</span>}
                  </div>

                  <div className={styles.chipRow}>
                    <span className={styles.statusPill} style={statusPillStyle('program', status)}>
                      {status}
                    </span>
                    {p.program_head ? (
                      <MobileAccessChip access={p.access} />
                    ) : (
                      <MobileAccessChip access={null} emptyLabel="No Head" />
                    )}
                    {headUnmatched && (
                      <span
                        className={styles.statusPill}
                        style={{ background: '#FFFBEB', color: '#92400E', border: '1px solid #FDE68A' }}
                      >
                        <AlertTriangle size={12} aria-hidden="true" /> Not in faculty list
                      </span>
                    )}
                  </div>

                  <div className={styles.infoList}>
                    <div className={styles.infoRow}>
                      <span className={styles.infoLabel}>Program Head</span>
                      <span className={styles.infoValue}>{p.program_head || 'Unassigned'}</span>
                    </div>
                  </div>

                  <div className={styles.cardFooter}>
                    {isCurrentTermActive && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary}`}
                        style={{ flex: '1 1 92px' }}
                        onClick={() => setEditing(p)}
                      >
                        <Edit3 size={15} aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                    )}

                    {hasPos && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary}`}
                        style={{ flex: '1.4 1 140px' }}
                        onClick={() => setPosProgram(p)}
                      >
                        <FileText size={15} aria-hidden="true" />
                        <span>Program of Study</span>
                      </button>
                    )}

                    {canResend && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary}`}
                        style={{ flex: '1.4 1 140px' }}
                        disabled={Boolean(invitingId)}
                        onClick={() => handleInvite(p)}
                      >
                        {invitingId === p.id ? (
                          <>
                            <MShimmerBar inline tone="dark" width={24} label="Sending…" />
                            <span>Sending…</span>
                          </>
                        ) : (
                          <>
                            <Send size={15} aria-hidden="true" />
                            <span>Resend temp</span>
                          </>
                        )}
                      </button>
                    )}

                    {isCurrentTermActive && (
                      <button
                        type="button"
                        className={styles.iconTouchBtn}
                        style={{
                          color: '#B91C1C',
                          borderColor: '#FECACA',
                          background: '#FEF2F2',
                          width: 44,
                          height: 44,
                        }}
                        aria-label={`Archive ${p.code}`}
                        title="Archive program"
                        onClick={() => setArchiving(p)}
                      >
                        <Archive size={16} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Program Form Sheets */}
      <ProgramFormSheet
        open={showAdd}
        mode="add"
        record={null}
        facultyOptions={facultyOptions}
        onClose={() => setShowAdd(false)}
        onSave={handleAdd}
      />

      <ProgramFormSheet
        open={Boolean(editing)}
        mode="edit"
        record={editing}
        facultyOptions={facultyOptions}
        onClose={() => setEditing(null)}
        onSave={handleEdit}
      />

      {/* Replace Program Head Confirm */}
      <MobileConfirmSheet
        open={Boolean(replaceAsk)}
        title="Replace the Program Head?"
        tone="warning"
        confirmLabel="Replace"
        zIndex={3550}
        onConfirm={() => {
          const r = replaceAsk;
          setReplaceAsk(null);
          if (r) r.resolve(true);
        }}
        onCancel={() => {
          const r = replaceAsk;
          setReplaceAsk(null);
          if (r) r.resolve(false);
        }}
      >
        {replaceAsk && (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
            {replaceAsk.message} A program has one Program Head. The current one loses the Program Head
            role for this program (keeping their other roles) and the new one is emailed.
          </p>
        )}
      </MobileConfirmSheet>

      {/* Archive Confirm */}
      <MobileConfirmSheet
        open={Boolean(archiving)}
        title="Unlist program?"
        tone="danger"
        confirmLabel="Archive"
        busyLabel="Archiving…"
        busy={archiveBusy}
        onConfirm={handleArchiveConfirm}
        onCancel={() => !archiveBusy && setArchiving(null)}
      >
        {archiving && (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
            Move <strong>{archiving.code}</strong> ({archiving.name}) to Archived for this term? You can
            restore it anytime from <strong>Archived</strong>.
          </p>
        )}
      </MobileConfirmSheet>

      {/* Bulk Upload Confirm + Picker + Review */}
      <MobileConfirmSheet
        open={confirmUpload}
        title="Replace program data?"
        tone="warning"
        confirmLabel="Continue to Upload"
        onConfirm={() => {
          setConfirmUpload(false);
          setShowUploadPicker(true);
        }}
        onCancel={() => setConfirmUpload(false)}
      >
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
          Uploading adds new programs and updates existing names for{' '}
          <strong>{currentPeriod ? currentPeriod.label : 'this period'}</strong>; nothing is deleted.
          You&apos;ll preview every row before saving.
        </p>
      </MobileConfirmSheet>

      <MobileUploadPickerSheet
        open={showUploadPicker}
        title="Upload Program List"
        accept=".csv,.xlsx,.xls,.pdf,.png,.jpg,.jpeg"
        hint="Accepts .xlsx, .xls, .csv, .pdf, or PNG/JPG screenshot"
        onClose={() => setShowUploadPicker(false)}
        onSelectFile={(file) => {
          setShowUploadPicker(false);
          setPendingFile(file);
        }}
      />

      <MobileBulkUploadFlow
        file={pendingFile}
        entity="programs"
        periodId={periodId}
        title="Review Program Upload"
        preview={(f, edits) => ProgramsAPI.uploadPreview(f, periodId, edits)}
        commit={(f, _preview, edits) => ProgramsAPI.upload(f, periodId, edits)}
        renderBefore={(d) => <RegistrarSummaryCards programs={d?.programs} />}
        onBack={() => {
          setPendingFile(null);
          setShowUploadPicker(true);
        }}
        onCancel={() => setPendingFile(null)}
        onCommitted={async (result) => {
          setUploadCount((n) => n + 1);
          await refresh();
          if (result && Array.isArray(result.warnings) && result.warnings.length > 0) {
            setUnmatchedReview({ warnings: result.warnings, index: 0 });
          }
        }}
        onUndone={async () => {
          setPendingFile(null);
          setUnmatchedReview(null);
          await refresh();
        }}
      />

      {/* Post-upload Unmatched Faculty Review BottomSheet */}
      {unmatchedReview && (() => {
        const w = unmatchedReview.warnings[unmatchedReview.index];
        if (!w) return null;
        return (
          <BottomSheet
            open
            onClose={advanceUnmatched}
            title={`Unmatched Faculty (${unmatchedReview.index + 1}/${unmatchedReview.warnings.length})`}
            footer={
              <div className={styles.sheetFooterRow}>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnDanger} ${styles.btnFlex}`}
                  onClick={rejectUnmatched}
                >
                  Discard
                </button>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
                  onClick={advanceUnmatched}
                >
                  Keep Row
                </button>
              </div>
            }
          >
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: '#374151' }}>
              The faculty name <strong>&ldquo;{w.program_head}&rdquo;</strong> on{' '}
              <strong>
                {w.code} — {w.name}
              </strong>{' '}
              was not found in the master Faculty list. Keep this program record?
            </p>
          </BottomSheet>
        );
      })()}

      <MobileProgramOfStudySheet
        open={Boolean(posProgram && posState.data?.active?.length > 0)}
        data={posState.data}
        onClose={() => setPosProgram(null)}
      />

      <MobileArchiveSheet
        open={showArchive}
        moduleType="programs"
        onClose={() => setShowArchive(false)}
        onEditStatus={
          isCurrentTermActive
            ? async (row, newStatus) => {
                await ProgramsAPI.update(row.id, { status: newStatus });
                await refresh();
              }
            : null
        }
      />
    </MobileShell>
  );
}

export default function MobileDeanProgramsPage() {
  return (
    <ScopedPeriodProvider>
      <MobileDeanProgramsContent />
    </ScopedPeriodProvider>
  );
}
