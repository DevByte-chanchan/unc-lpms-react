import React, { useEffect, useRef, useState } from 'react';
import { usePeriod, useTermFilter } from '../../../shared/period.jsx';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, ChevronDown, ChevronUp, Edit, Lock, AlertTriangle, Download } from 'react-feather';
import DashPanelHeader from './DashPanelHeader.jsx';
import { MiniCardGridSkeleton } from './LoadingSkeleton.jsx';
import { ShimmerProgressBar } from '../../tos-composition/components/LoadingSkeleton.jsx';
import styles from '../styles/Dashboard.module.sass';
import { useCurrentUser } from '../services/currentUser.jsx';
import { fetchCourses as fetchTosCourses } from '../../tos-composition/services/api.js';
import DocumentViewerModal from '../../tos-composition/components/DocumentViewerModal.jsx';
import { buildTosExportFiles, revokeExportFiles } from '../../tos-composition/utils/exportTos.js';
import { shortDate } from '../../../shared/table/DataTable.jsx';
import { isTosOverdue, toManilaDay } from '../../../shared/deadlines.js';

const formatDate = (dateString) => toManilaDay(dateString) || '-';

const MiniTosCard = ({ row, onOpen, onExport, exportingId }) => {
    const [expanded, setExpanded] = useState(false);
    const isDraft = row.status === 'DRAFT';
    const isApproved = row.status === 'APPROVED';
    const hasDetails = !isDraft;
    const dueLabel = row.deadlineDate ? shortDate(row.deadlineDate) : '';
    const reviewerRoleLabel = row.reviewerRole === 'dean' ? 'Dean' : 'Program Head';
    const reviewerName = row.reviewerName || (row.reviewerRole === 'dean' ? row.deanName : row.programHeadName) || 'Reviewer';

    return (
        <div className={styles.miniCard}>
            <div className={styles.miniCardMain}>
                <div className={styles.miniCardHeader}>
                    <div className={styles.miniCodeBadgeGroup}>
                        <span className={styles.miniCardCode}>{row.code}</span>
                        {row.isOverdue && (
                            <span
                                className={styles.miniOverduePill}
                                title={dueLabel ? `Due ${dueLabel}` : 'Overdue'}
                            >
                                <AlertTriangle size={10} aria-hidden="true" />
                                Overdue
                            </span>
                        )}
                    </div>
                    <span className={styles.miniCardDate}>{row.displayDate}</span>
                </div>
                <div className={styles.miniCardTitle} title={row.name}>
                    {row.name}
                </div>
                <div className={styles.miniCardFooter}>
                    <div className={styles.miniCardActionsGroup}>
                        {row.status === 'DRAFT' && row.locked ? (
                            <button
                                type="button"
                                className={styles.miniActionBtn}
                                disabled
                                title={row.lockReason}
                                style={{ opacity: 0.65 }}
                            >
                                <Lock size={12} /> Locked
                            </button>
                        ) : row.status === 'DRAFT' ? (
                            <button
                                type="button"
                                className={styles.miniActionBtn}
                                onClick={() => onOpen(row)}
                            >
                                Compose <ChevronRight size={13} />
                            </button>
                        ) : row.status === 'RETURNED' ? (
                            <button
                                type="button"
                                className={styles.miniActionBtn}
                                onClick={() => onOpen(row)}
                            >
                                Revise <Edit size={13} />
                            </button>
                        ) : (
                            <button
                                type="button"
                                className={styles.miniActionBtn}
                                onClick={() => onOpen(row)}
                            >
                                View <ChevronRight size={13} />
                            </button>
                        )}
                        {isApproved && typeof onExport === 'function' && (
                            <button
                                type="button"
                                className={styles.miniActionBtn}
                                title="Export Table of Specifications"
                                disabled={exportingId !== null}
                                onClick={(e) => {
                                    e.preventDefault();
                                    onExport(row);
                                }}
                            >
                                {exportingId === row.pcOfferingId ? 'Exporting…' : 'Export'}
                                {exportingId === row.pcOfferingId
                                    ? <ShimmerProgressBar inline width={20} label="Preparing Table of Specifications…" />
                                    : <Download size={12} />}
                            </button>
                        )}
                    </div>
                    {hasDetails && (
                        <button
                            type="button"
                            className={styles.toggleDetailsBtn}
                            onClick={() => setExpanded((v) => !v)}
                            title={expanded ? 'Hide Details' : 'Show Details'}
                            aria-expanded={expanded}
                        >
                            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                    )}
                </div>
            </div>

            {hasDetails && expanded && (
                <div className={styles.cardDetails}>
                    <div className={styles.detailsContent}>
                        <div className={styles.detailRow}>
                            <span style={{ fontWeight: 400 }}>Submitted</span>
                            <span>{formatDate(row.midtermTos?.submittedAt)}</span>
                        </div>
                        {row.deadline && (
                            <div className={styles.detailRow}>
                                <span style={{ fontWeight: 400 }}>Due Date</span>
                                <span>{formatDate(row.deadline)}</span>
                            </div>
                        )}
                        <div className={styles.detailRowApprover}>
                            <div className={styles.approverTitle}>{reviewerRoleLabel} · {reviewerName}</div>
                            <div className={styles.approverDates}>
                                {row.status === 'APPROVED' && (
                                    <div>Approved: {formatDate(row.midtermTos?.approvedAt || row.midtermTos?.submittedAt)}</div>
                                )}
                                {row.status === 'RETURNED' && (
                                    <>
                                        <div>Returned: {formatDate(row.midtermTos?.returnedAt || row.midtermTos?.submittedAt)}</div>
                                        {row.midtermOpenComments > 0 && (
                                            <div>{row.midtermOpenComments} open {row.midtermOpenComments === 1 ? 'comment' : 'comments'}</div>
                                        )}
                                    </>
                                )}
                                {row.status === 'PENDING' && (
                                    <div className={styles.pendingText}>Pending review</div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

const MiniAssignedTOS = () => {
    const navigate = useNavigate();
    const { user } = useCurrentUser();
    const { currentPeriod } = usePeriod();
    const currentYear = new Date().getFullYear();
    const semOptions = ['1st Sem', '2nd Sem'];

    // The term comes from the app-wide Current Term selector (shared/period.jsx).
    const termFilter = useTermFilter();
    const selectedYear = termFilter.year || String(currentYear);
    const selectedSem = termFilter.sem || semOptions[0];
    const [selectedStatus, setSelectedStatus] = useState('DRAFT');
    const [tosRows, setTosRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [docFile, setDocFile] = useState(null);
    const [pendingDoc, setPendingDoc] = useState(null);
    const [exportingId, setExportingId] = useState(null);
    const buildRef = useRef(0);
    const docFileRef = useRef(null);
    docFileRef.current = docFile;

    useEffect(() => () => { revokeExportFiles(docFileRef.current); }, []);

    const closeDoc = () => {
        setDocFile((f) => { revokeExportFiles(f); return null; });
    };
    const cancelPending = () => {
        buildRef.current += 1;
        setPendingDoc(null);
    };

    const handleExport = async (row) => {
        if (exportingId !== null) return;
        const build = ++buildRef.current;
        setExportingId(row.pcOfferingId);
        setPendingDoc({ title: [row.code, row.name].filter(Boolean).join(' — ') });
        try {
            const tos = row.midtermTos;
            const file = await buildTosExportFiles({
                row,
                pcOfferingId: row.pcOfferingId,
                courseCode: row.code,
                courseName: row.name,
                period: 'Midterm',
                semester: row.semester || currentPeriod?.semester || '1st Semester',
                schoolYear: row.schoolYear || currentPeriod?.school_year || '',
                yearLevel: row.yearLevel,
                instructorName: row.instructor || user?.name,
                approverName: row.reviewerName,
                submittedAt: tos?.submittedAt,
                approvedAt: tos?.approvedAt,
            });
            if (build === buildRef.current) setDocFile(file);
            else revokeExportFiles(file);
        } catch (err) {
            console.error('Failed to export TOS:', err);
        } finally {
            setExportingId(null);
            setPendingDoc(null);
        }
    };

    const isDefaultCurrentTerm = !termFilter.isPastTerm;
    const isPastYear = termFilter.isPastTerm;

    useEffect(() => {
        if (isPastYear) {
            setSelectedStatus('APPROVED');
        } else if (selectedStatus === 'APPROVED' && isDefaultCurrentTerm) {
            setSelectedStatus('DRAFT');
        }
    }, [selectedYear, isPastYear, isDefaultCurrentTerm]);

    useEffect(() => {
        if (!currentPeriod?.id || !user?.id) return;
        let mounted = true;
        setLoading(true);
        fetchTosCourses({ scope: 'instructor', academicPeriodId: currentPeriod.id, roleHeader: 'Instructor' })
            .then((data) => {
                if (mounted) setTosRows(Array.isArray(data) ? data : []);
            })
            .catch((err) => {
                console.error('Error fetching assigned TOS:', err);
                if (mounted) setTosRows([]);
            })
            .finally(() => {
                if (mounted) setLoading(false);
            });
        return () => { mounted = false; };
    }, [currentPeriod?.id, user?.id]);

    const normalizedRows = tosRows.map((c) => {
        const tos = c.midtermTos;
        const status = String(tos?.status || 'draft').toUpperCase();
        const locked = Boolean(c.midtermLock?.locked);
        const lockReason = c.midtermLock?.reason || 'Locked: Learning Plan not approved';
        const dateVal = status === 'APPROVED'
            ? (tos?.approvedAt || c.dateAssigned)
            : status === 'RETURNED'
                ? (tos?.returnedAt || tos?.submittedAt || c.dateAssigned)
                : status === 'PENDING'
                    ? (tos?.submittedAt || c.dateAssigned)
                    : (c.dateAssigned || c.updatedAt);
        const deadline = c.midtermDeadline || tos?.deadline || null;
        const deadlineDate = toManilaDay(deadline);
        const overdueAt = c.midtermOverdueAt || tos?.overdueAt || c.midtermExamDate || tos?.examDate;
        const isOverdue = !locked && isTosOverdue(overdueAt, status.toLowerCase());
        return {
            ...c,
            status,
            locked,
            lockReason,
            deadline,
            deadlineDate,
            isOverdue,
            displayDate: formatDate(dateVal),
        };
    });

    const counts = normalizedRows.reduce(
        (acc, row) => {
            const key = row.status;
            if (acc[key] !== undefined) acc[key] += 1;
            acc.total += 1;
            return acc;
        },
        { total: 0, DRAFT: 0, PENDING: 0, RETURNED: 0, APPROVED: 0 }
    );

    const allStatusTabs = [
        { key: 'DRAFT', label: 'Draft', count: counts.DRAFT },
        { key: 'PENDING', label: 'Pending', count: counts.PENDING },
        { key: 'RETURNED', label: 'Returned', count: counts.RETURNED },
        { key: 'APPROVED', label: 'Approved', count: counts.APPROVED },
    ];
    const statusTabs = isPastYear ? allStatusTabs.filter((t) => t.key === 'APPROVED') : allStatusTabs;
    const totalCount = isPastYear ? counts.APPROVED : counts.total;
    const currentTab = statusTabs.find((t) => t.key === selectedStatus);
    const filteredRows = normalizedRows.filter((row) => row.status === selectedStatus);

    const openTos = (row) => {
        navigate(`/instructor/tos/${row.pcOfferingId}?period=Midterm`, {
            state: {
                pcOfferingId: row.pcOfferingId,
                courseCode: row.code,
                courseName: row.name,
                tosStatus: row.status.toLowerCase(),
                examType: 'Midterm',
                schoolYear: row.schoolYear,
                semester: row.semester,
                isPastTerm: isPastYear,
                role: 'instructor',
            },
        });
    };

    return (
        <section className={styles.blockCard}>
            {/* DASH-10: Document Sheet Folder Tabs Header */}
            <DashPanelHeader
                title="Assigned TOS"
                totalCount={totalCount}
                statusTabs={statusTabs}
                selectedStatus={selectedStatus}
                onSelectStatus={setSelectedStatus}
                onExpand={() => navigate('/instructor/assigned-tos', { state: { initialStatus: selectedStatus.toLowerCase() } })}
                expandTitle="Go to Assigned TOS"
            />

            {/* Content Body */}
            <div className={styles.blockBody}>
                {loading ? (
                    <MiniCardGridSkeleton count={2} label="Loading assigned table of specifications..." />
                ) : filteredRows.length > 0 ? (
                    <div className={styles.miniGridContainer}>
                        {filteredRows.map((row) => (
                            <MiniTosCard
                                key={row.pcOfferingId}
                                row={row}
                                onOpen={openTos}
                                onExport={handleExport}
                                exportingId={exportingId}
                            />
                        ))}
                    </div>
                ) : (
                    <div className={styles.emptyState}>
                        No {(currentTab?.label || selectedStatus).toLowerCase()} TOS found for {selectedYear} - {Number(selectedYear) + 1} ({selectedSem}).
                    </div>
                )}
            </div>
            {pendingDoc && !docFile && (
                <DocumentViewerModal
                    loading
                    file={pendingDoc}
                    kind="Table of Specifications"
                    onClose={cancelPending}
                />
            )}
            {docFile && (
                <DocumentViewerModal
                    file={docFile}
                    kind="Table of Specifications"
                    onClose={closeDoc}
                    progressBar
                />
            )}
        </section>
    );
};

export default MiniAssignedTOS;
