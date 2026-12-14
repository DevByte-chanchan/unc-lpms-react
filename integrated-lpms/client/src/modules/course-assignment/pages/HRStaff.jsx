/**
 * Department List — OVPAA sub-page.
 *
 * Was previously named "HRStaff" and self-rendered SkeletonA.
 * Now exported as content-only so OVPAA.jsx can host it alongside
 * the Academic Term page under one SkeletonA wrapper.
 */
import React from "react";
import { ShowingCount } from '../../../shared/table/DataTable.jsx';
import { Bone } from '../components/LoadingSkeleton.jsx';
import useTermList, { ListError, StaleListNotice } from '../components/useTermList.jsx';
import DepartmentsTable from "../components/DepartmentsTable.jsx";
import TermBar from "../../../shared/TermBar.jsx";
import AddRecordModal from "../components/AddRecordModal.jsx";
import EditEntityModal from "../components/EditEntityModal.jsx";
import ReconciliationModal from "../components/ReconciliationModal.jsx";
import ConfirmModal from "../components/ConfirmModal.jsx";
import ViewArchivedButton from "../components/ViewArchivedButton.jsx";
import UndoUploadButton from "../components/UndoUploadButton.jsx";
import UploadPreviewFlow from "../components/UploadPreviewFlow.jsx";
import DialogShell from "../components/DialogShell.jsx";
import { Upload, Plus, Search, ArrowUp, ArrowDown, X } from "react-feather";
import syllabusStyles from '../styles/SyllabusSections.module.sass';
import { DepartmentsAPI } from '../services/api.js';
import { usePeriod } from '../services/period.jsx';
import { STATUS_OPTIONS, partitionByArchive } from '../services/statusPolicy.js';
import { emailFromName } from '../../../shared/emailFromName.js';
import { titleClass, subtitleClass } from '../../../shared/PageTitle.jsx';
import HeaderButton, { HeaderActions } from '../../../shared/HeaderButton.jsx';
import useBusyIds from '../../../shared/useBusyIds.js';
import CreateMissingAccountsDialog, { missingAccountRows } from '../components/CreateMissingAccountsDialog.jsx';
import { ImportAccountsSummary, MissingAccountsBanner } from '../components/AccountsBanners.jsx';


const DEPT_FIELDS = [
  { key: 'name', label: 'Name', required: true, placeholder: 'e.g. School of Computer and Information Sciences' },
  { key: 'code', label: 'Code', required: true, placeholder: 'e.g. SCIS' },
  { key: 'dean', label: 'Dean', placeholder: 'e.g. Dr. Maria Santos' },
  // Filled from the Dean name as firstname.surname@unc.edu.ph (titles dropped); can be edited.
  { key: 'dean_email', label: 'Dean Email', placeholder: 'e.g. maria.santos@unc.edu.ph', deriveFrom: 'dean', derive: (name) => emailFromName(name) },
];
// A new department is Active; its status is changed later in Edit or the row's ⋯ menu.

const HRStaff = () => {
  const { currentPeriod, isCurrentTermActive } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;

  const [showUploadModal, setShowUploadModal] = React.useState(false);
  const [showAddModal, setShowAddModal]       = React.useState(false);
  const [editingDept, setEditingDept]         = React.useState(null);
  const [confirmUpload, setConfirmUpload]     = React.useState(false);
  const [recon, setRecon]                     = React.useState(null);   // { missing: [] }
  const [selectedFile, setSelectedFile]       = React.useState(null);
  // The file under review in the Preview & Confirm overlay. Nothing is written
  // while this is set — the commit only happens on "Confirm & Import".
  const [pendingFile, setPendingFile]         = React.useState(null);
  const [searchQuery, setSearchQuery]         = React.useState('');
  // This term's departments. Skeleton until the terms AND this term's list have answered (not "No departments yet"
  // while the term is still unknown); a refetch after an import or edit keeps the rows on screen until it answers.
  const deptList = useTermList(periodId, (id) => DepartmentsAPI.list(id));
  const departments = deptList.rows;
  const setDepartments = deptList.setRows;
  const refresh = deptList.refresh;
  const fileInputRef = React.useRef(null);
  // What Create account / Send new temporary password answered: { text, tone: 'ok' | 'warn' | 'error' }.
  const [notice, setNotice]                   = React.useState(null);
  // Per row: only the account being created / emailed shows "Sending…"; the other rows stay usable.
  const invites = useBusyIds();
  // Create missing accounts: departments from older lists whose Dean still has none (Active, a Dean, a UNC email).
  const [showCreateAll, setShowCreateAll] = React.useState(false);
  // The last upload's accounts and emails (the confirm summary), until dismissed or undone.
  const [lastImport, setLastImport] = React.useState(null);
  React.useEffect(() => {
    if (!notice) return undefined;
    const id = setTimeout(() => setNotice(null), 10000);
    return () => clearTimeout(id);
  }, [notice]);

  // Bumped on every successful upload so the Undo button re-reads its batch.
  const [uploadCount, setUploadCount]         = React.useState(0);

  const showTable = departments.length > 0;
  const listLoading = deptList.loading;
  const listError = deptList.error;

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
    setShowUploadModal(false);
    setPendingFile(selectedFile);
  };

  // "Confirm & Import" succeeded — everything the old onConfirmUpload did after
  // a successful upload happens here instead, reconciliation included.
  const onUploadCommitted = async (result) => {
    // Open the reconciliation modal FIRST, synchronously. Preview & Confirm calls
    // this at the end of its exit animation and unmounts the moment it returns;
    // anything the incoming dialog needs must be set before the first `await`, or
    // it mounts a round-trip later — with the shared backdrop already released
    // and half-way through fading out. Same dialogs, same order, no gap.
    // Smart-sync: if anything in the DB wasn't in the Excel, reconcile it.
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
    setShowUploadModal(true);
  };

  // Create account (kind 'create') or Send new temporary password (kind 'resend')
  // for the row's Dean. 409 = already signed in; 429 = 5 per hour reached.
  const onInvite = (row, kind) => invites.run(row.id, async () => {
    try {
      const r = kind === 'resend' ? await DepartmentsAPI.sendTempPassword(row.id) : await DepartmentsAPI.inviteDean(row.id);
      const sent = r.mail ? ['sent', 'captured'].includes(r.mail.status) : !(r.access && r.access.status === 'failed');
      setNotice({ text: r.message, tone: sent ? 'ok' : 'warn' });
    } catch (err) {
      setNotice({ text: err.message || 'Could not send the email.', tone: [409, 429].includes(err.status) ? 'warn' : 'error' });
    } finally {
      refresh();
    }
  });

  const onAddDepartment = async (record) => {
    const created = await DepartmentsAPI.create({ ...record, status: 'Active' }, periodId);
    if (created && created.message) setNotice({ text: created.message, tone: 'ok' });
    await refresh();
    setUploadCount((n) => n + 1);   // a manual add is undoable too
  };

  const onSaveEdit = async (patch) => {
    // Optimistic update — patch the row locally before the server round-trip
    // so the table reflects the change immediately. If the request fails the
    // catch in EditRecordModal surfaces the error and refresh() reconciles.
    setDepartments((prev) => prev.map((r) => r.id === editingDept.id ? { ...r, ...patch } : r));
    try {
      const saved = await DepartmentsAPI.update(editingDept.id, patch);
      // Reconcile with server response (in case of derived fields).
      setDepartments((prev) => prev.map((r) => r.id === editingDept.id ? { ...r, ...saved } : r));
      if (saved && saved.message) setNotice({ text: saved.message, tone: 'ok' });
      await refresh();
    } catch (err) {
      await refresh();
      throw err;
    }
  };


  // Edit-status handler for the department archive (Active only).
  const onEditStatus = React.useCallback(async (row, newStatus) => {
    await DepartmentsAPI.update(row.id, { status: newStatus });
    await refresh();
  }, [refresh]);

  // "⋯" menu → pick the archive status to move the row to the Archive.
  const onArchiveRow = React.useCallback(
    (row, status) => onEditStatus(row, status),
    [onEditStatus],
  );

  const onReconConfirm = async (idsToUnlist) => {
    if (idsToUnlist.length > 0) {
      await DepartmentsAPI.unlistMany(idsToUnlist);
      await refresh();
    }
    setRecon(null);
  };

  const visibleRows = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const rows = q
      ? departments.filter((d) => [d.name, d.code, d.dean, d.dean_email, d.status].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)))
      : departments.slice();
    // Sorting is handled by the table's column headers; here we only filter
    // and drop archived rows (Unlisted / Archived) to the global Archive.
    return partitionByArchive(rows, 'department').main;
  }, [departments, searchQuery]);

  // Every department of this term the table lists (not the archived ones), whatever the search box filters.
  const termRows = React.useMemo(() => partitionByArchive(departments, 'department').main, [departments]);
  const createAllCount = React.useMemo(() => missingAccountRows('department', termRows).length, [termRows]);
  // As each account is done, its row's Access changes at once; the full list is refetched when the dialog closes
  // (the rows stay on screen meanwhile: no empty state).
  const setRowAccess = React.useCallback((deptId, access) => {
    setDepartments((rows) => rows.map((d) => (Number(d.id) === Number(deptId) ? { ...d, access } : d)));
  }, [setDepartments]);

  return (
    <div style={{ background: '#FFFFFF', height: '100%', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <h1 className={titleClass}>Departments</h1>
            <HeaderActions>
              {showTable && isCurrentTermActive && <HeaderButton variant="primary" onClick={() => setShowAddModal(true)} icon={<Plus />} title="Add a department" aria-label="Add a department">Add</HeaderButton>}
              <HeaderButton variant={showTable && isCurrentTermActive ? 'secondary' : 'primary'} onClick={() => { if (departments.length > 0) { setConfirmUpload(true); } else { setShowUploadModal(true); } }} disabled={!periodId || !isCurrentTermActive} icon={<Upload />} title="Bulk upload the department list" aria-label="Bulk upload the department list">Bulk Upload</HeaderButton>
              <UndoUploadButton entity="departments" periodId={periodId} disabled={!periodId || !isCurrentTermActive} refreshKey={uploadCount} onUndone={refresh} />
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
              <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', display: 'inline-flex' }}><X size={14} /></button>
            </div>
          )}

          {lastImport && (
            <ImportAccountsSummary batchId={lastImport.batchId} noun="departments" onChange={refresh} onDismiss={() => setLastImport(null)} />
          )}
          {showTable && isCurrentTermActive && (
            <MissingAccountsBanner count={createAllCount} person="dean" people="deans" onCreate={() => setShowCreateAll(true)} />
          )}

          {/* Top toolbar — Current Term (left), View Archived (far right). */}
          <TermBar compact right={<>
            <ViewArchivedButton moduleType="departments" onEditStatus={onEditStatus} />
          </>} />

          {/* Filter bar — search, left-aligned above the table. */}
          {listLoading && (
            <div aria-hidden="true" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <Bone w={360} h={40} style={{ borderRadius: 9999 }} />
              <Bone w={110} h={12} />
            </div>
          )}
          {showTable && listError && <StaleListNotice what="the departments" onRetry={refresh} />}
          {showTable && (
            <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div className={syllabusStyles['section-select']} style={{ display: 'flex', alignItems: 'center', padding: '6px 12px', height: 40, borderRadius: 9999, background: 'transparent', border: '1px solid #D1D5DB', flex: '0 1 360px', minWidth: 220, maxWidth: 420 }}>
                <Search size={16} style={{ marginRight: 8, color: '#374151' }} />
                <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search by name, code, or dean" style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 14 }} />
              </div>
              <ShowingCount count={visibleRows.length} noun="departments" singular="department" />
            </div>
          )}

          {(showTable || listLoading) && (
            <DepartmentsTable
              loading={listLoading}
              departments={visibleRows}
              onEdit={isCurrentTermActive ? (d) => setEditingDept(d) : undefined}
              onArchive={isCurrentTermActive ? onArchiveRow : undefined}
              onInvite={isCurrentTermActive ? onInvite : undefined}
              isInviting={invites.isBusy}
            />
          )}

          {!showTable && !listLoading && listError && <ListError what="the departments" error={listError} onRetry={refresh} />}

          {!showTable && !listLoading && !listError && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
              <div style={{ width: 100, height: 100, borderRadius: 16, background: '#F3F4F6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Upload size={48} color="#9CA3AF" />
              </div>
              <div style={{ fontSize: 18, fontWeight: 600, color: '#18191A' }}>No departments yet</div>
              <div style={{ color: '#6B7280', textAlign: 'center', maxWidth: 420, fontSize: 14, lineHeight: '1.5' }}>{periodId ? ('Upload a department list for ' + (currentPeriod ? currentPeriod.label : 'this period') + ' to get started.') : 'Select an academic period to begin.'}</div>
            </div>
          )}

          <CreateMissingAccountsDialog
            open={showCreateAll}
            kind="department"
            rows={termRows}
            onRowAccess={setRowAccess}
            onClose={() => { setShowCreateAll(false); refresh(); }}
          />

          {showAddModal && (
            <AddRecordModal
              title="Add Department"
              fields={DEPT_FIELDS}
              onSubmit={onAddDepartment}
              onClose={() => setShowAddModal(false)}
            />
          )}

          {editingDept && (
            <EditEntityModal
              key={'dept-edit-' + editingDept.id}
              title="Edit department"
              termLabel={currentPeriod ? currentPeriod.label : undefined}
              record={editingDept}
              fields={[
                { key: 'name', label: 'Name', required: true },
                { key: 'code', label: 'Code', required: true },
                { key: 'dean', label: 'Dean', optional: true },
                { key: 'dean_email', label: 'Dean Email', optional: true },
                { key: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS.department },
              ]}
              onSave={onSaveEdit}
              onClose={() => setEditingDept(null)}
            />
          )}

          <ConfirmModal
            open={confirmUpload}
            title="Replace department data?"
            message={'Uploading a file will replace existing departments for ' + (currentPeriod ? currentPeriod.label : 'this period') + '. Existing rows not in the new file will be flagged for reconciliation. You\'ll review the file before anything is saved. Proceed?'}
            confirmLabel="Continue to upload"
            onConfirm={() => { setConfirmUpload(false); setShowUploadModal(true); }}
            onCancel={() => setConfirmUpload(false)}
          />

          {recon && (
            <ReconciliationModal
              missing={recon.missing}
              onConfirm={onReconConfirm}
              onKeepAll={() => setRecon(null)}
              onClose={() => setRecon(null)}
            />
          )}


          <DialogShell
            open={showUploadModal}
            onBackdropClick={() => setShowUploadModal(false)}
            ariaLabel="Upload Department List"
            panelStyle={{ width: 600, maxWidth: '94vw', padding: 24, background: '#FFFFFF', borderRadius: 10, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 10px 30px rgba(0,0,0,0.15)' }}
          >
                <div style={{ fontSize: 20, fontWeight: 600 }}>Upload Department List</div>
                <div onClick={() => fileInputRef.current && fileInputRef.current.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) setSelectedFile(f); }} style={{ border: '2px dashed #D1D5DB', borderRadius: 8, padding: 28, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <Upload size={36} color="#9CA3AF" />
                  <div style={{ fontWeight: 600, color: '#18191A' }}>{selectedFile ? selectedFile.name : 'Drag & drop file here'}</div>
                  <div style={{ color: '#6B7280', fontSize: 13 }}>Upload .xlsx, .xls or .csv</div>
                  <input type="file" ref={fileInputRef} accept=".csv,.xlsx,.xls" onChange={(e) => { const f = e.target.files && e.target.files[0]; if (f) setSelectedFile(f); }} style={{ display: 'none' }} />
                </div>
                <div style={{ color: '#6B7280', fontSize: 13 }}>
                  You'll see exactly what's in the file — and what would fail — before anything is saved.
                </div>
                <div style={{ display: 'flex', gap: 12 }}>
                  <button onClick={() => { clearPicker(); setShowUploadModal(false); }} style={{ flex: 1, height: 40, background: '#FFFFFF', border: '1px solid #18191A', borderRadius: 8, color: '#18191A', cursor: 'pointer', fontWeight: 500 }}>Cancel</button>
                  <button disabled={!selectedFile} onClick={handleReviewFile} style={{ flex: 1, height: 40, background: '#18191A', border: 'none', borderRadius: 8, color: '#FFFFFF', cursor: selectedFile ? 'pointer' : 'not-allowed', fontWeight: 500, opacity: selectedFile ? 1 : 0.6 }}>Review file</button>
                </div>
          </DialogShell>

          {/* Preview & Confirm, then the 30-second undo toast. The reconciliation
              modal still fires after the commit, from onUploadCommitted. */}
          <UploadPreviewFlow
            file={pendingFile}
            entity="departments"
            periodId={periodId}
            title="Upload Department List"
            preview={(f) => DepartmentsAPI.uploadPreview(f, periodId)}
            commit={(f) => DepartmentsAPI.upload(f, periodId)}
            onBack={() => { setPendingFile(null); setShowUploadModal(true); }}
            onCancel={() => { setPendingFile(null); clearPicker(); }}
            onCommitted={onUploadCommitted}
            onUndone={onUploadUndone}
          />
    </div>
  );
};

export default HRStaff;
