import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  CheckCircle,
  Clipboard,
  Download,
  Edit3,
  GitPullRequest,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import {
  ScopedPeriodProvider,
  usePeriod,
} from '../../../../modules/course-assignment/services/period.jsx';
import {
  CarryOverAPI,
  CourseOfferingAssignmentsAPI,
  CoursesAPI,
  FacultyAPI,
} from '../../../../modules/course-assignment/services/api.js';
import { useHeadProgram } from '../../../../modules/course-assignment/services/useHeadProgram.js';
import { courseMatchesPeriod } from '../../../../modules/course-assignment/services/courseTerm.js';
import {
  partitionByArchive,
  statusPillStyle,
} from '../../../../modules/course-assignment/services/statusPolicy.js';
import { displayName } from '../../../../modules/course-assignment/utils/nameCase.js';
import {
  matchesProgress,
  progressOf,
} from '../../../../modules/course-assignment/utils/assignmentProgress.js';
import {
  downloadAssignmentsPdf,
  downloadAssignmentsXlsx,
} from '../../../../modules/course-assignment/utils/exportAssignments.js';
import {
  fmtDay,
  lastUpdatedText,
} from '../../../../modules/course-assignment/services/assignmentTracking.js';
import {
  DeliveryIcon,
  DeliveryLine,
  DeliveryPanel,
} from '../../../../modules/course-assignment/components/AssignmentDelivery.jsx';
import { HistoryTimeline } from '../../../../modules/course-assignment/components/AssignmentTracking.jsx';
import { REMOVED_MESSAGE } from '../../../../modules/course-assignment/services/notificationTarget.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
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
import { MobileOfficialCompareSheet } from '../components/MobileOfficialCompareSheet.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

const YEAR_ORDINAL = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' };

const yearLevelNum = (yearLvl) => {
  const s = String(yearLvl || '').toLowerCase();
  if (s.includes('first') || s.includes('1st') || s.trim() === '1') return 1;
  if (s.includes('second') || s.includes('2nd') || s.trim() === '2') return 2;
  if (s.includes('third') || s.includes('3rd') || s.trim() === '3') return 3;
  if (s.includes('fourth') || s.includes('4th') || s.trim() === '4') return 4;
  return null;
};

const sectionsFor = (row, person) => {
  const list = Array.isArray(row?.sections) ? row.sections : [];
  if (!person) return [];
  const pid = person.faculty_id != null ? Number(person.faculty_id) : null;
  const pname = String(person.faculty_name || '').trim().toLowerCase();
  const hit = list.find(
    (s) =>
      (pid != null && s.faculty_id != null && Number(s.faculty_id) === pid) ||
      (pname && String(s.faculty_name || '').trim().toLowerCase() === pname)
  );
  return hit && Array.isArray(hit.sections) ? hit.sections : [];
};

function AssignmentFormSheet({
  open,
  mode, // 'add' | 'edit'
  record,
  courses,
  assignedCodeSet,
  facultyOptions,
  periodId,
  isCurrentTermActive,
  onRefresh,
  onSave,
  onArchive,
  onClose,
}) {
  const [tab, setTab] = useState('details'); // 'details' | 'notifications' | 'history'
  const [courseCode, setCourseCode] = useState('');
  const [leadName, setLeadName] = useState('');
  const [contributors, setContributors] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTab('details');
    setCourseCode(record?.course_code || '');
    setLeadName(record?.faculty_name || '');
    setContributors(
      Array.isArray(record?.contributors)
        ? record.contributors.map((c) => (typeof c === 'string' ? c : c.faculty_name)).filter(Boolean)
        : []
    );
    setSaving(false);
    setError('');
  }, [open, record?.id, mode]);

  const courseOptions = useMemo(() => {
    const currentLower = String(record?.course_code || '').toLowerCase();
    return courses
      .filter((c) => {
        const lc = String(c.code || '').toLowerCase();
        return lc === currentLower || !assignedCodeSet.has(lc);
      })
      .map((c) => {
        const yr = yearLevelNum(c.year_level);
        return {
          value: c.code,
          label: `${c.code} — ${c.title || ''}`,
          group: yr ? `${YEAR_ORDINAL[yr]} Year` : 'Other',
        };
      });
  }, [courses, assignedCodeSet, record?.course_code]);

  const leadOptions = useMemo(() => {
    const norm = (n) => String(n || '').trim().toLowerCase();
    const list = facultyOptions.map((o) => ({
      ...o,
      sub:
        norm(o.value) === norm(leadName)
          ? 'Lead'
          : contributors.some((n) => norm(n) === norm(o.value))
            ? 'Contributor'
            : o.sub,
    }));
    if (leadName && !list.some((o) => norm(o.value) === norm(leadName))) {
      list.unshift({ value: leadName, label: leadName, sub: 'Lead' });
    }
    return list;
  }, [facultyOptions, leadName, contributors]);

  const contributorOptions = useMemo(() => {
    const leadLower = String(leadName || '').trim().toLowerCase();
    return facultyOptions
      .filter((o) => String(o.value || '').trim().toLowerCase() !== leadLower)
      .map((o) => ({ value: o.value, label: o.label, sub: o.sub }));
  }, [facultyOptions, leadName]);

  const handleSave = async () => {
    if (saving) return;
    if (!courseCode.trim()) {
      setError('Pick a Course Offering first.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const cleanContribs = contributors.filter(
        (n) => String(n || '').trim().toLowerCase() !== String(leadName || '').trim().toLowerCase()
      );
      await onSave({
        course_code: courseCode.trim(),
        faculty_name: leadName.trim(),
        contributors: cleanContribs,
      });
    } catch (err) {
      setError(err?.message || 'Could not save assignment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title={mode === 'add' ? 'Add Course Assignment' : `${record?.course_code || 'Edit Assignment'}`}
      subtitle={mode === 'edit' ? record?.course_name : 'Assign a Lead Faculty and optional Contributors'}
      surface="white"
      preventDismiss={saving}
      footer={
        tab === 'details' ? (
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
              onClick={handleSave}
            >
              {saving ? (
                <>
                  <MShimmerBar inline width={26} label="Saving…" />
                  <span>Saving…</span>
                </>
              ) : mode === 'add' ? (
                'Add Assignment'
              ) : (
                'Save Changes'
              )}
            </button>
          </div>
        ) : (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
            onClick={onClose}
          >
            Close
          </button>
        )
      }
    >
      <div className={styles.pageStack}>
        {mode === 'edit' && (
          <div
            className={styles.segmented}
            style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}
            role="tablist"
          >
            {[
              ['details', 'Details'],
              ['notifications', 'Alerts'],
              ['history', 'History'],
            ].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                className={`${styles.segmentBtn} ${tab === k ? styles.segmentBtnActive : ''}`}
                onClick={() => setTab(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}

        {tab === 'details' && (
          <div className={styles.formStack}>
            {error && <MobileAlert tone="error">{error}</MobileAlert>}

            <MobileSearchSelectField
              label="Course Offering"
              required
              placeholder="Select a course…"
              searchPlaceholder="Search course code or title…"
              value={courseCode}
              options={courseOptions}
              allowClear={false}
              disabled={saving}
              onChange={(v) => setCourseCode(v)}
            />

            <MobileSearchSelectField
              label="Lead Faculty"
              placeholder="Search active faculty…"
              searchPlaceholder="Search faculty…"
              value={leadName}
              options={leadOptions}
              highlight={mode === 'edit' && record?.status === 'Unassigned' && !record?.faculty_id}
              disabled={saving}
              onChange={(v) => {
                setLeadName(v);
                if (v) {
                  setContributors((prev) =>
                    prev.filter((c) => String(c).toLowerCase() !== String(v).toLowerCase())
                  );
                }
              }}
            />

            <MobileMultiSelectField
              label="Contributors (Co-teachers)"
              placeholder="Add contributors…"
              searchPlaceholder="Search faculty…"
              values={contributors}
              options={contributorOptions}
              disabled={saving}
              emptyMessage="No other active faculty available."
              onChange={setContributors}
            />

            {mode === 'edit' && onArchive && (
              <div style={{ paddingTop: 12, borderTop: '1px solid #EEF0F3' }}>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnDanger} ${styles.btnFull}`}
                  disabled={saving}
                  onClick={onArchive}
                >
                  <Archive size={16} aria-hidden="true" />
                  <span>Remove Assignment (Move to Archive)</span>
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'notifications' && record && (
          <DeliveryPanel
            row={record}
            readOnly={!isCurrentTermActive}
            onResend={async (facultyId) => {
              const r = await CourseOfferingAssignmentsAPI.notify(record.id, facultyId);
              onRefresh();
              return r;
            }}
          />
        )}

        {tab === 'history' && record && (
          <HistoryTimeline
            assignmentId={record.id}
            periodId={periodId}
            courseCode={record.course_code}
          />
        )}
      </div>
    </FullScreenSheet>
  );
}

function MobileCourseAssignmentsContent() {
  const { currentPeriod, isCurrentTermActive, periodsLoaded } = usePeriod();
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
    programsLoaded,
  } = useHeadProgram(periodId);

  const [assignments, setAssignments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [faculty, setFaculty] = useState([]);
  const [offered, setOffered] = useState(null);

  const [listLoadedFor, setListLoadedFor] = useState(null);
  const [offeredLoadedFor, setOfferedLoadedFor] = useState(null);
  const [carryLoadedFor, setCarryLoadedFor] = useState(null);
  const [listError, setListError] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [yearFilter, setYearFilter] = useState('all');
  const [progressFilter, setProgressFilter] = useState(null);

  // Carry-over state
  const [carry, setCarry] = useState(null);
  const [carryBusy, setCarryBusy] = useState(null);
  const [carryNotice, setCarryNotice] = useState(null);
  const [copySheetOpen, setCopySheetOpen] = useState(false);
  const [copySource, setCopySource] = useState('');

  // Sheets & Modals
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(null);
  const [confirmUpload, setConfirmUpload] = useState(false);
  const [showUploadPicker, setShowUploadPicker] = useState(false);
  const [pendingFile, setPendingFile] = useState(null);
  const [uploadReview, setUploadReview] = useState(null);
  const [showCompare, setShowCompare] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [showArchive, setShowArchive] = useState(false);
  const [uploadCount, setUploadCount] = useState(0);
  const [revalidating, setRevalidating] = useState(false);
  const [downloading, setDownloading] = useState(null);

  // Deep-link from notifications (?course=...)
  const [searchParams, setSearchParams] = useSearchParams();
  const [assignmentsPeriod, setAssignmentsPeriod] = useState(null);
  const [highlightCode, setHighlightCode] = useState(null);
  const listSeq = useRef(0);
  const assignmentsPeriodRef = useRef(null);
  assignmentsPeriodRef.current = assignmentsPeriod;

  const refresh = useCallback(() => {
    const ticket = ++listSeq.current;
    if (!periodId) {
      setAssignments([]);
      setCourses([]);
      setFaculty([]);
      setAssignmentsPeriod(null);
      return Promise.resolve();
    }
    const listDone = CourseOfferingAssignmentsAPI.list(periodId)
      .then((rows) => {
        if (ticket !== listSeq.current) return;
        setAssignments(Array.isArray(rows) ? rows : []);
        setAssignmentsPeriod(periodId);
        setListError(null);
      })
      .catch((err) => {
        if (ticket !== listSeq.current) return;
        if (assignmentsPeriodRef.current !== periodId) {
          setAssignments([]);
          setAssignmentsPeriod(periodId);
        }
        setListError({ period: periodId, error: err });
      })
      .finally(() => {
        if (ticket === listSeq.current) setListLoadedFor(periodId);
      });

    CoursesAPI.list(periodId)
      .then((rows) =>
        setCourses(
          Array.isArray(rows)
            ? rows
                .filter((c) => courseMatchesPeriod(c, currentPeriod))
                .map((c) => ({ code: c.course_no, title: c.course_title, year_level: c.year_lvl }))
            : []
        )
      )
      .catch(() => setCourses([]));
    FacultyAPI.list(periodId)
      .then((rows) => setFaculty(Array.isArray(rows) ? rows : []))
      .catch(() => setFaculty([]));

    return listDone;
  }, [periodId, currentPeriod]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    setProgressFilter(null);
    if (!periodId || !selectedProgramId) {
      setOffered(null);
      return undefined;
    }
    let off = false;
    CourseOfferingAssignmentsAPI.offered(periodId, selectedProgramId)
      .then((r) => {
        if (!off) setOffered(r && Number.isFinite(r.offered) ? r.offered : null);
      })
      .catch(() => {
        if (!off) setOffered(null);
      })
      .finally(() => {
        if (!off) setOfferedLoadedFor(`${periodId}:${selectedProgramId}`);
      });
    return () => {
      off = true;
    };
  }, [periodId, selectedProgramId]);

  const loadCarry = useCallback(async () => {
    if (!periodId || !selectedProgramId) {
      setCarry(null);
      return;
    }
    try {
      const s = await CarryOverAPI.status(periodId, selectedProgramId);
      setCarry(s);
      if (s?.assignments_copied) refresh();
    } catch {
      setCarry(null);
    } finally {
      setCarryLoadedFor(`${periodId}:${selectedProgramId}`);
    }
  }, [periodId, selectedProgramId, refresh]);

  useEffect(() => {
    loadCarry();
  }, [loadCarry]);

  // Deep link handler
  const linkedCourse = searchParams.get('course');
  const linkedProgram = Number(searchParams.get('program')) || null;
  const linkedTerm = Number(searchParams.get('term')) || null;
  useEffect(() => {
    if (!linkedCourse || !periodId || assignmentsPeriod !== periodId) return;
    if (linkedTerm && linkedTerm !== periodId) return;
    if (linkedProgram && myPrograms.some((p) => p.id === linkedProgram)) {
      setSelectedProgramId(linkedProgram);
    }
    const wanted = linkedCourse.trim().toLowerCase();
    const row = partitionByArchive(assignments, 'courseassign').main.find(
      (a) => String(a.course_code || '').trim().toLowerCase() === wanted
    );
    if (row) {
      setSearchQuery('');
      setYearFilter('all');
      setHighlightCode(row.course_code);
      if (isCurrentTermActive) setEditing(row);
    } else {
      mobileToast(REMOVED_MESSAGE, 'info');
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        ['course', 'program', 'term'].forEach((k) => next.delete(k));
        return next;
      },
      { replace: true }
    );
  }, [
    linkedCourse,
    linkedProgram,
    linkedTerm,
    periodId,
    assignmentsPeriod,
    assignments,
    myPrograms,
    setSelectedProgramId,
    isCurrentTermActive,
    setSearchParams,
  ]);

  const programKey = `${periodId}:${selectedProgramId}`;
  const pageLoading =
    !periodsLoaded ||
    Boolean(
      periodId &&
        (!programsLoaded ||
          listLoadedFor !== periodId ||
          (selectedProgramId && (offeredLoadedFor !== programKey || carryLoadedFor !== programKey)))
    );

  const mainAssignments = useMemo(
    () => partitionByArchive(assignments, 'courseassign').main,
    [assignments]
  );

  const progress = useMemo(
    () => progressOf(assignments, { programId: selectedProgramId, offered }),
    [assignments, selectedProgramId, offered]
  );

  const yearCounts = useMemo(() => {
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    mainAssignments.forEach((a) => {
      const n = yearLevelNum(a.year_level);
      if (n) counts[n] += 1;
    });
    return { counts, total: mainAssignments.length };
  }, [mainAssignments]);

  const visibleAssignments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mainAssignments
      .filter((a) => {
        if (yearFilter !== 'all' && yearLevelNum(a.year_level) !== yearFilter) return false;
        if (progressFilter && !matchesProgress(a, progressFilter)) return false;
        if (!q) return true;
        return [a.course_code, a.course_name, a.faculty_name]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      })
      .sort((a, b) => String(a.course_code || '').localeCompare(String(b.course_code || ''), undefined, { numeric: true }));
  }, [mainAssignments, searchQuery, yearFilter, progressFilter]);

  const facultyOptions = useMemo(
    () =>
      partitionByArchive(faculty, 'faculty').main.map((f) => ({
        value: f.name,
        label: f.name,
        sub: f.role || '',
      })),
    [faculty]
  );

  const assignedCodeSet = useMemo(
    () => new Set(mainAssignments.map((a) => String(a.course_code || '').toLowerCase()).filter(Boolean)),
    [mainAssignments]
  );

  const withFacultyIds = (rec) => {
    const idByName = new Map(partitionByArchive(faculty, 'faculty').main.map((f) => [f.name, f.id]));
    const out = { ...rec };
    if (out.faculty_name !== undefined) {
      out.faculty_id = out.faculty_name ? idByName.get(out.faculty_name) ?? null : null;
    }
    if (Array.isArray(out.contributors)) {
      out.contributors = out.contributors
        .filter(Boolean)
        .map((c) => (typeof c === 'string' ? { faculty_id: idByName.get(c) ?? null, faculty_name: c } : c));
    }
    return out;
  };

  const findCourse = (code) => {
    const cc = String(code || '').trim().toLowerCase();
    return cc ? courses.find((c) => String(c.code).trim().toLowerCase() === cc) || null : null;
  };

  const handleAdd = async (raw) => {
    const course = findCourse(raw.course_code);
    const payload = withFacultyIds({ ...raw, course_name: course ? course.title : '' });
    await CourseOfferingAssignmentsAPI.create(payload, periodId, selectedProgramId);
    setShowAdd(false);
    setUploadCount((n) => n + 1);
    mobileToast(`${raw.course_code} assigned.`, 'success');
    await refresh();
  };

  const handleSaveEdit = async (raw) => {
    if (!editing) return;
    const patch = withFacultyIds(raw);
    if (patch.course_code !== undefined) {
      const course = findCourse(patch.course_code);
      patch.course_name = course ? course.title : editing.course_name || '';
    }
    await CourseOfferingAssignmentsAPI.update(editing.id, patch);
    setEditing(null);
    mobileToast(`${patch.course_code || editing.course_code} updated.`, 'success');
    await refresh();
  };

  const handleArchiveConfirmed = async () => {
    if (!confirmRemove) return;
    await CourseOfferingAssignmentsAPI.update(confirmRemove.id, { status: 'Archived' });
    mobileToast(`${confirmRemove.course_code} moved to Archive.`, 'success');
    setConfirmRemove(null);
    setEditing(null);
    await refresh();
  };

  const handleConfirmAllCarry = async () => {
    setCarryBusy('all');
    try {
      const r = await CarryOverAPI.confirmAll(periodId, selectedProgramId);
      const msg = `${r.confirmed} assignment(s) confirmed.${r.notified ? ` ${r.notified} faculty emailed.` : ''}`;
      setCarryNotice({ tone: 'success', text: msg });
      mobileToast(msg, 'success');
      await loadCarry();
      refresh();
    } catch (err) {
      setCarryNotice({ tone: 'error', text: err?.message || 'Could not confirm.' });
    } finally {
      setCarryBusy(null);
    }
  };

  const handleConfirmOneCarry = async (row) => {
    setCarryBusy(row.id);
    try {
      await CarryOverAPI.confirmOne(row.id);
      mobileToast(`${row.course_code} confirmed.`, 'success');
      await loadCarry();
      refresh();
    } catch (err) {
      mobileToast(err?.message || 'Could not confirm.', 'warning');
    } finally {
      setCarryBusy(null);
    }
  };

  const handleCopyFromTerm = async () => {
    if (!copySource) return;
    setCarryBusy('copy');
    try {
      const s = await CarryOverAPI.copyFrom(periodId, selectedProgramId, Number(copySource));
      setCarry(s);
      setCopySheetOpen(false);
      mobileToast(`${s.assignments_copied} assignment(s) copied. Review and confirm.`, 'success');
      refresh();
    } catch (err) {
      setCarryNotice({ tone: 'error', text: err?.message || 'Could not copy assignments.' });
    } finally {
      setCarryBusy(null);
    }
  };

  const handleRevalidate = async () => {
    if (!periodId || revalidating) return;
    setMoreSheetOpen(false);
    setRevalidating(true);
    try {
      const r = await CourseOfferingAssignmentsAPI.revalidate(periodId);
      await refresh();
      mobileToast(`Re-validated ${r.total} assignments (${r.changed} status changes).`, 'success');
    } catch (err) {
      mobileToast(err?.message || 'Re-validation failed.', 'warning');
    } finally {
      setRevalidating(false);
    }
  };

  const handleDownload = async (format) => {
    if (downloading || !periodId || !selectedProgramId) return;
    setMoreSheetOpen(false);
    setDownloading(format);
    try {
      const prog = myPrograms.find((p) => p.id === selectedProgramId) || {};
      const meta = {
        programCode: prog.code,
        programName: prog.name,
        termLabel: currentPeriod ? currentPeriod.label : '',
      };
      if (format === 'xlsx') await downloadAssignmentsXlsx(periodId, selectedProgramId, meta);
      else await downloadAssignmentsPdf(periodId, selectedProgramId, meta);
    } catch (err) {
      mobileToast(err?.message || 'Download failed.', 'warning');
    } finally {
      setDownloading(null);
    }
  };

  const isPendingCarry = (row) => Boolean(row?.carried_over && !row?.carry_confirmed_at);
  const showList = assignments.length > 0;
  const shownError = listError && listError.period === periodId ? listError.error : null;

  return (
    <MobileShell
      title={programCode ? `${programCode}: Course Assignment` : 'Course Assignment'}
      topBarTitle="Assignments"
      subtitle={programName || 'Assign Lead Faculty and Contributors to term offerings.'}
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
              Ask your Dean to assign you as Program Head, or switch to another term.
            </p>
          </div>
        ) : (
          <>
            <MobileTermOpenNote what="this semester's course assignments" />

            {!isCurrentTermActive && currentPeriod && (
              <MobileAlert tone="warning">
                Read-only: {currentPeriod.label} is a past term. Switch to the current term to edit.
              </MobileAlert>
            )}

            {carryNotice && (
              <MobileAlert tone={carryNotice.tone === 'error' ? 'error' : 'success'}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <span>{carryNotice.text}</span>
                  <button
                    type="button"
                    onClick={() => setCarryNotice(null)}
                    aria-label="Dismiss"
                    style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 4 }}
                  >
                    <X size={16} />
                  </button>
                </div>
              </MobileAlert>
            )}

            {!pageLoading && carry?.state === 'copied' && carry.pending > 0 && (
              <MobileAlert tone="info">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <span>
                    Carried over from <strong>{carry.source?.label || 'last school year'}</strong>.{' '}
                    <strong>{carry.pending}</strong> still to confirm before faculty are notified.
                  </span>
                  {isCurrentTermActive && (
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnPrimary}`}
                      disabled={carryBusy === 'all'}
                      onClick={handleConfirmAllCarry}
                    >
                      <CheckCircle size={15} aria-hidden="true" />
                      <span>{carryBusy === 'all' ? 'Confirming…' : `Confirm all (${carry.pending})`}</span>
                    </button>
                  )}
                </div>
              </MobileAlert>
            )}

            {!pageLoading &&
              carry &&
              (carry.state === 'no_source' || carry.choices?.length > 0) &&
              isCurrentTermActive && (
                <MobileAlert tone="info">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <span>
                      {carry.state === 'no_source'
                        ? 'No same-semester term from last school year to copy from, so this term starts blank.'
                        : 'No assignments yet — upload a Teaching Assignment file or copy from a previous term.'}
                    </span>
                    {carry.choices?.length > 0 && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary}`}
                        onClick={() => {
                          setCopySource(String(carry.choices[0].academic_period_id));
                          setCopySheetOpen(true);
                        }}
                      >
                        <Clipboard size={15} aria-hidden="true" />
                        <span>Copy from previous term</span>
                      </button>
                    )}
                  </div>
                </MobileAlert>
              )}

            {/* Action Toolbar */}
            <section className={`${styles.sectionBlock} ${styles.controlsCard}`} aria-label="Assignment actions and filters">
              <div className={styles.actionRow}>
                {isCurrentTermActive && (
                  <>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnPrimary}`}
                      disabled={!periodId || !selectedProgramId}
                      onClick={() => setShowAdd(true)}
                    >
                      <Plus size={16} aria-hidden="true" />
                      <span>Add</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSecondary}`}
                      disabled={!periodId}
                      onClick={() => (assignments.length > 0 ? setConfirmUpload(true) : setShowUploadPicker(true))}
                    >
                      <Upload size={16} aria-hidden="true" />
                      <span>Bulk Upload</span>
                    </button>
                    {showList && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary}`}
                        disabled={!periodId || !selectedProgramId}
                        onClick={() => setShowCompare(true)}
                      >
                        <GitPullRequest size={15} aria-hidden="true" />
                        <span>Compare</span>
                      </button>
                    )}
                    <MobileUndoUploadButton
                      entity="course_offering_assignments"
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
                  className={styles.iconTouchBtn}
                  style={{ width: 44, height: 44 }}
                  aria-label="More actions (Export, Re-validate, Archived)"
                  onClick={() => setMoreSheetOpen(true)}
                >
                  <MoreHorizontal size={18} aria-hidden="true" />
                </button>
              </div>

              {(downloading || revalidating) && (
                <MShimmerBar label={revalidating ? 'Re-validating assignments…' : 'Preparing download…'} />
              )}

              {/* Progress Filter Pills */}
              {!pageLoading && showList && (
                <div className={styles.pillRail} role="group" aria-label="Progress filter">
                  {[
                    [
                      'assigned',
                      `${progress.assigned}${progress.offered != null ? ` / ${progress.offered}` : ''} assigned`,
                    ],
                    ['notified', `${progress.notified} notified`],
                    ['not_notified', `${progress.notNotified} not notified`],
                  ].map(([k, txt]) => (
                    <button
                      key={k}
                      type="button"
                      className={`${styles.filterPill} ${progressFilter === k ? styles.filterPillActive : ''}`}
                      onClick={() => setProgressFilter((cur) => (cur === k ? null : k))}
                    >
                      {txt}
                    </button>
                  ))}
                </div>
              )}

              {/* Search + Year Level Pills */}
              {!pageLoading && showList && (
                <>
                  <div className={styles.searchWrap}>
                    <span className={styles.searchIcon} aria-hidden="true">
                      <Search size={17} />
                    </span>
                    <input
                      type="search"
                      className={styles.searchInput}
                      placeholder="Search course no., title, or faculty…"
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

                  <div className={styles.pillRail} role="group" aria-label="Filter by year level">
                    <button
                      type="button"
                      className={`${styles.filterPill} ${yearFilter === 'all' ? styles.filterPillActive : ''}`}
                      onClick={() => setYearFilter('all')}
                    >
                      <span>All</span>
                      <span className={styles.pillCount}>{yearCounts.total}</span>
                    </button>
                    {[1, 2, 3, 4].map((yr) => (
                      <button
                        key={yr}
                        type="button"
                        className={`${styles.filterPill} ${yearFilter === yr ? styles.filterPillActive : ''}`}
                        onClick={() => setYearFilter(yr)}
                      >
                        <span>{YEAR_ORDINAL[yr]} Yr</span>
                        <span className={styles.pillCount}>{yearCounts.counts[yr]}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </section>

            {!pageLoading && showList && (
              <div className={styles.metaRow}>
                <span className={styles.metaCount}>
                  Showing {visibleAssignments.length} of {mainAssignments.length} assignments
                </span>
              </div>
            )}

            {pageLoading && <MCardSkeleton count={4} />}

            {!pageLoading && !showList && shownError && (
              <div className={styles.stateCard} role="alert">
                <h2 className={styles.stateTitle}>Couldn&apos;t load course assignments</h2>
                <p className={styles.stateText}>{shownError?.message}</p>
                <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} onClick={refresh}>
                  Try again
                </button>
              </div>
            )}

            {!pageLoading && !showList && !shownError && (
              <div className={styles.stateCard}>
                <div className={styles.stateIcon}>
                  <Clipboard size={24} aria-hidden="true" />
                </div>
                <h2 className={styles.stateTitle}>No course assignments yet</h2>
                <p className={styles.stateText}>
                  Upload the Teaching Assignment file or add courses one at a time.
                </p>
                {periodId && selectedProgramId && offered === 0 && (
                  <MobileAlert tone="warning">
                    Course Offerings is empty for this term.{' '}
                    <Link to="/program-head/course-offerings" style={{ color: 'inherit', fontWeight: 700 }}>
                      Upload Course Offerings first
                    </Link>
                    .
                  </MobileAlert>
                )}
              </div>
            )}

            {!pageLoading && showList && visibleAssignments.length === 0 && (
              <div className={styles.stateCard}>
                <h2 className={styles.stateTitle}>No matching assignments</h2>
                <p className={styles.stateText}>Try clearing your search or year filter.</p>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSecondary}`}
                  onClick={() => {
                    setSearchQuery('');
                    setYearFilter('all');
                    setProgressFilter(null);
                  }}
                >
                  Clear filters
                </button>
              </div>
            )}

            {!pageLoading && visibleAssignments.length > 0 && (
              <div className={styles.cardGrid}>
                {visibleAssignments.map((row) => {
                  const yrNum = yearLevelNum(row.year_level);
                  const pending = isPendingCarry(row);
                  const contribs = Array.isArray(row.contributors) ? row.contributors : [];
                  const leadSections = sectionsFor(row, {
                    faculty_id: row.faculty_id,
                    faculty_name: row.faculty_name,
                  });

                  return (
                    <article
                      key={row.id}
                      className={styles.entityCard}
                      style={
                        highlightCode === row.course_code
                          ? { borderColor: '#F59E0B', background: '#FFFDF5' }
                          : undefined
                      }
                    >
                      <div className={styles.cardHeader}>
                        <div className={styles.cardTitleGroup}>
                          <h2 className={styles.cardTitle}>{row.course_name || row.course_code}</h2>
                        </div>
                        <span className={styles.codeBadge}>{row.course_code}</span>
                      </div>

                      <div className={styles.chipRow}>
                        {yrNum && (
                          <span
                            className={styles.statusPill}
                            style={{ background: '#F8FAFC', color: '#334155', border: '1px solid #E2E8F0' }}
                          >
                            {YEAR_ORDINAL[yrNum]} Year
                          </span>
                        )}
                        {row.official_confirmed_at ? (
                          <span
                            className={styles.statusPill}
                            style={{ background: '#DCFCE7', color: '#15803D' }}
                          >
                            Confirmed · {fmtDay(row.official_confirmed_at)}
                          </span>
                        ) : (
                          <span
                            className={styles.statusPill}
                            style={{ background: '#F3F4F6', color: '#6B7280' }}
                          >
                            Pre-assigned
                          </span>
                        )}
                        {pending && (
                          <span
                            className={styles.statusPill}
                            style={{ background: '#DBEAFE', color: '#1E40AF' }}
                          >
                            Carried over
                          </span>
                        )}
                      </div>

                      <div className={styles.infoList}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <span className={styles.infoLabel}>Lead Faculty</span>
                          {row.faculty_name ? (
                            <>
                              <span style={{ fontSize: 15, fontWeight: 600, color: '#111827' }}>
                                {displayName(row.faculty_name)}
                              </span>
                              {row.lead_in_faculty_list === false && (
                                <span
                                  className={styles.statusPill}
                                  style={{ alignSelf: 'flex-start', background: '#FFFBEB', color: '#B45309', border: '1px solid #FDE68A' }}
                                >
                                  {row.lead_faculty_status && row.lead_faculty_status !== 'Active'
                                    ? `${row.lead_faculty_status} on Faculty list`
                                    : 'Not in faculty list'}
                                </span>
                              )}
                              {leadSections.length > 0 && (
                                <span style={{ fontSize: 12.5, color: '#6B7280' }}>
                                  Sections: {leadSections.join(', ')}
                                </span>
                              )}
                              <DeliveryLine status={row.delivery?.lead} />
                            </>
                          ) : (
                            <span style={{ fontSize: 14, color: '#9CA3AF', fontStyle: 'italic' }}>
                              No lead yet
                              {row.previous_lead_name && ` (Previously: ${displayName(row.previous_lead_name)})`}
                            </span>
                          )}
                        </div>

                        {contribs.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
                            <span className={styles.infoLabel}>Contributors ({contribs.length})</span>
                            <div className={styles.chipRow}>
                              {contribs.map((c, idx) => (
                                <span
                                  key={c.faculty_id || c.faculty_name || idx}
                                  className={styles.statusPill}
                                  style={{ background: '#F1F5F9', color: '#0F172A', border: '1px solid #E2E8F0' }}
                                >
                                  <DeliveryIcon
                                    status={row.delivery?.contributors?.[c.faculty_id || c.faculty_name]}
                                  />
                                  <span>{displayName(c.faculty_name)}</span>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {row.last_change && (
                          <div className={styles.infoRow} style={{ marginTop: 4 }}>
                            <span className={styles.infoLabel}>Last Updated</span>
                            <span className={styles.infoValue}>{lastUpdatedText(row.last_change)}</span>
                          </div>
                        )}
                      </div>

                      <div className={styles.cardFooter}>
                        {isCurrentTermActive && pending && (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            style={{ flex: '1 1 110px' }}
                            disabled={carryBusy === row.id}
                            onClick={() => handleConfirmOneCarry(row)}
                          >
                            <CheckCircle size={15} aria-hidden="true" />
                            <span>{carryBusy === row.id ? 'Confirming…' : 'Confirm'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
                          onClick={() => setEditing(row)}
                        >
                          <Edit3 size={15} aria-hidden="true" />
                          <span>{isCurrentTermActive ? 'Edit / Alerts / History' : 'View Alerts & History'}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Add / Edit Assignment FullScreenSheets */}
      <AssignmentFormSheet
        open={showAdd}
        mode="add"
        record={null}
        courses={courses}
        assignedCodeSet={assignedCodeSet}
        facultyOptions={facultyOptions}
        periodId={periodId}
        isCurrentTermActive={isCurrentTermActive}
        onRefresh={refresh}
        onSave={handleAdd}
        onClose={() => setShowAdd(false)}
      />

      <AssignmentFormSheet
        open={Boolean(editing)}
        mode="edit"
        record={editing}
        courses={courses}
        assignedCodeSet={assignedCodeSet}
        facultyOptions={facultyOptions}
        periodId={periodId}
        isCurrentTermActive={isCurrentTermActive}
        onRefresh={refresh}
        onSave={handleSaveEdit}
        onArchive={isCurrentTermActive ? () => setConfirmRemove(editing) : undefined}
        onClose={() => setEditing(null)}
      />

      {/* Confirm Archive Assignment */}
      <MobileConfirmSheet
        open={Boolean(confirmRemove)}
        title="Remove assignment?"
        tone="danger"
        confirmLabel="Remove"
        zIndex={3550}
        onConfirm={handleArchiveConfirmed}
        onCancel={() => setConfirmRemove(null)}
      >
        {confirmRemove && (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
            Move <strong>{confirmRemove.course_code}</strong> to Archived assignments for this term?
            You can restore it anytime from Archived.
          </p>
        )}
      </MobileConfirmSheet>

      {/* More Actions BottomSheet */}
      <BottomSheet
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        title="More Actions"
        subtitle="Tools and exports for this program"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {showList && isCurrentTermActive && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
              disabled={revalidating}
              onClick={handleRevalidate}
            >
              <RefreshCw size={16} aria-hidden="true" />
              <span>Re-validate Courses &amp; Faculty</span>
            </button>
          )}
          {showList && (
            <>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
                disabled={!selectedProgramId || Boolean(downloading)}
                onClick={() => handleDownload('xlsx')}
              >
                <Download size={16} aria-hidden="true" />
                <span>Download Excel (.xlsx)</span>
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
                disabled={!selectedProgramId || Boolean(downloading)}
                onClick={() => handleDownload('pdf')}
              >
                <Download size={16} aria-hidden="true" />
                <span>Download PDF (UNC Form)</span>
              </button>
            </>
          )}
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
            onClick={() => {
              setMoreSheetOpen(false);
              setShowArchive(true);
            }}
          >
            <Archive size={16} aria-hidden="true" />
            <span>View Archived Assignments</span>
          </button>
        </div>
      </BottomSheet>

      {/* Copy From Previous Term BottomSheet */}
      <BottomSheet
        open={copySheetOpen}
        onClose={() => !carryBusy && setCopySheetOpen(false)}
        title="Copy From Previous Term"
        subtitle="Carry over assignments into this term for review"
        preventDismiss={carryBusy === 'copy'}
        footer={
          <div className={styles.sheetFooterRow}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
              disabled={carryBusy === 'copy'}
              onClick={() => setCopySheetOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
              disabled={!copySource || carryBusy === 'copy'}
              onClick={handleCopyFromTerm}
            >
              {carryBusy === 'copy' ? 'Copying…' : 'Copy Assignments'}
            </button>
          </div>
        }
      >
        <div className={styles.fieldGroup}>
          <label htmlFor="m-copy-source" className={styles.fieldLabel}>
            Source Academic Term
          </label>
          <select
            id="m-copy-source"
            className={styles.select}
            value={copySource}
            onChange={(e) => setCopySource(e.target.value)}
          >
            {(carry?.choices || []).map((c) => (
              <option key={c.academic_period_id} value={c.academic_period_id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </BottomSheet>

      {/* Compare Official Sheet */}
      <MobileOfficialCompareSheet
        open={showCompare}
        onClose={() => setShowCompare(false)}
        periodId={periodId}
        programId={selectedProgramId}
        programCode={programCode}
        onCommitted={async () => {
          await refresh();
          setUploadCount((n) => n + 1);
        }}
      />

      {/* Bulk Upload Confirm + Picker + Review */}
      <MobileConfirmSheet
        open={confirmUpload}
        title="Replace course assignment data?"
        tone="warning"
        confirmLabel="Continue to Upload"
        onConfirm={() => {
          setConfirmUpload(false);
          setShowUploadPicker(true);
        }}
        onCancel={() => setConfirmUpload(false)}
      >
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
          Uploading replaces existing course assignments for{' '}
          <strong>{currentPeriod ? currentPeriod.label : 'this period'}</strong>. You&apos;ll review
          every row before saving.
        </p>
      </MobileConfirmSheet>

      <MobileUploadPickerSheet
        open={showUploadPicker}
        title="Upload Course Assignment"
        accept=".csv,.xlsx,.xls"
        hint="Registrar Teaching Assignment export (.xlsx, .xls, or .csv)"
        onClose={() => setShowUploadPicker(false)}
        onSelectFile={(file) => {
          setShowUploadPicker(false);
          setPendingFile(file);
        }}
      />

      <MobileBulkUploadFlow
        key={`assign-preview-${String(selectedProgramId)}`}
        file={pendingFile}
        entity="course_offering_assignments"
        periodId={periodId}
        title="Review Assignment Upload"
        preview={(f) => CourseOfferingAssignmentsAPI.uploadPreview(f, periodId, selectedProgramId)}
        commit={(f) => CourseOfferingAssignmentsAPI.upload(f, periodId, selectedProgramId)}
        onBack={() => {
          setPendingFile(null);
          setShowUploadPicker(true);
        }}
        onCancel={() => setPendingFile(null)}
        onCommitted={async (result) => {
          setUploadCount((n) => n + 1);
          await refresh();
          if (result && Array.isArray(result.warnings) && result.warnings.length > 0) {
            setUploadReview({ inserted: result.inserted, warnings: result.warnings });
          }
        }}
        onUndone={async () => {
          setPendingFile(null);
          setUploadReview(null);
          await refresh();
        }}
      />

      {/* Post-upload Validation Report Sheet */}
      <BottomSheet
        open={Boolean(uploadReview)}
        onClose={() => setUploadReview(null)}
        title="Upload Validation"
        subtitle={
          uploadReview
            ? `${uploadReview.inserted} imported · ${uploadReview.warnings.length} need attention`
            : undefined
        }
        footer={
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
            onClick={() => setUploadReview(null)}
          >
            Got it
          </button>
        }
      >
        {uploadReview && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {uploadReview.warnings.map((w, i) => (
              <div key={i} className={styles.entityCard} style={{ padding: 12, gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong>
                    Row {w.row} · {w.course_code}
                  </strong>
                  <span className={styles.statusPill} style={statusPillStyle('courseassign', w.status)}>
                    {w.status}
                  </span>
                </div>
                {w.faculty_name && <div style={{ fontSize: 13.5 }}>{displayName(w.faculty_name)}</div>}
                <div style={{ fontSize: 13, color: '#6B7280' }}>{w.message}</div>
              </div>
            ))}
          </div>
        )}
      </BottomSheet>

      <MobileArchiveSheet
        open={showArchive}
        moduleType="course_offering_assignments"
        onClose={() => setShowArchive(false)}
        onEditStatus={
          isCurrentTermActive
            ? async (row, newStatus) => {
                await CourseOfferingAssignmentsAPI.update(row.id, { status: newStatus });
                await refresh();
              }
            : null
        }
      />
    </MobileShell>
  );
}

export default function MobileCourseAssignmentsPage() {
  return (
    <ScopedPeriodProvider>
      <MobileCourseAssignmentsContent />
    </ScopedPeriodProvider>
  );
}
