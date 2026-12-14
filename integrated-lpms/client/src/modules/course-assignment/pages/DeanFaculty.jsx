import React from "react";
import { ShowingCount } from '../../../shared/table/DataTable.jsx';
import { Bone } from '../components/LoadingSkeleton.jsx';
import useTermList, { ListError, StaleListNotice } from '../components/useTermList.jsx';
import FacultyTable from "../components/FacultyTable.jsx";
import FacultyDetailModal from "../components/FacultyDetailModal.jsx";
import TermBar from "../../../shared/TermBar.jsx";
import EditEntityModal from "../components/EditEntityModal.jsx";
import ConfirmModal from "../components/ConfirmModal.jsx";
import ReconciliationModal from "../components/ReconciliationModal.jsx";
import ViewArchivedButton from "../components/ViewArchivedButton.jsx";
import UndoUploadButton from "../components/UndoUploadButton.jsx";
import UploadPreviewFlow from "../components/UploadPreviewFlow.jsx";
import DialogShell from "../components/DialogShell.jsx";
import { Search, Upload, Plus, Clipboard, ChevronDown, Check, Users, X } from "react-feather";
import syllabusStyles from '../styles/SyllabusSections.module.sass';
import { FacultyAPI } from '../services/api.js';
import { usePeriod } from '../services/period.jsx';
import { STATUS_OPTIONS, partitionByArchive } from '../services/statusPolicy.js';
import { titleClass, subtitleClass } from '../../../shared/PageTitle.jsx';
import HeaderButton, { HeaderActions } from '../../../shared/HeaderButton.jsx';
import { emailFromName } from '../../../shared/emailFromName.js';
import useBusyIds from '../../../shared/useBusyIds.js';
import CreateMissingAccountsDialog, { missingAccountRows } from '../components/CreateMissingAccountsDialog.jsx';
import { ImportAccountsSummary, MissingAccountsBanner } from '../components/AccountsBanners.jsx';


// The upload's own line under the success toast: how many accounts are
// parked until they have a course (nothing is emailed yet).
const uploadNote = (result) => {
  const n = result && result.invitations ? Number(result.invitations.waiting) || 0 : 0;
  if (!n) return null;
  return n + (n === 1 ? ' account ready. They\'ll be invited when they\'re assigned a course.' : ' accounts ready. They\'ll be invited when they\'re assigned a course.');
};

const DeanFaculty = () => {
  const { currentPeriod, isCurrentTermActive } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;

  const [showModal, setShowModal]             = React.useState(false);
  const [showAddModal, setShowAddModal]       = React.useState(false);
  const [editingFaculty, setEditingFaculty]   = React.useState(null);
  // True when Edit was opened from the View modal (so we show a "back to
  // View" arrow); false when opened straight from the row.
  const [editFromView, setEditFromView]       = React.useState(false);
  const [confirmUpload, setConfirmUpload]     = React.useState(false);
  const [recon, setRecon]                     = React.useState(null);   // { missing: [] }
  const [selectedFile, setSelectedFile]       = React.useState(null);
  // The file under review in the Preview & Confirm overlay. Nothing is written
  // while this is set — the commit only happens on "Confirm & Import".
  const [pendingFile, setPendingFile]         = React.useState(null);
  const [searchQuery, setSearchQuery]         = React.useState('');
  const [showDetailModal, setShowDetailModal] = React.useState(false);
  const [selectedFaculty, setSelectedFaculty] = React.useState(null);
  const [roleFilter, setRoleFilter]           = React.useState(null);
  const [roleMenuOpen, setRoleMenuOpen]       = React.useState(false);
  // This term's faculty: skeleton until the terms AND this list have answered; refetches keep the rows on screen.
  const facultyList = useTermList(periodId, (id) => FacultyAPI.list(id));
  const faculty = facultyList.rows;
  const setFaculty = facultyList.setRows;
  const refresh = facultyList.refresh;
  // Bumped on every successful upload so the Undo button re-reads its batch.
  const [uploadCount, setUploadCount]         = React.useState(0);
  // Resend account details: the row being sent and the result line ("New temporary password emailed to …").
  // Per row: only the account being emailed shows "Sending…"; the other rows stay usable.
  const invites = useBusyIds();
  // Create missing accounts (faculty from older lists without one) and the last upload's account summary.
  const [showCreateMissing, setShowCreateMissing] = React.useState(false);
  const [lastImport, setLastImport] = React.useState(null);
  const [notice, setNotice]                   = React.useState(null);   // { text, tone: 'ok' | 'warn' | 'error' }
  const fileInputRef = React.useRef(null);

  // Drop whatever is in the picker, so re-opening it never shows a stale file
  // name from a run the user already abandoned.
  const clearPicker = React.useCallback(() => {
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  // The result line goes away on its own.
  React.useEffect(() => {
    if (!notice) return undefined;
    const id = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(id);
  }, [notice]);

  const showTable = faculty.length > 0;
  const listLoading = facultyList.loading;
  const listError = facultyList.error;

  const handleViewFaculty = (f) => {
    setSelectedFaculty(f);
    setShowDetailModal(true);
  };

  // Picking a file no longer uploads it — it hands it to the Preview & Confirm
  // overlay. The write happens there, on "Confirm & Import", and not before.
  const handleReviewFile = () => {
    if (!selectedFile) { alert('Please choose a file first'); return; }
    if (!periodId)     { alert('Select an academic period first'); return; }
    setShowModal(false);
    setPendingFile(selectedFile);
  };

  // "Confirm & Import" succeeded — the rows are in. Everything the old
  // handleConfirmUpload did after a successful upload happens here instead.
  const onUploadCommitted = async (result) => {
    // Reconciliation opens FIRST, synchronously — Preview & Confirm calls this at
    // the end of its exit and unmounts as soon as it returns, so a dialog raised
    // after an `await` would mount a round-trip later, with the shared backdrop
    // already fading. Set the incoming dialog's state before anything async.
    // Smart-sync: anyone already in the DB but not in the new file gets retired.
    if (result && Array.isArray(result.missing) && result.missing.length > 0) {
      setRecon({ missing: result.missing });
    }
    if (result && result.batch_id) setLastImport({ batchId: result.batch_id });
    clearPicker();
    await refresh();
    setUploadCount((n) => n + 1);
  };

  // Undone — put the user back where they can pick the RIGHT file.
  const onUploadUndone = async () => {
    setLastImport(null);
    await refresh();
    setUploadCount((n) => n + 1);
    setRecon(null);
    setPendingFile(null);
    clearPicker();
    setShowModal(true);
  };

  // Reconciliation: mark the chosen missing faculty as Inactive (archived).
  const onReconConfirm = async (idsToInactivate) => {
    if (idsToInactivate.length > 0) {
      await FacultyAPI.inactivateMany(idsToInactivate);
      await refresh();
    }
    setRecon(null);
  };

  const onAddFaculty = async (record) => {
    const created = await FacultyAPI.create({ ...record, status: 'Active' }, periodId);
    if (!String(record.email || '').trim()) {
      setNotice({ text: `${record.name} was added without an email address, so no LPMS account was made and nothing was emailed. Add their email in Edit, then use Create account.`, tone: 'warn' });
    } else if (created && created.message) {
      const ok = !created.account || !created.account.mail || ['sent', 'captured'].includes(created.account.mail.status);
      setNotice({ text: created.message, tone: ok ? 'ok' : 'warn' });
    }
    await refresh();
    setUploadCount((n) => n + 1);   // a manual add is undoable too
  };

  const onSaveEdit = async (patch) => {
    setFaculty((prev) => prev.map((r) => r.id === editingFaculty.id ? { ...r, ...patch } : r));
    try {
      const saved = await FacultyAPI.update(editingFaculty.id, patch);
      setFaculty((prev) => prev.map((r) => r.id === editingFaculty.id ? { ...r, ...saved } : r));
      if (saved && saved.message) setNotice({ text: saved.message, tone: 'warn' });
    } catch (err) {
      await refresh();
      throw err;
    }
  };

  // Create account (kind 'create') or Send new temporary password (kind 'resend') for one row.
  const onInvite = (row, kind) => invites.run(row.id, async () => {
    try {
      const r = kind === 'resend' ? await FacultyAPI.sendTempPassword(row.id) : await FacultyAPI.invite(row.id);
      const sent = r.mail ? ['sent', 'captured'].includes(r.mail.status) : !(r.access && r.access.status === 'failed');
      setNotice({ text: r.message, tone: sent ? 'ok' : 'warn' });
      await refresh();
    } catch (err) {
      setNotice({ text: err.message || 'Could not send the email.', tone: [409, 429].includes(err.status) ? 'warn' : 'error' });
    }
  });

  // This term's listed faculty (not the archived ones), and those of them still without an account.
  const termFaculty = React.useMemo(() => partitionByArchive(faculty, 'faculty').main, [faculty]);
  const missingCount = React.useMemo(() => missingAccountRows('faculty', termFaculty).length, [termFaculty]);
  // As each account is done its row's Access changes at once; the list is refetched when the dialog closes.
  const setRowAccess = React.useCallback((id, access) => {
    setFaculty((rows) => rows.map((f) => (Number(f.id) === Number(id) ? { ...f, access } : f)));
  }, [setFaculty]);


  // Edit-status handler: "Set Active" from View Archived, or archiving a row.
  // Making a Lead Inactive unassigns their current-term courses (server side).
  const onEditStatus = React.useCallback(async (row, newStatus) => {
    const saved = await FacultyAPI.update(row.id, { status: newStatus });
    if (saved && saved.message) setNotice({ text: saved.message, tone: 'warn' });
    await refresh();
  }, [refresh]);

  // "⋯" menu → pick the archive status to move the row to the Archive.
  const onArchiveRow = React.useCallback(
    (row, status) => onEditStatus(row, status),
    [onEditStatus],
  );

  const visibleFaculty = React.useMemo(() => {
    const rows = faculty.filter((f) =>
      (!roleFilter || f.role === roleFilter) &&
      (!searchQuery
        || (f.name || '').toLowerCase().includes(searchQuery.toLowerCase())
        || (f.faculty_no || '').toLowerCase().includes(searchQuery.toLowerCase())
        || (f.department || '').toLowerCase().includes(searchQuery.toLowerCase()))
    );
    // Sorting is handled by the table's column headers; here we only filter
    // and drop archived statuses (Emeritus / Inactive) to the global Archive.
    return partitionByArchive(rows, 'faculty').main;
  }, [faculty, roleFilter, searchQuery]);

  const noticeStyle = notice && notice.tone === 'error'
    ? { background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B' }
    : notice && notice.tone === 'warn'
      ? { background: '#FEF3C7', border: '1px solid #FCD34D', color: '#92400E' }
      : { background: '#F0FDF4', border: '1px solid #BBF7D0', color: '#166534' };

  return (
    <div style={{ background: '#FFFFFF', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h1 className={titleClass}>Faculty</h1>
        <HeaderActions>
          {showTable && isCurrentTermActive && <HeaderButton variant="primary" onClick={() => setShowAddModal(true)} icon={<Plus />} title="Add a faculty member" aria-label="Add a faculty member">Add</HeaderButton>}
          <HeaderButton variant={showTable && isCurrentTermActive ? 'secondary' : 'primary'} onClick={() => { if (faculty.length > 0) { setConfirmUpload(true); } else { setShowModal(true); } }} disabled={!periodId || !isCurrentTermActive} icon={<Upload />} title="Bulk upload the faculty list" aria-label="Bulk upload the faculty list">Bulk Upload</HeaderButton>
          <UndoUploadButton entity="faculty" periodId={periodId} disabled={!periodId || !isCurrentTermActive} refreshKey={uploadCount} onUndone={refresh} />
        </HeaderActions>
      </div>

      {!isCurrentTermActive && currentPeriod && (
        <div style={{ marginBottom: 12, padding: '10px 14px', background: '#FEF3C7', border: '1px solid #FCD34D', borderRadius: 8, color: '#92400E', fontSize: 13, lineHeight: '1.4' }}>
          <strong>Read-only:</strong> {currentPeriod.label} is not the current term. Switch to the current term to make changes.
        </div>
      )}

      {notice && (
        <div role="status" style={{ ...noticeStyle, marginBottom: 12, padding: '10px 14px', borderRadius: 8, fontSize: 13, lineHeight: '1.4', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', display: 'inline-flex' }}><X size={14} /></button>
        </div>
      )}

      {lastImport && (
        <ImportAccountsSummary batchId={lastImport.batchId} noun="faculty members" onChange={refresh} onDismiss={() => setLastImport(null)} />
      )}
      {showTable && isCurrentTermActive && (
        <MissingAccountsBanner count={missingCount} person="faculty member" people="faculty members" onCreate={() => setShowCreateMissing(true)} />
      )}

      {/* Top toolbar — Current Term (left), View Archived (far right). */}
      <TermBar compact right={<>
        <ViewArchivedButton moduleType="faculty" onEditStatus={onEditStatus} />
      </>} />

      {/* Filter bar — search beside the role filter, left-aligned. */}
      {listLoading && (
        <div aria-hidden="true" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Bone w={360} h={40} style={{ borderRadius: 9999 }} />
          <Bone w={170} h={40} style={{ borderRadius: 9999 }} />
          <Bone w={110} h={12} />
        </div>
      )}
      {showTable && listError && <StaleListNotice what="the faculty list" onRetry={refresh} />}
      {showTable && (
        <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div className={syllabusStyles['section-select']} style={{ display: 'flex', alignItems: 'center', padding: '6px 12px', height: 40, borderRadius: 9999, background: 'transparent', border: '1px solid #D1D5DB', flex: '0 1 360px', minWidth: 220, maxWidth: 420 }}>
            <Search size={16} style={{ marginRight: 8, color: '#374151' }} />
            <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search by name, Faculty ID or department" style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 14 }} />
          </div>
          {/* Role filter — pill dropdown matching the year-filter look. */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setRoleMenuOpen((v) => !v)}
              onFocus={(e) => { e.currentTarget.style.boxShadow = '0 0 0 3px rgba(24,25,26,0.15)'; }}
              onBlur={(e) => { e.currentTarget.style.boxShadow = 'none'; }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 40, padding: '0 14px', borderRadius: 9999, border: '1px solid #D1D5DB', background: '#FFFFFF', fontSize: 14, cursor: 'pointer', outline: 'none', whiteSpace: 'nowrap' }}
            >
              <Users size={16} color="#6B7280" />
              <span style={{ color: '#6B7280', fontWeight: 500 }}>Role:</span>
              <span style={{ color: '#18191A', fontWeight: 600 }}>{roleFilter || 'All Roles'}</span>
              <ChevronDown size={16} color="#6B7280" style={{ marginLeft: 2 }} />
            </button>
            {roleMenuOpen && (
              <>
                <div onClick={() => setRoleMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 4 }} />
                <div style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, minWidth: 220, background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: 6, zIndex: 5 }}>
                  {['', 'Dean', 'Program Head', 'Professor', 'Associate Professor', 'Assistant Professor', 'Instructor'].map((r) => {
                    const active = (roleFilter || '') === r;
                    return (
                      <button
                        key={r || 'all'}
                        type="button"
                        onClick={() => { setRoleFilter(r || null); setRoleMenuOpen(false); }}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, width: '100%', textAlign: 'left', border: 'none', borderRadius: 6, padding: '8px 10px', outline: 'none', cursor: 'pointer', background: active ? '#18191A' : 'transparent', color: active ? '#FFFFFF' : '#374151', fontSize: 14, fontWeight: active ? 600 : 500 }}
                      >
                        <span>{r || 'All Roles'}</span>
                        {active && <Check size={15} color="#FFFFFF" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          <ShowingCount count={visibleFaculty.length} noun="faculty" singular="faculty" />
        </div>
      )}

      {(showTable || listLoading) && (
        <FacultyTable
          loading={listLoading}
          faculty={visibleFaculty}
          onView={handleViewFaculty}
          onEdit={isCurrentTermActive ? (f) => { setEditFromView(false); setEditingFaculty(f); } : undefined}
          onArchive={isCurrentTermActive ? onArchiveRow : undefined}
          onInvite={isCurrentTermActive ? onInvite : undefined}
          isInviting={invites.isBusy}
          showAccess
          hideDepartment={true}
        />
      )}

      {!showTable && !listLoading && listError && <ListError what="the faculty list" error={listError} onRetry={refresh} />}

      {!showTable && !listLoading && !listError && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <div style={{ width: 100, height: 100, borderRadius: 16, background: '#F3F4F6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Clipboard size={48} color="#9CA3AF" />
          </div>
          <div style={{ fontSize: 18, fontWeight: 600, color: '#18191A' }}>No faculty yet</div>
          <div style={{ color: '#6B7280', textAlign: 'center', maxWidth: 420, fontSize: 14, lineHeight: '1.5' }}>{periodId ? ('Upload a faculty list for ' + (currentPeriod ? currentPeriod.label : 'this period') + ' to get started.') : 'Select an academic period to begin.'}</div>
        </div>
      )}

      {showAddModal && (
        // Reuses EditEntityModal so "Add Faculty" shares the exact 2-column
        // layout as "Edit Faculty" (two fields per row).
        <EditEntityModal
          title="Add Faculty"
          columns={2}
          width="min(640px, 94vw)"
          fields={[
            { key: 'name', label: 'Name', required: true, placeholder: 'e.g. Maria Santos', colSpan: 1 },
            { key: 'faculty_no', label: 'Faculty ID', required: true, placeholder: 'Official Faculty ID', colSpan: 1 },
            // A new faculty member is Active (no Status here; Edit and the row menu change it).
            // Role starts as Instructor (as in an upload); the Dean can change it.
            { key: 'role', label: 'Role', required: true, type: 'select', options: ['Dean', 'Program Head', 'Professor', 'Associate Professor', 'Assistant Professor', 'Instructor'], colSpan: 1 },
            // Filled from the name as firstname.surname@unc.edu.ph; can be edited.
            { key: 'email', label: 'Email Address', type: 'email', placeholder: 'firstname.surname@unc.edu.ph', colSpan: 1, deriveFrom: 'name', derive: (name) => emailFromName(name) },
            // Sex, Birthdate and Contact Number are no longer asked (kept in the database).
          ]}
          record={{ role: 'Instructor' }}
          onSave={onAddFaculty}
          onClose={() => setShowAddModal(false)}
        />
      )}

      <DialogShell
        open={showModal}
        onBackdropClick={() => setShowModal(false)}
        ariaLabel="Upload Faculty List"
        panelStyle={{ width: 600, maxWidth: '94vw', padding: 24, background: '#FFFFFF', borderRadius: 10, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 10px 30px rgba(0,0,0,0.15)' }}
      >
            <div style={{ fontSize: 20, fontWeight: 600 }}>Upload Faculty List</div>
            <div onClick={() => fileInputRef.current && fileInputRef.current.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) setSelectedFile(f); }} style={{ border: '2px dashed #D1D5DB', borderRadius: 8, padding: 28, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <Upload size={36} color="#9CA3AF" />
              <div style={{ fontWeight: 600, color: '#18191A' }}>{selectedFile ? selectedFile.name : 'Drag & drop file here'}</div>
              <div style={{ color: '#6B7280', fontSize: 13 }}>Upload .xlsx, .xls, .csv, .pdf, or a PNG/JPG screenshot</div>
              <input type="file" ref={fileInputRef} accept=".csv,.xlsx,.xls,.pdf,.png,.jpg,.jpeg" onChange={(e) => { const f = e.target.files && e.target.files[0]; if (f) setSelectedFile(f); }} style={{ display: 'none' }} />
            </div>
            <div style={{ color: '#6B7280', fontSize: 13, lineHeight: 1.5 }}>
              The registrar's faculty list (Faculty ID | Faculty Name) is enough, a screenshot is fine; Role, Email and the rest are optional.
              A missing email is formed as firstname.surname@unc.edu.ph and marked <strong>generated</strong>: you can change it, and the Role (Instructor), before Confirm.
              You'll see exactly what's in the file, and what would fail, before anything is saved.
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <button onClick={() => { clearPicker(); setShowModal(false); }} style={{ flex: 1, height: 40, background: '#FFFFFF', border: '1px solid #18191A', borderRadius: 8, color: '#18191A', cursor: 'pointer', fontWeight: 500 }}>Cancel</button>
              <button disabled={!selectedFile} onClick={handleReviewFile} style={{ flex: 1, height: 40, background: '#18191A', border: 'none', borderRadius: 8, color: '#FFFFFF', cursor: selectedFile ? 'pointer' : 'not-allowed', fontWeight: 500, opacity: selectedFile ? 1 : 0.6 }}>Review file</button>
            </div>
      </DialogShell>

      {showDetailModal && selectedFaculty && selectedFaculty.id && (
        <FacultyDetailModal
          facultyId={selectedFaculty.id}
          fallback={selectedFaculty}
          canEdit={isCurrentTermActive}
          onEdit={(full) => { setShowDetailModal(false); setEditFromView(true); setEditingFaculty(full || selectedFaculty); }}
          onClose={() => setShowDetailModal(false)}
        />
      )}

      {editingFaculty && (
        <EditEntityModal
          key={'faculty-edit-' + editingFaculty.id}
          title="Edit faculty"
          termLabel={currentPeriod ? currentPeriod.label : undefined}
          columns={2}
          width="min(640px, 94vw)"
          fields={[
            { key: 'name', label: 'Name', required: true, colSpan: 1 },
            { key: 'faculty_no', label: 'Faculty ID', required: Boolean(editingFaculty.faculty_no), placeholder: 'Official Faculty ID', colSpan: 1 },
            { key: 'role', label: 'Role', required: true, type: 'select', options: ['Dean', 'Program Head', 'Professor', 'Associate Professor', 'Assistant Professor', 'Instructor'], colSpan: 1 },
            { key: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS.faculty, colSpan: 1 },
            { key: 'email', label: 'Email Address', type: 'email', colSpan: 2 },
            // Sex, Birthdate and Contact Number are no longer shown (kept in the database).
          ]}
          record={editingFaculty}
          onSave={onSaveEdit}
          onBack={editFromView
            ? () => { setSelectedFaculty(editingFaculty); setShowDetailModal(true); setEditingFaculty(null); setEditFromView(false); }
            : undefined}
          onClose={() => { setEditingFaculty(null); setEditFromView(false); }}
        />
      )}

      <ConfirmModal
        open={confirmUpload}
        title="Update faculty data?"
        message={'Uploading a file will update existing faculty and add new ones for ' + (currentPeriod ? currentPeriod.label : 'this period') + '. Anyone already listed but not in the new file will be flagged for reconciliation. You\'ll review the file before anything is saved. Proceed?'}
        confirmLabel="Continue to upload"
        onConfirm={() => { setConfirmUpload(false); setShowModal(true); }}
        onCancel={() => setConfirmUpload(false)}
      />

      <CreateMissingAccountsDialog
        open={showCreateMissing}
        kind="faculty"
        rows={termFaculty}
        onRowAccess={setRowAccess}
        onClose={() => { setShowCreateMissing(false); refresh(); }}
      />

      {/* Preview & Confirm, then the 30-second undo toast. Mounted here so the
          toast outlives the overlay it was launched from. */}
      <UploadPreviewFlow
        file={pendingFile}
        entity="faculty"
        periodId={periodId}
        title="Upload Faculty List"
        preview={(f, edits) => FacultyAPI.uploadPreview(f, periodId, edits)}
        commit={(f, _preview, edits) => FacultyAPI.upload(f, periodId, edits)}
        fileKindHint="Check that the file is a .xlsx, .xls, .csv or .pdf list, or a clear PNG/JPG screenshot of it, then try again."
        toastNote={uploadNote}
        onBack={() => { setPendingFile(null); setShowModal(true); }}
        onCancel={() => { setPendingFile(null); clearPicker(); }}
        onCommitted={onUploadCommitted}
        onUndone={onUploadUndone}
      />

      {recon && (
        <ReconciliationModal
          title="Reconcile Faculty"
          noun="faculty"
          archiveLabel="Inactive"
          keepLabel="Active"
          renderMeta={(r) => 'Role: ' + (r.role || '—') + ' · Currently: ' + (r.status || 'Active')}
          missing={recon.missing}
          onConfirm={onReconConfirm}
          onKeepAll={() => setRecon(null)}
          onClose={() => setRecon(null)}
        />
      )}
    </div>
  );
};

export default DeanFaculty;
