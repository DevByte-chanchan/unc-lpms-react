import React, { useEffect, useRef, useState } from 'react';
import { useTermFilter } from '../../../shared/period.jsx';
import { Link } from 'react-router-dom';
import styles from '../styles/CoursesTable.module.sass';
import { ChevronRight, Edit, XCircle, HelpCircle, ChevronDown, ChevronUp, Download, Eye, AlertTriangle } from 'react-feather';
import dt, { TwoLine, shortDate, useTableFit } from '../../../shared/table/DataTable.jsx';
import { fetchJson } from "../utils/api.js";
import { useCurrentUser } from "../services/currentUser.jsx";
import Page02Header from "./Page02Header.jsx";
import { resolveLearningPlanDeadline, isLearningPlanOverdue } from '../../../shared/deadlines.js';
import { buildSyllabusExportFile } from '../../submissions/utils/exportSyllabus.js';
import { apiErrorMessage } from '../../submissions/utils/api.js';
import PDFViewerModal from '../../submissions/components/PDFViewerModal.jsx';
import unclogo from '../../submissions/assets/unclogo.png';
import { alertDialog } from '../../../shared/shell/AppDialog.jsx';
import { CourseGridSkeleton, SkeletonRows } from './LoadingSkeleton.jsx';
import { ShimmerProgressBar } from '../../submissions/components/LoadingSkeleton.jsx';
import useBusyIds from '../../../shared/useBusyIds.js';

// --- Custom Date Formatters to Ensure Global Consistency ---
// Short dates, e.g. "Jun 17, 2026" (shared table design).
const formatDate = (dateString) => (dateString ? shortDate(dateString) : '-');

const formatDateTime = (dateString) => {
    if (!dateString) return '-';
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return '-';

    const datePart = d.toISOString().split('T')[0]; // YYYY-MM-DD

    // Manually construct 12-hour time to avoid browser locale inconsistencies
    let hours = d.getHours();
    const minutes = String(d.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12; // convert hour '0' to '12'

    const timePart = `${String(hours).padStart(2, '0')}:${minutes} ${ampm}`;
    return `${datePart} ${timePart}`; // Outputs: YYYY-MM-DD HH:MM AM/PM
};

const CoursesTable = () => {
    // One of the two list tables shows at a time; both use this.
    const fit = useTableFit();
    const { user } = useCurrentUser();
    const currentYear = new Date().getFullYear();
    const startYear = 2000;
    const semOptions = ['1st Sem', '2nd Sem'];
    const yearOptions = [];
    for (let i = currentYear; i >= startYear; i--) {
        const schoolYearLabel = `${i} - ${i + 1}`;
        yearOptions.push(
            <option key={i} value={i}>
                {schoolYearLabel}
            </option>
        );
    }

    // The term comes from the app-wide Current Term selector (shared/period.jsx).
    const termFilter = useTermFilter();
    const selectedYear = termFilter.year || String(currentYear);
    const selectedSem = termFilter.sem || semOptions[0];

    const statusesOptions = ["DRAFT", "PENDING", "RETURNED", "APPROVED"];
    const [statuses, setStatuses] = useState(statusesOptions);
    const [selectedStatus, setSelectedStatus] = useState('DRAFT');
    const [layoutMode, setLayoutMode] = useState('grid'); // Default view set to 'grid'
    const [searchTerm, setSearchTerm] = useState(''); // New search term state

    const [assignments, setAssignments] = useState([]);
    const [loading, setLoading] = useState(true);
    const [popup, setPopup] = useState({ open: false, data: null });
    const [exportFile, setExportFile] = useState(null);
    // Per row: only the plan whose Export was pressed shows its progress; the others stay usable.
    const exports = useBusyIds();
    const exportFileRef = useRef(null);
    exportFileRef.current = exportFile;

    useEffect(() => () => {
        if (exportFileRef.current?.file_url) {
            URL.revokeObjectURL(exportFileRef.current.file_url);
        }
    }, []);

    const closeExportModal = () => {
        if (exportFile?.file_url) URL.revokeObjectURL(exportFile.file_url);
        setExportFile(null);
    };

    const handleExport = (row) => exports.run(getOfferingID(row), async () => {
        const pcId = getOfferingID(row);
        const revNum = getRevNum(row) || 1;
        const code = getCode(row);
        try {
            const logoUrl = new URL(unclogo, window.location.origin).href;
            const file = await buildSyllabusExportFile({ pcId, revNum, code, workflow: null, logoUrl });
            if (!exports.alive()) { URL.revokeObjectURL(file.file_url); return; }
            setExportFile(prev => { if (prev) URL.revokeObjectURL(prev.file_url); return {
                ...file,
                instructor_name: file.instructor_name !== '—' ? file.instructor_name : (row.instructor_name || user?.name || '—'),
                course_name: file.course_name || getName(row),
                submission_date: file.submission_date || row.date_submitted || null,
            }; });
        } catch (err) {
            console.warn('Export failed:', err);
            if (exports.alive()) alertDialog(`The learning plan ${code} could not be exported. ${apiErrorMessage(err, 'Try again.')}`, { title: 'Export failed' });
        }
    });

    // Handle Status Constraints based on Term Selection
    useEffect(() => {
        if (termFilter.isPastTerm) {
            setStatuses(["APPROVED"]);
            setSelectedStatus("APPROVED");
        } else {
            setStatuses(statusesOptions);
            setSelectedStatus("DRAFT");
        }
    }, [selectedYear, selectedSem, termFilter.isPastTerm]);

    // Fetch data whenever Year, Semester, or logged-in user changes
    useEffect(() => {
        loadAssignments();
    }, [selectedYear, selectedSem, user?.id]);

    const handleStatusChange = (e) => setSelectedStatus(e.target.value);

    async function loadAssignments() {
        setLoading(true);
        try {
            // Append the filter query parameters to the URL
            const stakeholderParam = user?.id ? `&stakeholder=${encodeURIComponent(user.id)}` : '';
            const url = `/api/assignments?year=${selectedYear}&semester=${encodeURIComponent(selectedSem)}${stakeholderParam}`;
            const data = await fetchJson(url);
            const rows = Array.isArray(data) ? data : (data.data || data.rows || []);
            setAssignments(rows);
        } catch (err) {
            console.error("Error loading assignments architecture:", err);
            setAssignments([]);
        } finally {
            setLoading(false);
        }
    }

    const getCode = (assignment) => {
        const pco = assignment.ProgramCourseOffering || {};
        const course = pco.Course || {};
        return course.course_no || course.code || course.course_id || pco.course_id || assignment.pc_offering_id || '-';
    };

    const getOfferingID = (assignment) => {
        return assignment.ProgramCourseOffering.pc_offering_id;
    };

    const getRevNum = (assignment) => {
        return assignment.ProgramCourseOffering.revision_number;
    };

    const getName = (assignment) => {
        const pco = assignment.ProgramCourseOffering || {};
        const course = pco.Course || {};
        return course.course_title || course.title || course.name || pco.course_description || '-';
    };

    const computeOverallStatus = (row) => {
        const logs = row.logs || row.workflowLogs || [];

        // 1. Is it Approved? Check if Dean accepted
        const deanApproval = logs.find(
            (log) =>
                (log.action_type === 'ACCEPTED' || log.action_type === 'APPROVED') &&
                log.actor_role === 'DEAN'
        );
        if (deanApproval) {
            return 'Approved';
        }

        const instructorSubmissions = logs.filter((l) => l.action_type === 'SUBMITTED');
        const hasBeenSubmitted =
            row.date_submitted !== null ||
            instructorSubmissions.length > 0 ||
            logs.some((log) => log.action_type === 'ACCEPTED');

        if (!hasBeenSubmitted) {
            return 'Draft';
        }

        const sortedSubmissions = [...instructorSubmissions].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        const latestSubmissionTime = sortedSubmissions.length > 0
            ? new Date(sortedSubmissions[0].createdAt).getTime()
            : (row.date_submitted ? new Date(row.date_submitted).getTime() : 0);

        // 2. Replay post-submission logs to determine Returned vs Pending (hides unforwarded Dean return during PH triage)
        const postSubLogs = [...logs]
            .filter((l) => new Date(l.createdAt).getTime() >= latestSubmissionTime)
            .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

        let returnedToInstructor = false;
        for (const l of postSubLogs) {
            const act = String(l.action_type || '').toUpperCase();
            const role = String(l.actor_role || '').toUpperCase();
            if (act === 'RETURNED' && (role === 'LIBRARY_DIRECTOR' || role === 'PROGRAM_HEAD')) {
                returnedToInstructor = true;
            } else if (act === 'FORWARDED' && role === 'PROGRAM_HEAD') {
                returnedToInstructor = true;
            } else if (act === 'COUNTERED' && role === 'PROGRAM_HEAD') {
                returnedToInstructor = false;
            }
        }
        if (returnedToInstructor) {
            return 'Returned';
        }

        // 3. Pending
        return 'Pending';
    };

    const REVIEW_DECISION_ACTIONS = new Set(['ACCEPTED', 'APPROVED', 'RETURNED', 'SUGGEST']);

    const buildApproverStatus = (row, isApprovedOverride) => {
        const logs = row.logs || row.workflowLogs || [];

        const getLatestActionForRole = (role) => {
            // Ignore non-decision logs (ASSIGNED, FORWARDED, COUNTERED) so standing approvals keep their dates.
            const roleLogs = logs.filter(
                (l) => l.actor_role === role && REVIEW_DECISION_ACTIONS.has(String(l.action_type || '').toUpperCase())
            );
            if (roleLogs.length === 0) return null;
            return roleLogs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
        };

        const overall = computeOverallStatus(row);
        const isApproved = isApprovedOverride !== undefined ? isApprovedOverride : (overall === 'Approved' || selectedStatus === 'APPROVED');

        const instructorSubmissions = logs.filter((l) => l.action_type === 'SUBMITTED');
        const latestSubmission = instructorSubmissions.sort(
            (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
        )[0];
        const latestSubmissionAt = latestSubmission ? latestSubmission.createdAt : row.date_submitted;

        const getStatusFor = (roleKey, label) => {
            const latestAction = getLatestActionForRole(roleKey);
            if (!latestAction) {
                return { title: label, roleKey, status: 'Pending' };
            }
            if (latestAction.action_type === 'ACCEPTED' || latestAction.action_type === 'APPROVED') {
                return { title: label, roleKey, status: 'Accepted', acceptedAt: latestAction.createdAt };
            }
            if (latestAction.action_type === 'Suggest' || latestAction.action_type === 'SUGGEST') {
                return { title: label, roleKey, status: 'Suggested', suggestedAt: latestAction.createdAt };
            }
            if (latestAction.action_type === 'RETURNED') {
                const details = { title: label, roleKey, status: 'Returned', returnedAt: latestAction.createdAt };
                if (latestSubmission && new Date(latestSubmission.createdAt) > new Date(latestAction.createdAt)) {
                    details.updatedAt = latestSubmission.createdAt;
                }
                return details;
            }
            return { title: label, roleKey, status: 'Pending' };
        };

        const libStatus = getStatusFor('LIBRARY_DIRECTOR', 'Library Director');
        const phStatus = getStatusFor('PROGRAM_HEAD', 'Program Head');
        const deanStatus = getStatusFor('DEAN', 'Dean');

        // Sequential rule: Dean receives submission only after BOTH Library Director and Program Head have accepted
        const libAccepted = libStatus.status === 'Accepted' || libStatus.status === 'Suggested';
        const phAccepted = phStatus.status === 'Accepted';
        const bothApproved = libAccepted && phAccepted;

        deanStatus.hasReachedDean = bothApproved || deanStatus.status === 'Accepted' || deanStatus.status === 'Returned';
        if (bothApproved && deanStatus.status === 'Pending') {
            const libDate = new Date(libStatus.acceptedAt || libStatus.suggestedAt || 0);
            const phDate = new Date(phStatus.acceptedAt || 0);
            deanStatus.submittedAt = libDate > phDate ? (libStatus.acceptedAt || libStatus.suggestedAt) : phStatus.acceptedAt;
        }

        const result = [libStatus, phStatus, deanStatus];

        if (isApproved) {
            const icStatus = getStatusFor('INDUSTRY_CONSULTANT', 'Industry Consultant');
            result.unshift(icStatus);
        }

        return result;
    };

    const openPopup = (row) => {
        const logs = row.logs || row.workflowLogs || [];

        const submissionLogs = logs.filter(l => l.action_type === 'SUBMITTED')
            .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

        const submittedAt = submissionLogs.length > 0 ? submissionLogs[0].createdAt : row.date_submitted;
        const overall = computeOverallStatus(row);
        const isApproved = overall === 'Approved' || selectedStatus === 'APPROVED';
        const approverStatuses = buildApproverStatus(row, isApproved);

        setPopup({ open: true, data: { submittedAt, approverStatuses, isApproved } });
    };

    const closePopup = () => setPopup({ open: false, data: null });

    const lowerSearch = searchTerm.toLowerCase();
    const effectiveSelectedStatus = termFilter.isPastTerm ? 'APPROVED' : selectedStatus;

    // On past/closed terms, hide all unsubmitted/non-approved learning plans and show Approved only.
    const visibleAssignments = termFilter.isPastTerm
        ? assignments.filter((row) => (computeOverallStatus(row) || '').toUpperCase() === 'APPROVED')
        : assignments;
    
    // Extracted robust filtering combining status constraints & active search string match
    const filteredRows = visibleAssignments.filter(row => {
        const overall = computeOverallStatus(row);
        // Base verification layer (tab)
        if (overall.toUpperCase() !== effectiveSelectedStatus) return false;
        
        // Active Filter verification
        if (searchTerm) {
            const matchCode = getCode(row).toLowerCase().includes(lowerSearch);
            const matchName = getName(row).toLowerCase().includes(lowerSearch);
            return matchCode || matchName;
        }
        
        return true;
    });

    // Counts per status across visible assignments for the selected academic period
    const statusCounts = visibleAssignments.reduce((acc, row) => {
        const overall = (computeOverallStatus(row) || '').toUpperCase();
        acc[overall] = (acc[overall] || 0) + 1;
        return acc;
    }, {});

    const DetailsPopup = ({ data, onClose }) => {
        if (!data) return null;
        const { submittedAt, approverStatuses } = data;
        return (
            <div style={{
                position: 'fixed',
                right: 20,
                top: 80,
                width: 340,
                background: '#fff',
                border: '1px solid #ddd',
                borderRadius: 6,
                boxShadow: '0 6px 18px rgba(0,0,0,0.12)',
                zIndex: 1200,
                padding: 12
            }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <strong>View details</strong>
                    <button onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 4 }} aria-label="Close details">
                        <XCircle size={18} />
                    </button>
                </div>

                <div style={{ fontSize: 13, marginBottom: 10 }}>
                    <div style={{ color: '#666', marginBottom: 8 }}>
                        <strong>Submitted at:</strong> {formatDateTime(submittedAt)}
                    </div>

                    {approverStatuses.map((a, idx) => (
                        <div key={idx} style={{ marginBottom: 10, paddingBottom: 8, borderBottom: '1px solid #f0f0f0' }}>
                            <div style={{ fontWeight: 600 }}>{a.title}</div>
                            <div style={{ fontSize: 13, color: '#333' }}>
                                {a.status === 'Accepted' && <div>Accepted at: {formatDateTime(a.acceptedAt)}</div>}
                                {a.status === 'Suggested' && <div>Suggested at: {formatDateTime(a.suggestedAt)}</div>}
                                {a.status === 'Returned' && (
                                    <>
                                        <div>Returned at: {formatDateTime(a.returnedAt)}</div>
                                        {a.updatedAt && <div>Updated at: {formatDateTime(a.updatedAt)}</div>}
                                    </>
                                )}
                                {a.status === 'Pending' && (
                                    a.roleKey === 'DEAN' ? (
                                        a.hasReachedDean && a.submittedAt ? (
                                            <div>Submitted at: {formatDateTime(a.submittedAt)}</div>
                                        ) : (
                                            <div>Pending</div>
                                        )
                                    ) : (
                                        <div>Submitted at: {formatDateTime(submittedAt)}</div>
                                    )
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        );
    };

    const getDeadlineMeta = (row, overallStatus) => {
        const isApproved = selectedStatus === 'APPROVED' || overallStatus === 'Approved';
        const lpMeta = resolveLearningPlanDeadline(row, termFilter.period);
        const overdue = isLearningPlanOverdue(lpMeta, isApproved);
        return { ...lpMeta, isApproved, overdue };
    };

    const renderCourseCodeWithOverdue = (code, meta) => {
        const dueLabel = meta.deadlineDate ? shortDate(meta.deadlineDate) : '';
        const classesStartLabel = meta.classesStartDate ? shortDate(meta.classesStartDate) : '';
        const overdueTitle = classesStartLabel
            ? `Overdue — classes started ${classesStartLabel}${dueLabel ? ` (submission due ${dueLabel})` : ''}`
            : (dueLabel ? `Submission due ${dueLabel}` : 'Overdue');
        return (
            <span className={styles.codeBadgeGroup}>
                <span className={styles.cardCode}>{code}</span>
                {meta.overdue && (
                    <span
                        className={styles.inlineOverduePill}
                        title={overdueTitle}
                    >
                        <AlertTriangle size={11} aria-hidden="true" />
                        Overdue
                    </span>
                )}
            </span>
        );
    };

    const CourseCard = ({ row, overallStatus, selectedStatus }) => {
        const [expanded, setExpanded] = useState(false);
        const logs = row.logs || row.workflowLogs || [];
        const submissionLogs = logs.filter(l => l.action_type === 'SUBMITTED')
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        const latestSubmissionAt = submissionLogs.length > 0 ? submissionLogs[0].createdAt : row.date_submitted;
        const initialSubmissionLog = submissionLogs.length > 0 ? submissionLogs[submissionLogs.length - 1] : null;
        const initialSubmissionAt = initialSubmissionLog ? initialSubmissionLog.createdAt : row.date_submitted;

        const isDraft = selectedStatus === 'DRAFT';
        const isApproved = selectedStatus === 'APPROVED' || overallStatus === 'Approved';
        const approverStatuses = buildApproverStatus(row, isApproved);
        const hasDetails = !isDraft; // Expandable if not draft
        const deadlineMeta = getDeadlineMeta(row, overallStatus);
        const dueLabel = deadlineMeta.deadlineDate ? shortDate(deadlineMeta.deadlineDate) : '';

        let actionElement = null;
        if (selectedStatus === 'DRAFT' || selectedStatus === 'APPROVED') {
            actionElement = (
                <Link
                    className={styles.gridActionBtn}
                    to={`/courses/${getOfferingID(row)}/${getRevNum(row)}/${selectedStatus.toLowerCase()}`}
                >
                    {selectedStatus === 'DRAFT' ? 'Compose' : 'View'}
                    <ChevronRight size={16} />
                </Link>
            );
        } else {
            if (overallStatus === 'Returned') {
                actionElement = (
                    <Link className={styles.gridActionBtn}
                          to={`/courses/${getOfferingID(row)}/${getRevNum(row)}/returned?section=${encodeURIComponent('Intended Learning Outcomes')}`}
                    >
                        Update <Edit size={16} />
                    </Link>
                );
            } else {
                actionElement = (
                    <Link className={styles.gridActionBtn}
                          to={`/courses/${getOfferingID(row)}/${getRevNum(row)}/${selectedStatus.toLowerCase()}`}
                    >
                        View <ChevronRight size={16} />
                    </Link>
                );
            }
        }

        return (
            <div className={styles.gridCard}>
                <div className={styles.cardMain}>
                    <div className={styles.cardHeader}>
                        {renderCourseCodeWithOverdue(getCode(row), deadlineMeta)}
                        <span className={styles.cardDate}>{formatDate(row.date_assigned)}</span>
                    </div>
                    <div className={styles.cardTitle} title={getName(row)}>{getName(row)}</div>
                    <div className={styles.cardFooter}>
                        <div className={styles.cardActionsGroup}>
                            {actionElement}
                            {isApproved && (
                                <button
                                    type="button"
                                    className={styles.gridExportBtn}
                                    title="Export Learning Plan"
                                    disabled={exports.isBusy(getOfferingID(row))}
                                    aria-busy={exports.isBusy(getOfferingID(row)) || undefined}
                                    onClick={(e) => {
                                        e.preventDefault();
                                        handleExport(row);
                                    }}
                                >
                                    {exports.isBusy(getOfferingID(row)) ? 'Exporting…' : 'Export'}
                                    {exports.isBusy(getOfferingID(row)) ? <ShimmerProgressBar inline width={24} label={`Exporting ${getCode(row)}`} /> : <Download size={14} />}
                                </button>
                            )}
                        </div>
                        {hasDetails && (
                            <button 
                                className={styles.toggleDetailsBtn} 
                                onClick={() => setExpanded(!expanded)}
                                title={expanded ? "Hide Details" : "Show Details"}
                            >
                                {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                            </button>
                        )}
                    </div>
                </div>

                {hasDetails && expanded && (
                    <div className={styles.cardDetails}>
                        <div className={styles.detailsContent}>
                            {!isApproved && (
                                <div className={styles.detailRow}>
                                    <span style={{fontWeight: 400}}>Initial Submission</span>
                                    <span>{formatDate(initialSubmissionAt)}</span>
                                </div>
                            )}
                            {approverStatuses.map((a, idx) => {
                                let dateDisplay = null;
                                if (isApproved) {
                                    if(a.status === 'Accepted') {
                                        dateDisplay = <div>Approved: {formatDate(a.acceptedAt)}</div>;
                                    } else if (a.status === 'Suggested') {
                                        dateDisplay = <div>Suggested: {formatDate(a.suggestedAt)}</div>;
                                    } else {
                                        dateDisplay = <div>Approved</div>;
                                    }
                                } else {
                                    if (a.status === 'Accepted') {
                                        dateDisplay = <div>Approved: {formatDate(a.acceptedAt)}</div>;
                                    } else if (a.status === 'Suggested') {
                                        dateDisplay = <div>Suggested: {formatDate(a.suggestedAt)}</div>;
                                    } else if (a.status === 'Returned') {
                                        dateDisplay = (
                                            <>
                                                <div>Returned: {formatDate(a.returnedAt)}</div>
                                                {a.updatedAt && <div>Resubmitted: {formatDate(a.updatedAt)}</div>}
                                            </>
                                        );
                                    } else {
                                        // Pending
                                        if (a.roleKey === 'DEAN') {
                                            if (a.hasReachedDean && a.submittedAt) {
                                                dateDisplay = (
                                                    <div className={styles.pendingText}>
                                                        Submitted: {formatDate(a.submittedAt)}
                                                    </div>
                                                );
                                            } else {
                                                dateDisplay = (
                                                    <div className={styles.pendingText}>
                                                        Pending
                                                    </div>
                                                );
                                            }
                                        } else {
                                            dateDisplay = (
                                                <div className={styles.pendingText}>
                                                    Submitted: {formatDate(latestSubmissionAt)}
                                                </div>
                                            );
                                        }
                                    }
                                }

                                return (
                                    <div key={idx} className={styles.detailRowApprover}>
                                        <div className={styles.approverTitle}>{a.title}</div>
                                        <div className={styles.approverDates}>
                                            {dateDisplay}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
        );
    };

    const visibleStatuses = termFilter.isPastTerm
        ? ['APPROVED']
        : statuses;

    const headerStatusTabs = visibleStatuses.map((status) => ({
        key: status,
        label: status.charAt(0) + status.slice(1).toLowerCase(),
        count: statusCounts[status] || 0,
    }));

    return (
        <div className={styles['courses-table']}>
            {/* PAGE-02: Two-Tier Studio Header (Term picker only — no Exam Period selector) */}
            <Page02Header
                title="Assigned Learning Plans"
                subtitle="Compose, submit, and monitor your assigned course learning plans."
                statusTabs={headerStatusTabs}
                selectedStatus={effectiveSelectedStatus}
                onSelectStatus={(status) => handleStatusChange({ target: { value: status } })}
                searchValue={searchTerm}
                onSearchChange={setSearchTerm}
                searchPlaceholder="Search course code or name..."
                searchLabel="Search course code or name"
                showCount={!loading}
                visibleCount={filteredRows.length}
                unitNoun="learning plans"
                viewMode={layoutMode}
                onViewModeChange={setLayoutMode}
            />

            <div className={styles.workspaceBody}>
            {layoutMode === 'list' && (
                <div className={`${styles['table-container']} ${dt.card}`}>
                    {/* DRAFT and APPROVED TABLE */}
                    {(effectiveSelectedStatus === 'DRAFT' || effectiveSelectedStatus === 'APPROVED') &&
                        <table ref={fit} className={dt.table}>
                            <thead>
                            <tr>
                                <th className={dt.cDate}>DATE ASSIGNED</th>
                                <th className={dt.cMain}>COURSE</th>
                                {effectiveSelectedStatus === 'APPROVED' && <th className={dt.cDate}>DATE APPROVED</th>}
                                <th className={dt.cActions} aria-label="Actions"></th>
                            </tr>
                            </thead>
                            <tbody>
                            {loading ? (
                                <SkeletonRows
                                    rows={5}
                                    cols={effectiveSelectedStatus === 'APPROVED' ? ['text', 'two', 'text', 'actions'] : ['text', 'two', 'actions']}
                                    classes={effectiveSelectedStatus === 'APPROVED' ? [dt.cDate, dt.cMain, dt.cDate, dt.cActions] : [dt.cDate, dt.cMain, dt.cActions]}
                                />
                            ) : (
                            <>
                            {filteredRows.map((row, index) => {
                                const overallStatus = computeOverallStatus(row);
                                const deadlineMeta = getDeadlineMeta(row, overallStatus);
                                return (
                                <tr key={index}>
                                    <td className={dt.cDate}>{formatDate(row.date_assigned)}</td>
                                    <td className={dt.cMain} title={`${getCode(row)} — ${getName(row)}`}>
                                        <TwoLine
                                            primary={renderCourseCodeWithOverdue(getCode(row), deadlineMeta)}
                                            secondary={getName(row)}
                                        />
                                    </td>
                                    {effectiveSelectedStatus === 'APPROVED' && <td className={dt.cDate}>{formatDate(row.date_approved)}</td>}
                                    <td className={dt.cActions}>
                                        {effectiveSelectedStatus === 'APPROVED' ? (
                                            <div className={dt.rowActions}>
                                                <Link className={`${dt.btn} ${dt.btnOutline}`} style={{ textDecoration: 'none' }}
                                                    to={`/courses/${getOfferingID(row)}/${getRevNum(row)}/${effectiveSelectedStatus.toLowerCase()}`}
                                                >
                                                    <Eye size={14} aria-hidden="true" /> View
                                                </Link>
                                                <button
                                                    type="button"
                                                    className={`${dt.btn} ${dt.btnSolid}`}
                                                    title="Export Learning Plan"
                                                    disabled={exports.isBusy(getOfferingID(row))}
                                                    aria-busy={exports.isBusy(getOfferingID(row)) || undefined}
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        handleExport(row);
                                                    }}
                                                >
                                                    {exports.isBusy(getOfferingID(row)) ? <ShimmerProgressBar inline width={24} label={`Exporting ${getCode(row)}`} /> : <Download size={14} aria-hidden="true" />} {exports.isBusy(getOfferingID(row)) ? 'Exporting…' : 'Export'}
                                                </button>
                                                <button onClick={() => openPopup(row)} className={styles.info} title="View workflow status">
                                                    <HelpCircle size={18} />
                                                </button>
                                            </div>
                                        ) : (
                                            <div className={dt.rowActions}>
                                                <Link className={`${dt.btn} ${dt.btnSolid}`} style={{ textDecoration: 'none' }}
                                                    to={`/courses/${getOfferingID(row)}/${getRevNum(row)}/${effectiveSelectedStatus.toLowerCase()}`}
                                                >
                                                    <Edit size={14} aria-hidden="true" /> Compose
                                                </Link>
                                            </div>
                                        )}
                                    </td>
                                </tr>
                                );
                            })}
                            {filteredRows.length === 0 && (
                                <tr>
                                    <td colSpan={4} className={dt.empty}>
                                        No offerings found matching your search.
                                    </td>
                                </tr>
                            )}
                            </>
                            )}
                            </tbody>
                        </table>
                    }

                    {/* PENDING and RETURNED TABLE (Status column completely removed) */}
                    {(effectiveSelectedStatus === 'PENDING' || effectiveSelectedStatus === 'RETURNED') &&
                        <table ref={fit} className={dt.table}>
                            <thead>
                            <tr>
                                <th className={dt.cDate}>DATE ASSIGNED</th>
                                <th className={dt.cMain}>COURSE</th>
                                <th className={dt.cActions} aria-label="Actions"></th>
                            </tr>
                            </thead>
                            <tbody>
                            {loading ? (
                                <SkeletonRows
                                    rows={5}
                                    cols={['text', 'two', 'actions']}
                                    classes={[dt.cDate, dt.cMain, dt.cActions]}
                                />
                            ) : (
                            <>
                            {filteredRows.map((row, index) => {
                                const overallStatus = computeOverallStatus(row);
                                const deadlineMeta = getDeadlineMeta(row, overallStatus);
                                return (
                                    <tr key={index}>
                                        <td className={dt.cDate}>{formatDate(row.date_assigned)}</td>
                                        <td className={dt.cMain} title={`${getCode(row)} — ${getName(row)}`}>
                                            <TwoLine
                                                primary={renderCourseCodeWithOverdue(getCode(row), deadlineMeta)}
                                                secondary={getName(row)}
                                            />
                                        </td>

                                        <td className={dt.cActions}>
                                            <div className={dt.rowActions}>
                                                {overallStatus === 'Returned' ? (
                                                    <Link className={`${dt.btn} ${dt.btnSolid}`} style={{ textDecoration: 'none' }}
                                                          to={`/courses/${getOfferingID(row)}/${getRevNum(row)}/returned?section=${encodeURIComponent('Intended Learning Outcomes')}`}
                                                    >
                                                        <Edit size={14} aria-hidden="true" /> Update
                                                    </Link>
                                                ) : (
                                                    <Link className={`${dt.btn} ${dt.btnOutline}`} style={{ textDecoration: 'none' }}
                                                          to={`/courses/${getOfferingID(row)}/${getRevNum(row)}/${selectedStatus.toLowerCase()}`}
                                                    >
                                                        <Eye size={14} aria-hidden="true" /> View
                                                    </Link>
                                                )}
                                                <button onClick={() => openPopup(row)} className={styles.info}>
                                                    <HelpCircle opacity={.8} size={18} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                            {filteredRows.length === 0 && (
                                <tr>
                                    <td colSpan={3} className={dt.empty}>
                                        No offerings found matching your search.
                                    </td>
                                </tr>
                            )}
                            </>
                            )}
                            </tbody>
                        </table>
                    }
                </div>
            )}

            {layoutMode === 'grid' && (
                loading ? (
                    <CourseGridSkeleton
                        count={6}
                        className={styles.gridContainer}
                        label="Loading assigned learning plans..."
                    />
                ) : (
                    <div className={styles.gridContainer}>
                        {filteredRows.map((row, index) => {
                            const overallStatus = computeOverallStatus(row);
                            return <CourseCard key={index} row={row} overallStatus={overallStatus} selectedStatus={effectiveSelectedStatus} />
                        })}
                        {filteredRows.length === 0 && (
                            <div style={{ padding: '20px', color: '#666', gridColumn: '1 / -1' }}>No offerings found matching your search.</div>
                        )}
                    </div>
                )
            )}

            {popup.open && <DetailsPopup data={popup.data} onClose={closePopup} />}

            {exportFile && (
                <PDFViewerModal
                    file={exportFile}
                    kind="Syllabus"
                    onClose={closeExportModal}
                />
            )}
            </div>
        </div>
    );
};

export default CoursesTable;
