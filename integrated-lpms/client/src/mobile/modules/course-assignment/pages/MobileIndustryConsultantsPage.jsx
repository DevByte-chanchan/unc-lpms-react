import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Briefcase,
  Edit3,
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
  ConsultantsAPI,
  CoursesAPI,
  FacultyAPI,
  HealthAPI,
} from '../../../../modules/course-assignment/services/api.js';
import { useHeadProgram } from '../../../../modules/course-assignment/services/useHeadProgram.js';
import { courseMatchesPeriod } from '../../../../modules/course-assignment/services/courseTerm.js';
import {
  STATUS_OPTIONS,
  defaultArchiveStatus,
  partitionByArchive,
  statusPillStyle,
} from '../../../../modules/course-assignment/services/statusPolicy.js';
import {
  ALLOWED_EMAIL_DOMAIN,
  DOMAIN_MESSAGE,
  isAllowedEmail,
} from '../../../../modules/course-assignment/services/roles.js';
import useTermList from '../../../../modules/course-assignment/components/useTermList.jsx';
import { emailFromName } from '../../../../shared/emailFromName.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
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
import {
  MobileMultiSelectField,
  MobileSearchSelectField,
} from '../components/MobileSearchSelectField.jsx';
import {
  MobileProgramSwitcher,
  MobileTermOpenNote,
} from '../components/MobileProgramOfStudySheet.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

const YEAR_CHIPS = [
  { key: 'all', label: 'All Years' },
  { key: 1, label: '1st' },
  { key: 2, label: '2nd' },
  { key: 3, label: '3rd' },
  { key: 4, label: '4th' },
];

const yearLevelNum = (yearLvl) => {
  const s = String(yearLvl || '').toLowerCase();
  if (s.includes('first') || s.includes('1st') || s.trim() === '1') return 1;
  if (s.includes('second') || s.includes('2nd') || s.trim() === '2') return 2;
  if (s.includes('third') || s.includes('3rd') || s.trim() === '3') return 3;
  if (s.includes('fourth') || s.includes('4th') || s.trim() === '4') return 4;
  return null;
};

const consultantCourseList = (c) => {
  const fromJoin = Array.isArray(c?.courses)
    ? c.courses.map((x) => ({ code: x.code, title: x.title || '' }))
    : [];
  if (fromJoin.length > 0) return fromJoin;
  return c?.assigned_course_code ? [{ code: c.assigned_course_code, title: '' }] : [];
};

const consultantCourseCodes = (c) => consultantCourseList(c).map((x) => x.code);

function ConsultantFormSheet({
  open,
  mode, // 'add' | 'edit'
  record,
  facultyOptions,
  courses,
  takenByOther,
  externalEmails,
  onClose,
  onSave,
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [codes, setCodes] = useState([]);
  const [status, setStatus] = useState('Active');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(record?.name || '');
    setEmail(record?.email || '');
    setCodes(record ? consultantCourseCodes(record) : []);
    setStatus(record?.status || 'Active');
    setError('');
    setSaving(false);
  }, [open, record?.id, mode]);

  const courseOptions = useMemo(
    () =>
      courses.map((c) => {
        const holder = takenByOther.get(String(c.code || '').toLowerCase());
        return {
          value: c.code,
          chipLabel: c.code,
          label: `${c.code} — ${c.title || ''}`,
          sub: c.year_level || '',
          filterKey: yearLevelNum(c.year_level),
          disabled: Boolean(holder),
          disabledNote: holder ? `Already assigned to ${holder}` : undefined,
        };
      }),
    [courses, takenByOther]
  );

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (saving) return;
    if (!name.trim()) {
      setError('Consultant name is required.');
      return;
    }
    if (mode === 'add') {
      const cleanEmail = email.trim();
      const shaped = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);
      if (!isAllowedEmail(cleanEmail) && !(externalEmails && shaped)) {
        setError(externalEmails ? 'Enter a valid email address.' : DOMAIN_MESSAGE);
        return;
      }
    }
    setSaving(true);
    setError('');
    try {
      if (mode === 'add') {
        await onSave({ name: name.trim(), email: email.trim(), assigned_course_codes: codes });
      } else {
        await onSave({
          name: name.trim(),
          assigned_course_codes: status === 'Unavailable' ? [] : codes,
          status,
        });
      }
    } catch (err) {
      setError(err?.message || 'Could not save consultant.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title={mode === 'add' ? 'Add Industry Consultant' : 'Edit Consultant'}
      subtitle={mode === 'edit' ? record?.name : 'Assign a consultant and courses for this term'}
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
              'Add Consultant'
            ) : (
              'Save Changes'
            )}
          </button>
        </div>
      }
    >
      <form className={styles.formStack} onSubmit={handleSubmit} noValidate>
        {mode === 'edit' && record?.in_faculty_list === false && (
          <MobileAlert tone="warning">
            This consultant is not in the Faculty list — set their status manually below.
          </MobileAlert>
        )}

        {error && <MobileAlert tone="error">{error}</MobileAlert>}

        <MobileSearchSelectField
          label="Consultant Name"
          required
          placeholder="Search faculty…"
          searchPlaceholder="Search active faculty…"
          value={name}
          options={facultyOptions}
          disabled={saving}
          onChange={(val, opt) => {
            setName(val);
            if (mode === 'add' && val) {
              setEmail((opt && opt.email) || emailFromName(val) || '');
            }
          }}
        />

        {mode === 'add' && (
          <div className={styles.fieldGroup}>
            <label htmlFor="m-cons-email" className={styles.fieldLabel}>
              <span>
                Email Address<span className={styles.requiredStar}>*</span>
              </span>
            </label>
            <input
              id="m-cons-email"
              type="email"
              className={styles.input}
              value={email}
              placeholder={
                externalEmails
                  ? `name@company.com or name@${ALLOWED_EMAIL_DOMAIN}`
                  : `firstname.surname@${ALLOWED_EMAIL_DOMAIN}`
              }
              disabled={saving}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        )}

        {mode === 'edit' && (
          <div className={styles.fieldGroup}>
            <label htmlFor="m-cons-status" className={styles.fieldLabel}>
              Status
            </label>
            <select
              id="m-cons-status"
              className={styles.select}
              value={status}
              disabled={saving}
              onChange={(e) => setStatus(e.target.value)}
            >
              {STATUS_OPTIONS.consultant.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
            {status === 'Unavailable' && (
              <span className={styles.fieldHint} style={{ color: '#92400E' }}>
                Setting Unavailable archives this consultant and clears course assignments.
              </span>
            )}
          </div>
        )}

        <MobileMultiSelectField
          label="Assigned Course Offerings"
          placeholder="Select courses…"
          searchPlaceholder="Search course code or title…"
          values={status === 'Unavailable' ? [] : codes}
          options={courseOptions}
          filterChips={YEAR_CHIPS}
          disabled={saving || status === 'Unavailable'}
          emptyMessage="No courses offered in this term yet."
          onChange={setCodes}
        />
      </form>
    </FullScreenSheet>
  );
}

function MobileIndustryConsultantsContent() {
  const { currentPeriod, isCurrentTermActive } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;

  const {
    currentProgram,
    programCode,
    programName,
    myPrograms,
    selectedProgramId,
    setSelectedProgramId,
    hasMultiplePrograms,
    noProgramAssigned,
  } = useHeadProgram(periodId);

  const consultantList = useTermList(periodId, (id) => ConsultantsAPI.list(id));
  const consultants = consultantList.rows;

  const [courses, setCourses] = useState([]);
  const [facultyOptions, setFacultyOptions] = useState([]);
  const [externalEmails, setExternalEmails] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [notice, setNotice] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState(null);
  const [archiving, setArchiving] = useState(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [showArchive, setShowArchive] = useState(false);

  const [confirmUpload, setConfirmUpload] = useState(false);
  const [showUploadPicker, setShowUploadPicker] = useState(false);
  const [pendingFile, setPendingFile] = useState(null);
  const [uploadCount, setUploadCount] = useState(0);
  const [invitingId, setInvitingId] = useState(null);

  useEffect(() => {
    let off = false;
    HealthAPI.get()
      .then((h) => {
        if (!off) setExternalEmails(Boolean(h?.features?.externalConsultantEmails));
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, []);

  const refetchCourses = useCallback(() => {
    if (!periodId) {
      setCourses([]);
      return;
    }
    CoursesAPI.list(periodId)
      .then((rows) => {
        const next = Array.isArray(rows)
          ? rows
              .filter((c) => courseMatchesPeriod(c, currentPeriod))
              .map((c) => ({ code: c.course_no, title: c.course_title, year_level: c.year_lvl }))
          : [];
        setCourses(next);
      })
      .catch(() => setCourses([]));
  }, [periodId, currentPeriod]);

  useEffect(() => {
    refetchCourses();
  }, [refetchCourses]);

  useEffect(() => {
    if (!periodId) {
      setFacultyOptions([]);
      return undefined;
    }
    let off = false;
    FacultyAPI.list(periodId)
      .then((rows) => {
        if (off) return;
        const available = partitionByArchive(Array.isArray(rows) ? rows : [], 'faculty').main;
        const seen = new Set();
        const opts = [];
        for (const f of available) {
          if (!f?.name) continue;
          const k = String(f.name).toLowerCase();
          if (seen.has(k)) continue;
          seen.add(k);
          opts.push({ value: f.name, label: f.name, sub: f.role || '', email: f.email || '' });
        }
        opts.sort((a, b) => a.value.localeCompare(b.value));
        setFacultyOptions(opts);
      })
      .catch(() => {
        if (!off) setFacultyOptions([]);
      });
    return () => {
      off = true;
    };
  }, [periodId]);

  const takenByOther = useMemo(() => {
    const m = new Map();
    const myId = editing?.id;
    consultants.forEach((c) => {
      if (c.id === myId) return;
      consultantCourseCodes(c).forEach((code) => {
        if (code) m.set(String(code).toLowerCase(), c.name);
      });
    });
    return m;
  }, [consultants, editing]);

  const mainConsultants = useMemo(
    () => partitionByArchive(consultants, 'consultant').main,
    [consultants]
  );

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return mainConsultants;
    return mainConsultants.filter(
      (c) =>
        String(c.name || '').toLowerCase().includes(q) ||
        consultantCourseCodes(c).some((code) => String(code).toLowerCase().includes(q))
    );
  }, [mainConsultants, searchQuery]);

  const refresh = useCallback(() => {
    refetchCourses();
    return consultantList.refresh();
  }, [refetchCourses, consultantList]);

  const handleAdd = async (payload) => {
    const created = await ConsultantsAPI.create(payload, periodId);
    setShowAdd(false);
    const msg = created?.message || created?.access_message || `${payload.name} added.`;
    setNotice({ tone: 'success', text: msg });
    mobileToast(msg, 'success');
    setUploadCount((n) => n + 1);
    await refresh();
  };

  const handleEdit = async (payload) => {
    if (!editing) return;
    await ConsultantsAPI.update(editing.id, payload);
    setEditing(null);
    mobileToast(`${payload.name} updated.`, 'success');
    await refresh();
  };

  const handleArchiveConfirm = async () => {
    if (!archiving || archiveBusy) return;
    setArchiveBusy(true);
    try {
      await ConsultantsAPI.update(archiving.id, { status: defaultArchiveStatus('consultant') });
      mobileToast(`${archiving.name} moved to Archive.`, 'success');
      setArchiving(null);
      await refresh();
    } catch (err) {
      setNotice({ tone: 'error', text: err?.message || 'Could not archive consultant.' });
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
      const r = await ConsultantsAPI.sendTempPassword(row.id);
      setNotice({ tone: 'success', text: r.message || 'Temporary password emailed.' });
      mobileToast(r.message || 'Email sent.', 'success');
      await refresh();
    } catch (err) {
      setNotice({ tone: 'error', text: err?.message || 'Could not send email.' });
    } finally {
      setInvitingId(null);
    }
  };

  return (
    <MobileShell
      title={programCode ? `${programCode}: Industry Consultants` : 'Industry Consultants'}
      topBarTitle="Consultants"
      subtitle={programName || 'Manage external industry reviewers and assigned courses.'}
    >
      <div className={styles.pageStack}>
        {hasMultiplePrograms && (
          <MobileProgramSwitcher
            currentProgram={currentProgram}
            myPrograms={myPrograms}
            selectedProgramId={selectedProgramId}
            onSelect={setSelectedProgramId}
          />
        )}

        <MobileTermPicker enableNextTerm fullWidth />

        {noProgramAssigned ? (
          <div className={styles.stateCard}>
            <div className={styles.stateIcon} style={{ background: '#FEF3C7', color: '#B45309' }}>
              <AlertTriangle size={24} aria-hidden="true" />
            </div>
            <h2 className={styles.stateTitle}>No program assigned for this term</h2>
            <p className={styles.stateText}>
              You&apos;re not assigned as Program Head in {currentPeriod ? currentPeriod.label : 'this term'}.
            </p>
          </div>
        ) : (
          <>
            <MobileTermOpenNote what="this semester's industry consultants" />

            {!isCurrentTermActive && currentPeriod && (
              <MobileAlert tone="warning">
                Read-only: {currentPeriod.label} is a past term. Switch to the current term to make changes.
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
                    style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 4 }}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
              </MobileAlert>
            )}

            <section className={`${styles.sectionBlock} ${styles.controlsCard}`} aria-label="Consultant actions">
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
                      onClick={() => (consultants.length > 0 ? setConfirmUpload(true) : setShowUploadPicker(true))}
                    >
                      <Upload size={16} aria-hidden="true" />
                      <span>Bulk Upload</span>
                    </button>
                    <MobileUndoUploadButton
                      entity="industry_consultants"
                      periodId={periodId}
                      disabled={!periodId}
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
                  placeholder="Search consultant or course code…"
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
                {consultantList.loading
                  ? 'Loading consultants…'
                  : `Showing ${visible.length} of ${mainConsultants.length} ${
                      mainConsultants.length === 1 ? 'consultant' : 'consultants'
                    }`}
              </span>
              <MobileAccessLegendButton />
            </div>

            {consultantList.loading && <MCardSkeleton count={3} />}

            {!consultantList.loading && consultantList.error && mainConsultants.length === 0 && (
              <div className={styles.stateCard} role="alert">
                <h2 className={styles.stateTitle}>Couldn&apos;t load consultants</h2>
                <p className={styles.stateText}>{consultantList.error?.message}</p>
                <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} onClick={refresh}>
                  Try again
                </button>
              </div>
            )}

            {!consultantList.loading && !consultantList.error && visible.length === 0 && (
              <div className={styles.stateCard} role="status">
                <div className={styles.stateIcon}>
                  <Briefcase size={24} aria-hidden="true" />
                </div>
                <h2 className={styles.stateTitle}>
                  {mainConsultants.length === 0 ? 'No industry consultants yet' : 'No matching consultants'}
                </h2>
                <p className={styles.stateText}>
                  {mainConsultants.length === 0
                    ? 'Add a consultant or bulk upload a consultant list for this term.'
                    : 'Try clearing your search term.'}
                </p>
              </div>
            )}

            {!consultantList.loading && visible.length > 0 && (
              <div className={styles.cardGrid}>
                {visible.map((c) => {
                  const assigned = consultantCourseList(c);
                  const canResend =
                    isCurrentTermActive &&
                    c.access &&
                    ['sent', 'expired', 'failed'].includes(c.access.status);
                  return (
                    <article key={c.id} className={styles.entityCard}>
                      <div className={styles.cardHeader}>
                        <div className={styles.cardTitleGroup}>
                          <h2 className={styles.cardTitle}>{c.name || '—'}</h2>
                        </div>
                      </div>

                      <div className={styles.chipRow}>
                        {c.status && (
                          <span
                            className={styles.statusPill}
                            style={statusPillStyle('consultant', c.status)}
                          >
                            {c.status}
                          </span>
                        )}
                        <MobileAccessChip access={c.access} />
                      </div>

                      <div className={styles.infoList}>
                        <div style={{ fontSize: 12.5, fontWeight: 600, color: '#6B7280' }}>
                          Assigned Courses ({assigned.length})
                        </div>
                        {assigned.length === 0 ? (
                          <span style={{ fontSize: 13.5, fontStyle: 'italic', color: '#6B7280' }}>
                            None assigned
                          </span>
                        ) : (
                          <div className={styles.chipRow}>
                            {assigned.map((a) => (
                              <span key={a.code} className={styles.courseTag}>
                                <span className={styles.courseTagCode}>{a.code}</span>
                                {a.title && (
                                  <span className={styles.courseTagTitle}>· {a.title}</span>
                                )}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {isCurrentTermActive && (
                        <div className={styles.cardFooter}>
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSecondary}`}
                            style={{ flex: '1 1 92px' }}
                            onClick={() => setEditing(c)}
                          >
                            <Edit3 size={15} aria-hidden="true" />
                            <span>Edit</span>
                          </button>

                          {canResend && (
                            <button
                              type="button"
                              className={`${styles.btn} ${styles.btnSecondary}`}
                              style={{ flex: '1.4 1 140px' }}
                              disabled={Boolean(invitingId)}
                              onClick={() => handleInvite(c)}
                            >
                              <Send size={15} aria-hidden="true" />
                              <span>{invitingId === c.id ? 'Sending…' : 'Resend temp'}</span>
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
                            aria-label={`Archive ${c.name}`}
                            title="Archive consultant"
                            onClick={() => setArchiving(c)}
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
          </>
        )}
      </div>

      <ConsultantFormSheet
        open={showAdd}
        mode="add"
        record={null}
        facultyOptions={facultyOptions}
        courses={courses}
        takenByOther={takenByOther}
        externalEmails={externalEmails}
        onClose={() => setShowAdd(false)}
        onSave={handleAdd}
      />

      <ConsultantFormSheet
        open={Boolean(editing)}
        mode="edit"
        record={editing}
        facultyOptions={facultyOptions}
        courses={courses}
        takenByOther={takenByOther}
        externalEmails={externalEmails}
        onClose={() => setEditing(null)}
        onSave={handleEdit}
      />

      <MobileConfirmSheet
        open={Boolean(archiving)}
        title="Set consultant unavailable?"
        tone="danger"
        confirmLabel="Archive"
        busyLabel="Archiving…"
        busy={archiveBusy}
        onConfirm={handleArchiveConfirm}
        onCancel={() => !archiveBusy && setArchiving(null)}
      >
        {archiving && (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
            Mark <strong>{archiving.name}</strong> as Unavailable and move them to Archived for this
            term? You can restore them anytime.
          </p>
        )}
      </MobileConfirmSheet>

      <MobileConfirmSheet
        open={confirmUpload}
        title="Replace consultant data?"
        tone="warning"
        confirmLabel="Continue to Upload"
        onConfirm={() => {
          setConfirmUpload(false);
          setShowUploadPicker(true);
        }}
        onCancel={() => setConfirmUpload(false)}
      >
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
          Uploading replaces existing consultants for{' '}
          <strong>{currentPeriod ? currentPeriod.label : 'this period'}</strong>. You&apos;ll preview
          every row before saving.
        </p>
      </MobileConfirmSheet>

      <MobileUploadPickerSheet
        open={showUploadPicker}
        title="Upload Consultant List"
        accept=".csv,.xlsx,.xls"
        hint="Accepts .xlsx, .xls, or .csv spreadsheet"
        onClose={() => setShowUploadPicker(false)}
        onSelectFile={(file) => {
          setShowUploadPicker(false);
          setPendingFile(file);
        }}
      />

      <MobileBulkUploadFlow
        file={pendingFile}
        entity="industry_consultants"
        periodId={periodId}
        title="Review Consultant Upload"
        preview={(f) => ConsultantsAPI.uploadPreview(f, periodId)}
        commit={(f) => ConsultantsAPI.upload(f, periodId)}
        onBack={() => {
          setPendingFile(null);
          setShowUploadPicker(true);
        }}
        onCancel={() => setPendingFile(null)}
        onCommitted={async () => {
          setUploadCount((n) => n + 1);
          await refresh();
        }}
        onUndone={async () => {
          setPendingFile(null);
          await refresh();
        }}
      />

      <MobileArchiveSheet
        open={showArchive}
        moduleType="consultants"
        onClose={() => setShowArchive(false)}
        onEditStatus={
          isCurrentTermActive
            ? async (row, newStatus) => {
                await ConsultantsAPI.update(row.id, { status: newStatus });
                await refresh();
              }
            : null
        }
      />
    </MobileShell>
  );
}

export default function MobileIndustryConsultantsPage() {
  return (
    <ScopedPeriodProvider>
      <MobileIndustryConsultantsContent />
    </ScopedPeriodProvider>
  );
}
