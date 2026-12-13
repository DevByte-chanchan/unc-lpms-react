/**
 * Course Assignment — Program Head feature.
 *
 * The Course Assignment module has its own table (course_offering_assignments),
 * separate from Course Offerings. Each row pairs a course with an assigned
 * faculty member; its status MIRRORS that faculty's status in the Faculty list:
 *
 *   Active / Emeritus / Inactive — the matched faculty's own status.
 *   Unassigned — no Lead yet, or the Lead became Inactive this term (their
 *                name shows as "Previously: …"); pick a new Lead.
 *   Archived   — removed from the main table via the Edit modal's "Remove".
 *
 * Inactive and Archived route the row to the global Archive (that faculty's
 * assignment is hidden). Emeritus stays VISIBLE in the main table, flagged, so
 * the course is available for reassignment to another faculty.
 * A new term starts with the same semester's assignments from the previous
 * school year ("Carried over", for the Program Head to confirm); with no such
 * term it starts blank, with "Copy from a previous term". Add/Edit use dropdowns
 * bound to the period's Course Offerings + Faculty. The page re-derives status on every load.
 */
import React from "react";
import SkeletonA from "../layouts/SkeletonA.jsx";
import HeaderA from "../components/HeaderA.jsx";
import TermBar from "../../../shared/TermBar.jsx";
import YearFilter from "../components/YearFilter.jsx";
import AddRecordModal from "../components/AddRecordModal.jsx";
import EditEntityModal from "../components/EditEntityModal.jsx";
import ConfirmModal from "../components/ConfirmModal.jsx";
import ViewArchivedButton from "../components/ViewArchivedButton.jsx";
import UndoUploadButton from "../components/UndoUploadButton.jsx";
import { displayName } from "../utils/nameCase.js";
import { DeliveryIcon, DeliveryLine, DeliveryPanel } from "../components/AssignmentDelivery.jsx";
import UploadPreviewFlow from "../components/UploadPreviewFlow.jsx";
import DialogShell from "../components/DialogShell.jsx";
import RowActionsMenu from "../components/RowActionsMenu.jsx";
import CoursePicker from "../components/CoursePicker.jsx";
import ContributorsPicker from "../components/ContributorsPicker.jsx";
import { DateCell, formatTimestamp } from "../components/RecordTimestamps.jsx";
import { useSearchParams, Link } from 'react-router-dom';
import { showToast } from '../services/appToast.js';
import { REMOVED_MESSAGE } from '../services/notificationTarget.js';
import { HistoryTimeline } from "../components/AssignmentTracking.jsx";
import { lastUpdatedText, fmtDay } from "../services/assignmentTracking.js";
import OfficialCompareModal from "../components/OfficialCompareModal.jsx";
import { progressOf, matchesProgress } from "../utils/assignmentProgress.js";
import { downloadAssignmentsXlsx, downloadAssignmentsPdf } from "../utils/exportAssignments.js";
import { Bone, Loading, SkeletonRows, ShimmerProgressBar } from "../components/LoadingSkeleton.jsx";

// The sections this person handles on the course, from the official list
// (row.sections = [{ faculty_id, faculty_name, sections }]) — matched by id, else name.
const sectionsFor = (row, person) => {
  const list = Array.isArray(row && row.sections) ? row.sections : [];
  if (!person) return [];
  const pid = person.faculty_id != null ? Number(person.faculty_id) : null;
  const pname = String(person.faculty_name || '').trim().toLowerCase();
  const hit = list.find((s) => (pid != null && s.faculty_id != null && Number(s.faculty_id) === pid)
    || (pname && String(s.faculty_name || '').trim().toLowerCase() === pname));
  return hit && Array.isArray(hit.sections) ? hit.sections : [];
};

const SectionsLine = ({ sections }) => (sections && sections.length ? (
  <span title={sections.join(', ')} style={{ display: 'block', fontSize: 11, color: '#6B7280', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
    {sections.join(', ')}
  </span>
) : null);
import { Search, Upload, Plus, Clipboard, Edit3, ChevronDown, Check, CheckCircle, AlertTriangle, RefreshCw, GitPullRequest, Download, MoreHorizontal } from "react-feather";
import styles from '../styles/CoursesTable.module.sass';
import syllabusStyles from '../styles/SyllabusSections.module.sass';
import { CourseOfferingAssignmentsAPI, CoursesAPI, FacultyAPI, CarryOverAPI } from '../services/api.js';
import { usePeriod } from '../services/period.jsx';
import { ListError, StaleListNotice } from '../components/useTermList.jsx';
import { useHeadProgram } from '../services/useHeadProgram.js';
import { statusPillStyle, partitionByArchive } from '../services/statusPolicy.js';
import { sortRows, nextSort } from '../services/tableSort.js';
import SortableTh from "../components/SortableTh.jsx";
import { courseMatchesPeriod } from '../services/courseTerm.js';
import TermOpenNote from "../components/TermOpenNote.jsx";
import dt, { ShowingCount, useTableFit } from '../../../shared/table/DataTable.jsx';
import { titleClass, subtitleClass } from '../../../shared/PageTitle.jsx';
import HeaderButton, { HeaderActions } from '../../../shared/HeaderButton.jsx';

const ActionBtn = ({ onClick, icon, label, disabled, variant }) => (
  <button onClick={onClick} disabled={disabled} style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '8px 16px', gap: 6, height: 40, background: variant === 'white' ? '#FFFFFF' : (disabled ? '#9CA3AF' : '#18191A'), borderRadius: 6, color: variant === 'white' ? '#374151' : '#fff', border: variant === 'white' ? '1px solid #D1D5DB' : 'none', cursor: disabled ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap', opacity: disabled ? (variant === 'white' ? 0.6 : 0.7) : 1 }}>
    <span style={{ width: 22, height: 22, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{icon}</span>
    {label}
  </button>
);

// Normalize a year-level string ("SECOND YEAR", "2nd Year", "2") → 1-4 (null if
// unrecognised), so the year filter works regardless of the source wording.
const yearLevelNum = (yearLvl) => {
  const s = String(yearLvl || '').toLowerCase();
  if (s.includes('first')  || s.includes('1st') || s.trim() === '1') return 1;
  if (s.includes('second') || s.includes('2nd') || s.trim() === '2') return 2;
  if (s.includes('third')  || s.includes('3rd') || s.trim() === '3') return 3;
  if (s.includes('fourth') || s.includes('4th') || s.trim() === '4') return 4;
  return null;
};
// Ordinal words for the year-specific empty state.
const YEAR_ORDINAL = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' };

const ProgramHeadCourseAssignment = () => {
  const { currentPeriod, isCurrentTermActive, periodsLoaded } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;

  // Which program is this Program Head assigned to? (same resolution as the
  // Course Offerings page — via the Dean's assignment).
  const {
    currentProgram, programCode, programName,
    myPrograms, selectedProgramId, setSelectedProgramId,
    hasMultiplePrograms, noProgramAssigned, programsLoaded,
  } = useHeadProgram(periodId);
  const [programMenuOpen, setProgramMenuOpen] = React.useState(false);

  const [assignments, setAssignments]         = React.useState([]);
  const [courses, setCourses]                 = React.useState([]);
  const [coursesFor, setCoursesFor]           = React.useState(null);   // which term's course list has answered
  const [faculty, setFaculty]                 = React.useState([]);
  const [searchQuery, setSearchQuery]         = React.useState('');
  const [yearFilter, setYearFilter]           = React.useState('all'); // 'all' | 1 | 2 | 3 | 4
  const [showModal, setShowModal]             = React.useState(false);  // upload modal
  const [showAddModal, setShowAddModal]       = React.useState(false);
  const [editingAssignment, setEditingAssignment] = React.useState(null);
  const [confirmUpload, setConfirmUpload]     = React.useState(false);
  const [selectedFile, setSelectedFile]       = React.useState(null);
  // The file under review in the Preview & Confirm overlay. Nothing is written
  // while this is set — the commit only happens on "Confirm & Import".
  const [pendingFile, setPendingFile]         = React.useState(null);
  const [uploadReview, setUploadReview]       = React.useState(null);   // { inserted, warnings: [] }
  const [revalidating, setRevalidating]       = React.useState(false);
  const [showCompare, setShowCompare]         = React.useState(false);
  const fileInputRef = React.useRef(null);

  // Bumped on every successful upload so the Undo button re-reads its batch.
  const [uploadCount, setUploadCount]         = React.useState(0);

  // A notification's link: ?course=<code>&program=<id>&term=<id> opens that row.
  const [searchParams, setSearchParams] = useSearchParams();
  const [assignmentsPeriod, setAssignmentsPeriod] = React.useState(null);
  const [highlightCode, setHighlightCode] = React.useState(null);
  // Progress strip: the program's offerings this term, and the part clicked (a table filter).
  const [offered, setOffered]                 = React.useState(null);
  // Which period's assignment list / (period, program)'s offered count / carry-over status has arrived (loaded or
  // failed). Only for the skeleton: the table, progress strip and banners appear together, once all three are in.
  const [listLoadedFor, setListLoadedFor]     = React.useState(null);
  const [offeredLoadedFor, setOfferedLoadedFor] = React.useState(null);
  const [carryLoadedFor, setCarryLoadedFor]   = React.useState(null);
  const [progressFilter, setProgressFilter]   = React.useState(null); // null | 'assigned' | 'notified' | 'not_notified'
  // The ⋯ menu (Re-validate, Download), and which file is being made ('xlsx' | 'pdf').
  const [moreOpen, setMoreOpen]               = React.useState(false);
  const [downloading, setDownloading]         = React.useState(null);

  // The last list load that failed ({ period, error }); the rows this term already showed stay on screen.
  const [listError, setListError] = React.useState(null);
  // Only the latest load may write the list: a late answer for a term the user has left is ignored.
  const listSeq = React.useRef(0);
  const assignmentsPeriodRef = React.useRef(null);
  assignmentsPeriodRef.current = assignmentsPeriod;
  const refresh = React.useCallback(() => {
    const ticket = ++listSeq.current;
    if (!periodId) { setAssignments([]); setCourses([]); setFaculty([]); setAssignmentsPeriod(null); return Promise.resolve(); }
    const listDone = CourseOfferingAssignmentsAPI.list(periodId)
      .then((rows) => {
        if (ticket !== listSeq.current) return;
        setAssignments(Array.isArray(rows) ? rows : []); setAssignmentsPeriod(periodId); setListError(null);
      })
      .catch((err) => {
        if (ticket !== listSeq.current) return;
        // Keep this term's rows from an earlier answer; a first load that fails shows the error, not the empty state.
        if (assignmentsPeriodRef.current !== periodId) { setAssignments([]); setAssignmentsPeriod(periodId); }
        setListError({ period: periodId, error: err });
      })
      .finally(() => { if (ticket === listSeq.current) setListLoadedFor(periodId); });
    // Courses come from the period-scoped curriculum catalog (the Courses
    // page), filtered to those that actually belong to THIS term's semester
    // (a 1st-Sem assignment must not offer a 2nd-Sem course), then normalised
    // to { code, title } so the dropdowns + matching here stay unchanged.
    CoursesAPI.list(periodId)
      .then((rows) => setCourses(Array.isArray(rows)
        ? rows.filter((c) => courseMatchesPeriod(c, currentPeriod)).map((c) => ({ code: c.course_no, title: c.course_title, year_level: c.year_lvl }))
        : []))
      .catch(() => setCourses([]))
      .finally(() => setCoursesFor(periodId));
    FacultyAPI.list(periodId).then((rows) => setFaculty(Array.isArray(rows) ? rows : [])).catch(() => setFaculty([]));
    return listDone;
  }, [periodId, currentPeriod]);

  React.useEffect(() => { refresh(); }, [refresh]);

  React.useEffect(() => {
    setProgressFilter(null);
    if (!periodId || !selectedProgramId) { setOffered(null); return undefined; }
    let cancelled = false;
    CourseOfferingAssignmentsAPI.offered(periodId, selectedProgramId)
      .then((r) => { if (!cancelled) setOffered(r && Number.isFinite(r.offered) ? r.offered : null); })
      .catch(() => { if (!cancelled) setOffered(null); })
      .finally(() => { if (!cancelled) setOfferedLoadedFor(periodId + ':' + selectedProgramId); });
    return () => { cancelled = true; };
  }, [periodId, selectedProgramId]);

  const progress = React.useMemo(() => progressOf(assignments, { programId: selectedProgramId, offered }), [assignments, selectedProgramId, offered]);

  // Carry-over: the first open of the current term copies last school year's same-semester
  // assignments (server side, once). Then the banner asks the Program Head to review and confirm.
  const [carry, setCarry] = React.useState(null);
  const [carryBusy, setCarryBusy] = React.useState(null); // 'all' | 'copy' | row id
  const [carryNotice, setCarryNotice] = React.useState(null); // { text, tone }
  const [copyOpen, setCopyOpen] = React.useState(false);
  const [copySource, setCopySource] = React.useState('');
  const loadCarry = React.useCallback(async () => {
    if (!periodId || !selectedProgramId) { setCarry(null); return; }
    try {
      const s = await CarryOverAPI.status(periodId, selectedProgramId);
      setCarry(s);
      if (s && s.assignments_copied) refresh();
    } catch { setCarry(null); }
    finally { setCarryLoadedFor(periodId + ':' + selectedProgramId); }
  }, [periodId, selectedProgramId, refresh]);
  React.useEffect(() => { loadCarry(); }, [loadCarry]);
  const confirmAllCarried = async () => {
    setCarryBusy('all');
    try {
      const r = await CarryOverAPI.confirmAll(periodId, selectedProgramId);
      setCarryNotice({ tone: 'ok', text: `${r.confirmed} assignment${r.confirmed === 1 ? '' : 's'} confirmed. ${r.notified ? r.notified + ' faculty emailed.' : ''}`.trim() });
      await loadCarry(); refresh();
    } catch (err) { setCarryNotice({ tone: 'error', text: err.message || 'Could not confirm.' }); }
    finally { setCarryBusy(null); }
  };
  const confirmOneCarried = async (row) => {
    setCarryBusy(row.id);
    try {
      await CarryOverAPI.confirmOne(row.id);
      await loadCarry(); refresh();
    } catch (err) { setCarryNotice({ tone: 'error', text: err.message || 'Could not confirm.' }); }
    finally { setCarryBusy(null); }
  };
  const copyFromTerm = async () => {
    if (!copySource) return;
    setCarryBusy('copy');
    try {
      const s = await CarryOverAPI.copyFrom(periodId, selectedProgramId, Number(copySource));
      setCarry(s); setCopyOpen(false);
      setCarryNotice({ tone: 'ok', text: `${s.assignments_copied} assignment${s.assignments_copied === 1 ? '' : 's'} copied from ${s.source ? s.source.label : 'the chosen term'}. Review and confirm them.` });
      refresh();
    } catch (err) { setCarryNotice({ tone: 'error', text: err.message || 'Could not copy.' }); }
    finally { setCarryBusy(null); }
  };
  const isPendingCarry = (row) => Boolean(row && row.carried_over && !row.carry_confirmed_at);

  const onDownload = async (format) => {
    if (downloading || !periodId || !selectedProgramId) return;
    setDownloading(format);
    try {
      const prog = myPrograms.find((p) => p.id === selectedProgramId) || {};
      const meta = { programCode: prog.code, programName: prog.name, termLabel: currentPeriod ? currentPeriod.label : '' };
      if (format === 'xlsx') await downloadAssignmentsXlsx(periodId, selectedProgramId, meta);
      else await downloadAssignmentsPdf(periodId, selectedProgramId, meta);
    } catch (err) {
      showToast(err.message || 'The download failed.');
    } finally {
      setDownloading(null);
    }
  };

  // Open what the link names, once this term's rows are in. Editing needs a
  // writable term; a past term's row is only highlighted.
  const linkedCourse = searchParams.get('course');
  const linkedProgram = Number(searchParams.get('program')) || null;
  const linkedTerm = Number(searchParams.get('term')) || null;
  React.useEffect(() => {
    if (!linkedCourse || !periodId || assignmentsPeriod !== periodId) return;
    if (linkedTerm && linkedTerm !== periodId) return;   // the term switch is on its way
    if (linkedProgram && myPrograms.some((p) => p.id === linkedProgram)) setSelectedProgramId(linkedProgram);
    const wanted = linkedCourse.trim().toLowerCase();
    const row = partitionByArchive(assignments, 'courseassign').main
      .find((a) => String(a.course_code || '').trim().toLowerCase() === wanted);
    if (row) {
      setSearchQuery('');
      setYearFilter('all');
      setHighlightCode(row.course_code);
      if (isCurrentTermActive) setEditingAssignment(row);
    } else {
      showToast(REMOVED_MESSAGE);
    }
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      ['course', 'program', 'term'].forEach((k) => next.delete(k));
      return next;
    }, { replace: true });
  }, [linkedCourse, linkedProgram, linkedTerm, periodId, assignmentsPeriod, assignments, myPrograms, setSelectedProgramId, isCurrentTermActive, setSearchParams]);

  // Bring the linked row into view, briefly marked.
  React.useEffect(() => {
    if (!highlightCode) return undefined;
    const el = document.querySelector('[data-course-row="' + CSS.escape(highlightCode) + '"]');
    if (el) el.scrollIntoView({ block: 'center' });
    const timer = setTimeout(() => setHighlightCode(null), 4000);
    return () => clearTimeout(timer);
  }, [highlightCode]);

  const showTable = assignments.length > 0;
  // Still waiting for the program, this term's rows, the offered count or the carry-over status: show one skeleton
  // for the progress strip, filter bar and table instead of the empty state, then reveal them all at once.
  const programKey = periodId + ':' + selectedProgramId;
  // Also while the terms themselves are still loading (no term yet is not "no assignments").
  const pageLoading = !periodsLoaded || (!!periodId && (!programsLoaded || listLoadedFor !== periodId
    || (!!selectedProgramId && (offeredLoadedFor !== programKey || carryLoadedFor !== programKey))));
  const shownListError = listError && listError.period === periodId ? listError.error : null;

  // Look up a course in the current period's catalog (used to pair the picked
  // code with its title before saving).
  const findCourse = (code) => {
    const cc = String(code || '').trim().toLowerCase();
    return cc ? (courses.find((c) => String(c.code).trim().toLowerCase() === cc) || null) : null;
  };

  // Drop whatever is in the picker, so re-opening it never shows a stale file
  // name from a run the user already abandoned.
  const clearPicker = React.useCallback(() => {
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  // Picking a file no longer uploads it — it hands it to the Preview & Confirm
  // overlay. The write happens there, on "Confirm & Import", and not before.
  const handleReviewFile = () => {
    if (!selectedFile)      { alert('Please choose a file first'); return; }
    if (!periodId)          { alert('Select an academic period first'); return; }
    // An assignment resolves against a (course × program) offering, so a preview
    // taken without a program would warn about problems the real import won't
    // have. selectedProgramId is populated asynchronously; don't race it.
    if (!selectedProgramId) { alert('Still loading your program — try again in a moment.'); return; }
    setShowModal(false);
    setPendingFile(selectedFile);
  };

  // "Confirm & Import" succeeded — everything the old handleConfirmUpload did
  // after a successful upload happens here instead.
  const onUploadCommitted = async (result) => {
    await refresh();
    setUploadCount((n) => n + 1);
    clearPicker();
    // The post-upload validation report still fires. It is now largely redundant
    // with the preview — which shows these same warnings BEFORE the write — but
    // it costs nothing and it is what this page has always done.
    if (result && Array.isArray(result.warnings) && result.warnings.length > 0) {
      setUploadReview({ inserted: result.inserted, warnings: result.warnings });
    }
  };

  // Undone — put the user back where they can pick the RIGHT file.
  const onUploadUndone = async () => {
    await refresh();
    setUploadCount((n) => n + 1);
    setUploadReview(null);
    setPendingFile(null);
    clearPicker();
    setShowModal(true);
  };

  // Add/Edit pick the course + faculty from dropdowns bound to this period's
  // lists, so the backend always resolves a concrete status (the faculty's own
  // status, or 'Unassigned' when no faculty is set). No pre-save gating needed.
  // The Lead and Contributor pickers hold faculty NAMES; send each one's
  // faculty_id with it, so the row points at the Faculty page's record.
  const withFacultyIds = (rec) => {
    const idByName = new Map(partitionByArchive(faculty, 'faculty').main.map((f) => [f.name, f.id]));
    const out = { ...rec };
    if (out.faculty_name !== undefined) out.faculty_id = out.faculty_name ? (idByName.get(out.faculty_name) ?? null) : null;
    if (Array.isArray(out.contributors)) {
      out.contributors = out.contributors.filter(Boolean).map((c) => (typeof c === 'string'
        ? { faculty_id: idByName.get(c) ?? null, faculty_name: c }
        : c));
    }
    return out;
  };

  const onAddAssignment = async (rawRecord) => {
    // The combined picker stores only the code; pair it with the offering's
    // title so the saved row carries both course no. and course name.
    const course = findCourse(rawRecord.course_code);
    const record = withFacultyIds({ ...rawRecord, course_name: course ? course.title : (rawRecord.course_name || '') });
    await CourseOfferingAssignmentsAPI.create(record, periodId, selectedProgramId);
    await refresh();
    setUploadCount((n) => n + 1);   // a manual add is undoable too
  };

  const onSaveEdit = async (rawPatch) => {
    const patch = withFacultyIds(rawPatch);
    // Keep course_name in lockstep with a changed course_code (combined picker).
    if (patch.course_code !== undefined) {
      const course = findCourse(patch.course_code);
      patch.course_name = course ? course.title : (patch.course_name || '');
    }
    await CourseOfferingAssignmentsAPI.update(editingAssignment.id, patch);
    await refresh();
  };

  // "Remove" in the Edit modal archives the row — it leaves the main
  // table and shows up in the global Floating Archive instead.
  const onArchiveAssignment = async () => {
    if (!editingAssignment) return;
    await CourseOfferingAssignmentsAPI.update(editingAssignment.id, { status: 'Archived' });
    await refresh();
    setEditingAssignment(null);
  };


  // Re-validate every assignment in this period against the CURRENT course
  // catalog + faculty list and persist the recomputed statuses. Useful when
  // the course/faculty source changed and some rows no longer resolve.
  const onRevalidate = async () => {
    if (!periodId || revalidating) return;
    setRevalidating(true);
    try {
      const r = await CourseOfferingAssignmentsAPI.revalidate(periodId);
      await refresh();
      const summary = (r && r.summary) || {};
      const breakdown = Object.keys(summary).length
        ? Object.entries(summary).map(([status, n]) => `${status}: ${n}`).join('\n')
        : 'No assignments to validate.';
      alert(
        `Re-validated ${r.total} assignment${r.total === 1 ? '' : 's'} — ${r.changed} status change${r.changed === 1 ? '' : 's'}.\n\n`
        + breakdown
      );
    } catch (err) {
      alert('Re-validate failed: ' + (err.message || 'unknown error'));
    } finally {
      setRevalidating(false);
    }
  };

  // Edit-status handler for the course-assignment archive (restore → Active).
  const onEditStatus = React.useCallback(async (row, newStatus) => {
    await CourseOfferingAssignmentsAPI.update(row.id, { status: newStatus });
    await refresh();
  }, [refresh]);

  const visibleAssignments = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let rows = q
      ? assignments.filter((a) => [a.course_code, a.course_name, a.faculty_name].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)))
      : assignments.slice();
    // Year-level filter (1st–4th); 'all' keeps everything.
    if (yearFilter !== 'all') {
      rows = rows.filter((a) => yearLevelNum(a.year_level) === yearFilter);
    }
    // A click on the progress strip.
    if (progressFilter) rows = rows.filter((a) => matchesProgress(a, progressFilter));
    // Sorting is handled by the table's column headers; here we only filter
    // and drop archived assignments to the global Archive view.
    return partitionByArchive(rows, 'courseassign').main;
  }, [assignments, searchQuery, yearFilter, progressFilter]);

  // Per-year-level counts for the YearFilter segments, computed from the
  // currently-loaded (non-archived) assignments — independent of search/year so
  // the segment numbers stay stable. Uses the shared year-level normalization.
  const yearCounts = React.useMemo(() => {
    const main = partitionByArchive(assignments, 'courseassign').main;
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    main.forEach((a) => { const n = yearLevelNum(a.year_level); if (n) counts[n] += 1; });
    return { counts, total: main.length };
  }, [assignments]);

  // Column-header sort for the assignments table (default: Course No. asc).
  const ASSIGN_COLUMNS = [
    { key: 'course_code',   label: 'COURSE NO.',       className: dt.cCode, type: 'text' },
    { key: 'course_name',   label: 'COURSE OFFERING',  className: dt.cMain, type: 'text' },
    { key: 'year_level',    label: 'YEAR LEVEL',       className: dt.cShort, type: 'number', sortValue: (r) => yearLevelNum(r.year_level) || 99 },
    { key: 'faculty_name',  label: 'LEAD FACULTY',     className: dt.cRole, type: 'text' },
    { key: 'contributors',  label: 'CONTRIBUTORS',     className: dt.cRole, type: 'text', sortable: false },
    // When the CURRENT Lead was assigned (earlier Leads are in the History tab).
    { key: 'date_assigned', label: 'DATE ASSIGNED',    className: dt.cDate, type: 'date' },
    { key: 'last_change',   label: 'LAST UPDATED',     className: `${dt.cDate} ${dt.cGapLeft}`, type: 'date', sortValue: (r) => (r.last_change ? r.last_change.at : null) },
    // Pre-assigned until the registrar's Subject Offerings confirm it.
    // An access-width chip column: "Confirmed (official) · Jun 1" doesn't fit a status chip.
    { key: 'official_confirmed_at', label: 'OFFICIAL',  className: dt.cAccess, type: 'date' },
  ];
  const [assignSort, setAssignSort] = React.useState({ sortKey: 'course_code', sortDir: 'asc' });
  const onAssignSort = (key) => setAssignSort((s) => nextSort(s, key));
  const fit = useTableFit();
  const sortedAssignments = sortRows(visibleAssignments, ASSIGN_COLUMNS, assignSort.sortKey, assignSort.sortDir);

  // Faculty options for the searchable Assigned-Faculty dropdown.
  // { value: name, label: name, sub: role } — the dropdown shows the role as
  // muted secondary text (same UI as the Industry Consultant Name field).
  // Mirror the Faculty list: archived faculty (Emeritus / Inactive) drop out of
  // the Faculty page's main table, so they must NOT be assignable here either —
  // only Active faculty can take a new course.
  const facultyOptions = partitionByArchive(faculty, 'faculty').main
    .map((f) => ({ value: f.name, label: f.name, sub: f.role || '' }));

  // Courses already on the table (non-archived) can't be assigned twice — the
  // combined picker hides them. (The row being edited keeps its own course
  // visible; CoursePicker excludes everything except the current value.)
  const assignedCodeSet = React.useMemo(() => {
    const main = partitionByArchive(assignments, 'courseassign').main;
    return new Set(main.map((a) => String(a.course_code || '').toLowerCase()).filter(Boolean));
  }, [assignments]);
  const assignedExcludeCodes = React.useMemo(() => Array.from(assignedCodeSet), [assignedCodeSet]);

  // Combined "Course Offering" field — one grouped, year-leveled picker (sourced
  // from Course Offerings) that carries the course no. + name together. Shared
  // by Add and Edit so both use the same dropdown layout.
  const courseOfferingField = {
    key: 'course_code', label: 'Course Offering', required: true,
    render: ({ value, onChange }) => (
      <CoursePicker
        value={value}
        onChange={(code) => onChange(code)}
        courses={courses}
        excludeCodes={assignedExcludeCodes}
        loading={!!periodId && coursesFor !== periodId}
      />
    ),
  };

  // Contributors (co-teachers) — a multi-select beside the single Lead Faculty.
  // `type: 'checkboxes'` only tells the modals to keep this value as an ARRAY
  // (init + dirty-diff); the custom render swaps in the chip picker, which reads
  // the live lead from `values` so the lead can't also be a contributor.
  // Value is an array of faculty NAMES; the backend resolves ids + dedupes.
  const contributorsField = {
    key: 'contributors', label: 'Contributors', type: 'checkboxes',
    render: ({ value, onChange, values }) => (
      <ContributorsPicker
        value={Array.isArray(value) ? value : []}
        onChange={onChange}
        options={facultyOptions}
        excludeValue={values && values.faculty_name}
      />
    ),
  };

  const addFields = [
    courseOfferingField,
    { key: 'faculty_name', label: 'Lead Faculty', type: 'searchable-select', options: facultyOptions, placeholder: 'Search faculty…' },
    contributorsField,
  ];

  // Program switcher — shown only when the user heads more than one program.
  const programSwitcher = (
    <div style={{ position: 'relative' }}>
      <button onClick={() => setProgramMenuOpen((v) => !v)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 12px', background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: 8, color: '#334155', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
        <span>Program: <strong style={{ color: '#0F172A' }}>{currentProgram ? currentProgram.code : '—'}</strong></span>
        <ChevronDown size={15} color="#64748B" />
      </button>
      {programMenuOpen && (
        <>
          <div onClick={() => setProgramMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 4 }} />
          <div style={{ position: 'absolute', top: '110%', left: 0, background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', minWidth: 260, padding: 6, zIndex: 5 }}>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#64748B', padding: '6px 10px 4px' }}>Your programs</div>
            {myPrograms.map((p) => {
              const active = p.id === selectedProgramId;
              return (
                <button key={p.id} onClick={() => { setSelectedProgramId(p.id); setProgramMenuOpen(false); }} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%', textAlign: 'left', background: active ? '#F1F5F9' : 'transparent', border: 'none', cursor: 'pointer', padding: '8px 10px', borderRadius: 6 }}>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>{p.code}</span>
                    <span style={{ fontSize: 12, color: '#64748B', marginLeft: 8 }}>{p.name}</span>
                  </span>
                  {active && <Check size={15} color="#18191A" />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );

  // Shown when the signed-in user heads NO program this term.
  const blockedState = (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
      <div style={{ width: 92, height: 92, borderRadius: 12, background: '#FEF3C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <AlertTriangle size={40} color="#B45309" />
      </div>
      <div style={{ fontSize: 18, fontWeight: 600, color: '#18191A' }}>No program assigned for this term</div>
      <div style={{ color: '#6B7280', textAlign: 'center', maxWidth: 440 }}>
        You're not set as a Program Head for any program in {currentPeriod ? currentPeriod.label : 'this term'}. Ask your Dean to assign you, or switch to a term where you're already assigned.
      </div>
    </div>
  );

  const content = (
    <div style={{ background: '#FFFFFF', height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Program identity — LINE 1 "BSIT: Course Assignment", LINE 2 full name;
          action buttons on the right (Re-validate is icon-only). */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <div style={{ minWidth: 0, display: 'flex', gap: 12 }}>
            <div style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, background: '#18191A', flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <h1 className={titleClass}>{programCode ? `${programCode}: Course Assignment` : (periodId && !programsLoaded ? <Bone w={260} h={24} /> : 'Course Assignment')}</h1>
              {programName ? <div className={subtitleClass}>{programName}</div> : (periodId && !programsLoaded && <div className={subtitleClass}><Bone w={220} h={13} style={{ marginTop: 6 }} /></div>)}
            </div>
          </div>
          {hasMultiplePrograms && programSwitcher}
        </div>
        {!noProgramAssigned && (
          <HeaderActions>
            {isCurrentTermActive && <HeaderButton variant="primary" onClick={() => setShowAddModal(true)} disabled={!periodId || !selectedProgramId} icon={<Plus />} title="Add a course assignment" aria-label="Add a course assignment">Add</HeaderButton>}
            <HeaderButton variant={isCurrentTermActive ? 'secondary' : 'primary'} onClick={() => { if (assignments.length > 0) { setConfirmUpload(true); } else { setShowModal(true); } }} disabled={!periodId || !isCurrentTermActive} icon={<Upload />} title="Bulk upload the Teaching Assignment file" aria-label="Bulk upload the Teaching Assignment file">Bulk Upload</HeaderButton>
            {showTable && (
              <HeaderButton onClick={() => setShowCompare(true)} disabled={!periodId || !isCurrentTermActive || !selectedProgramId}
                icon={<GitPullRequest />}>Compare with official</HeaderButton>
            )}
            <UndoUploadButton entity="course_offering_assignments" periodId={periodId} disabled={!periodId || !isCurrentTermActive} refreshKey={uploadCount} onUndone={refresh} hideWhenEmpty />
            {(downloading || revalidating) && (
              <ShimmerProgressBar inline width={56} label={revalidating ? 'Re-validating the assignments' : 'Preparing the download'} style={{ alignSelf: 'center' }} />
            )}
            {showTable && (
              <div style={{ position: 'relative' }}>
                <HeaderButton variant="icon" onClick={() => setMoreOpen((v) => !v)} aria-haspopup="menu" aria-expanded={moreOpen}
                  aria-label="More actions" title="More actions" icon={<MoreHorizontal />}
                  style={moreOpen ? { background: '#F3F4F6' } : undefined} />
                {moreOpen && (
                  <>
                    <div onClick={() => setMoreOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 4 }} />
                    <div role="menu" style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 10, boxShadow: '0 10px 28px rgba(15,23,42,0.14)', minWidth: 240, padding: 4, zIndex: 5 }}>
                      {[
                        { key: 'reval', icon: <RefreshCw size={15} />, label: revalidating ? 'Re-validating…' : 'Re-validate', hint: 'Re-check courses & faculty', onClick: onRevalidate, disabled: revalidating },
                        { key: 'xlsx', icon: <Download size={15} />, label: downloading === 'xlsx' ? 'Preparing…' : 'Download Excel', hint: '.xlsx', onClick: () => onDownload('xlsx'), disabled: !selectedProgramId || !!downloading },
                        { key: 'pdf', icon: <Download size={15} />, label: downloading === 'pdf' ? 'Preparing…' : 'Download PDF', hint: 'UNC form', onClick: () => onDownload('pdf'), disabled: !selectedProgramId || !!downloading },
                      ].map((it) => (
                        <button key={it.key} type="button" role="menuitem" disabled={it.disabled}
                          onClick={() => { setMoreOpen(false); it.onClick(); }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = '#F3F4F6'; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                          style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', background: 'transparent', border: 'none', padding: '9px 10px', borderRadius: 6, fontFamily: 'inherit', fontSize: 13, color: '#18191A', cursor: it.disabled ? 'not-allowed' : 'pointer', opacity: it.disabled ? 0.5 : 1, whiteSpace: 'nowrap' }}>
                          <span style={{ color: '#6B7280', display: 'inline-flex' }}>{it.icon}</span>
                          <span style={{ flex: 1 }}>{it.label}</span>
                          <span style={{ fontSize: 11.5, color: '#9CA3AF' }}>{it.hint}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </HeaderActions>
        )}
      </div>


      {/* Top toolbar — the Current Term selector stays visible even when the
          user has no program this term, so they can always switch back to a
          term where they're assigned (View Archived hides while blocked). */}
      <TermBar compact enableNextTerm right={<>
        {!noProgramAssigned && <ViewArchivedButton moduleType="course_offering_assignments" onEditStatus={onEditStatus} />}
      </>} />

      {noProgramAssigned ? blockedState : (<>

      {!isCurrentTermActive && currentPeriod && (
        <div style={{ marginBottom: 12, padding: '10px 14px', background: '#FEF3C7', border: '1px solid #FCD34D', borderRadius: 8, color: '#92400E', fontSize: 13, lineHeight: '1.4' }}>
          <strong>Read-only:</strong> {currentPeriod.label} is not the current term. Switch to the current term to make changes.
        </div>
      )}
      <TermOpenNote what="this semester's course assignments" />

      {carryNotice && (
        <div role="status" style={{ marginBottom: 12, padding: '10px 14px', borderRadius: 8, fontSize: 13, lineHeight: 1.4, display: 'flex', justifyContent: 'space-between', gap: 12, ...(carryNotice.tone === 'error' ? { background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B' } : { background: '#F0FDF4', border: '1px solid #BBF7D0', color: '#166534' }) }}>
          <span>{carryNotice.text}</span>
          <button type="button" onClick={() => setCarryNotice(null)} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontSize: 16, lineHeight: 1 }}>×</button>
        </div>
      )}
      {!pageLoading && carry && carry.state === 'copied' && carry.pending > 0 && (
        <div role="status" style={{ marginBottom: 12, padding: '12px 14px', background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 8, color: '#1E3A8A', fontSize: 13, lineHeight: 1.45, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span>
            These assignments were carried over from <strong>{carry.source ? carry.source.label : 'the previous school year'}</strong>. Review and confirm.
            {' '}{carry.pending} still to confirm. Faculty are told only when a row is confirmed.
            {carry.courses_skipped && carry.courses_skipped.length > 0 && (
              <span style={{ display: 'block', marginTop: 4, color: '#334155' }}>Not carried over (not offered this term): {carry.courses_skipped.join(', ')}.</span>
            )}
          </span>
          {isCurrentTermActive && (
            <ActionBtn onClick={confirmAllCarried} disabled={carryBusy === 'all'} icon={<CheckCircle size={18} color="#FFFFFF" />} label={carryBusy === 'all' ? <>Confirming… <ShimmerProgressBar inline label="Confirming the carried-over assignments" style={{ marginLeft: 6 }} /></> : `Confirm all (${carry.pending})`} />
          )}
        </div>
      )}
      {/* "Copy from a previous term" sits beside Bulk Upload while the program has no assignments in this term. */}
      {!pageLoading && carry && (carry.state === 'no_source' || (carry.choices && carry.choices.length > 0)) && isCurrentTermActive && (
        <div role="status" style={{ marginBottom: 12, padding: '12px 14px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, color: '#334155', fontSize: 13, lineHeight: 1.45 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <span>{carry.state === 'no_source'
              ? <>There is no {currentPeriod ? currentPeriod.semester : 'same-semester'} term in the previous school year to copy from, so this term starts blank.</>
              : <>This term has no course assignments for this program yet: use Bulk Upload (the registrar's Teaching Assignment), or copy them from a previous term.</>}</span>
            {carry.choices && carry.choices.length > 0 && !copyOpen && (
              <ActionBtn variant="white" onClick={() => { setCopySource(String(carry.choices[0].academic_period_id)); setCopyOpen(true); }} icon={<Clipboard size={18} color="#374151" />} label="Copy from a previous term" />
            )}
          </div>
          {copyOpen && (
            <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <label htmlFor="carry-source" style={{ fontWeight: 600 }}>Copy the assignments of</label>
              <select id="carry-source" value={copySource} onChange={(e) => setCopySource(e.target.value)} style={{ height: 36, borderRadius: 6, border: '1px solid #D1D5DB', padding: '0 8px', fontSize: 13 }}>
                {carry.choices.map((c) => <option key={c.academic_period_id} value={c.academic_period_id}>{c.label}</option>)}
              </select>
              <ActionBtn onClick={copyFromTerm} disabled={carryBusy === 'copy'} icon={<Clipboard size={18} color="#FFFFFF" />} label={carryBusy === 'copy' ? <>Copying… <ShimmerProgressBar inline label="Copying the assignments" style={{ marginLeft: 6 }} /></> : 'Copy'} />
              <ActionBtn variant="white" onClick={() => setCopyOpen(false)} icon={null} label="Cancel" />
            </div>
          )}
        </div>
      )}

      {pageLoading && (
        <Loading label="Loading course assignments…">
          <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, padding: '6px 12px', background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: 9999, width: 'fit-content' }}>
            <Bone w={150} h={14} /><Bone w={70} h={14} /><Bone w={96} h={14} />
          </div>
          <div aria-hidden="true" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
            <Bone w={360} h={40} style={{ borderRadius: 9999 }} /><Bone w={260} h={34} style={{ borderRadius: 9999 }} /><Bone w={110} h={12} />
          </div>
          <div className={`${styles['table-container']} ${dt.card}`}>
            <table className={dt.table}>
              <thead style={{ position: 'sticky', top: 0, background: '#FFFFFF', zIndex: 1 }}>
                <tr>
                  {ASSIGN_COLUMNS.map((col) => <th key={col.key} className={col.className}>{col.label}</th>)}
                  <th className={dt.cActions} aria-label="Actions"></th>
                </tr>
              </thead>
              <tbody>
                <SkeletonRows rows={8} cols={['text', 'text', 'text', 'two', 'text', 'text', 'text', 'text', 'actions']}
                  classes={[...ASSIGN_COLUMNS.map((col) => col.className), dt.cActions]} />
              </tbody>
            </table>
          </div>
        </Loading>
      )}

      {/* Progress strip: each part filters the table (utils/assignmentProgress.js). */}
      {!pageLoading && showTable && (() => {
        const part = (key, text, tone) => {
          const active = progressFilter === key;
          return (
            <button type="button" key={key} aria-pressed={active} onClick={() => setProgressFilter(active ? null : key)}
              title={active ? 'Show all rows' : 'Show only these rows'}
              style={{ background: active ? '#18191A' : 'transparent', color: active ? '#FFFFFF' : (tone || '#18191A'), border: 'none', borderRadius: 9999, padding: '3px 10px', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
              {text}
            </button>
          );
        };
        const dot = <span aria-hidden="true" style={{ color: '#9CA3AF' }}>·</span>;
        return (
          <div role="group" aria-label="Course assignment progress" style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', marginBottom: 10, padding: '6px 8px', background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: 9999, width: 'fit-content', maxWidth: '100%' }}>
            {part('assigned', progress.assigned + (progress.offered != null ? ' of ' + progress.offered : '') + ' course' + ((progress.offered != null ? progress.offered : progress.assigned) === 1 ? '' : 's') + ' assigned')}
            {dot}
            {part('notified', progress.notified + ' notified', '#166534')}
            {dot}
            {part('not_notified', progress.notNotified + ' not notified', progress.notNotified ? '#B45309' : '#6B7280')}
            {progressFilter && (
              <button type="button" onClick={() => setProgressFilter(null)} style={{ background: 'none', border: 'none', color: '#6B7280', fontSize: 12, textDecoration: 'underline', cursor: 'pointer', marginLeft: 4 }}>Show all</button>
            )}
          </div>
        );
      })()}

      {/* Filter bar directly above the table — left-aligned: search beside the
          year-level filter. */}
      {!pageLoading && showTable && shownListError && <StaleListNotice what="the course assignments" onRetry={refresh} />}
      {!pageLoading && showTable && (
        <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div className={syllabusStyles['section-select']} style={{ display: 'flex', alignItems: 'center', padding: '6px 12px', height: 40, borderRadius: 9999, background: 'transparent', border: '1px solid #D1D5DB', flex: '0 1 360px', minWidth: 220, maxWidth: 420 }}>
            <Search size={16} style={{ marginRight: 8, color: '#374151' }} />
            <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search by course no., offering, or faculty" style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 14 }} />
          </div>
          <YearFilter value={yearFilter} onChange={setYearFilter} counts={yearCounts.counts} total={yearCounts.total} />
          <ShowingCount count={visibleAssignments.length} noun="assignments" singular="assignment" />
        </div>
      )}

      {!pageLoading && showTable && (
        <div className={`${styles['table-container']} ${dt.card}`}>
          {sortedAssignments.length === 0 ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '48px 20px', textAlign: 'center' }}>
              <div style={{ width: 72, height: 72, borderRadius: 12, background: '#F3F4F6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Clipboard size={30} color="#9CA3AF" />
              </div>
              <div style={{ fontSize: 15, fontWeight: 600, color: '#18191A' }}>
                {yearFilter !== 'all' ? ('No ' + (YEAR_ORDINAL[yearFilter] || '') + '-year assignments yet') : 'No matching assignments'}
              </div>
              <div style={{ fontSize: 13, color: '#6B7280', maxWidth: 360 }}>
                {searchQuery.trim()
                  ? ('Nothing matches “' + searchQuery.trim() + '”.')
                  : (yearFilter !== 'all' ? 'Try a different year level, or upload assignments for this one.' : 'Adjust your filters to see assignments.')}
              </div>
            </div>
          ) : (
          <table ref={fit} className={dt.table}>
            <thead style={{ position: 'sticky', top: 0, background: '#FFFFFF', zIndex: 1 }}>
              <tr>
                {ASSIGN_COLUMNS.map((col) => (
                  <SortableTh key={col.key} col={col} sortKey={assignSort.sortKey} sortDir={assignSort.sortDir} onSort={onAssignSort} />
                ))}
                <th className={dt.cActions} aria-label="Actions"></th>
              </tr>
            </thead>
            <tbody>
              {sortedAssignments.map((row) => (
                <tr key={row.id} data-course-row={row.course_code} style={highlightCode === row.course_code ? { background: '#FEF9C3' } : undefined}>
                  <td className={dt.cCode}>{row.course_code}</td>
                  <td className={dt.cMain}>
                    {row.course_name || ''}
                    {isPendingCarry(row) && (
                      <span title="Copied from the same semester last school year. Confirm it, or edit it (which also confirms it)." style={{ marginLeft: 8, padding: '2px 8px', borderRadius: 4, fontSize: 11, fontWeight: 600, background: '#DBEAFE', color: '#1E40AF', whiteSpace: 'nowrap', cursor: 'help', verticalAlign: 'middle' }}>
                        Carried over
                      </span>
                    )}
                    {Array.isArray(row.dropped_contributors) && row.dropped_contributors.length > 0 && (
                      <div style={{ fontSize: 11, color: '#6B7280', whiteSpace: 'normal', marginTop: 2 }}>Not carried over (inactive): {row.dropped_contributors.map(displayName).join(', ')}</div>
                    )}
                  </td>
                  <td className={dt.cShort}>{(() => { const n = yearLevelNum(row.year_level); return n ? (YEAR_ORDINAL[n] + ' Year') : (row.year_level || <span style={{ color: '#9CA3AF' }}>—</span>); })()}</td>
                  <td className={dt.cRole}>
                    {row.faculty_name ? (
                      <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0, maxWidth: '100%' }}>
                        <span title={displayName(row.faculty_name)} style={{ display: 'inline-flex', alignItems: 'center', maxWidth: '100%', padding: '2px 9px', borderRadius: 9999, fontSize: 12, color: '#0F172A', background: '#F1F5F9', border: '1px solid #E2E8F0' }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName(row.faculty_name)}</span>
                        </span>
                        {row.faculty_name && row.lead_in_faculty_list === false && <NotListed status={row.lead_faculty_status} />}
                        <SectionsLine sections={sectionsFor(row, { faculty_id: row.faculty_id, faculty_name: row.faculty_name })} />
                        <DeliveryLine status={row.delivery && row.delivery.lead} />
                      </span>
                    ) : (
                      <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                        <span style={{ color: '#9CA3AF' }}>No lead yet</span>
                        {row.previous_lead_name && (
                          <span style={{ color: '#6B7280', fontSize: 12, marginTop: 2 }}>Previously: {displayName(row.previous_lead_name)}</span>
                        )}
                      </span>
                    )}
                  </td>
                  <td className={dt.cRole}>
                    {(() => {
                      const list = Array.isArray(row.contributors) ? row.contributors : [];
                      if (list.length === 0) return <span style={{ color: '#9CA3AF' }}>—</span>;
                      const shown = list.slice(0, 2);
                      const extra = list.length - shown.length;
                      const chip = { display: 'inline-flex', alignItems: 'center', maxWidth: 130, padding: '2px 9px', borderRadius: 9999, fontSize: 12, color: '#0F172A', background: '#F1F5F9', border: '1px solid #E2E8F0' };
                      return (
                        <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                          {shown.map((c, i) => (
                            <span key={(c && c.faculty_id) || c.faculty_name || i} style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0, maxWidth: 130 }}>
                              <span title={displayName(c.faculty_name)} style={chip}>
                                <DeliveryIcon status={row.delivery && row.delivery.contributors ? row.delivery.contributors[c.faculty_id || c.faculty_name] : null} />
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName(c.faculty_name)}</span>
                              </span>
                              {c && c.in_faculty_list === false && <NotListed status={c.faculty_status} />}
                              <SectionsLine sections={sectionsFor(row, c)} />
                            </span>
                          ))}
                          {extra > 0 && (
                            <span title={list.slice(2).map((c) => displayName(c.faculty_name)).join(', ')} style={{ ...chip, fontWeight: 600, color: '#475569' }}>+{extra}</span>
                          )}
                        </span>
                      );
                    })()}
                  </td>
                  <td className={dt.cDate}>
                    <DateCell value={row.date_assigned} />
                  </td>
                  <td className={`${dt.cDate} ${dt.cGapLeft}`}>
                    {row.last_change ? (
                      <span title={formatTimestamp(row.last_change.at)} style={{ fontSize: 13, color: '#374151', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'help' }}>
                        {lastUpdatedText(row.last_change)}
                      </span>
                    ) : <span style={{ color: '#9CA3AF' }}>—</span>}
                  </td>
                  <td className={dt.cAccess}>
                    {row.official_confirmed_at ? (
                      <span title={'Matched the registrar’s Subject Offerings ' + formatTimestamp(row.official_confirmed_at)}
                        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4, padding: '2px 8px', borderRadius: 4, fontSize: 12, fontWeight: 600, background: '#DCFCE7', color: '#15803D', border: '1px solid #BBF7D0', cursor: 'help' }}>
                        Confirmed (official) · {fmtDay(row.official_confirmed_at)}
                      </span>
                    ) : (
                      <span title="Not yet matched against the registrar’s Subject Offerings"
                        style={{ display: 'inline-flex', justifyContent: 'center', padding: '2px 8px', borderRadius: 4, fontSize: 12, fontWeight: 600, background: '#F3F4F6', color: '#6B7280', border: '1px solid #E5E7EB' }}>
                        Pre-assigned
                      </span>
                    )}
                  </td>
                  <td className={dt.cActions}>
                    <RowActionsMenu
                      row={row}
                      inline={[
                        isCurrentTermActive && isPendingCarry(row) && { key: 'confirm', label: carryBusy === row.id ? 'Confirming…' : 'Confirm', icon: <CheckCircle size={16} />, onClick: (r) => { if (!carryBusy) confirmOneCarried(r); } },
                        isCurrentTermActive && { key: 'edit', label: 'Edit', icon: <Edit3 size={14} />, onClick: (r) => setEditingAssignment(r), primary: true },
                      ].filter(Boolean)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </div>
      )}

      {!pageLoading && !showTable && shownListError && <ListError what="the course assignments" error={shownListError} onRetry={refresh} />}

      {!pageLoading && !showTable && !shownListError && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <div style={{ width: 92, height: 92, borderRadius: 12, background: '#F3F4F6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Clipboard size={40} color="#9CA3AF" />
          </div>
          <div style={{ fontSize: 18, fontWeight: 600, color: '#18191A' }}>No course assignments yet</div>
          <div style={{ color: '#6B7280', textAlign: 'center', maxWidth: 480 }}>{periodId ? ('Upload the course assignment file for ' + (currentPeriod ? currentPeriod.label : 'this period') + ', or add courses one at a time. Each one is checked against Course Offerings and Faculty.') : 'Select an academic period to begin.'}</div>
          {periodId && selectedProgramId && offered === 0 && (
            <div role="note" style={{ color: '#92400E', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, padding: '8px 12px', fontSize: 13, textAlign: 'center', maxWidth: 480 }}>
              Course Offerings has no courses for this program in this term yet. <Link to="/program-head/course-offerings" style={{ color: '#92400E', fontWeight: 600 }}>Upload the Program of Study on Course Offerings</Link> first.
            </div>
          )}
          {periodId && isCurrentTermActive && selectedProgramId && (
            <button type="button" onClick={() => setShowAddModal(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 4, padding: '8px 16px', height: 38, background: '#18191A', color: '#FFFFFF', border: 'none', borderRadius: 6, fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>
              <Plus size={16} color="#FFFFFF" /> Add one assignment
            </button>
          )}
        </div>
      )}

      </>)}

      {showAddModal && (
        <AddRecordModal
          title="Add Course Assignment"
          fields={addFields}
          onSubmit={onAddAssignment}
          onClose={() => setShowAddModal(false)}
        />
      )}

      {editingAssignment && (() => {
        // The name in the Teaching Assignment export is the course's Lead Faculty,
        // so the Lead is already set after an upload. The Program Head can change
        // it to any Active faculty member; the current Lead and Contributors are
        // tagged so they're easy to spot. A Lead no longer in the Active list is
        // kept as an option so it still displays.
        const editContribNames = Array.isArray(editingAssignment.contributors)
          ? editingAssignment.contributors.map((c) => c.faculty_name).filter(Boolean)
          : [];
        const leadName = editingAssignment.faculty_name ? String(editingAssignment.faculty_name).trim() : '';
        const norm = (n) => String(n || '').trim().toLowerCase();
        const leadOptions = facultyOptions.map((o) => ({
          ...o,
          sub: norm(o.value) === norm(leadName) ? 'Lead'
            : editContribNames.some((n) => norm(n) === norm(o.value)) ? 'Contributor' : o.sub,
        }));
        if (leadName && !leadOptions.some((o) => norm(o.value) === norm(leadName))) {
          leadOptions.unshift({ value: leadName, label: leadName, sub: 'Lead' });
        }
        return (
        <EditEntityModal
          key={'ca-edit-' + editingAssignment.id}
          title="Edit assignment"
          termLabel={currentPeriod ? currentPeriod.label : undefined}
          fields={[
            courseOfferingField,
            {
              key: 'faculty_name', label: 'Lead Faculty', type: 'searchable-select',
              options: leadOptions, placeholder: 'Search faculty…', searchable: true,
              highlight: editingAssignment.status === 'Unassigned' && !editingAssignment.faculty_id,
            },
            contributorsField,
          ]}
          // The modal manages contributors as an array of NAMES; the stored
          // shape is { faculty_id, faculty_name }, so flatten to names here.
          record={{
            ...editingAssignment,
            contributors: Array.isArray(editingAssignment.contributors)
              ? editingAssignment.contributors.map((c) => c.faculty_name)
              : [],
          }}
          onSave={onSaveEdit}
          onClose={() => setEditingAssignment(null)}
          onRemove={onArchiveAssignment}
          removeLabel="Remove"
          width="min(620px, 94vw)"
          tabs={[
            {
              key: 'notifications', label: 'Notifications',
              render: () => (
                <DeliveryPanel row={editingAssignment} readOnly={!isCurrentTermActive}
                  onResend={async (facultyId) => { const r = await CourseOfferingAssignmentsAPI.notify(editingAssignment.id, facultyId); refresh(); return r; }} />
              ),
            },
            {
              key: 'history', label: 'History',
              render: () => <HistoryTimeline assignmentId={editingAssignment.id} periodId={periodId} courseCode={editingAssignment.course_code} />,
            },
          ]}
        />
        );
      })()}

      <ConfirmModal
        open={confirmUpload}
        title="Replace course assignment data?"
        message={'Uploading a file will replace existing course assignments for ' + (currentPeriod ? currentPeriod.label : 'this period') + '. You\'ll review the file before anything is saved. Proceed?'}
        confirmLabel="Continue to upload"
        onConfirm={() => { setConfirmUpload(false); setShowModal(true); }}
        onCancel={() => setConfirmUpload(false)}
      />

      {uploadReview && (
        <>
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 60 }} onClick={() => setUploadReview(null)} />
          <div role="dialog" aria-modal="true" style={{ position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: 'min(640px, 92vw)', maxHeight: '80vh', background: '#FFFFFF', borderRadius: 12, zIndex: 61, display: 'flex', flexDirection: 'column', boxShadow: '0 18px 50px rgba(0,0,0,0.25)' }}>
            <div style={{ padding: '20px 24px', borderBottom: '1px solid #E5E7EB' }}>
              <div style={{ fontSize: 20, fontWeight: 600, color: '#18191A' }}>Upload validation</div>
              <div style={{ fontSize: 13, color: '#6B7280', marginTop: 2 }}>
                {uploadReview.inserted} assignment{uploadReview.inserted === 1 ? '' : 's'} imported. {uploadReview.warnings.length} need{uploadReview.warnings.length === 1 ? 's' : ''} attention:
              </div>
            </div>
            <div style={{ padding: '8px 24px', overflowY: 'auto' }}>
              {uploadReview.warnings.map((w, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '10px 0', borderBottom: '1px solid #F3F4F6' }}>
                  <div style={{ fontSize: 14, color: '#18191A' }}>
                    <strong>Row {w.row}</strong> — {w.course_code}{w.faculty_name ? ' / ' + displayName(w.faculty_name) : ''}
                    <div style={{ fontSize: 12, color: '#6B7280', marginTop: 2 }}>{w.message}</div>
                  </div>
                  <span style={{ ...statusPillStyle('courseassign', w.status), padding: '4px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>{w.status}</span>
                </div>
              ))}
            </div>
            <div style={{ padding: '16px 24px', borderTop: '1px solid #E5E7EB', display: 'flex', justifyContent: 'flex-end' }}>
              <button onClick={() => setUploadReview(null)} style={{ height: 40, padding: '0 20px', background: '#18191A', color: '#FFFFFF', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 500 }}>Got it</button>
            </div>
          </div>
        </>
      )}


      <DialogShell
        open={showModal}
        onBackdropClick={() => setShowModal(false)}
        ariaLabel="Upload Course Assignment"
        panelStyle={{ width: 600, maxWidth: '94vw', padding: 24, background: '#FFFFFF', borderRadius: 10, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 10px 30px rgba(0,0,0,0.15)' }}
      >
            <div style={{ fontSize: 20, fontWeight: 600 }}>Upload Course Assignment</div>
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
              <button onClick={() => { clearPicker(); setShowModal(false); }} style={{ flex: 1, height: 40, background: '#FFFFFF', border: '1px solid #18191A', borderRadius: 8, color: '#18191A', cursor: 'pointer', fontWeight: 500 }}>Cancel</button>
              <button disabled={!selectedFile} onClick={handleReviewFile} style={{ flex: 1, height: 40, background: '#18191A', border: 'none', borderRadius: 8, color: '#FFFFFF', cursor: selectedFile ? 'pointer' : 'not-allowed', fontWeight: 500, opacity: selectedFile ? 1 : 0.6 }}>Review file</button>
            </div>
      </DialogShell>


      <OfficialCompareModal
        open={showCompare}
        onClose={() => setShowCompare(false)}
        periodId={periodId}
        programId={selectedProgramId}
        programCode={programCode}
        // One undoable batch: bump the Undo button so it offers it.
        onCommitted={async () => { await refresh(); setUploadCount((n) => n + 1); }}
      />

      {/* Preview & Confirm, then the 30-second undo toast.
          `key` on the program id is load-bearing: the overlay only re-runs its dry
          run when the FILE changes, but `commit` closes over the CURRENT
          selectedProgramId. Switch program mid-review and the commit would import
          against a program the preview never saw. Re-keying remounts the overlay
          and re-previews, so the two can never disagree. */}
      <UploadPreviewFlow
        key={'assign-preview-' + String(selectedProgramId)}
        file={pendingFile}
        entity="course_offering_assignments"
        periodId={periodId}
        title="Upload Course Assignment"
        preview={(f) => CourseOfferingAssignmentsAPI.uploadPreview(f, periodId, selectedProgramId)}
        commit={(f) => CourseOfferingAssignmentsAPI.upload(f, periodId, selectedProgramId)}
        onBack={() => { setPendingFile(null); setShowModal(true); }}
        onCancel={() => { setPendingFile(null); clearPicker(); }}
        onCommitted={onUploadCommitted}
        onUndone={onUploadUndone}
      />
    </div>
  );

  return (
    <SkeletonA
      header={<HeaderA />}
      content={content}
    />
  );
};


/**
 * A person on the row who isn't on the Faculty page's list. The server decides
 * (in_faculty_list / lead_in_faculty_list): a name is linked automatically as
 * soon as that person is on the Faculty list. `status` is set when their faculty
 * record exists but isn't Active (Inactive, Emeritus).
 */
function NotListed({ status }) {
  if (status && status !== 'Active') {
    return (
      <span title={'This person is ' + status + ' on the Faculty page, so they are not assigned this term.'}
        style={{ marginTop: 3, padding: '1px 7px', borderRadius: 9999, fontSize: 11, fontWeight: 600, color: '#B45309', background: '#FFFBEB', border: '1px solid #FDE68A', whiteSpace: 'nowrap', cursor: 'help' }}>
        {status} on Faculty list
      </span>
    );
  }
  return (
    <span title="This name isn't on the Faculty page. Add them there and the course links to them automatically."
      style={{ marginTop: 3, padding: '1px 7px', borderRadius: 9999, fontSize: 11, fontWeight: 600, color: '#B45309', background: '#FFFBEB', border: '1px solid #FDE68A', whiteSpace: 'nowrap', cursor: 'help' }}>
      Not in faculty list
    </span>
  );
}

export default ProgramHeadCourseAssignment;
