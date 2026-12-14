import Select from './Select.jsx'
import dt, { TwoLine, SearchBox, PillFilter, shortDate, useTableFit } from '../../../shared/table/DataTable.jsx';
import { useTermFilter, termName } from '../../../shared/period.jsx';
import { alertDialog } from "../utils/appDialog.jsx";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import styles from '../styles/CoursesTable.module.sass';
import Page02Header from '../../composition/components/Page02Header.jsx';
import { ChevronRight, ChevronDown, CircleX as XCircle, CircleQuestionMark as HelpCircle, Download, Clock, RotateCcw, CircleCheck as CheckCircle, Search, List, LayoutGrid as Grid, Eye, Layers, TriangleAlert as AlertTriangle } from 'lucide-react';
import { resolveLearningPlanDeadline, isLearningPlanOverdue } from '../../../shared/deadlines.js';
import SortableTh from './SortableTh.jsx';
import { sortRows, nextSort } from '../utils/tableSort.js';
import { fetchJson, apiErrorMessage } from "../utils/api.js";
import { buildSyllabusExportFile } from "../utils/exportSyllabus.js";
import { revisionOf } from "../utils/offeringKey.js";
import PDFViewerModal from "./PDFViewerModal.jsx";
import EmptyState from "./EmptyState.jsx";
import { loadReviewAssignments } from '../utils/reviewAssignments.js';
import unclogo from '../assets/unclogo.png';
import TableScrollRegion from './TableScrollRegion.jsx';
import { usePageSearch, matchesSearch, setPageSearch } from '../utils/pageSearch.js';
// Not submitted tab + Syllabus due date (on hold, team decision): commented out, not removed.
// import NotSubmittedPanel from './NotSubmittedPanel.jsx';
import ApprovalDetailsPopup from './ApprovalDetailsPopup.jsx';
import Reveal from './Reveal.jsx';
import { Loading, CardGridSkeleton, SkeletonRows, Bone, ShimmerProgressBar } from './LoadingSkeleton.jsx';
import { buildApproverStatus, canExportRow, computeOverallStatus, latestSubmissionAt } from '../utils/assignmentStatus.js';
import { filterAssignmentsByCourse, readAssignedCourseFilters } from '../utils/referenceCourseNavigation.js';
import { titleClass, subtitleClass } from '../../../shared/PageTitle.jsx';
import useBusyIds from '../../../shared/useBusyIds.js';

// Roles that read the whole plan. The Director of Libraries sees References only, so a syllabus export would
// come out empty apart from them (the plan page hides its Export button the same way).
const EXPORT_ROLES = ['dean', 'vpaa', 'instructor', 'program-head'];

// Short dates, e.g. "Jun 17, 2026" (shared table design).
const formatDate = (dateString) => (dateString ? shortDate(dateString) : '-');

const ApprovalCard = ({ code, date, title, link, exportButton, isOverdue = false, overdueTitle = '' }) => {
    const [expanded, setExpanded] = useState(false);
    return (
        <div className={styles.gridCard}>
            <div className={styles.cardMain}>
                <div className={styles.cardHeader}>
                    <span className={styles.codeBadgeGroup}>
                        <span className={styles.cardCode}>{code}</span>
                        {isOverdue && (
                            <span className={styles.inlineOverduePill} title={overdueTitle || 'Overdue'}>
                                <AlertTriangle size={11} aria-hidden="true" />
                                Overdue
                            </span>
                        )}
                    </span>
                    <span className={styles.cardDate}>{date}</span>
                </div>
                <div className={styles.cardTitle} title={title}>{title}</div>
                <div className={styles.cardFooter}>
                    <div className={styles.cardActionsGroup}>
                        <Link className={styles.gridActionBtn} to={link.to}>View <ChevronRight size={16} /></Link>
                        {exportButton}
                    </div>
                    <button type="button" className={styles.toggleDetailsBtn} onClick={() => setExpanded(!expanded)}
                        title={expanded ? 'Hide details' : 'Show details'} aria-expanded={expanded}>
                        <ChevronDown size={16} className="chevron-turn" data-open={expanded || undefined} aria-hidden="true" />
                    </button>
                </div>
            </div>
            <Reveal open={expanded}>
                <div className={styles.cardDetails}>
                    <div className={styles.detailsContent}>
                        <div className={styles.detailRow}>
                            <span style={{ fontWeight: 400 }}>Initial Submission</span>
                            <span>{formatDate(link.submittedAt)}</span>
                        </div>
                        {link.steps.map(step => (
                            <div key={step.title} className={styles.detailRowApprover}>
                                <div className={styles.approverTitle}>{step.title}</div>
                                <div className={styles.approverDates}>
                                    {step.status === 'Accepted' && <div>Approved: {formatDate(step.acceptedAt)}</div>}
                                    {step.status === 'Returned' && <div>Returned: {formatDate(step.returnedAt)}</div>}
                                    {step.status !== 'Accepted' && step.status !== 'Returned' && <div className={styles.pendingText}>Pending</div>}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </Reveal>
        </div>
    );
};

const matchesDepartment = (row, department) => {
    if (!department) return true;
    const pco = row.ProgramCourseOffering || {};
    const deptObj = pco.Department || pco.department || {};
    const rowDeptId = pco.dept_id ?? deptObj.dept_id ?? deptObj.id ?? pco.Program?.dept_id ?? null;
    const targetId = department.id ?? department.dept_id ?? null;
    if (targetId != null && rowDeptId != null && Number(rowDeptId) === Number(targetId)) return true;

    const rowCode = String(row.department_code || deptObj.code || '').trim().toUpperCase();
    const targetCode = String(department.code || '').trim().toUpperCase();
    if (targetCode && rowCode && rowCode === targetCode) return true;

    const rowName = String(row.department_name || deptObj.name || '').trim().toLowerCase();
    const targetName = String(department.name || '').trim().toLowerCase();
    if (targetName && rowName && rowName === targetName) return true;

    return false;
};

// The header's line under the title, per role.
const SUBTITLE = {
    'program-head': "Review, comment on, and approve your program's learning plans.",
    'director-of-libraries': 'Check the references of submitted learning plans and approve them.',
    dean: "Give the final approval to your department's learning plans.",
    vpaa: 'Browse and export the approved learning plans of every program.',
    'industry-consultant': 'Review the approved learning plans assigned to you and suggest changes.',
    default: 'Review and approve submitted learning plans.',
};

const ApprovalCoursesTable = ({
    role = 'approver',
    styleHooks = {},
    department = null,
    externalYear = null,
    externalSem = null,
    externalAssignments = null,
    externalLoading = false,
    externalError = false,
    onReload = null,
    embedded = false,
}) => {
    // The school year starts in June, so from January to May the current one began last calendar year.
    const today = new Date();
    const currentYear = today.getMonth() >= 5 ? today.getFullYear() : today.getFullYear() - 1;
    const [searchParams, setSearchParams] = useSearchParams();
    const linkedCourseFilters = readAssignedCourseFilters(searchParams, currentYear);
    const targetCourse = linkedCourseFilters.course;

    const SEM_NAME = { '1st Sem': '1st Semester', '2nd Sem': '2nd Semester', Summer: 'Summer' };
    const query = usePageSearch('Search course code or title');
    // The term comes from the app-wide Current Term selector (shared/period.jsx). A link to one course
    // (?course=…&year=…&semester=…) opens that course's own term; the VPAA page passes its term in.
    const termFilter = useTermFilter();
    const linkedTerm = targetCourse && searchParams.get('year');
    const selectedYear = externalYear != null ? externalYear : (linkedTerm ? linkedCourseFilters.year : (termFilter.year || linkedCourseFilters.year));
    const selectedSem = externalSem != null ? externalSem : (linkedTerm ? linkedCourseFilters.semester : (termFilter.sem || linkedCourseFilters.semester));

    // A past term is view only: its plans can be opened and downloaded (the server refuses changes).
    const isPastTerm = externalYear == null && !linkedTerm && termFilter.isPastTerm;

    // The VPAA and the Industry Consultant see Dean-approved plans only (the server lists nothing else for them).
    const approvedOnly = role === 'vpaa' || role === 'industry-consultant';
    // The VPAA's term archive (approver plan 4.5): the approved plans of one term, narrowed to one program if wanted;
    // "Export all as ZIP" then gives that term and program's plans.
    const [selectedProgram, setSelectedProgram] = useState('');
    // The Program Head's list also has the plans still waiting on their instructor, as its fourth tab.
    // const statuses = approvedOnly ? ["APPROVED"] : ['program-head', 'dean'].includes(role) ? ["PENDING", "RETURNED", "APPROVED", "NOT_SUBMITTED"] : ["PENDING", "RETURNED", "APPROVED"];
    const statuses = approvedOnly ? ["APPROVED"] : ["PENDING", "RETURNED", "APPROVED"]; // Not submitted tab on hold
    const STATUS_LABEL = { NOT_SUBMITTED: 'Not submitted' };
    const statusLabel = (status) => STATUS_LABEL[status] || status.charAt(0) + status.slice(1).toLowerCase();

    const defaultStatus = approvedOnly ? 'APPROVED' : 'PENDING';
    const [selectedStatus, setSelectedStatus] = useState(() => {
        // if (['program-head', 'dean'].includes(role) && searchParams.get('status') === 'not-submitted') return 'NOT_SUBMITTED';
        if (statuses.includes(linkedCourseFilters.status)) {
            return linkedCourseFilters.status;
        }
        return defaultStatus;
    });
    // A link to this page with another ?status= (a notification, while the list is already open) switches the tab:
    // the state above is only read from the address once, when the page first loads.
    const urlStatus = searchParams.get('status');
    useEffect(() => {
        if (!urlStatus) return;
        const wanted = urlStatus === 'not-submitted' ? 'NOT_SUBMITTED' : urlStatus.toUpperCase();
        // const allowed = approvedOnly ? ['APPROVED'] : ['program-head', 'dean'].includes(role) ? ['PENDING', 'RETURNED', 'APPROVED', 'NOT_SUBMITTED'] : ['PENDING', 'RETURNED', 'APPROVED'];
        const allowed = approvedOnly ? ['APPROVED'] : ['PENDING', 'RETURNED', 'APPROVED']; // Not submitted tab on hold
        if (allowed.includes(wanted)) setSelectedStatus(wanted);
    }, [urlStatus, role, approvedOnly]);
    const updateStatus = (status) => {
        setSelectedStatus(status);
        setSearchParams({ status: status.toLowerCase().replace('_', '-') }, { replace: true });
    };
    const [notSubmittedCount, setNotSubmittedCount] = useState(null);
    const notSubmitted = selectedStatus === 'NOT_SUBMITTED';
    const [assignments, setAssignments] = useState([]);
    // true from the first render when this table fetches its own rows, so the empty state never flashes first.
    const [loading, setLoading] = useState(!Array.isArray(externalAssignments));
    const [loadError, setLoadError] = useState(false);
    // Newest first is the useful default for an approver: the plan that just
    // arrived is the one they have not seen.
    const [sort, setSort] = useState({ sortKey: 'date_assigned', sortDir: 'desc' });
    // One of the two list tables shows at a time; both use this.
    const fit = useTableFit();
    // A column that is not the sort yet starts ascending, unless the list is already in that order: then it starts
    // descending, so the first click always visibly moves something. The same column flips on every click after.
    const onSort = (key) => setSort(current => {
        if (current.sortKey === key) return nextSort(current, key);
        const ascending = sortRows(filteredRows, COLUMNS, key, 'asc');
        const sameAsNow = ascending.every((row, i) => row === sortedRows[i]);
        return { sortKey: key, sortDir: sameAsNow ? 'desc' : 'asc' };
    });
    const [exportFile, setExportFile] = useState(null);
    // Per row: only the plan whose Export was pressed shows "Exporting…" (one shared flag made every card say it).
    const exports = useBusyIds();
    const exportKey = (row) => `${getOfferingID(row)}-${(row.ProgramCourseOffering || {}).revision_number || 0}`;
    // The ? of a row opens its approval details (components/ApprovalDetailsPopup.jsx), as in the instructor's list.
    const [details, setDetails] = useState(null);
    // Cards or rows, as on the instructor's Assigned Course Offerings.
    const [layoutMode, setLayoutMode] = useState('grid');

    const closeExportModal = () => {
      if (exportFile) URL.revokeObjectURL(exportFile.file_url)
      setExportFile(null)
    }

    const handleExport = (row) => exports.run(exportKey(row), async () => {
      try {
        // Same logic as the Export button inside the Learning Plan page:
        // fetch the complete syllabus from the server by offering + revision.
        const pcId = getOfferingID(row)
        const revNum = (row.ProgramCourseOffering || {}).revision_number || 1
        const code = getCode(row)
        const logoUrl = new URL(unclogo, window.location.origin).href
        const file = await buildSyllabusExportFile({ pcId, revNum, code, workflow: null, logoUrl })
        if (!exports.alive()) { URL.revokeObjectURL(file.file_url); return }
        // Two exports at once: the one that finishes last is shown; the other's page is freed.
        setExportFile(prev => { if (prev) URL.revokeObjectURL(prev.file_url); return {
          ...file,
          instructor_name: file.instructor_name !== '—' ? file.instructor_name : (row.instructor || '—'),
          course_name: file.course_name || getName(row),
          submission_date: file.submission_date || row.date_submitted || null,
        } })
      } catch (err) {
        console.warn('Export failed:', err)
        if (exports.alive()) alertDialog(`The learning plan ${getCode(row)} could not be exported. ${apiErrorMessage(err, 'Try again.')}`, { title: 'Export failed' })
      }
    })

    // Every approved plan of the term in view as one ZIP: one PDF per plan (its program's front pages first), named
    // by course code. A plan that cannot be made is skipped and named at the end.
    // The server renders one page at a time (up to a minute each), so a long term takes a while: progress shows,
    // Stop ends it after the plan in hand and saves nothing.
    const [termProgress, setTermProgress] = useState(null);
    const stopTerm = useRef(false);
    const exportTerm = async () => {
      const rows = sortedRows;
      if (!rows.length) return;
      stopTerm.current = false;
      setTermProgress(`0 / ${rows.length}`);
      const [{ renderPdfOnServer }, { joinPdfs }, { makeZip, uniqueName }] = await Promise.all([
        import('../utils/serverPdf.js'), import('../utils/frontPages.js'), import('../utils/zip.js')]);
      const logoUrl = new URL(unclogo, window.location.origin).href;
      const failed = [];
      const files = [];
      const names = new Set();
      for (let i = 0; i < rows.length; i++) {
        if (stopTerm.current) { setTermProgress(null); return; }
        setTermProgress(`${i + 1} / ${rows.length}`);
        const row = rows[i];
        const code = getCode(row);
        try {
          const file = await buildSyllabusExportFile({ pcId: getOfferingID(row), revNum: (row.ProgramCourseOffering || {}).revision_number || 1, code, workflow: null, logoUrl });
          const html = await (await fetch(file.file_url)).text();
          URL.revokeObjectURL(file.file_url);
          const plan = await renderPdfOnServer(html);
          const pdf = file.front_pdf ? await joinPdfs(file.front_pdf, plan) : plan;
          files.push({ name: uniqueName(names, code, '.pdf'), bytes: new Uint8Array(pdf) });
        } catch (err) {
          console.warn(`Term export skipped ${code}:`, err?.message || err);
          failed.push(code);
        }
      }
      setTermProgress(null);
      if (stopTerm.current) return;
      if (files.length) {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([makeZip(files)], { type: 'application/zip' }));
        link.download = `Approved learning plans ${selectedYear}-${Number(selectedYear) + 1} ${selectedSem}${programFilter ? ` ${programFilter}` : ''}.zip`.replace(/\s+/g, ' ');
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      }
      if (failed.length) alertDialog(`${failed.length} plan${failed.length === 1 ? ' was' : 's were'} left out (the server could not make the PDF): ${failed.join(', ')}. Try again, or export ${failed.length === 1 ? 'it' : 'them'} one by one.`, { title: 'Some plans were left out' });
    };

    const useExternalData = Array.isArray(externalAssignments);
    const effectiveAssignments = useExternalData ? externalAssignments : assignments;
    const effectiveLoading = useExternalData ? externalLoading : loading;
    const effectiveLoadError = useExternalData ? externalError : loadError;

    const loadAssignments = useCallback(async () => {
        if (useExternalData) {
            if (typeof onReload === 'function') onReload();
            return;
        }
        // Terms not answered yet (and no term in the link): keep the skeleton; the year and semester are only a
        // fallback until then, and fetching them would show the wrong term's plans or an empty list first.
        if (!linkedTerm && !termFilter.periodsLoaded) return;
        setLoading(true);
        setLoadError(false);
        try {
            const rows = await loadReviewAssignments(fetchJson, selectedYear, selectedSem);
            setAssignments(rows);
        } catch (err) {
            console.error("Error loading assignments:", err);
            setAssignments([]);
            setLoadError(true);
        } finally {
            setLoading(false);
        }
    }, [useExternalData, onReload, selectedYear, selectedSem, linkedTerm, termFilter.periodsLoaded]);

    // Fetch data whenever Year or Semester changes (skipped when parent supplies externalAssignments)
    useEffect(() => {
        if (useExternalData) return;
        loadAssignments();
    }, [useExternalData, loadAssignments]);

    const getCode = (row) => {
        const pco = row.ProgramCourseOffering || {};
        const course = pco.Course || {};
        return course.course_no || course.code || course.course_id || pco.course_id || row.pc_offering_id || row.code || '-';
    };

    const getOfferingID = (row) => {
        return (row.ProgramCourseOffering || {}).pc_offering_id || row.pc_offering_id || row.offering_id;
    };

    const getName = (row) => {
        const pco = row.ProgramCourseOffering || {};
        const course = pco.Course || {};
        return course.course_title || course.title || course.name || pco.course_description || row.name || '-';
    };

    const rowsFor = (status) => {
        const rows = filterAssignmentsByCourse(effectiveAssignments, targetCourse)
            .filter(row => matchesDepartment(row, department))
            .filter(row => computeOverallStatus(row).toUpperCase() === status);
        if (status !== 'APPROVED') return rows;
        // Approved tab: show only the LATEST revision per course (older approved
        // revisions live in the Revisions page) — matches the instructor's table.
        const byCourse = new Map();
        rows.forEach(r => {
            const key = getCode(r);
            const rev = (r.ProgramCourseOffering || {}).revision_number || 1;
            const prev = byCourse.get(key);
            const prevRev = prev ? ((prev.ProgramCourseOffering || {}).revision_number || 1) : -1;
            if (rev > prevRev) byCourse.set(key, r);
        });
        return [...byCourse.values()];
    };

    // What the table shows: the chosen tab, narrowed by what was typed in the top bar's search.
    const programOf = (row) => row.ProgramCourseOffering?.Program?.name || row.program_name || '';
    const deptProgramNames = Array.isArray(department?.programs)
        ? department.programs
            .filter((p) => p && p.name && p.status !== 'Unlisted' && p.status !== 'Archived')
            .map((p) => p.name)
        : [];
    const termPrograms = role === 'vpaa'
        ? [...new Set([...deptProgramNames, ...rowsFor(selectedStatus).map(programOf).filter(Boolean)])].sort()
        : [];
    // A program picked in another term that this term does not have: show all, as the picker then says.
    const programFilter = termPrograms.includes(selectedProgram) ? selectedProgram : '';
    const filteredRows = rowsFor(selectedStatus)
        .filter(row => !programFilter || programOf(row) === programFilter)
        .filter(row => matchesSearch(query, [getCode(row), getName(row), row.instructor_name || '']));


    // The columns, described once. `sortValue` exists because the code and the
    // name are not plain fields — they are dug out of a nested
    // ProgramCourseOffering, so sorting on `row.code` would compare undefined
    // to undefined and appear to do nothing.
    const COLUMNS = [
        { key: 'date_assigned', label: 'DATE ASSIGNED', className: dt.cDate, type: 'date' },
        // Code and name share one two-line cell (bold code, grey name); it sorts by code.
        { key: 'code', label: 'COURSE', className: dt.cMain, type: 'text', sortValue: (r) => `${getCode(r)} ${getName(r)}` },
        ...(selectedStatus === 'APPROVED'
            ? [{ key: 'date_approved', label: 'DATE APPROVED', className: dt.cDate, type: 'date' }]
            : []),
        { key: 'actions', label: 'ACTIONS', className: dt.cActions, sortable: false }
    ];

    const sortedRows = sortRows(filteredRows, COLUMNS, sort.sortKey, sort.sortDir);

    // THE ROW'S ACTIONS, IN THE ROW.
    //
    // These used to be a kebab menu whose entire contents were one item,
    // "Approval details" — two clicks and a popup to reach one popup. The
    // instructor's table has always shown the same thing as a question mark
    // you click once, so this now matches it: View, Export where the role has
    // it, and the details behind the (?).
    //
    // View stays a real <Link>: an approver opening three plans in three tabs
    // is the normal way to use this screen, and a button that calls navigate()
    // cannot be middle-clicked or copied.
    const rowActions = (row) => (
        <div className={dt.rowActions}>
            <Link className={`${dt.btn} ${dt.btnOutline}`} to={getCourseLink(row)} style={{ textDecoration: 'none', borderRadius: 20 }}>
                <Eye size={14} aria-hidden="true" /> View
            </Link>

            {(selectedStatus === 'APPROVED' || canExportRow(row)) && EXPORT_ROLES.includes(role) &&
                <button type="button" className={`${dt.btn} ${dt.btnSolid}`} disabled={exports.isBusy(exportKey(row))} aria-busy={exports.isBusy(exportKey(row)) || undefined}
                      onClick={() => handleExport(row)}>
                    {exports.isBusy(exportKey(row)) ? <ShimmerProgressBar inline width={28} label={`Exporting ${getCode(row)}`} /> : <Download size={14} aria-hidden="true" />} {exports.isBusy(exportKey(row)) ? 'Exporting…' : 'Export'}
                </button>
            }

            <button type="button" className={styles.info} aria-label="View approval details" title="View details"
                onClick={() => setDetails({ submittedAt: latestSubmissionAt(row), approverStatuses: buildApproverStatus(row) })}>
                <HelpCircle opacity={.8} size={16} />
            </button>
        </div>
    );

    // What each tab says when it has no rows. A blank table cannot be told
    // apart from a broken one, so every tab states which list is empty and why
    // that is a normal thing to see.
    // "1st Semester 2027–2028", the same wording as the Current Term selector.
    const termText = termName({ semester: SEM_NAME[selectedSem] || selectedSem, school_year: `${selectedYear}-${Number(selectedYear) + 1}` });
    const EMPTY_BY_STATUS = {
        PENDING: {
            icon: <Clock size={22} strokeWidth={1.6} />,
            title: 'No learning plans waiting for you',
            hint: `No submissions yet for ${termText}.\nPlans appear here once an instructor submits them for review.`
        },
        RETURNED: {
            icon: <RotateCcw size={22} strokeWidth={1.6} />,
            title: 'Nothing has been returned',
            hint: 'A plan lands here when a reviewer sends it back to the instructor with comments.'
        },
        APPROVED: {
            icon: <CheckCircle size={22} strokeWidth={1.6} />,
            title: 'No approved learning plans yet',
            hint: department
                ? `No submissions yet for ${termText} in ${department.code || department.name} with final Dean approval.`
                : `No submissions yet for ${termText}. A plan shows here once the Dean has given the final approval.`
        }
    };

    const emptyRow = (colSpan) => {
        if (targetCourse) {
            return (
                <EmptyState
                    colSpan={colSpan}
                    icon={<Clock size={22} strokeWidth={1.6} />}
                    title={`${targetCourse} is not available in this view`}
                    hint="Its status or term may have changed. Open it again from the Reference Library."
                />
            );
        }
        if (programFilter) {
            return (
                <EmptyState
                    colSpan={colSpan}
                    icon={<CheckCircle size={22} strokeWidth={1.6} />}
                    title={`No approved plans for ${programFilter}`}
                    hint="Choose another program or switch back to All programs."
                />
            );
        }
        if (query.trim()) {
            return <EmptyState colSpan={colSpan} icon={<Clock size={22} strokeWidth={1.6} />} title="No course matches your search" hint="Change or clear the search." />;
        }
        const meta = EMPTY_BY_STATUS[selectedStatus] || EMPTY_BY_STATUS.PENDING;
        return <EmptyState colSpan={colSpan} icon={meta.icon} title={meta.title} hint={meta.hint} />;
    };

    const getCourseLink = (row) => {
        const base = `/role/${role}/courses/${encodeURIComponent(getCode(row))}`;
        const offeringId = getOfferingID(row);
        // A working copy has no revision number yet, so it is addressed by its offering id alone.
        const revNum = revisionOf((row.ProgramCourseOffering || {}).revision_number);
        const deptParam = department?.code ? `&dept=${encodeURIComponent(department.code)}` : '';
        return `${base}?status=${computeOverallStatus(row).toLowerCase()}&fromStatus=${selectedStatus.toLowerCase()}&pcId=${offeringId}${revNum ? `&revNum=${revNum}` : ''}${deptParam}`;
    };


    const getOverdueMeta = (row) => {
        const overall = computeOverallStatus(row);
        const isApproved = selectedStatus === 'APPROVED' || overall.toUpperCase() === 'APPROVED';
        const lpMeta = resolveLearningPlanDeadline(row, termFilter.period);
        const isOverdue = isLearningPlanOverdue(lpMeta, isApproved);
        const classesStartLabel = lpMeta.classesStartDate ? shortDate(lpMeta.classesStartDate) : '';
        const dueLabel = lpMeta.deadlineDate ? shortDate(lpMeta.deadlineDate) : '';
        const overdueTitle = classesStartLabel
            ? `Overdue — classes started ${classesStartLabel}${dueLabel ? ` (submission due ${dueLabel})` : ''}`
            : 'Overdue';
        return { isOverdue, overdueTitle };
    };

    const renderCourseCodeCell = (row) => {
        const { isOverdue, overdueTitle } = getOverdueMeta(row);
        return (
            <span className={styles.codeBadgeGroup}>
                <span className={styles.cardCode}>{getCode(row)}</span>
                {isOverdue && (
                    <span className={styles.inlineOverduePill} title={overdueTitle}>
                        <AlertTriangle size={11} aria-hidden="true" />
                        Overdue
                    </span>
                )}
            </span>
        );
    };

    return (
        <div
            className={`${styles['courses-table']} ${styleHooks.root || ''}`.trim()}
            style={embedded ? { padding: 0, background: 'transparent' } : undefined}
        >
            {/* The same two-tier header as the instructor's Assigned Learning Plans (composition Page02Header): title and
                subtitle with the term on the right; the status tabs with counts, the search, the count and the
                list / grid switch under it. */}
            {!embedded && (
                <Page02Header
                    title={role === 'vpaa' ? 'Approved Learning Plans' : 'Learning Plan Approval'}
                    subtitle={SUBTITLE[role] || SUBTITLE.default}
                    statusTabs={approvedOnly ? [] : statuses.map((status) => ({
                        key: status,
                        label: statusLabel(status),
                        count: status === 'NOT_SUBMITTED' ? notSubmittedCount : (effectiveLoading ? <Bone w={14} h={10} style={{ display: 'inline-block', verticalAlign: 'middle' }} /> : effectiveLoadError ? '—' : rowsFor(status).length),
                    }))}
                    selectedStatus={selectedStatus}
                    onSelectStatus={updateStatus}
                    searchValue={query}
                    onSearchChange={setPageSearch}
                    searchPlaceholder="Search course code, title, or instructor..."
                    searchLabel="Search course code, title, or instructor"
                    viewMode={layoutMode}
                    onViewModeChange={setLayoutMode}
                />
            )}

            {isPastTerm && (
                <div role="status" style={{ margin: '0 0 12px', padding: '10px 14px', background: '#FEF3C7', border: '1px solid #FCD34D', borderRadius: 8, color: '#92400E', fontSize: 13, lineHeight: 1.4 }}>
                    <strong>Read-only:</strong> {termName(termFilter.period)} is a past term. Its learning plans can be opened and downloaded, but not changed.
                </div>
            )}

            {(embedded || termPrograms.length > 0 || (selectedStatus === 'APPROVED' && EXPORT_ROLES.includes(role) && role !== 'instructor' && sortedRows.length >= 2) || termProgress !== null) && (
                <div className={styles.tableControlsOuter}>
                    {embedded && <SearchBox value={query} onChange={setPageSearch} placeholder="Search course code, title, or instructor..." label="Search course code, title, or instructor" />}
                    {termPrograms.length > 0 && (
                        <PillFilter icon={<Layers size={16} aria-hidden="true" />} label="Program" value={programFilter} onChange={setSelectedProgram}
                            options={[{ value: '', label: 'All programs' }, ...termPrograms.map((name) => ({ value: name, label: name }))]} />
                    )}
                    {selectedStatus === 'APPROVED' && EXPORT_ROLES.includes(role) && role !== 'instructor' && sortedRows.length >= 2 && (
                        <button type="button" className={`btn btn-secondary btn-sm ${styles.termExport}`} onClick={exportTerm} disabled={termProgress !== null}
                            title="Every approved plan in this list as a ZIP: one PDF per plan, each with its program's front pages">
                            {termProgress !== null ? <ShimmerProgressBar inline width={28} label="Exporting the term's learning plans" /> : <Download size={14} />} {termProgress === 'stopping' ? 'Stopping after this plan…' : termProgress ? `Exporting ${termProgress}…` : `Export all (${sortedRows.length}) as ZIP`}
                        </button>
                    )}
                    {termProgress !== null && (
                        <button type="button" className={`btn btn-secondary btn-sm ${styles.termExport}`} onClick={() => { stopTerm.current = true; setTermProgress('stopping'); }}
                            disabled={termProgress === 'stopping'}>Stop</button>
                    )}
                    {embedded && !notSubmitted && (
                        <div className={styles.layoutToggles}>
                            <button type="button" className={`${styles.toggleBtn} ${layoutMode === 'list' ? styles.active : ''}`}
                                onClick={() => setLayoutMode('list')} title="List view" aria-pressed={layoutMode === 'list'}>
                                <List size={16} />
                            </button>
                            <button type="button" className={`${styles.toggleBtn} ${layoutMode === 'grid' ? styles.active : ''}`}
                                onClick={() => setLayoutMode('grid')} title="Grid view" aria-pressed={layoutMode === 'grid'}>
                                <Grid size={16} />
                            </button>
                        </div>
                    )}
                </div>
            )}

            {!notSubmitted && layoutMode === 'grid' && (
                effectiveLoading
                    ? <Loading label="Loading learning plans…"><CardGridSkeleton count={6} className={styles.gridContainer} /></Loading>
                    : effectiveLoadError
                        ? <table><tbody><EmptyState colSpan={1} icon={<XCircle size={22} strokeWidth={1.6} />} title="Could not load the learning plans"
                            hint="The list could not be loaded. Try again."
                            action={<button type="button" className="btn btn-secondary btn-sm" onClick={loadAssignments}>Try again</button>} /></tbody></table>
                        : sortedRows.length === 0
                            ? <table><tbody>{emptyRow(1)}</tbody></table>
                            : (
                                <div className={styles.gridContainer}>
                                    {sortedRows.map((row) => {
                                        const { isOverdue, overdueTitle } = getOverdueMeta(row);
                                        return (
                                        <ApprovalCard
                                            key={`${getOfferingID(row)}-${(row.ProgramCourseOffering || {}).revision_number || 0}`}
                                            code={getCode(row)}
                                            isOverdue={isOverdue}
                                            overdueTitle={overdueTitle}
                                            date={formatDate(selectedStatus === 'APPROVED' ? row.date_approved : row.date_assigned)}
                                            title={getName(row)}
                                            link={{ to: getCourseLink(row), submittedAt: latestSubmissionAt(row), steps: buildApproverStatus(row) }}
                                            exportButton={(selectedStatus === 'APPROVED' || canExportRow(row)) && EXPORT_ROLES.includes(role) && (
                                                <button type="button" className={styles.gridExportBtn} disabled={exports.isBusy(exportKey(row))} aria-busy={exports.isBusy(exportKey(row)) || undefined}
                                                    onClick={() => handleExport(row)}>
                                                    {exports.isBusy(exportKey(row)) ? 'Exporting…' : 'Export'} {exports.isBusy(exportKey(row)) ? <ShimmerProgressBar inline width={28} label={`Exporting ${getCode(row)}`} /> : <Download size={16} />}
                                                </button>
                                            )}
                                        />
                                        );
                                    })}
                                </div>
                            )
            )}

            {!notSubmitted && layoutMode === 'list' && <TableScrollRegion
                label={role === 'vpaa' ? "Approved Learning Plans" : "Learning Plan Approval"}
                minWidth={0}
                className={`${styles['table-container']} ${styles.approvalRegion} ${dt.card}`}
            >
                {/* While loading, show ONLY the skeleton (the real header with
                    placeholder rows). Rendering a loader above the table meant
                    the empty state ("No learning plans waiting for you") was on
                    screen at the same time, which tells the reader two
                    contradictory things. */}
                {effectiveLoading && <Loading label="Loading learning plans…">
                    <table className={`${styles.truncate} ${dt.table}`}>
                        <thead><tr>{COLUMNS.map(col => <SortableTh key={col.key} col={col} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={() => {}} />)}</tr></thead>
                        <tbody><SkeletonRows rows={5} cols={COLUMNS.map(col => (col.key === 'code' ? 'two' : col.key === 'actions' ? 'actions' : 'text'))} classes={COLUMNS.map(col => col.className)} /></tbody>
                    </table>
                </Loading>}

                {!effectiveLoading && effectiveLoadError && (
                    <EmptyState
                        icon={<XCircle size={22} strokeWidth={1.6} />}
                        title="Could not load the learning plans"
                        hint="The list could not be loaded. Try again."
                        action={<button type="button" className="btn btn-secondary btn-sm" onClick={loadAssignments}>Try again</button>}
                    />
                )}

                {!effectiveLoading && !effectiveLoadError && selectedStatus === 'APPROVED' &&
                    <table ref={fit} className={`${styles.truncate} ${dt.table}`}>
                        <thead>
                        <tr>
                            {COLUMNS.map(col => (
                                <SortableTh key={col.key} col={col} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={onSort} />
                            ))}
                        </tr>
                        </thead>
                        <tbody>
                        {sortedRows.map((row, index) => (
                            <tr key={index}>
                                <td className={dt.cDate}>{formatDate(row.date_assigned)}</td>
                                {/* `title` is not decoration: the cell clips, so it is the only way to read a long name in full. */}
                                <td className={dt.cMain} title={`${getCode(row)} — ${getName(row)}`}><TwoLine primary={<span className={styles.cardCode}>{getCode(row)}</span>} secondary={getName(row)} /></td>
                                <td className={dt.cDate}>{formatDate(row.date_approved)}</td>
                                <td className={dt.cActions}>{rowActions(row)}</td>
                            </tr>
                        ))}
                        {!effectiveLoading && sortedRows.length === 0 && emptyRow(4)}
                        </tbody>
                    </table>
                }

                {!effectiveLoading && !effectiveLoadError && (selectedStatus === 'PENDING' || selectedStatus === 'RETURNED') &&
                    <table ref={fit} className={`${styles.truncate} ${dt.table}`}>
                        <thead>
                        <tr>
                            {COLUMNS.map(col => (
                                <SortableTh key={col.key} col={col} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={onSort} />
                            ))}
                        </tr>
                        </thead>
                        <tbody>
                        {sortedRows.map((row, index) => (
                            <tr key={index}>
                                <td className={dt.cDate}>{formatDate(row.date_assigned)}</td>
                                <td className={dt.cMain} title={`${getCode(row)} — ${getName(row)}`}><TwoLine primary={renderCourseCodeCell(row)} secondary={getName(row)} /></td>
                                <td className={dt.cActions}>{rowActions(row)}</td>
                            </tr>
                        ))}
                        {!effectiveLoading && sortedRows.length === 0 && emptyRow(3)}
                        </tbody>
                    </table>
                }
            </TableScrollRegion>}

            {/* Not submitted tab + Syllabus due date: on hold (team decision), commented out, not removed.
            {['program-head', 'dean'].includes(role) && (
                <NotSubmittedPanel
                    readOnly={role !== 'program-head'}
                    active={notSubmitted}
                    schoolYear={`${selectedYear}-${Number(selectedYear) + 1}`}
                    semester={selectedSem === 'Summer' ? 'Summer' : String(selectedSem).startsWith('2') ? '2nd' : '1st'}
                    query={query}
                    onCount={setNotSubmittedCount}
                />
            )}
            */}


            {details && <ApprovalDetailsPopup data={details} onClose={() => setDetails(null)} />}

            {exportFile && (
              <PDFViewerModal
                file={exportFile}
                kind="Syllabus"
                onClose={closeExportModal}
              />
            )}
        </div>
    );
};

export default ApprovalCoursesTable;
