import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowDownAZ,
  ArrowUpZA,
  Building2,
  Edit3,
  Plus,
  Search,
  Send,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ScopedPeriodProvider,
  usePeriod,
} from '../../../../modules/course-assignment/services/period.jsx';
import { DepartmentsAPI } from '../../../../modules/course-assignment/services/api.js';
import {
  STATUS_OPTIONS,
  defaultArchiveStatus,
  partitionByArchive,
  statusPillStyle,
} from '../../../../modules/course-assignment/services/statusPolicy.js';
import useTermList from '../../../../modules/course-assignment/components/useTermList.jsx';
import { displayName } from '../../../../modules/course-assignment/utils/nameCase.js';
import { emailFromName } from '../../../../shared/emailFromName.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import {
  MobileAccessChip,
  MobileAccessLegendButton,
} from '../components/MobileAccessChip.jsx';
import { MobileEntityFormSheet } from '../components/MobileEntityFormSheet.jsx';
import { MobileArchiveSheet } from '../components/MobileArchiveSheet.jsx';
import { MobileUndoUploadButton } from '../components/MobileUndoUploadButton.jsx';
import {
  MobileBulkUploadFlow,
  MobileUploadPickerSheet,
} from '../components/MobileBulkUploadFlow.jsx';
import { MobileReconciliationSheet } from '../components/MobileReconciliationSheet.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

const DEPT_ADD_FIELDS = [
  {
    key: 'name',
    label: 'Department Name',
    required: true,
    placeholder: 'e.g. School of Computer and Information Sciences',
  },
  { key: 'code', label: 'Department Code', required: true, placeholder: 'e.g. SCIS' },
  { key: 'dean', label: 'Dean', placeholder: 'e.g. Dr. Maria Santos' },
  {
    key: 'dean_email',
    label: 'Dean Email',
    type: 'email',
    placeholder: 'e.g. maria.santos@unc.edu.ph',
    hint: 'Auto-filled from the Dean name; you can edit it anytime.',
    deriveFrom: 'dean',
    derive: (name) => emailFromName(name),
  },
];

const DEPT_EDIT_FIELDS = [
  ...DEPT_ADD_FIELDS,
  {
    key: 'status',
    label: 'Status',
    type: 'select',
    options: STATUS_OPTIONS.department,
  },
];

function MobileDepartmentsContent() {
  const { currentPeriod, isCurrentTermActive } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;

  const deptList = useTermList(periodId, (id) => DepartmentsAPI.list(id));
  const departments = useMemo(
    () => partitionByArchive(deptList.rows, 'department').main,
    [deptList.rows]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [sortAsc, setSortAsc] = useState(true);
  const [notice, setNotice] = useState(null); // { tone: 'success'|'error', text }

  // Sheets & Modals
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState(null);
  const [archiving, setArchiving] = useState(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [showArchiveSheet, setShowArchiveSheet] = useState(false);

  // Bulk Upload & Reconciliation
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [showUploadPicker, setShowUploadPicker] = useState(false);
  const [pendingFile, setPendingFile] = useState(null);
  const [reconcileMissing, setReconcileMissing] = useState(null);
  const [uploadCount, setUploadCount] = useState(0);

  // Dean account invitation / temp password
  const [invitingId, setInvitingId] = useState(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? departments.filter(
          (d) =>
            String(d.name || '').toLowerCase().includes(q) ||
            String(d.code || '').toLowerCase().includes(q) ||
            String(d.dean || '').toLowerCase().includes(q) ||
            String(d.dean_email || '').toLowerCase().includes(q)
        )
      : departments;
    return [...list].sort((a, b) => {
      const cmp = String(a.name || '').localeCompare(String(b.name || ''));
      return sortAsc ? cmp : -cmp;
    });
  }, [departments, searchQuery, sortAsc]);

  const handleAddDepartment = async (payload) => {
    await DepartmentsAPI.create(payload, periodId);
    setShowAdd(false);
    setUploadCount((c) => c + 1);
    mobileToast(`${payload.name} added.`, 'success');
    await deptList.refresh();
  };

  const handleEditDepartment = async (payload) => {
    if (!editing) return;
    await DepartmentsAPI.update(editing.id, payload);
    setEditing(null);
    mobileToast(`${payload.name} updated.`, 'success');
    await deptList.refresh();
  };

  const handleArchiveConfirm = async () => {
    if (!archiving || archiveBusy) return;
    setArchiveBusy(true);
    try {
      await DepartmentsAPI.update(archiving.id, { status: defaultArchiveStatus('department') });
      mobileToast(`${archiving.name} moved to archive.`, 'success');
      setArchiving(null);
      await deptList.refresh();
    } catch (err) {
      setNotice({ tone: 'error', text: err?.message || 'Could not archive department.' });
      setArchiving(null);
    } finally {
      setArchiveBusy(false);
    }
  };

  const handleInviteDean = async (dept) => {
    if (invitingId) return;
    setInvitingId(dept.id);
    setNotice(null);
    try {
      const needsTemp = dept.access && dept.access.status !== 'none';
      const res = needsTemp
        ? await DepartmentsAPI.sendTempPassword(dept.id)
        : await DepartmentsAPI.inviteDean(dept.id);
      const msg = res?.message || `Email sent to ${dept.dean_email}.`;
      setNotice({ tone: 'success', text: msg });
      mobileToast(msg, 'success');
      await deptList.refresh();
    } catch (err) {
      const msg = err?.message || "Could not update this Dean's access.";
      setNotice({ tone: 'error', text: msg });
      mobileToast(msg, 'warning');
    } finally {
      setInvitingId(null);
    }
  };

  const handleBulkUploadClick = () => {
    if (departments.length > 0) setConfirmReplace(true);
    else setShowUploadPicker(true);
  };

  const hasFatalError = Boolean(deptList.error) && departments.length === 0;
  const hasStaleError = Boolean(deptList.error) && departments.length > 0;

  return (
    <MobileShell
      title="Departments"
      topBarTitle="Departments"
      subtitle="Manage academic departments, deans, and account invitations for the selected term."
    >
      <div className={styles.pageStack}>
        {/* Term Selector */}
        <MobileTermPicker fullWidth />

        {!isCurrentTermActive && currentPeriod && (
          <MobileAlert tone="warning">
            Viewing a past academic term (read-only). Switch to the current term to add, edit, or
            upload departments.
          </MobileAlert>
        )}

        {hasStaleError && (
          <MobileAlert tone="error">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span>Couldn&apos;t refresh departments; showing cached data.</span>
              <button
                type="button"
                onClick={deptList.refresh}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'inherit',
                  textDecoration: 'underline',
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontSize: 13.5,
                }}
              >
                Retry
              </button>
            </div>
          </MobileAlert>
        )}

        {notice && (
          <MobileAlert tone={notice.tone === 'error' ? 'error' : 'success'}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'inherit',
                  cursor: 'pointer',
                  padding: 4,
                  margin: '-4px -4px -4px 0',
                  display: 'inline-flex',
                }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </MobileAlert>
        )}

        {/* Action Toolbar + Search */}
        <section className={`${styles.sectionBlock} ${styles.controlsCard}`} aria-label="Department actions">
          <div className={styles.actionRow}>
            {isCurrentTermActive && (
              <>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  onClick={() => setShowAdd(true)}
                >
                  <Plus size={16} aria-hidden="true" />
                  <span>Add</span>
                </button>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSecondary}`}
                  onClick={handleBulkUploadClick}
                >
                  <Upload size={16} aria-hidden="true" />
                  <span>Bulk Upload</span>
                </button>
                <MobileUndoUploadButton
                  entity="departments"
                  periodId={periodId}
                  disabled={!isCurrentTermActive}
                  refreshKey={uploadCount}
                  onUndone={deptList.refresh}
                  hideWhenEmpty
                />
              </>
            )}
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={() => setShowArchiveSheet(true)}
            >
              <Archive size={16} aria-hidden="true" />
              <span>Archived</span>
            </button>
          </div>

          <div className={styles.searchRow}>
            <div className={styles.searchWrap}>
              <span className={styles.searchIcon} aria-hidden="true">
                <Search size={17} />
              </span>
              <input
                type="search"
                className={styles.searchInput}
                placeholder="Search department, code, or dean…"
                aria-label="Search departments"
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

            <button
              type="button"
              className={styles.iconTouchBtn}
              onClick={() => setSortAsc((v) => !v)}
              aria-label={sortAsc ? 'Sorted A to Z — tap to reverse' : 'Sorted Z to A — tap to reverse'}
              title={sortAsc ? 'Sort Z–A' : 'Sort A–Z'}
            >
              {sortAsc ? <ArrowDownAZ size={18} aria-hidden="true" /> : <ArrowUpZA size={18} aria-hidden="true" />}
            </button>
          </div>
        </section>

        {/* Count + Access Legend */}
        <div className={styles.metaRow}>
          <span className={styles.metaCount}>
            {deptList.loading
              ? 'Loading departments…'
              : `Showing ${filtered.length} of ${departments.length} ${
                  departments.length === 1 ? 'department' : 'departments'
                }`}
          </span>
          <MobileAccessLegendButton />
        </div>

        {/* Loading / Error / Empty / Card Grid */}
        {deptList.loading && <MCardSkeleton count={4} />}

        {!deptList.loading && hasFatalError && (
          <div className={styles.stateCard} role="alert">
            <div className={`${styles.stateIcon} ${styles.stateIconError}`}>
              <Building2 size={24} aria-hidden="true" />
            </div>
            <h2 className={styles.stateTitle}>Couldn&apos;t load departments</h2>
            <p className={styles.stateText}>
              {deptList.error?.message || 'The server did not respond.'}
            </p>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={deptList.refresh}
            >
              Try again
            </button>
          </div>
        )}

        {!deptList.loading && !hasFatalError && filtered.length === 0 && (
          <div className={styles.stateCard} role="status">
            <div className={styles.stateIcon}>
              <Building2 size={24} aria-hidden="true" />
            </div>
            <h2 className={styles.stateTitle}>
              {departments.length === 0 ? 'No departments yet' : 'No departments match'}
            </h2>
            <p className={styles.stateText}>
              {departments.length === 0
                ? isCurrentTermActive
                  ? 'Add a department manually or bulk upload a spreadsheet to get started.'
                  : 'No active departments were recorded for this academic term.'
                : 'Try adjusting or clearing your search query.'}
            </p>
            {searchQuery && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                onClick={() => setSearchQuery('')}
              >
                Clear search
              </button>
            )}
          </div>
        )}

        {!deptList.loading && !hasFatalError && filtered.length > 0 && (
          <div className={styles.cardGrid}>
            {filtered.map((d) => {
              const status = d.status || 'Active';
              const accessStatus = d.access?.status || 'none';
              const canInvite =
                isCurrentTermActive &&
                Boolean(d.dean && d.dean_email) &&
                ['none', 'sent', 'expired', 'failed'].includes(accessStatus);
              const isInviting = invitingId === d.id;

              return (
                <article key={d.id || `${d.code}-${d.name}`} className={styles.entityCard}>
                  <div className={styles.cardHeader}>
                    <div className={styles.cardTitleGroup}>
                      <h2 className={styles.cardTitle}>{d.name || '—'}</h2>
                    </div>
                    {d.code && <span className={styles.codeBadge}>{d.code}</span>}
                  </div>

                  <div className={styles.chipRow}>
                    <span
                      className={styles.statusPill}
                      style={statusPillStyle('department', status)}
                    >
                      {status}
                    </span>
                    {d.dean ? (
                      <MobileAccessChip access={d.access} />
                    ) : (
                      <MobileAccessChip access={null} emptyLabel="No Dean" />
                    )}
                  </div>

                  <div className={styles.infoList}>
                    <div className={styles.infoRow}>
                      <span className={styles.infoLabel}>Dean</span>
                      <span className={styles.infoValue}>
                        {d.dean ? displayName(d.dean) : 'Unassigned'}
                      </span>
                    </div>
                    {d.dean_email && (
                      <div className={styles.infoRow}>
                        <span className={styles.infoLabel}>Email</span>
                        <span className={styles.infoValue}>{d.dean_email}</span>
                      </div>
                    )}
                  </div>

                  {isCurrentTermActive && (
                    <div className={styles.cardFooter}>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary}`}
                        style={{ flex: '1 1 92px' }}
                        onClick={() => setEditing(d)}
                      >
                        <Edit3 size={15} aria-hidden="true" />
                        <span>Edit</span>
                      </button>

                      {canInvite && (
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnSecondary}`}
                          style={{ flex: '1.6 1 156px' }}
                          disabled={Boolean(invitingId)}
                          onClick={() => handleInviteDean(d)}
                        >
                          {isInviting ? (
                            <>
                              <MShimmerBar inline tone="dark" width={24} label="Sending…" />
                              <span>Sending…</span>
                            </>
                          ) : accessStatus === 'none' ? (
                            <>
                              <UserPlus size={15} aria-hidden="true" />
                              <span>Create account</span>
                            </>
                          ) : (
                            <>
                              <Send size={15} aria-hidden="true" />
                              <span>Resend temp</span>
                            </>
                          )}
                        </button>
                      )}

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
                        aria-label={`Archive ${d.name}`}
                        title="Archive department"
                        onClick={() => setArchiving(d)}
                      >
                        <Archive size={16} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Department Sheet */}
      <MobileEntityFormSheet
        open={showAdd}
        title="Add Department"
        subtitle="Create a department record for the current term"
        fields={DEPT_ADD_FIELDS}
        submitLabel="Add Department"
        onClose={() => setShowAdd(false)}
        onSubmit={handleAddDepartment}
      />

      {/* Edit Department Sheet */}
      <MobileEntityFormSheet
        open={Boolean(editing)}
        title="Edit Department"
        subtitle={editing ? editing.code || editing.name : undefined}
        fields={DEPT_EDIT_FIELDS}
        initialValues={editing || undefined}
        submitLabel="Save Changes"
        onClose={() => setEditing(null)}
        onSubmit={handleEditDepartment}
      />

      {/* Archive Department Confirm Sheet */}
      <MobileConfirmSheet
        open={Boolean(archiving)}
        title="Archive department?"
        tone="danger"
        confirmLabel="Archive"
        busyLabel="Archiving…"
        busy={archiveBusy}
        onConfirm={handleArchiveConfirm}
        onCancel={() => {
          if (!archiveBusy) setArchiving(null);
        }}
      >
        {archiving && (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
            Move <strong>{archiving.name}</strong> ({archiving.code}) to the archive for this term? You
            can restore it anytime from <strong>Archived</strong>.
          </p>
        )}
      </MobileConfirmSheet>

      {/* Replace Data Warning before Bulk Upload */}
      <MobileConfirmSheet
        open={confirmReplace}
        title="Replace department data?"
        tone="warning"
        confirmLabel="Continue to Upload"
        onConfirm={() => {
          setConfirmReplace(false);
          setShowUploadPicker(true);
        }}
        onCancel={() => setConfirmReplace(false)}
      >
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
          Uploading a new spreadsheet updates matching departments and lets you reconcile any missing
          rows. You&apos;ll preview every row before anything is saved.
        </p>
      </MobileConfirmSheet>

      {/* Bulk Upload Picker Sheet */}
      <MobileUploadPickerSheet
        open={showUploadPicker}
        title="Bulk Upload Departments"
        accept=".csv,.xlsx,.xls"
        hint="Accepts .xlsx, .xls, or .csv spreadsheet"
        onClose={() => setShowUploadPicker(false)}
        onSelectFile={(file) => {
          setShowUploadPicker(false);
          setPendingFile(file);
        }}
      />

      {/* Bulk Upload Preview, Commit & 30s Undo Banner */}
      <MobileBulkUploadFlow
        file={pendingFile}
        entity="departments"
        periodId={periodId}
        title="Review Department Upload"
        preview={(f) => DepartmentsAPI.uploadPreview(f, periodId)}
        commit={(f) => DepartmentsAPI.upload(f, periodId)}
        onBack={() => {
          setPendingFile(null);
          setShowUploadPicker(true);
        }}
        onCancel={() => setPendingFile(null)}
        onCommitted={async (result) => {
          setUploadCount((c) => c + 1);
          await deptList.refresh();
          if (result && Array.isArray(result.missing) && result.missing.length > 0) {
            setReconcileMissing(result.missing);
          }
        }}
        onUndone={async () => {
          setPendingFile(null);
          setReconcileMissing(null);
          await deptList.refresh();
        }}
      />

      {/* Reconciliation Sheet for missing DB rows after Bulk Upload */}
      <MobileReconciliationSheet
        open={Boolean(reconcileMissing && reconcileMissing.length > 0)}
        missing={reconcileMissing || []}
        title="Reconcile Departments"
        noun="departments"
        archiveLabel="Unlisted"
        keepLabel="Active"
        onConfirm={async (ids) => {
          if (ids.length > 0) {
            await DepartmentsAPI.unlistMany(ids);
            mobileToast(`${ids.length} department(s) marked Unlisted.`, 'success');
          }
          setReconcileMissing(null);
          await deptList.refresh();
        }}
        onKeepAll={() => setReconcileMissing(null)}
        onClose={() => setReconcileMissing(null)}
      />

      {/* Archive Viewer Sheet */}
      <MobileArchiveSheet
        open={showArchiveSheet}
        moduleType="departments"
        onClose={() => setShowArchiveSheet(false)}
        onEditStatus={
          isCurrentTermActive
            ? async (row, newStatus) => {
                await DepartmentsAPI.update(row.id, { status: newStatus });
                await deptList.refresh();
              }
            : null
        }
      />
    </MobileShell>
  );
}

export default function MobileDepartmentsPage() {
  return (
    <ScopedPeriodProvider>
      <MobileDepartmentsContent />
    </ScopedPeriodProvider>
  );
}
