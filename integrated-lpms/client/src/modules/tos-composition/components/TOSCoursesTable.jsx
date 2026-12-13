import React, {useState, useEffect, useRef} from 'react';
import {Link, useLocation} from 'react-router-dom'
// Same list design as the Learning Plan "Assigned Learning Plans" page (composition CoursesTable).
import styles from '../../composition/styles/CoursesTable.module.sass';
import Page02Header from '../../composition/components/Page02Header.jsx';
import tos from '../styles/TosCourseList.module.sass';
import { ChevronRight, ChevronDown, ChevronUp, Download, Edit, Eye, AlertTriangle, HelpCircle, XCircle } from 'react-feather';
import { fetchCourses } from '../services/api.js';
import dt, { TwoLine, shortDate, useTableFit } from '../../../shared/table/DataTable.jsx';
import TableScrollRegion from '../../submissions/components/TableScrollRegion.jsx';
import { usePeriod } from '../../../shared/period.jsx';
import DocumentViewerModal from './DocumentViewerModal.jsx';
import { TosRowBadges, LockedNote } from './TosStatusBadges.jsx';
import { buildTosExportFiles, revokeExportFiles } from '../utils/exportTos.js';
import { isTosOverdue } from '../../../shared/deadlines.js';
import { Loading, SkeletonRows, TosCourseGridSkeleton, ShimmerProgressBar } from './LoadingSkeleton.jsx';

const formatDate = (dateString) => (dateString ? shortDate(dateString) : '-');

const reviewerOf = (row) => row.reviewerName || (row.reviewerRole === 'dean' ? row.deanName : row.programHeadName) || 'Reviewer';
const reviewerRoleLabel = (row) => (row.reviewerRole === 'dean' ? 'Dean' : 'Program Head');
const actionLabel = (row) => (row.status === 'draft' ? 'Compose' : row.status === 'returned' ? 'Revise' : 'View');

const renderCourseCodeWithOverdue = (row, selectedStatus) => {
    const dueLabel = row.deadline ? shortDate(row.deadline) : '';
    const showOverdue = selectedStatus !== 'approved' && row.isOverdue;
    const showLate = !showOverdue && row.isSubmittedLate;
    return (
        <span className={styles.codeBadgeGroup}>
            <span className={styles.cardCode}>{row.code}</span>
            {showOverdue && (
                <span
                    className={styles.inlineOverduePill}
                    title={dueLabel ? `Due ${dueLabel}` : 'Past due date'}
                >
                    <AlertTriangle size={11} aria-hidden="true" />
                    Overdue
                </span>
            )}
            {showLate && (
                <span
                    className={styles.inlineOverduePill}
                    title={dueLabel ? `Submitted after due date (${dueLabel})` : 'Submitted late'}
                >
                    <AlertTriangle size={11} aria-hidden="true" />
                    Submitted Late
                </span>
            )}
        </span>
    );
};

const TosDetailsPopup = ({ row, onClose }) => {
    const popupRef = useRef(null);

    useEffect(() => {
        if (!row) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onClose();
        };
        const onMouseDown = (e) => {
            if (popupRef.current && !popupRef.current.contains(e.target)) {
                onClose();
            }
        };
        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('mousedown', onMouseDown);
        return () => {
            document.removeEventListener('keydown', onKeyDown);
            document.removeEventListener('mousedown', onMouseDown);
        };
    }, [row, onClose]);

    if (!row) return null;
    return (
        <div ref={popupRef} role="dialog" aria-label="Course TOS details" style={{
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
                <button type="button" onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 4 }} aria-label="Close details">
                    <XCircle size={18} />
                </button>
            </div>

            <div style={{ fontSize: 13, marginBottom: 4 }}>
                <div style={{ color: '#666', marginBottom: 8 }}>
                    <strong>Submitted:</strong> {formatDate(row.dateSubmitted)}
                </div>
                {row.deadline && (
                    <div style={{ color: '#666', marginBottom: 8 }}>
                        <strong>Due date:</strong> {formatDate(row.deadline)}
                    </div>
                )}
                <div style={{ marginBottom: 10, paddingBottom: 8, borderBottom: '1px solid #f0f0f0' }}>
                    <div style={{ fontWeight: 600 }}>{reviewerRoleLabel(row)}</div>
                    <div style={{ fontSize: 13, color: '#333' }}>
                        <div>{reviewerOf(row)}</div>
                        {row.status === 'approved' && <div>Approved: {formatDate(row.dateStatus || row.dateSubmitted)}</div>}
                        {row.status === 'returned' && (
                            <>
                                <div>Returned: {formatDate(row.dateStatus || row.dateSubmitted)}</div>
                                <div>
                                    {row.openComments > 0
                                        ? `${row.openComments} open ${row.openComments === 1 ? 'comment' : 'comments'}`
                                        : 'All comments resolved'}
                                    {row.returnCount >= 2 ? ` · Return ${row.returnCount}` : ''}
                                </div>
                            </>
                        )}
                        {row.status === 'pending' && (
                            <div className={styles.pendingText}>
                                {row.returnCount >= 1 ? `Resubmitted (${row.returnCount} prior ${row.returnCount === 1 ? 'return' : 'returns'}) · Pending review` : 'Pending review'}
                            </div>
                        )}
                    </div>
                </div>
                {row.nteIssuedAt && (
                    <div style={{ color: '#666' }}>
                        <strong>Notice to Explain:</strong> Issued {formatDate(row.nteIssuedAt)}
                        {row.nteIssuedByName ? ` by ${row.nteIssuedByName}` : ''}
                    </div>
                )}
            </div>
        </div>
    );
};

const TosCourseCard = ({
    row,
    nonDraft,
    selectedStatus,
    dateLabel,
    lock,
    link,
    exportingRowId,
    exportLabel,
    onExport
}) => {
    const [expanded, setExpanded] = useState(false);
    const cardDate = !nonDraft
        ? row.dateAssigned
        : selectedStatus === 'pending'
        ? row.dateSubmitted
        : (row.dateStatus || row.dateSubmitted);
    const hasDetails = nonDraft;
    const showInlineBadges = selectedStatus === 'returned'
        || (selectedStatus === 'pending' && row.returnCount >= 1)
        || Boolean(row.nteIssuedAt);

    return (
        <div className={styles.gridCard}>
            <div className={styles.cardMain}>
                <div className={styles.cardHeader}>
                    {renderCourseCodeWithOverdue(row, selectedStatus)}
                    <span className={styles.cardDate} title={`${dateLabel}: ${formatDate(cardDate)}`}>
                        {formatDate(cardDate)}
                    </span>
                </div>
                <div className={`${tos.cardTopGroup} ${tos.cardTopGroupInstructor}`}>
                    <div className={`${styles.cardTitle} ${tos.cardTitleTight}`} title={row.name}>{row.name}</div>
                    {showInlineBadges && (
                        <div className={tos.cardBadges}>
                            <TosRowBadges row={row} selectedStatus={selectedStatus} long includeOverdue={false} includeLate={false} />
                        </div>
                    )}
                </div>
                <div className={styles.cardFooter}>
                    <div className={styles.cardActionsGroup}>
                        {row.status === 'draft' && lock?.locked ? (
                            <LockedNote reason={lock.reason} card />
                        ) : (
                            <Link className={styles.gridActionBtn} to={link.to} state={link.state}>
                                {actionLabel(row)}
                                {row.status === 'returned' ? <Edit size={16} /> : <ChevronRight size={16} />}
                            </Link>
                        )}
                        {selectedStatus === 'approved' && (
                            <button type="button" className={styles.gridExportBtn} title="Export Table of Specifications"
                                disabled={Boolean(exportingRowId)} onClick={() => onExport(row)}>
                                {exportLabel}
                                {exportingRowId && String(exportingRowId) === String(row.pcOfferingId || row.code)
                                    ? <ShimmerProgressBar inline width={22} label="Preparing Table of Specifications…" />
                                    : <Download size={14} />}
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
                            {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                        </button>
                    )}
                </div>
            </div>

            {hasDetails && expanded && (
                <div className={styles.cardDetails}>
                    <div className={styles.detailsContent}>
                        <div className={styles.detailRow}>
                            <span style={{ fontWeight: 400 }}>Submitted</span>
                            <span>{formatDate(row.dateSubmitted)}</span>
                        </div>
                        {row.deadline && (
                            <div className={styles.detailRow}>
                                <span style={{ fontWeight: 400 }}>Due Date</span>
                                <span>{formatDate(row.deadline)}</span>
                            </div>
                        )}
                        <div className={styles.detailRowApprover}>
                            <div className={styles.approverTitle}>{reviewerRoleLabel(row)} · {reviewerOf(row)}</div>
                            <div className={styles.approverDates}>
                                {row.status === 'approved' && <div>Approved: {formatDate(row.dateStatus || row.dateSubmitted)}</div>}
                                {row.status === 'returned' && (
                                    <>
                                        <div>Returned: {formatDate(row.dateStatus || row.dateSubmitted)}</div>
                                        <div>
                                            {row.openComments > 0
                                                ? `${row.openComments} open ${row.openComments === 1 ? 'comment' : 'comments'}`
                                                : 'All comments resolved'}
                                            {row.returnCount >= 2 ? ` · Return ${row.returnCount}` : ''}
                                        </div>
                                    </>
                                )}
                                {row.status === 'pending' && (
                                    <div className={styles.pendingText}>
                                        {row.returnCount >= 1 ? 'Resubmitted · Pending review' : 'Pending review'}
                                    </div>
                                )}
                            </div>
                        </div>
                        {row.nteIssuedAt && (
                            <div className={styles.detailRowApprover}>
                                <div className={styles.approverTitle}>Notice to Explain</div>
                                <div className={styles.approverDates}>
                                    <div>Issued: {formatDate(row.nteIssuedAt)}{row.nteIssuedByName ? ` by ${row.nteIssuedByName}` : ''}</div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

const TOSCoursesTable = () => {
    const fit = useTableFit();
    const { currentPeriod, isCurrentTermActive } = usePeriod();
    const [courses, setCourses] = useState([]);
    const [loading, setLoading] = useState(true);

    const location = useLocation();
    const [errorMsg, setErrorMsg] = useState(null);
    const [docFile, setDocFile] = useState(null);
    const [pendingDoc, setPendingDoc] = useState(null);
    const [exportingRowId, setExportingRowId] = useState(null);
    const [popup, setPopup] = useState({ open: false, row: null });
    const buildRef = React.useRef(0);
    const docFileRef = React.useRef(null);
    docFileRef.current = docFile;
    useEffect(() => () => { revokeExportFiles(docFileRef.current); }, []);

    const closeDoc = React.useCallback(() => {
        setDocFile((f) => { revokeExportFiles(f); return null; });
    }, []);
    const cancelPending = React.useCallback(() => {
        buildRef.current += 1;
        setPendingDoc(null);
    }, []);

    const appliedNavUpdateRef = React.useRef(false);
    useEffect(() => {
        if (!currentPeriod?.id) return;
        let cancelled = false;
        setLoading(true);
        const navUpdate = !appliedNavUpdateRef.current ? location.state?.tosStatusUpdate : null;
        if (navUpdate) appliedNavUpdateRef.current = true;
        fetchCourses({ scope: 'instructor', academicPeriodId: currentPeriod.id, roleHeader: 'Instructor' })
            .then(data => {
                if (cancelled) return;
                let result = Array.isArray(data) ? data : [];
                if (navUpdate) {
                    result = result.map(c => {
                        if ((navUpdate.pcOfferingId && Number(c.pcOfferingId) === Number(navUpdate.pcOfferingId)) || (navUpdate.courseCode && c.code === navUpdate.courseCode)) {
                            const key = navUpdate.examType === 'Finals' ? 'finalsTos' : 'midtermTos';
                            return { ...c, [key]: { ...(c[key] || {}), status: navUpdate.newStatus } };
                        }
                        return c;
                    });
                }
                setCourses(result);
                setErrorMsg(null);
            })
            .catch((err) => {
                if (cancelled) return;
                console.error(err);
                setErrorMsg('Failed to load courses. Please try again later.');
            })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [currentPeriod?.id]);

    const queryStatus = new URLSearchParams(location.search).get('status');
    const [selectedStatus, setSelectedStatus] = useState(
        !isCurrentTermActive ? 'approved' : (location.state?.initialStatus || queryStatus || 'draft')
    );

    useEffect(() => {
        if (!isCurrentTermActive) {
            setSelectedStatus('approved');
            return;
        }
        const nextStatus = location.state?.initialStatus || new URLSearchParams(location.search).get('status');
        if (nextStatus) {
            setSelectedStatus(nextStatus);
        }
    }, [isCurrentTermActive, currentPeriod?.id, location.state, location.search]);
    const [examType, setExamType] = useState(location.state?.examType || 'Midterm');
    useEffect(() => {
        if (location.state?.examType) setExamType(location.state.examType);
    }, [location.state?.examType]);
    useEffect(() => {
        setPopup({ open: false, row: null });
    }, [selectedStatus, examType, currentPeriod?.id]);
    const schoolYear = currentPeriod?.school_year || '';
    const semester = currentPeriod?.semester || '1st Semester';
    const [searchQuery, setSearchQuery] = useState('');
    const [viewMode, setViewMode] = useState('cards');
    const handleStatusChange = (e) => {
        setSelectedStatus(e.target.value)
    }

    const mappedCourses = courses.map(c => {
        const tos = examType === 'Midterm' ? c.midtermTos : c.finalsTos;
        const lock = examType === 'Midterm' ? c.midtermLock : c.finalsLock;
        const deadline = examType === 'Midterm' ? c.midtermDeadline : c.finalsDeadline;
        const overdueAt = examType === 'Midterm'
            ? (c.midtermOverdueAt || tos?.overdueAt || c.midtermExamDate || tos?.examDate)
            : (c.finalsOverdueAt || tos?.overdueAt || c.finalsExamDate || tos?.examDate);
        const openComments = examType === 'Midterm' ? (c.midtermOpenComments || 0) : (c.finalsOpenComments || 0);
        const returnCount = tos?.returnCount || 0;
        const status = tos ? tos.status : 'draft';
        const isOverdue = !lock?.locked && isTosOverdue(overdueAt, status);
        const isSubmittedLate = Boolean(
            (status === 'pending' || status === 'approved') &&
            tos?.submittedAt &&
            deadline &&
            new Date(tos.submittedAt).getTime() > new Date(deadline).getTime()
        );
        const fmt = (ts) => {
            if (!ts) return '';
            const d = new Date(ts);
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        };
        return {
            ...c,
            status,
            deadline,
            openComments,
            returnCount,
            isOverdue,
            isSubmittedLate,
            nteIssuedAt: tos?.nteIssuedAt || null,
            nteIssuedByName: tos?.nteIssuedByName || null,
            dateAssigned: fmt(c.dateAssigned || c.created_at) || '',
            update: fmt(c.updatedAt || c.updated_at) || '',
            dateSubmitted: tos ? fmt(tos.submittedAt) : '',
            dateStatus: tos ? fmt(tos.status === 'approved' ? tos.approvedAt : tos.returnedAt) : ''
        };
    });
    const displayedCourses = mappedCourses.filter(c =>
        !['draft', 'pending', 'returned', 'approved'].includes(selectedStatus) || c.status === selectedStatus);
    // Tab counts for the selected exam period, as on the Learning Plan list.
    const statusCounts = mappedCourses.reduce((acc, c) => { acc[c.status] = (acc[c.status] || 0) + 1; return acc; }, {});

    const normalizedSearch = searchQuery.trim().toLowerCase();
    const filteredCourses = normalizedSearch
        ? displayedCourses.filter(c =>
            (c.code || '').toLowerCase().includes(normalizedSearch) ||
            (c.name || '').toLowerCase().includes(normalizedSearch)
        )
        : displayedCourses;

    const nonDraft = selectedStatus === 'pending' || selectedStatus === 'approved' || selectedStatus === 'returned';
    const statusHeader = selectedStatus === 'returned' ? 'DATE RETURNED' : selectedStatus === 'approved' ? 'DATE APPROVED' : '';
    const reviewerHeader = selectedStatus === 'returned' ? 'RETURNED BY' : selectedStatus === 'approved' ? 'APPROVED BY' : '';

    // Opens the generated TOS document in DocumentViewerModal (matches OVPAA TOS layout)
    const handleExportDemoPdf = async (rowOrCode, courseName) => {
        const row = typeof rowOrCode === 'object' && rowOrCode !== null ? rowOrCode : null;
        const code = row ? row.code : rowOrCode;
        const name = row ? row.name : courseName;
        if (exportingRowId) return;
        const build = ++buildRef.current;
        setExportingRowId(row?.pcOfferingId || code || 'export');
        setPendingDoc({ title: [code, name].filter(Boolean).join(' — ') });
        try {
            const file = await buildTosExportFiles({
                row,
                pcOfferingId: row?.pcOfferingId,
                courseCode: code,
                courseName: name,
                period: examType || 'Midterm',
                semester: row?.semester || semester || '1st Semester',
                schoolYear: row?.schoolYear || schoolYear,
                yearLevel: row?.yearLevel,
                instructorName: row?.instructor,
                approverName: row?.reviewerName,
                submittedAt: row?.dateSubmitted,
                approvedAt: row?.dateStatus,
            });
            if (build === buildRef.current) setDocFile(file);
            else revokeExportFiles(file);
        } catch (err) {
            console.error('Failed to export TOS:', err);
        } finally {
            setExportingRowId(null);
            setPendingDoc(null);
        }
    };

    const statusTabs = isCurrentTermActive
        ? [
            { value: 'draft', label: 'Draft' },
            { value: 'pending', label: 'Pending' },
            { value: 'returned', label: 'Returned' },
            { value: 'approved', label: 'Approved' }
        ]
        : [{ value: 'approved', label: 'Approved' }];

    const dateLabel = selectedStatus === 'returned'
        ? 'Returned'
        : selectedStatus === 'approved'
        ? 'Approved'
        : selectedStatus === 'pending'
        ? 'Submitted'
        : 'Assigned';

    const tosLink = (row) => ({
        to: `/instructor/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`,
        state: { pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: 'instructor' },
    });
    const lockFor = (row) => (examType === 'Midterm' ? row.midtermLock : row.finalsLock);
    const exportLabel = (row) => (exportingRowId && String(exportingRowId) === String(row.pcOfferingId || row.code) ? 'Exporting…' : 'Export');
    const openPopup = (row) => setPopup({ open: true, row });
    const closePopup = () => setPopup({ open: false, row: null });

    // Row actions in the Learning Plan list's button style: the main action solid, View outlined, plus workflow details (?).
    const rowActions = (row) => {
        const lock = lockFor(row);
        const link = tosLink(row);
        const solid = row.status === 'draft' || row.status === 'returned';
        return (
            <div className={dt.rowActions}>
                <TosRowBadges row={row} selectedStatus={selectedStatus} includeOverdue={false} includeLate={false} />
                {row.status === 'draft' && lock?.locked ? (
                    <LockedNote reason={lock.reason} />
                ) : (
                    <Link className={`${dt.btn} ${solid ? dt.btnSolid : dt.btnOutline}`} style={{ textDecoration: 'none' }} to={link.to} state={link.state}>
                        {solid ? <Edit size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />} {actionLabel(row)}
                    </Link>
                )}
                {selectedStatus === 'approved' && (
                    <button type="button" className={`${dt.btn} ${dt.btnSolid}`} title="Export Table of Specifications"
                        disabled={Boolean(exportingRowId)} onClick={() => handleExportDemoPdf(row)}>
                        {exportingRowId && String(exportingRowId) === String(row.pcOfferingId || row.code)
                            ? <ShimmerProgressBar inline width={22} label="Preparing Table of Specifications…" />
                            : <Download size={14} aria-hidden="true" />} {exportLabel(row)}
                    </button>
                )}
                {nonDraft && (
                    <button type="button" onClick={() => openPopup(row)} className={styles.info} title="View workflow status" aria-label="View workflow status">
                        <HelpCircle opacity={0.8} size={18} />
                    </button>
                )}
            </div>
        );
    };

    const showReviewer = selectedStatus === 'returned' || selectedStatus === 'approved';
    const colCount = 3 + (showReviewer ? 2 : 0) + (!nonDraft ? 1 : 0);
    const emptyMessage = errorMsg
        ? errorMsg
        : displayedCourses.length === 0 ? 'No courses in this status.' : 'No courses found matching your search.';

    const headerStatusTabs = statusTabs.map((tab) => ({
        key: tab.value,
        label: tab.label,
        count: loading ? '' : (statusCounts[tab.value] || 0),
    }));

    return (
        <div className={styles['courses-table']}>
            {/* PAGE-02: Two-Tier Studio Header (Term picker + Exam Period selector) */}
            <Page02Header
                title="Assigned Table of Specifications"
                subtitle="Create, revise, and track your Midterm and Final tables of specifications."
                statusTabs={headerStatusTabs}
                selectedStatus={selectedStatus}
                onSelectStatus={(val) => handleStatusChange({ target: { value: val } })}
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder="Search course code or name..."
                searchLabel="Search course code or name"
                showCount={!loading && !errorMsg}
                visibleCount={filteredCourses.length}
                unitNoun="courses"
                viewMode={viewMode === 'cards' ? 'grid' : 'list'}
                onViewModeChange={(mode) => setViewMode(mode === 'grid' ? 'cards' : 'list')}
                examPeriod={{
                    value: examType,
                    options: [
                        { value: 'Midterm', label: 'Midterm' },
                        { value: 'Finals', label: 'Finals' },
                    ],
                    onChange: setExamType,
                }}
            />

            <div className={styles.workspaceBody}>
            {viewMode === 'list' && (
                <TableScrollRegion label="Assigned Table of Specifications" minWidth={0} className={`${styles['table-container']} ${dt.card}`}>
                    {loading && <Loading label="Loading assigned tables of specifications…" />}
                    <table ref={fit} className={dt.table} aria-busy={loading || undefined}>
                        <thead>
                        <tr>
                            <th className={dt.cDate}>{nonDraft ? 'DATE SUBMITTED' : 'DATE ASSIGNED'}</th>
                            <th className={dt.cMain}>COURSE</th>
                            {showReviewer && <th className={dt.cDate}>{statusHeader}</th>}
                            {showReviewer && <th className={dt.cPerson}>{reviewerHeader}</th>}
                            {!nonDraft && <th className={dt.cDate}>LAST UPDATED</th>}
                            <th className={dt.cActions} aria-label="Actions"></th>
                        </tr>
                        </thead>
                        <tbody>
                        {loading && (
                            <SkeletonRows
                                rows={5}
                                cols={[
                                    'text',
                                    'two',
                                    ...(showReviewer ? ['text', 'text'] : []),
                                    ...(!nonDraft ? ['text'] : []),
                                    'actions',
                                ]}
                                classes={[
                                    dt.cDate,
                                    dt.cMain,
                                    ...(showReviewer ? [dt.cDate, dt.cPerson] : []),
                                    ...(!nonDraft ? [dt.cDate] : []),
                                    dt.cActions,
                                ]}
                            />
                        )}
                        {!loading && !errorMsg && filteredCourses.map((row, index) => (
                            <tr key={row.pcOfferingId || index}>
                                <td className={dt.cDate}>{formatDate(nonDraft ? row.dateSubmitted : row.dateAssigned)}</td>
                                <td className={dt.cMain} title={`${row.code} — ${row.name}`}>
                                    <TwoLine primary={renderCourseCodeWithOverdue(row, selectedStatus)} secondary={row.name} />
                                </td>
                                {showReviewer && <td className={dt.cDate}>{formatDate(row.dateStatus || row.dateSubmitted)}</td>}
                                {showReviewer && <td className={dt.cPerson} title={reviewerOf(row)}>{reviewerOf(row)}</td>}
                                {!nonDraft && <td className={dt.cDate}>{formatDate(row.update)}</td>}
                                <td className={dt.cActions}>{rowActions(row)}</td>
                            </tr>
                        ))}
                        {!loading && (errorMsg || filteredCourses.length === 0) && (
                            <tr>
                                <td colSpan={colCount} className={dt.empty} style={errorMsg ? { color: '#DC2626' } : undefined}>{emptyMessage}</td>
                            </tr>
                        )}
                        </tbody>
                    </table>
                </TableScrollRegion>
            )}

            {viewMode === 'cards' && (
                loading ? (
                    <TosCourseGridSkeleton count={6} className={styles.gridContainer} label="Loading assigned tables of specifications…" />
                ) : (
                    <div className={styles.gridContainer}>
                        {!errorMsg && filteredCourses.map((row, index) => (
                            <TosCourseCard
                                key={row.pcOfferingId || index}
                                row={row}
                                nonDraft={nonDraft}
                                selectedStatus={selectedStatus}
                                dateLabel={dateLabel}
                                lock={lockFor(row)}
                                link={tosLink(row)}
                                exportingRowId={exportingRowId}
                                exportLabel={exportLabel(row)}
                                onExport={handleExportDemoPdf}
                            />
                        ))}
                        {(errorMsg || filteredCourses.length === 0) && (
                            <div style={{ padding: '20px', color: errorMsg ? '#DC2626' : '#666', gridColumn: '1 / -1' }}>{emptyMessage}</div>
                        )}
                    </div>
                )
            )}

            {popup.open && <TosDetailsPopup row={popup.row} onClose={closePopup} />}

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
            </div>
        </div>
    );
};

export default TOSCoursesTable;
