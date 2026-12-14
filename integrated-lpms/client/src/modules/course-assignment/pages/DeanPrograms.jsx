import React from "react";
import { Link } from 'react-router-dom';
import { ShowingCount } from '../../../shared/table/DataTable.jsx';
import { Bone } from '../components/LoadingSkeleton.jsx';
import useTermList, { ListError, StaleListNotice } from '../components/useTermList.jsx';
import ProgramsTable from "../components/ProgramsTable.jsx";
import TermBar from "../../../shared/TermBar.jsx";
import AddRecordModal from "../components/AddRecordModal.jsx";
import EditEntityModal from "../components/EditEntityModal.jsx";
import ConfirmModal from "../components/ConfirmModal.jsx";
import ViewArchivedButton from "../components/ViewArchivedButton.jsx";
import UndoUploadButton from "../components/UndoUploadButton.jsx";
import UploadPreviewFlow from "../components/UploadPreviewFlow.jsx";
import DialogShell from "../components/DialogShell.jsx";
import { Search, ArrowUp, ArrowDown, Upload, Plus, Clipboard } from "react-feather";
import syllabusStyles from '../styles/SyllabusSections.module.sass';
import { ProgramsAPI, FacultyAPI, CurriculumDocumentsAPI } from '../services/api.js';
import { ProgramOfStudyViewer } from "../components/ProgramOfStudy.jsx";
import { useProgramOfStudy } from '../services/programOfStudy.js';
import { usePeriod } from '../services/period.jsx';
import { STATUS_OPTIONS, partitionByArchive } from '../services/statusPolicy.js';
import { titleClass, subtitleClass } from '../../../shared/PageTitle.jsx';
import HeaderButton, { HeaderActions } from '../../../shared/HeaderButton.jsx';
import useBusyIds from '../../../shared/useBusyIds.js';

// Strips honorifics so "Dr. Maria Santos" matches "Maria Santos".
// Must mirror normalizeFacultyName in server/controllers/programController.js.
const normalizeFacultyName = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/\b(dr|prof|professor|engr|engineer|atty|mr|mrs|ms|sir|maam|ma'?am)\.?\s+/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();


// The registrar Course list's programs, as the upload will save them: one per
// program, its name, and the registrar codes (ID · Course) under it.
const ACTION_LABEL = { new: 'New', rename: 'Name updated', unchanged: 'No change', skip: 'Not changed' };
const RegistrarProgramsSummary = ({ programs }) => {
  if (!Array.isArray(programs) || !programs.length) return null;
  return (
    <div style={{ margin: '4px 0 14px', border: '1px solid #E2E8F0', borderRadius: 10, background: '#FFFFFF' }}>
      <div style={{ padding: '10px 14px', fontSize: 13, fontWeight: 600, color: '#0F172A', borderBottom: '1px solid #E2E8F0' }}>
        {programs.length} program{programs.length === 1 ? '' : 's'} found
      </div>
      {programs.map((p) => (
        <div key={p.code} style={{ padding: '10px 14px', borderTop: '1px solid #F1F5F9', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
          <strong style={{ minWidth: 64, color: '#0F172A' }}>{p.code}</strong>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ color: '#0F172A', fontSize: 14 }}>{p.name}</div>
            {p.action === 'rename' && p.old_name && <div style={{ fontSize: 12, color: '#64748B' }}>Was: {p.old_name}</div>}
            {p.note && <div style={{ fontSize: 12, color: '#92400E' }}>{p.note}</div>}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {p.registrar.map((x) => (
                <span key={x.course} style={{ fontSize: 12, padding: '2px 8px', borderRadius: 9999, background: '#F8FAFC', border: '1px solid #E2E8F0', color: '#334155' }}>
                  {x.id || '—'} · {x.course}
                </span>
              ))}
            </div>
          </div>
          <span style={{ fontSize: 12, fontWeight: 600, color: p.action === 'new' ? '#047857' : p.action === 'skip' ? '#B91C1C' : '#334155' }}>{ACTION_LABEL[p.action] || p.action}</span>
        </div>
      ))}
    </div>
  );
};

const DeanPrograms = () => {
  const { currentPeriod, isCurrentTermActive } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;

  const [showModal, setShowModal]       = React.useState(false);
  const [showAddModal, setShowAddModal] = React.useState(false);
  const [editingProgram, setEditingProgram] = React.useState(null);
  // The program whose kept Program of Study is open (row menu → View Program of Study).
  const [posProgram, setPosProgram] = React.useState(null);
  const posState = useProgramOfStudy({ programId: posProgram && posProgram.id });
  // Programs with an uploaded Program of Study: only these get "View Program of Study" in their ⋮ menu.
  const [posProgramIds, setPosProgramIds] = React.useState(() => new Set());
  const [confirmUpload, setConfirmUpload]     = React.useState(false);
  // One Program Head per program: replacing one asks first.
  // { message, resolve } while the "Replace X with Y as BSIT Program Head?" question is open.
  const [replaceAsk, setReplaceAsk] = React.useState(null);
  const askReplace = (message) => new Promise((resolve) => setReplaceAsk({ message, resolve }));
  const [selectedFile, setSelectedFile] = React.useState(null);
  // The file under review in the Preview & Confirm overlay. Nothing is written
  // while this is set — the commit only happens on "Confirm & Import".
  const [pendingFile, setPendingFile]   = React.useState(null);
  const [searchQuery, setSearchQuery]   = React.useState('');
  // This term's programs and faculty (the Program Head picker): each shows a skeleton until the terms AND its list
  // have answered; refetches keep the rows on screen until they answer.
  const programsState = useTermList(periodId, (id) => ProgramsAPI.list(id));
  const facultyState = useTermList(periodId, (id) => FacultyAPI.list(id));
  const programsList = programsState.rows;
  const setProgramsList = programsState.setRows;
  const faculty = facultyState.rows;
  // Post-upload review state: { warnings: [{id, code, name, program_head}], index }
  const [unmatchedReview, setUnmatchedReview] = React.useState(null);
  const fileInputRef = React.useRef(null);

  // Bumped on every successful upload so the Undo button re-reads its batch.
  const [uploadCount, setUploadCount]         = React.useState(0);

  const reloadPrograms = programsState.refresh;
  const reloadFaculty = facultyState.refresh;
  const loadPosIds = React.useCallback(() => CurriculumDocumentsAPI.programsWithDocuments()
    .then(setPosProgramIds)
    .catch(() => setPosProgramIds(new Set())), []);
  // Refetch everything; resolves when the lists have answered (the rows stay on screen meanwhile).
  const refresh = React.useCallback(() => {
    loadPosIds();
    return Promise.all([reloadPrograms(), reloadFaculty()]);
  }, [loadPosIds, reloadPrograms, reloadFaculty]);

  // Set of normalized faculty names available for matching the program_head
  // field. Active faculty only — Inactive/Emeritus shouldn't be
  // valid program chairs going forward.
  const facultyNameSet = React.useMemo(() => {
    const s = new Set();
    faculty.forEach((f) => {
      if (f && f.name && (f.status === 'Active' || !f.status)) {
        s.add(normalizeFacultyName(f.name));
      }
    });
    return s;
  }, [faculty]);

  // Dropdown options for the searchable Faculty selector in Add/Edit: every Active
  // faculty member (rank shown as muted secondary text). The faculty list's Role is
  // only a rank (the registrar's list imports everyone as Instructor), so it doesn't
  // decide who may head a program; "Assign Program Head" does, one per program.
  const facultyOptions = React.useMemo(() => (
    faculty
      .filter((f) => f && f.name && (f.status === 'Active' || !f.status))
      .map((f) => ({ value: f.name, label: f.name, sub: f.role || '' }))
  ), [faculty]);

  React.useEffect(() => { loadPosIds(); }, [loadPosIds, periodId]);

  const showTable = programsList.length > 0;
  // This term's programs and faculty are both in (or failed): until then the table shows skeleton rows and the
  // setup notes (which depend on both lists) wait, so nothing flashes "No programs yet" or "No Active faculty".
  const listLoading = programsState.loading || facultyState.loading;
  const listError = programsState.error;

  // Drop whatever is in the picker, so re-opening it never shows a stale file
  // name from a run the user already abandoned.
  const clearPicker = React.useCallback(() => {
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  // Picking a file no longer uploads it — it hands it to the Preview & Confirm
  // overlay. The write happens there, on "Confirm & Import", and not before.
  const handleReviewFile = () => {
    if (!selectedFile) { alert('Please choose a file first'); return; }
    if (!periodId)     { alert('Select an academic period first'); return; }
    setShowModal(false);
    setPendingFile(selectedFile);
  };

  // "Confirm & Import" succeeded — everything the old handleConfirmUpload did
  // after a successful upload happens here instead.
  //
  // The unmatched-head review still runs AFTER the commit, and it has to: it
  // deletes rows by id (ProgramsAPI.remove), so the rows must exist first. The
  // preview now WARNS about the same unmatched heads beforehand, which means the
  // user can usually fix the sheet instead of ever reaching this cleanup.
  const onUploadCommitted = async (result) => {
    await refresh();
    setUploadCount((n) => n + 1);
    clearPicker();
    if (result && Array.isArray(result.warnings) && result.warnings.length > 0) {
      setUnmatchedReview({ warnings: result.warnings, index: 0 });
    }
  };

  // Undone — put the user back where they can pick the RIGHT file.
  const onUploadUndone = async () => {
    await refresh();
    setUploadCount((n) => n + 1);
    setUnmatchedReview(null);
    setPendingFile(null);
    clearPicker();
    setShowModal(true);
  };

  // Review modal action: keep this row (move on to next) or delete it.
  const advanceReview = () => {
    setUnmatchedReview((r) => {
      if (!r) return null;
      const next = r.index + 1;
      if (next >= r.warnings.length) return null;
      return { ...r, index: next };
    });
  };
  const reviewKeep   = () => advanceReview();
  const reviewReject = async () => {
    if (!unmatchedReview) return;
    const w = unmatchedReview.warnings[unmatchedReview.index];
    try { await ProgramsAPI.remove(w.id); } catch (e) { alert('Delete failed: ' + e.message); }
    await refresh();
    advanceReview();
  };

  // Result line for account actions: { text, tone }.
  const [notice, setNotice] = React.useState(null);
  // Per row: only the account being created / emailed shows "Sending…"; the other rows stay usable.
  const invites = useBusyIds();
  React.useEffect(() => {
    if (!notice) return undefined;
    const id = setTimeout(() => setNotice(null), 10000);
    return () => clearTimeout(id);
  }, [notice]);

  // Send new temporary password to the row's Program Head (Dean only, until they sign in).
  const onInvite = (row) => invites.run(row.id, async () => {
    try {
      const r = await ProgramsAPI.sendTempPassword(row.id);
      setNotice({ text: r.message, tone: r.mail && ['sent', 'captured'].includes(r.mail.status) ? 'ok' : 'warn' });
    } catch (err) {
      setNotice({ text: err.message || 'Could not send the email.', tone: [409, 429].includes(err.status) ? 'warn' : 'error' });
    } finally {
      refresh();
    }
  });

  const onAddProgram = async (record) => {
    const created = await ProgramsAPI.create({
      code: record.code,
      name: record.name,
      program_head: record.program_head,
      status: record.status || 'Active',
    }, periodId);
    if (created && created.message) setNotice({ text: created.message, tone: 'ok' });
    await refresh();
    setUploadCount((n) => n + 1);   // a manual add is undoable too
  };

  const onSaveEdit = async (patch) => {
    setProgramsList((prev) => prev.map((r) => r.id === editingProgram.id ? { ...r, ...patch } : r));
    try {
      let saved;
      try {
        saved = await ProgramsAPI.update(editingProgram.id, patch);
      } catch (err) {
        // The program already has a Program Head: the server asks before replacing them.
        if (err.status !== 409 || err.code !== 'REPLACE_PROGRAM_HEAD') throw err;
        const ok = await askReplace(err.message);
        if (!ok) throw new Error('The Program Head was not changed.');
        saved = await ProgramsAPI.update(editingProgram.id, { ...patch, confirm_replace: true });
      }
      setProgramsList((prev) => prev.map((r) => r.id === editingProgram.id ? { ...r, ...saved } : r));
      if (saved && saved.message) setNotice({ text: saved.message, tone: 'ok' });
      await refresh();
    } catch (err) {
      await refresh();
      throw err;
    }
  };


  // Edit-status handler for the program archive (Active only).
  const onEditStatus = React.useCallback(async (row, newStatus) => {
    await ProgramsAPI.update(row.id, { status: newStatus });
    await refresh();
  }, [refresh]);

  // "⋯" menu → pick the archive status to move the row to the Archive.
  const onArchiveRow = React.useCallback(
    (row, status) => onEditStatus(row, status),
    [onEditStatus],
  );

  const visiblePrograms = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const rows = q
      ? programsList.filter((p) => [p.code, p.name, p.program_head].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)))
      : programsList.slice();
    // Sorting is handled by the table's column headers; here we only filter
    // and drop archived rows. Unlisted programs move to the global Archive.
    return partitionByArchive(rows, 'program').main;
  }, [programsList, searchQuery]);

  return (
    <div style={{ background: '#FFFFFF', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h1 className={titleClass}>Programs</h1>
        <HeaderActions>
          {showTable && isCurrentTermActive && <HeaderButton variant="primary" onClick={() => setShowAddModal(true)} icon={<Plus />} title="Add a program" aria-label="Add a program">Add</HeaderButton>}
          <HeaderButton variant={showTable && isCurrentTermActive ? 'secondary' : 'primary'} onClick={() => { if (programsList.length > 0) { setConfirmUpload(true); } else { setShowModal(true); } }} disabled={!periodId || !isCurrentTermActive} icon={<Upload />} title="Bulk upload the program list" aria-label="Bulk upload the program list">Bulk Upload</HeaderButton>
          <UndoUploadButton entity="programs" periodId={periodId} disabled={!periodId || !isCurrentTermActive} refreshKey={uploadCount} onUndone={refresh} />
        </HeaderActions>
      </div>

      {!isCurrentTermActive && currentPeriod && (
        <div style={{ marginBottom: 12, padding: '10px 14px', background: '#FEF3C7', border: '1px solid #FCD34D', borderRadius: 8, color: '#92400E', fontSize: 13, lineHeight: '1.4' }}>
          <strong>Read-only:</strong> {currentPeriod.label} is not the current term. Switch to the current term to make changes.
        </div>
      )}

      {notice && (
        <div role="status" style={{ ...(notice.tone === 'error' ? { background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B' } : notice.tone === 'warn' ? { background: '#FEF3C7', border: '1px solid #FCD34D', color: '#92400E' } : { background: '#F0FDF4', border: '1px solid #BBF7D0', color: '#166534' }), marginBottom: 12, padding: '10px 14px', borderRadius: 8, fontSize: 13, lineHeight: '1.4', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontSize: 16, lineHeight: 1 }}>×</button>
        </div>
      )}

      {/* Top toolbar — Current Term (left), View Archived (far right). */}
      <TermBar compact right={<>
        <ViewArchivedButton moduleType="programs" onEditStatus={onEditStatus} />
      </>} />

      {/* Setup order: Faculty list → Programs → one Program Head per program. */}
      {periodId && !listLoading && !facultyState.error && facultyOptions.length === 0 && (
        <div role="note" style={{ marginBottom: 12, padding: '10px 14px', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, color: '#92400E', fontSize: 13 }}>
          No Active faculty yet. <Link to="/dean/faculty" style={{ color: '#92400E', fontWeight: 600 }}>Upload the Faculty list</Link> first: each program's Program Head is chosen from it.
        </div>
      )}
      {periodId && !listLoading && facultyOptions.length > 0 && programsList.some((p) => p.status === 'Active' && !p.program_head) && (
        <div role="note" style={{ marginBottom: 12, padding: '10px 14px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, color: '#334155', fontSize: 13 }}>
          {programsList.filter((p) => p.status === 'Active' && !p.program_head).map((p) => p.code).join(', ')} {programsList.filter((p) => p.status === 'Active' && !p.program_head).length === 1 ? 'has' : 'have'} no Program Head yet: Edit the program and choose one (one per program). Their Program Head can then set up Course Offerings.
        </div>
      )}

      {/* Filter bar — search, left-aligned above the table. */}
      {listLoading && (
        <div aria-hidden="true" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Bone w={360} h={40} style={{ borderRadius: 9999 }} />
          <Bone w={110} h={12} />
        </div>
      )}
      {showTable && listError && <StaleListNotice what="the programs" onRetry={refresh} />}
      {showTable && (
        <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div className={syllabusStyles['section-select']} style={{ display: 'flex', alignItems: 'center', padding: '6px 12px', height: 40, borderRadius: 9999, background: 'transparent', border: '1px solid #D1D5DB', flex: '0 1 360px', minWidth: 220, maxWidth: 420 }}>
            <Search size={16} style={{ marginRight: 8, color: '#374151' }} />
            <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search by code, name, or faculty" style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 14 }} />
          </div>
          <ShowingCount count={visiblePrograms.length} noun="programs" singular="program" />
        </div>
      )}

      {(showTable || listLoading) && (
        <ProgramsTable
          loading={listLoading}
          programs={visiblePrograms}
          onEdit={isCurrentTermActive ? (p) => setEditingProgram(p) : undefined}
          onArchive={isCurrentTermActive ? onArchiveRow : undefined}
          onViewProgramOfStudy={(p) => setPosProgram(p)}
          hasProgramOfStudy={(p) => posProgramIds.has(Number(p.id))}
          facultyNameSet={facultyNameSet}
          normalizeFacultyName={normalizeFacultyName}
          showAccess
          onInvite={isCurrentTermActive ? onInvite : undefined}
          isInviting={invites.isBusy}
        />
      )}

      {!showTable && !listLoading && listError && <ListError what="the programs" error={listError} onRetry={refresh} />}

      {!showTable && !listLoading && !listError && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <div style={{ width: 100, height: 100, borderRadius: 16, background: '#F3F4F6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Clipboard size={48} color="#9CA3AF" />
          </div>
          <div style={{ fontSize: 18, fontWeight: 600, color: '#18191A' }}>No programs yet</div>
          <div style={{ color: '#6B7280', textAlign: 'center', maxWidth: 420, fontSize: 14, lineHeight: '1.5' }}>{periodId ? ('Upload a program list for ' + (currentPeriod ? currentPeriod.label : 'this period') + ' to get started.') : 'Select an academic period to begin.'}</div>
        </div>
      )}

      {showAddModal && (
        <AddRecordModal
          title="Add Program"
          fields={[
            { key: 'code', label: 'Code', required: true, placeholder: 'e.g. BSIT' },
            { key: 'name', label: 'Name', required: true, placeholder: 'e.g. Bachelor of Science in Information Technology' },
            { key: 'program_head', label: 'Program Head', type: 'searchable-select',
              options: facultyOptions, placeholder: 'Search active faculty…' },
            // No Status: a new program is Active (onAddProgram sends it); Edit changes it.
          ]}
          onSubmit={onAddProgram}
          onClose={() => setShowAddModal(false)}
        />
      )}

      {editingProgram && (
        <EditEntityModal
          key={'prog-edit-' + editingProgram.id}
          title="Edit program"
          termLabel={currentPeriod ? currentPeriod.label : undefined}
          width="min(520px, 94vw)"
          columns={2}
          fields={[
            { key: 'code', label: 'Code', required: true, colSpan: 1 },
            { key: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS.program, colSpan: 1 },
            { key: 'name', label: 'Name', required: true, colSpan: 2 },
            { key: 'program_head', label: 'Program Head', optional: true, type: 'searchable-select',
              options: facultyOptions, placeholder: 'Search active faculty…', colSpan: 2 },
          ]}
          record={editingProgram}
          onSave={onSaveEdit}
          onClose={() => setEditingProgram(null)}
        />
      )}

      {/* Per-row review of upload warnings (Yes = keep, flagged; No = delete). */}
      {unmatchedReview && (() => {
        const w = unmatchedReview.warnings[unmatchedReview.index];
        if (!w) return null;
        return (
          <>
            <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 60 }} />
            <div role="dialog" aria-modal="true" style={{ position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: 'min(480px, 92vw)', background: '#FFFFFF', borderRadius: 12, zIndex: 61, padding: 24, boxShadow: '0 18px 50px rgba(0,0,0,0.25)' }}>
              <div style={{ fontSize: 18, fontWeight: 600, color: '#18191A', marginBottom: 8 }}>
                Unmatched Faculty — Row {unmatchedReview.index + 1} of {unmatchedReview.warnings.length}
              </div>
              <div style={{ fontSize: 14, color: '#374151', lineHeight: '1.5', marginBottom: 16 }}>
                The Faculty Name <strong>"{w.program_head}"</strong> on program <strong>{w.code} — {w.name}</strong> was not found in the master Faculty list.
                Do you still wish to insert this program record into the table?
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button onClick={reviewReject} style={{ height: 40, padding: '0 18px', background: '#FFFFFF', border: '1px solid #B91C1C', color: '#B91C1C', borderRadius: 8, cursor: 'pointer', fontWeight: 500 }}>No, discard</button>
                <button onClick={reviewKeep} style={{ height: 40, padding: '0 18px', background: '#18191A', color: '#FFFFFF', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 500 }}>Yes, keep</button>
              </div>
            </div>
          </>
        );
      })()}

      <ConfirmModal
        open={!!replaceAsk}
        title="Replace the Program Head?"
        message={replaceAsk ? replaceAsk.message + ' A program has one Program Head. The current one loses the Program Head role for this program (and keeps their other roles); the new one is emailed.' : ''}
        confirmLabel="Replace"
        onConfirm={() => { const r = replaceAsk; setReplaceAsk(null); if (r) r.resolve(true); }}
        onCancel={() => { const r = replaceAsk; setReplaceAsk(null); if (r) r.resolve(false); }}
      />

      <ConfirmModal
        open={confirmUpload}
        title="Replace program data?"
        message={'Uploading a file adds new programs and updates the names of existing ones for ' + (currentPeriod ? currentPeriod.label : 'this period') + '; nothing is deleted. You\'ll review the file before anything is saved. Proceed?'}
        confirmLabel="Continue to upload"
        onConfirm={() => { setConfirmUpload(false); setShowModal(true); }}
        onCancel={() => setConfirmUpload(false)}
      />


      <DialogShell
        open={showModal}
        onBackdropClick={() => setShowModal(false)}
        ariaLabel="Upload Program List"
        panelStyle={{ width: 600, maxWidth: '94vw', padding: 24, background: '#FFFFFF', borderRadius: 10, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 10px 30px rgba(0,0,0,0.15)' }}
      >
            <div style={{ fontSize: 20, fontWeight: 600 }}>Upload Program List</div>
            <div onClick={() => fileInputRef.current && fileInputRef.current.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) setSelectedFile(f); }} style={{ border: '2px dashed #D1D5DB', borderRadius: 8, padding: 28, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <Upload size={36} color="#9CA3AF" />
              <div style={{ fontWeight: 600, color: '#18191A' }}>{selectedFile ? selectedFile.name : 'Drag & drop file here'}</div>
              <div style={{ color: '#6B7280', fontSize: 13 }}>Upload .xlsx, .xls, .csv, .pdf, or a PNG/JPG screenshot</div>
              <input type="file" ref={fileInputRef} accept=".csv,.xlsx,.xls,.pdf,.png,.jpg,.jpeg" onChange={(e) => { const f = e.target.files && e.target.files[0]; if (f) setSelectedFile(f); }} style={{ display: 'none' }} />
            </div>
            <div style={{ color: '#6B7280', fontSize: 13, lineHeight: 1.5 }}>
              The registrar system's <strong>Course</strong> list (No. | ID | Course | Description), a screenshot is fine, or the program template (Code, Name).
              One program is made per program, not per row; its IDs and Course codes (OB, BSIT-4) are kept under it. Program Heads are not part of the upload: assign them on each program.
              You'll see exactly what's in the file, and what would fail, before anything is saved.
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <button onClick={() => { clearPicker(); setShowModal(false); }} style={{ flex: 1, height: 40, background: '#FFFFFF', border: '1px solid #18191A', borderRadius: 8, color: '#18191A', cursor: 'pointer', fontWeight: 500 }}>Cancel</button>
              <button disabled={!selectedFile} onClick={handleReviewFile} style={{ flex: 1, height: 40, background: '#18191A', border: 'none', borderRadius: 8, color: '#FFFFFF', cursor: selectedFile ? 'pointer' : 'not-allowed', fontWeight: 500, opacity: selectedFile ? 1 : 0.6 }}>Review file</button>
            </div>
      </DialogShell>

      {/* Preview & Confirm, then the 30-second undo toast. The unmatched-head
          review still fires after the commit, from onUploadCommitted. */}
      <UploadPreviewFlow
        file={pendingFile}
        entity="programs"
        periodId={periodId}
        title="Upload Program List"
        preview={(f, edits) => ProgramsAPI.uploadPreview(f, periodId, edits)}
        commit={(f, _preview, edits) => ProgramsAPI.upload(f, periodId, edits)}
        fileKindHint="Check that the file is a .xlsx, .xls, .csv or .pdf list, or a clear PNG/JPG screenshot of it, then try again."
        onBack={() => { setPendingFile(null); setShowModal(true); }}
        onCancel={() => { setPendingFile(null); clearPicker(); }}
        onCommitted={onUploadCommitted}
        onUndone={onUploadUndone}
        renderBefore={(d) => <RegistrarProgramsSummary programs={d && d.programs} />}
      />

      {/* The program's kept Program of Study (the menu item only exists when one was uploaded). */}
      {posProgram && posState.data && posState.data.active.length > 0 && (
        <ProgramOfStudyViewer data={posState.data} onClose={() => setPosProgram(null)} />
      )}
    </div>
  );
};

export default DeanPrograms;
