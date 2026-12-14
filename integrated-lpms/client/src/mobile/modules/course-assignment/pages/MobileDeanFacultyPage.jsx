import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Edit3,
  Eye,
  Plus,
  Search,
  Send,
  Upload,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ScopedPeriodProvider,
  usePeriod,
} from '../../../../modules/course-assignment/services/period.jsx';
import { FacultyAPI } from '../../../../modules/course-assignment/services/api.js';
import {
  STATUS_OPTIONS,
  defaultArchiveStatus,
  partitionByArchive,
  statusPillStyle,
} from '../../../../modules/course-assignment/services/statusPolicy.js';
import useTermList from '../../../../modules/course-assignment/components/useTermList.jsx';
import { emailFromName } from '../../../../shared/emailFromName.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MBone, MCardSkeleton, MLoading, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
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

const FACULTY_ROLES = [
  'Dean',
  'Program Head',
  'Professor',
  'Associate Professor',
  'Assistant Professor',
  'Instructor',
];

const ADD_FIELDS = [
  { key: 'name', label: 'Full Name', required: true, placeholder: 'e.g. Maria Santos' },
  { key: 'faculty_no', label: 'Faculty ID', required: true, placeholder: 'Official Faculty ID' },
  { key: 'role', label: 'Role', required: true, type: 'select', options: FACULTY_ROLES, defaultValue: 'Instructor' },
  {
    key: 'email',
    label: 'Email Address',
    type: 'email',
    placeholder: 'firstname.surname@unc.edu.ph',
    hint: 'Auto-filled from full name; editable anytime.',
    deriveFrom: 'name',
    derive: (name) => emailFromName(name),
  },
];

const uploadNote = (result) => {
  const n = result?.invitations ? Number(result.invitations.waiting) || 0 : 0;
  if (!n) return null;
  return `${n} ${n === 1 ? 'account' : 'accounts'} ready — invited once assigned a course.`;
};

function FacultyProfileSheet({ open, faculty, canEdit, onEdit, onClose }) {
  const [detail, setDetail] = useState(faculty);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !faculty?.id) return;
    setDetail(faculty);
    let cancelled = false;
    setLoading(true);
    FacultyAPI.get(faculty.id)
      .then((row) => {
        if (!cancelled && row) setDetail(row);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, faculty]);

  const data = detail || faculty;
  const deptName = data?.department || data?.departmentRef?.name || '—';
  const deanName = data?.departmentRef?.dean || '—';

  return (
    <BottomSheet
      open={open && Boolean(data)}
      onClose={onClose}
      title={data?.name || 'Faculty Profile'}
      subtitle={data?.role || undefined}
      footer={
        <div className={styles.sheetFooterRow}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
            onClick={onClose}
          >
            Close
          </button>
          {canEdit && onEdit && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
              onClick={() => onEdit(data)}
            >
              <Edit3 size={15} aria-hidden="true" />
              <span>Edit</span>
            </button>
          )}
        </div>
      }
    >
      {data && (
        <div className={styles.pageStack}>
          <div className={styles.chipRow}>
            <span
              className={styles.statusPill}
              style={statusPillStyle('faculty', data.status || 'Active')}
            >
              {data.status || 'Active'}
            </span>
            <MobileAccessChip access={data.access} />
          </div>

          {loading && !detail ? (
            <MLoading label="Loading profile…">
              <MBone h={90} radius={12} />
            </MLoading>
          ) : (
            <div className={styles.entityCard} style={{ gap: 8 }}>
              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>Faculty ID</span>
                <span className={styles.infoValue}>{data.faculty_no || 'Not set'}</span>
              </div>
              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>Email</span>
                <span className={styles.infoValue}>{data.email || '—'}</span>
              </div>
              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>Department</span>
                <span className={styles.infoValue}>{deptName}</span>
              </div>
              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>Dean</span>
                <span className={styles.infoValue}>{deanName}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}

function MobileDeanFacultyContent() {
  const { currentPeriod, isCurrentTermActive } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;

  const facultyList = useTermList(periodId, (id) => FacultyAPI.list(id));
  const faculty = facultyList.rows;

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [notice, setNotice] = useState(null); // { tone, text }

  const [viewing, setViewing] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState(null);
  const [archiving, setArchiving] = useState(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [showArchive, setShowArchive] = useState(false);

  const [confirmUpload, setConfirmUpload] = useState(false);
  const [showUploadPicker, setShowUploadPicker] = useState(false);
  const [pendingFile, setPendingFile] = useState(null);
  const [reconMissing, setReconMissing] = useState(null);
  const [uploadCount, setUploadCount] = useState(0);

  const [invitingId, setInvitingId] = useState(null);
  const [confirmInviteAll, setConfirmInviteAll] = useState(false);
  const [invitingAll, setInvitingAll] = useState(false);

  const activeFaculty = useMemo(
    () => partitionByArchive(faculty, 'faculty').main,
    [faculty]
  );

  const notInvited = useMemo(
    () => activeFaculty.filter((f) => f.email && f.access && f.access.status === 'none'),
    [activeFaculty]
  );

  const visibleFaculty = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeFaculty.filter((f) => {
      if (roleFilter !== 'all' && f.role !== roleFilter) return false;
      if (!q) return true;
      return (
        String(f.name || '').toLowerCase().includes(q) ||
        String(f.faculty_no || '').toLowerCase().includes(q) ||
        String(f.email || '').toLowerCase().includes(q) ||
        String(f.department || '').toLowerCase().includes(q)
      );
    });
  }, [activeFaculty, roleFilter, searchQuery]);

  const editFields = useMemo(
    () => [
      { key: 'name', label: 'Full Name', required: true },
      {
        key: 'faculty_no',
        label: 'Faculty ID',
        required: Boolean(editing?.faculty_no),
        placeholder: 'Official Faculty ID',
      },
      { key: 'role', label: 'Role', required: true, type: 'select', options: FACULTY_ROLES },
      { key: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS.faculty },
      { key: 'email', label: 'Email Address', type: 'email' },
    ],
    [editing]
  );

  const handleAdd = async (record) => {
    const created = await FacultyAPI.create({ ...record, status: 'Active' }, periodId);
    setShowAdd(false);
    if (!String(record.email || '').trim()) {
      setNotice({
        tone: 'warning',
        text: `${record.name} added without an email address. Add an email in Edit to create their LPMS account.`,
      });
    } else if (created?.message) {
      mobileToast(created.message, 'success');
    } else {
      mobileToast(`${record.name} added.`, 'success');
    }
    setUploadCount((n) => n + 1);
    await facultyList.refresh();
  };

  const handleEdit = async (patch) => {
    if (!editing) return;
    const saved = await FacultyAPI.update(editing.id, patch);
    setEditing(null);
    if (saved?.message) setNotice({ tone: 'warning', text: saved.message });
    else mobileToast(`${patch.name} updated.`, 'success');
    await facultyList.refresh();
  };

  const handleArchiveConfirm = async () => {
    if (!archiving || archiveBusy) return;
    setArchiveBusy(true);
    try {
      const saved = await FacultyAPI.update(archiving.id, { status: defaultArchiveStatus('faculty') });
      setArchiving(null);
      if (saved?.message) setNotice({ tone: 'warning', text: saved.message });
      else mobileToast(`${archiving.name} set to ${defaultArchiveStatus('faculty')}.`, 'success');
      await facultyList.refresh();
    } catch (err) {
      setNotice({ tone: 'error', text: err?.message || 'Could not update faculty status.' });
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
      const isResend = row.access && row.access.status !== 'none';
      const r = isResend
        ? await FacultyAPI.sendTempPassword(row.id)
        : await FacultyAPI.invite(row.id);
      const sent = r.mail
        ? ['sent', 'captured'].includes(r.mail.status)
        : !(r.access && r.access.status === 'failed');
      setNotice({ tone: sent ? 'success' : 'warning', text: r.message || 'Invitation processed.' });
      mobileToast(r.message || 'Done.', sent ? 'success' : 'warning');
      await facultyList.refresh();
    } catch (err) {
      const msg = err?.message || 'Could not send email.';
      setNotice({ tone: 'error', text: msg });
      mobileToast(msg, 'warning');
    } finally {
      setInvitingId(null);
    }
  };

  const handleInviteAll = async () => {
    if (invitingAll) return;
    setInvitingAll(true);
    try {
      const r = await FacultyAPI.inviteAll(periodId);
      const parts = [`${r.sent} ${r.sent === 1 ? 'account' : 'accounts'} created`];
      if (r.skipped) parts.push(`${r.skipped} skipped`);
      if (r.failed) parts.push(`${r.failed} failed`);
      const text = `${parts.join(', ')}.`;
      setNotice({ tone: r.failed ? 'error' : r.skipped ? 'warning' : 'success', text });
      mobileToast(text, r.failed ? 'warning' : 'success');
      setConfirmInviteAll(false);
      await facultyList.refresh();
    } catch (err) {
      setNotice({ tone: 'error', text: err?.message || 'Could not send invitations.' });
      setConfirmInviteAll(false);
    } finally {
      setInvitingAll(false);
    }
  };

  const hasFatalError = Boolean(facultyList.error) && activeFaculty.length === 0;
  const hasStaleError = Boolean(facultyList.error) && activeFaculty.length > 0;

  return (
    <MobileShell
      title="Faculty"
      topBarTitle="Faculty"
      subtitle="Manage department faculty members, academic ranks, and LPMS account access."
    >
      <div className={styles.pageStack}>
        <MobileTermPicker fullWidth />

        {!isCurrentTermActive && currentPeriod && (
          <MobileAlert tone="warning">
            Read-only: {currentPeriod.label} is a past term. Switch to the current term to make changes.
          </MobileAlert>
        )}

        {hasStaleError && (
          <MobileAlert tone="error">
            Couldn&apos;t refresh the faculty list. Showing cached records.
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
        <section className={`${styles.sectionBlock} ${styles.controlsCard}`} aria-label="Faculty actions and filters">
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
                  onClick={() => (faculty.length > 0 ? setConfirmUpload(true) : setShowUploadPicker(true))}
                >
                  <Upload size={16} aria-hidden="true" />
                  <span>Bulk Upload</span>
                </button>
                {notInvited.length > 0 && (
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSecondary}`}
                    onClick={() => setConfirmInviteAll(true)}
                  >
                    <Send size={15} aria-hidden="true" />
                    <span>Invite all ({notInvited.length})</span>
                  </button>
                )}
                <MobileUndoUploadButton
                  entity="faculty"
                  periodId={periodId}
                  disabled={!periodId || !isCurrentTermActive}
                  refreshKey={uploadCount}
                  onUndone={facultyList.refresh}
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
              placeholder="Search name, Faculty ID, or email…"
              aria-label="Search faculty"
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

          <div className={styles.pillRail} role="group" aria-label="Filter by role">
            <button
              type="button"
              className={`${styles.filterPill} ${roleFilter === 'all' ? styles.filterPillActive : ''}`}
              aria-pressed={roleFilter === 'all'}
              onClick={() => setRoleFilter('all')}
            >
              All Roles
            </button>
            {FACULTY_ROLES.map((r) => (
              <button
                key={r}
                type="button"
                className={`${styles.filterPill} ${roleFilter === r ? styles.filterPillActive : ''}`}
                aria-pressed={roleFilter === r}
                onClick={() => setRoleFilter(r)}
              >
                {r}
              </button>
            ))}
          </div>
        </section>

        <div className={styles.metaRow}>
          <span className={styles.metaCount}>
            {facultyList.loading
              ? 'Loading faculty…'
              : `Showing ${visibleFaculty.length} of ${activeFaculty.length} faculty`}
          </span>
          <MobileAccessLegendButton />
        </div>

        {facultyList.loading && <MCardSkeleton count={4} />}

        {!facultyList.loading && hasFatalError && (
          <div className={styles.stateCard} role="alert">
            <div className={`${styles.stateIcon} ${styles.stateIconError}`}>
              <Users size={24} aria-hidden="true" />
            </div>
            <h2 className={styles.stateTitle}>Couldn&apos;t load faculty list</h2>
            <p className={styles.stateText}>{facultyList.error?.message || 'The server did not answer.'}</p>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={facultyList.refresh}
            >
              Try again
            </button>
          </div>
        )}

        {!facultyList.loading && !hasFatalError && visibleFaculty.length === 0 && (
          <div className={styles.stateCard} role="status">
            <div className={styles.stateIcon}>
              <User size={24} aria-hidden="true" />
            </div>
            <h2 className={styles.stateTitle}>
              {activeFaculty.length === 0 ? 'No faculty yet' : 'No matching faculty'}
            </h2>
            <p className={styles.stateText}>
              {activeFaculty.length === 0
                ? 'Add a faculty member or upload the registrar faculty list to get started.'
                : 'Try adjusting your search or role filter.'}
            </p>
            {(searchQuery || roleFilter !== 'all') && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                onClick={() => {
                  setSearchQuery('');
                  setRoleFilter('all');
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}

        {!facultyList.loading && !hasFatalError && visibleFaculty.length > 0 && (
          <div className={styles.cardGrid}>
            {visibleFaculty.map((f) => {
              const status = f.status || 'Active';
              const accessStatus = f.access?.status || 'none';
              const canInvite =
                isCurrentTermActive &&
                Boolean(f.email) &&
                ['none', 'sent', 'expired', 'failed'].includes(accessStatus);
              const isInviting = invitingId === f.id;

              return (
                <article key={f.id} className={styles.entityCard}>
                  <div className={styles.cardHeader}>
                    <div className={styles.cardTitleGroup}>
                      <h2 className={styles.cardTitle}>{f.name || '—'}</h2>
                      <p className={styles.cardSub}>{f.role || 'Instructor'}</p>
                    </div>
                    {f.faculty_no && <span className={styles.codeBadge}>{f.faculty_no}</span>}
                  </div>

                  <div className={styles.chipRow}>
                    <span className={styles.statusPill} style={statusPillStyle('faculty', status)}>
                      {status}
                    </span>
                    <MobileAccessChip access={f.access} />
                  </div>

                  {f.email && (
                    <div className={styles.infoList}>
                      <div className={styles.infoRow}>
                        <span className={styles.infoLabel}>Email</span>
                        <span className={styles.infoValue}>{f.email}</span>
                      </div>
                    </div>
                  )}

                  <div className={styles.cardFooter}>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSecondary}`}
                      style={{ flex: '1 1 86px' }}
                      onClick={() => setViewing(f)}
                    >
                      <Eye size={15} aria-hidden="true" />
                      <span>View</span>
                    </button>

                    {isCurrentTermActive && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary}`}
                        style={{ flex: '1 1 86px' }}
                        onClick={() => setEditing(f)}
                      >
                        <Edit3 size={15} aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                    )}

                    {canInvite && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary}`}
                        style={{ flex: '1.5 1 150px' }}
                        disabled={Boolean(invitingId)}
                        onClick={() => handleInvite(f)}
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
                        aria-label={`Set ${f.name} inactive`}
                        title="Archive faculty"
                        onClick={() => setArchiving(f)}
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

      {/* Faculty Profile Detail Sheet */}
      <FacultyProfileSheet
        open={Boolean(viewing)}
        faculty={viewing}
        canEdit={isCurrentTermActive}
        onEdit={(full) => {
          setViewing(null);
          setEditing(full);
        }}
        onClose={() => setViewing(null)}
      />

      {/* Add Faculty Sheet */}
      <MobileEntityFormSheet
        open={showAdd}
        title="Add Faculty"
        subtitle="Add a faculty member to the current term"
        fields={ADD_FIELDS}
        submitLabel="Add Faculty"
        onClose={() => setShowAdd(false)}
        onSubmit={handleAdd}
      />

      {/* Edit Faculty Sheet */}
      <MobileEntityFormSheet
        open={Boolean(editing)}
        title="Edit Faculty"
        subtitle={editing?.faculty_no || editing?.name}
        fields={editFields}
        initialValues={editing || undefined}
        submitLabel="Save Changes"
        onClose={() => setEditing(null)}
        onSubmit={handleEdit}
      />

      {/* Archive Faculty Confirm */}
      <MobileConfirmSheet
        open={Boolean(archiving)}
        title="Set faculty member inactive?"
        tone="danger"
        confirmLabel="Set Inactive"
        busyLabel="Updating…"
        busy={archiveBusy}
        onConfirm={handleArchiveConfirm}
        onCancel={() => !archiveBusy && setArchiving(null)}
      >
        {archiving && (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
            Move <strong>{archiving.name}</strong> to Archived (Inactive) for this term? Any current-term
            course where they are Lead will become unassigned. You can restore them anytime via{' '}
            <strong>Archived</strong>.
          </p>
        )}
      </MobileConfirmSheet>

      {/* Invite All Confirm */}
      <MobileConfirmSheet
        open={confirmInviteAll}
        title="Create accounts for everyone without one?"
        confirmLabel={`Create ${notInvited.length} ${notInvited.length === 1 ? 'account' : 'accounts'}`}
        busyLabel="Creating…"
        busy={invitingAll}
        onConfirm={handleInviteAll}
        onCancel={() => !invitingAll && setConfirmInviteAll(false)}
      >
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
          This creates LPMS accounts for <strong>{notInvited.length}</strong>{' '}
          {notInvited.length === 1 ? 'person' : 'people'} whose access says &ldquo;No account yet&rdquo;
          and emails each a temporary password.
        </p>
      </MobileConfirmSheet>

      {/* Bulk Upload Replace Confirm */}
      <MobileConfirmSheet
        open={confirmUpload}
        title="Update faculty data?"
        tone="warning"
        confirmLabel="Continue to Upload"
        onConfirm={() => {
          setConfirmUpload(false);
          setShowUploadPicker(true);
        }}
        onCancel={() => setConfirmUpload(false)}
      >
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
          Uploading a file updates existing faculty and adds new ones for{' '}
          <strong>{currentPeriod ? currentPeriod.label : 'this period'}</strong>. Missing rows will be
          flagged for reconciliation. You&apos;ll preview every row first.
        </p>
      </MobileConfirmSheet>

      <MobileUploadPickerSheet
        open={showUploadPicker}
        title="Upload Faculty List"
        accept=".csv,.xlsx,.xls,.pdf,.png,.jpg,.jpeg"
        hint="Accepts .xlsx, .xls, .csv, .pdf, or PNG/JPG screenshot"
        note="Missing emails are formed as firstname.surname@unc.edu.ph and editable in the preview before saving."
        onClose={() => setShowUploadPicker(false)}
        onSelectFile={(file) => {
          setShowUploadPicker(false);
          setPendingFile(file);
        }}
      />

      <MobileBulkUploadFlow
        file={pendingFile}
        entity="faculty"
        periodId={periodId}
        title="Review Faculty Upload"
        preview={(f, edits) => FacultyAPI.uploadPreview(f, periodId, edits)}
        commit={(f, _preview, edits) => FacultyAPI.upload(f, periodId, edits)}
        fileKindHint="Check that the file is a .xlsx, .xls, .csv, .pdf list or clear PNG/JPG screenshot."
        toastNote={uploadNote}
        onBack={() => {
          setPendingFile(null);
          setShowUploadPicker(true);
        }}
        onCancel={() => setPendingFile(null)}
        onCommitted={async (result) => {
          setUploadCount((n) => n + 1);
          await facultyList.refresh();
          if (result && Array.isArray(result.missing) && result.missing.length > 0) {
            setReconMissing(result.missing);
          }
        }}
        onUndone={async () => {
          setPendingFile(null);
          setReconMissing(null);
          await facultyList.refresh();
        }}
      />

      <MobileReconciliationSheet
        open={Boolean(reconMissing && reconMissing.length > 0)}
        missing={reconMissing || []}
        title="Reconcile Faculty"
        noun="faculty"
        archiveLabel="Inactive"
        keepLabel="Active"
        renderMeta={(r) => `Role: ${r.role || '—'} · Currently: ${r.status || 'Active'}`}
        onConfirm={async (ids) => {
          if (ids.length > 0) {
            await FacultyAPI.inactivateMany(ids);
            mobileToast(`${ids.length} faculty member(s) marked Inactive.`, 'success');
          }
          setReconMissing(null);
          await facultyList.refresh();
        }}
        onKeepAll={() => setReconMissing(null)}
        onClose={() => setReconMissing(null)}
      />

      <MobileArchiveSheet
        open={showArchive}
        moduleType="faculty"
        onClose={() => setShowArchive(false)}
        onEditStatus={
          isCurrentTermActive
            ? async (row, newStatus) => {
                const saved = await FacultyAPI.update(row.id, { status: newStatus });
                if (saved?.message) setNotice({ tone: 'warning', text: saved.message });
                await facultyList.refresh();
              }
            : null
        }
      />
    </MobileShell>
  );
}

export default function MobileDeanFacultyPage() {
  return (
    <ScopedPeriodProvider>
      <MobileDeanFacultyContent />
    </ScopedPeriodProvider>
  );
}
