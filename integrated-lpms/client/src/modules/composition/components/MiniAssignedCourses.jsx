import React, { useState, useEffect, useRef } from 'react';
import { useTermFilter } from '../../../shared/period.jsx';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Edit, ChevronDown, ChevronUp, AlertTriangle, Download } from 'react-feather';
import { fetchJson } from '../utils/api.js';
import { useCurrentUser } from '../services/currentUser.jsx';
import { shortDate } from '../../../shared/table/DataTable.jsx';
import { resolveLearningPlanDeadline, isLearningPlanOverdue } from '../../../shared/deadlines.js';
import { buildSyllabusExportFile } from '../../submissions/utils/exportSyllabus.js';
import { apiErrorMessage } from '../../submissions/utils/api.js';
import PDFViewerModal from '../../submissions/components/PDFViewerModal.jsx';
import unclogo from '../../submissions/assets/unclogo.png';
import { alertDialog } from '../../../shared/shell/AppDialog.jsx';
import DashPanelHeader from './DashPanelHeader.jsx';
import { MiniCardGridSkeleton } from './LoadingSkeleton.jsx';
import { ShimmerProgressBar } from '../../submissions/components/LoadingSkeleton.jsx';
import useBusyIds from '../../../shared/useBusyIds.js';
import styles from '../styles/Dashboard.module.sass';

const formatDate = (dateString) => {
    if (!dateString) return '-';
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return '-';
    return d.toISOString().split('T')[0];
};

const REVIEW_DECISION_ACTIONS = new Set(['ACCEPTED', 'APPROVED', 'RETURNED', 'SUGGEST']);

const buildApproverStatus = (row, isApproved) => {
    const logs = row.logs || row.workflowLogs || [];

    const getLatestActionForRole = (role) => {
        // Ignore non-decision logs (ASSIGNED, FORWARDED, COUNTERED) so standing approvals keep their dates.
        const roleLogs = logs.filter(
            (l) => l.actor_role === role && REVIEW_DECISION_ACTIONS.has(String(l.action_type || '').toUpperCase())
        );
        if (roleLogs.length === 0) return null;
        return roleLogs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
    };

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

const MiniCourseCard = ({ row, selectedStatus, fallbackTerm, onExport, exporting = false }) => {
    const [expanded, setExpanded] = useState(false);

    const getCode = (row) => {
        const pco = row.ProgramCourseOffering || {};
        const course = pco.Course || {};
        return course.course_no || course.code || course.course_id || pco.course_id || row.pc_offering_id || '-';
    };

    const getName = (row) => {
        const pco = row.ProgramCourseOffering || {};
        const course = pco.Course || {};
        return course.course_title || course.title || course.name || pco.course_description || '-';
    };

    const getOfferingID = (row) => {
        return row.ProgramCourseOffering?.pc_offering_id || row.pc_offering_id;
    };

    const getRevNum = (row) => {
        return row.ProgramCourseOffering?.revision_number ?? 1;
    };

    const offeringId = getOfferingID(row);
    const revNum = getRevNum(row);
    const statusParam = selectedStatus.toLowerCase();
    const overall = (row.overallStatus || 'Draft').toLowerCase();

    const isDraft = selectedStatus === 'DRAFT';
    const isApproved = selectedStatus === 'APPROVED' || overall === 'approved';
    const hasDetails = !isDraft; // Expandable if pending, returned, approved

    const lpMeta = resolveLearningPlanDeadline(row, fallbackTerm);
    const isOverdue = isLearningPlanOverdue(lpMeta, isApproved);
    const dueLabel = lpMeta.deadlineDate ? shortDate(lpMeta.deadlineDate) : '';
    const classesStartLabel = lpMeta.classesStartDate ? shortDate(lpMeta.classesStartDate) : '';
    const overdueTitle = classesStartLabel
        ? `Overdue — classes started ${classesStartLabel}${dueLabel ? ` (submission due ${dueLabel})` : ''}`
        : (dueLabel ? `Submission due ${dueLabel}` : 'Overdue');

    const logs = row.logs || row.workflowLogs || [];
    const submissionLogs = logs
        .filter((l) => l.action_type === 'SUBMITTED')
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const latestSubmissionAt = submissionLogs.length > 0 ? submissionLogs[0].createdAt : row.date_submitted;
    const initialSubmissionLog = submissionLogs.length > 0 ? submissionLogs[submissionLogs.length - 1] : null;
    const initialSubmissionAt = initialSubmissionLog ? initialSubmissionLog.createdAt : row.date_submitted;

    const approverStatuses = buildApproverStatus(row, isApproved);

    let actionBtn = null;
    if (selectedStatus === 'DRAFT') {
        actionBtn = (
            <Link className={styles.miniActionBtn} to={`/courses/${offeringId}/${revNum}/${statusParam}`}>
                Compose <ChevronRight size={13} />
            </Link>
        );
    } else if (selectedStatus === 'RETURNED' || overall === 'returned') {
        actionBtn = (
            <Link
                className={styles.miniActionBtn}
                to={`/courses/${offeringId}/${revNum}/returned?section=${encodeURIComponent('Intended Learning Outcomes')}`}
            >
                Update <Edit size={13} />
            </Link>
        );
    } else {
        actionBtn = (
            <Link className={styles.miniActionBtn} to={`/courses/${offeringId}/${revNum}/${statusParam}`}>
                View <ChevronRight size={13} />
            </Link>
        );
    }

    return (
        <div className={styles.miniCard}>
            <div className={styles.miniCardMain}>
                <div className={styles.miniCardHeader}>
                    <div className={styles.miniCodeBadgeGroup}>
                        <span className={styles.miniCardCode}>{getCode(row)}</span>
                        {isOverdue && (
                            <span
                                className={styles.miniOverduePill}
                                title={overdueTitle}
                            >
                                <AlertTriangle size={10} aria-hidden="true" />
                                Overdue
                            </span>
                        )}
                    </div>
                    <span className={styles.miniCardDate}>{formatDate(row.date_assigned)}</span>
                </div>
                <div className={styles.miniCardTitle} title={getName(row)}>
                    {getName(row)}
                </div>
                <div className={styles.miniCardFooter}>
                    <div className={styles.miniCardActionsGroup}>
                        {actionBtn}
                        {isApproved && typeof onExport === 'function' && (
                            <button
                                type="button"
                                className={styles.miniActionBtn}
                                title="Export Learning Plan"
                                disabled={exporting}
                                aria-busy={exporting || undefined}
                                onClick={(e) => {
                                    e.preventDefault();
                                    onExport(row);
                                }}
                            >
                                {exporting ? 'Exporting…' : 'Export'}
                                {exporting ? <ShimmerProgressBar inline width={20} label="Exporting the learning plan" /> : <Download size={12} />}
                            </button>
                        )}
                    </div>
                    {hasDetails && (
                        <button
                            type="button"
                            className={styles.toggleDetailsBtn}
                            onClick={() => setExpanded(!expanded)}
                            title={expanded ? 'Hide Details' : 'Show Details'}
                        >
                            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                    )}
                </div>
            </div>

            {hasDetails && expanded && (
                <div className={styles.cardDetails}>
                    <div className={styles.detailsContent}>
                        {!isApproved && (
                            <div className={styles.detailRow}>
                                <span style={{ fontWeight: 400 }}>Initial Submission</span>
                                <span>{formatDate(initialSubmissionAt)}</span>
                            </div>
                        )}
                        {approverStatuses.map((a, idx) => {
                            let dateDisplay = null;
                            if (isApproved) {
                                if (a.status === 'Accepted') {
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
                                    <div className={styles.approverDates}>{dateDisplay}</div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

const computeOverallStatus = (row) => {
    if (row.overallStatus) return row.overallStatus;
    const logs = row.logs || row.workflowLogs || [];
    const deanApproval = logs.find(
        (log) =>
            (log.action_type === 'ACCEPTED' || log.action_type === 'APPROVED') &&
            log.actor_role === 'DEAN'
    );
    if (deanApproval) return 'Approved';

    const instructorSubmissions = logs.filter((l) => l.action_type === 'SUBMITTED');
    const hasBeenSubmitted =
        row.date_submitted !== null ||
        instructorSubmissions.length > 0 ||
        logs.some((log) => log.action_type === 'ACCEPTED');
    if (!hasBeenSubmitted) return 'Draft';

    const sortedSubmissions = [...instructorSubmissions].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const latestSubmissionTime = sortedSubmissions.length > 0
        ? new Date(sortedSubmissions[0].createdAt).getTime()
        : (row.date_submitted ? new Date(row.date_submitted).getTime() : 0);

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
    return returnedToInstructor ? 'Returned' : 'Pending';
};

const MiniAssignedCourses = ({ assignments = [], counts = {}, loading = false }) => {
    const navigate = useNavigate();
    const { user } = useCurrentUser();
    const currentYear = new Date().getFullYear();
    const startYear = 2000;
    const semOptions = ['1st Sem', '2nd Sem'];
    const yearOptions = [];
    for (let i = currentYear; i >= startYear; i--) {
        yearOptions.push(
            <option key={i} value={String(i)}>
                {`${i} - ${i + 1}`}
            </option>
        );
    }

    // The term comes from the app-wide Current Term selector (shared/period.jsx).
    const termFilter = useTermFilter();
    const selectedYear = termFilter.year || String(currentYear);
    const selectedSem = termFilter.sem || semOptions[0];
    const [selectedStatus, setSelectedStatus] = useState('DRAFT');
    const [fetchedAssignments, setFetchedAssignments] = useState(null);
    const [fetching, setFetching] = useState(false);
    const [exportFile, setExportFile] = useState(null);
    // Per card: only the plan whose Export was pressed shows its progress.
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

    const handleExport = (row) => exports.run((row.ProgramCourseOffering || {}).pc_offering_id || row.pc_offering_id, async () => {
        const pco = row.ProgramCourseOffering || {};
        const course = pco.Course || {};
        const pcId = pco.pc_offering_id || row.pc_offering_id;
        const revNum = pco.revision_number ?? 1;
        const code = course.course_no || course.code || course.course_id || pco.course_id || row.pc_offering_id || '-';
        const name = course.course_title || course.title || course.name || pco.course_description || '-';
        try {
            const logoUrl = new URL(unclogo, window.location.origin).href;
            const file = await buildSyllabusExportFile({ pcId, revNum, code, workflow: null, logoUrl });
            if (!exports.alive()) { URL.revokeObjectURL(file.file_url); return; }
            setExportFile(prev => { if (prev) URL.revokeObjectURL(prev.file_url); return {
                ...file,
                instructor_name: file.instructor_name !== '—' ? file.instructor_name : (row.instructor_name || user?.name || '—'),
                course_name: file.course_name || name,
                submission_date: file.submission_date || row.date_submitted || null,
            }; });
        } catch (err) {
            console.warn('Export failed:', err);
            if (exports.alive()) alertDialog(`The learning plan ${code} could not be exported. ${apiErrorMessage(err, 'Try again.')}`, { title: 'Export failed' });
        }
    });

    const isDefaultCurrentTerm = !termFilter.isPastTerm;
    const isPastYear = termFilter.isPastTerm;

    useEffect(() => {
        if (isPastYear) {
            setSelectedStatus('APPROVED');
        } else if (isDefaultCurrentTerm) {
            setSelectedStatus('DRAFT');
        }
    }, [selectedYear, selectedSem, isPastYear, isDefaultCurrentTerm]);

    useEffect(() => {
        if (isDefaultCurrentTerm) {
            setFetchedAssignments(null);
            return;
        }
        let mounted = true;
        const load = async () => {
            setFetching(true);
            try {
                const stakeholderParam = user?.id ? `&stakeholder=${encodeURIComponent(user.id)}` : '';
                const url = `/api/assignments?year=${encodeURIComponent(selectedYear)}&semester=${encodeURIComponent(selectedSem)}${stakeholderParam}`;
                const data = await fetchJson(url);
                const rows = Array.isArray(data) ? data : (data.data || data.rows || []);
                if (mounted) setFetchedAssignments(rows);
            } catch (err) {
                console.error('Error loading filtered mini assignments:', err);
                if (mounted) setFetchedAssignments([]);
            } finally {
                if (mounted) setFetching(false);
            }
        };
        load();
        return () => { mounted = false; };
    }, [selectedYear, selectedSem, user?.id, isDefaultCurrentTerm]);

    const rawActiveAssignments = isDefaultCurrentTerm ? assignments : (fetchedAssignments || []);
    // On past/closed terms, hide all unsubmitted/non-approved learning plans and show Approved only.
    const activeAssignments = isPastYear
        ? rawActiveAssignments.filter(
            (row) => String(computeOverallStatus(row) || 'Draft').toUpperCase() === 'APPROVED'
        )
        : rawActiveAssignments;
    const activeLoading = isDefaultCurrentTerm ? loading : fetching;

    const computedCounts = activeAssignments.reduce(
        (acc, row) => {
            const st = String(computeOverallStatus(row) || 'Draft').toLowerCase();
            if (acc[st] !== undefined) acc[st] += 1;
            acc.total += 1;
            return acc;
        },
        { total: 0, draft: 0, pending: 0, returned: 0, approved: 0 }
    );
    const displayCounts = isDefaultCurrentTerm && counts && typeof counts.total === 'number'
        ? counts
        : computedCounts;

    const allStatusTabs = [
        { key: 'DRAFT', label: 'Draft', countKey: 'draft' },
        { key: 'PENDING', label: 'Pending', countKey: 'pending' },
        { key: 'RETURNED', label: 'Returned', countKey: 'returned' },
        { key: 'APPROVED', label: 'Approved', countKey: 'approved' },
    ];
    const statusTabs = isPastYear
        ? allStatusTabs.filter((t) => t.key === 'APPROVED')
        : allStatusTabs;

    const effectiveStatus = isPastYear ? 'APPROVED' : selectedStatus;

    const filteredRows = activeAssignments.filter((row) => {
        const status = String(computeOverallStatus(row) || 'Draft').toUpperCase();
        return status === effectiveStatus;
    });

    const headerTabs = statusTabs.map((tab) => ({
        key: tab.key,
        label: tab.label,
        count: displayCounts[tab.countKey] ?? 0,
    }));

    return (
        <section className={styles.blockCard}>
            {/* DASH-10: Document Sheet Folder Tabs Header */}
            <DashPanelHeader
                title="Assigned Learning Plans"
                totalCount={displayCounts.total ?? activeAssignments.length}
                statusTabs={headerTabs}
                selectedStatus={effectiveStatus}
                onSelectStatus={setSelectedStatus}
                onExpand={() => navigate('/assigned-courses')}
                expandTitle="Go to Assigned Learning Plans"
            />

            {/* Content Body */}
            <div className={styles.blockBody}>
                {activeLoading ? (
                    <MiniCardGridSkeleton count={2} label="Loading assigned learning plans..." />
                ) : filteredRows.length === 0 ? (
                    <div className={styles.emptyState}>
                        No {statusTabs.find((t) => t.key === effectiveStatus)?.label || effectiveStatus} learning plans found for {selectedYear} - {Number(selectedYear) + 1} ({selectedSem}).
                    </div>
                ) : (
                    <div className={styles.miniGridContainer}>
                        {filteredRows.map((row, idx) => (
                            <MiniCourseCard
                                key={row.co_assign_id || idx}
                                row={row}
                                selectedStatus={effectiveStatus}
                                fallbackTerm={termFilter.period}
                                onExport={handleExport}
                                exporting={exports.isBusy((row.ProgramCourseOffering || {}).pc_offering_id || row.pc_offering_id)}
                            />
                        ))}
                    </div>
                )}
            </div>
            {exportFile && (
                <PDFViewerModal
                    file={exportFile}
                    kind="Syllabus"
                    onClose={closeExportModal}
                />
            )}
        </section>
    );
};

export default MiniAssignedCourses;
