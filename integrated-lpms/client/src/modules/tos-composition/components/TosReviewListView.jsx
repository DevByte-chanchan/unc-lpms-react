import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
    ChevronRight, ChevronDown, ChevronUp, Download, Eye, Clock, RotateCcw,
    CircleCheck as CheckCircle, CircleX as XCircle, TriangleAlert as AlertTriangle,
    FileWarning, CircleQuestionMark as HelpCircle
} from 'lucide-react';
// Match Instructor TOS & Learning Plan Approval pages (PAGE-02 header, Muted Slate-Blue course pills, inline Overdue badges, expandable details).
import styles from '../../composition/styles/CoursesTable.module.sass';
import Page02Header from '../../composition/components/Page02Header.jsx';
import TableScrollRegion from '../../submissions/components/TableScrollRegion.jsx';
import EmptyState from '../../submissions/components/EmptyState.jsx';
import dt, { TwoLine, shortDate, useTableFit } from '../../../shared/table/DataTable.jsx';
import tos from '../styles/TosCourseList.module.sass';
import { TosRowBadges } from './TosStatusBadges.jsx';
import { Loading, SkeletonRows, TosCourseGridSkeleton, ShimmerProgressBar } from './LoadingSkeleton.jsx';

const formatDate = (dateString) => (dateString ? shortDate(dateString) : '-');

const EMPTY_ICON = {
    draft: <FileWarning size={22} strokeWidth={1.6} />,
    pending: <Clock size={22} strokeWidth={1.6} />,
    returned: <RotateCcw size={22} strokeWidth={1.6} />,
    approved: <CheckCircle size={22} strokeWidth={1.6} />,
};

const renderReviewCodeWithOverdue = (row, selectedStatus) => {
    const dueLabel = row.deadline ? shortDate(row.deadline) : '';
    const showInlineOverdue = selectedStatus !== 'approved' && row.isOverdue;
    const showInlineLate = !showInlineOverdue && row.isSubmittedLate;
    return (
        <span className={styles.codeBadgeGroup}>
            <span className={styles.cardCode}>{row.code}</span>
            {showInlineOverdue && (
                <span
                    className={styles.inlineOverduePill}
                    title={dueLabel ? `Due ${dueLabel}` : 'Past due date'}
                >
                    <AlertTriangle size={11} aria-hidden="true" />
                    Overdue
                </span>
            )}
            {showInlineLate && (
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

const ReviewDetailsPopup = ({ row, onClose }) => {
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
        <div ref={popupRef} role="dialog" aria-label="Submission review details" style={{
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
                {row.instructor && (
                    <div style={{ color: '#666', marginBottom: 8 }}>
                        <strong>Instructor:</strong> {row.instructor}
                    </div>
                )}
                <div style={{ color: '#666', marginBottom: 8 }}>
                    <strong>Submitted:</strong> {formatDate(row.dateSubmitted)}
                </div>
                {row.deadline && (
                    <div style={{ color: '#666', marginBottom: 8 }}>
                        <strong>Due date:</strong> {formatDate(row.deadline)}
                    </div>
                )}
                {(row.status === 'approved' || row.status === 'returned') && (
                    <div style={{ marginBottom: 10, paddingBottom: 8, borderBottom: '1px solid #f0f0f0' }}>
                        <div style={{ fontWeight: 600 }}>Review Status</div>
                        <div style={{ fontSize: 13, color: '#333' }}>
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
                        </div>
                    </div>
                )}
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

const TosReviewCard = ({
    row,
    isDraftTab,
    selectedStatus,
    dateLabel,
    rowDateValue,
    reviewerRoleLabel,
    actionLabel,
    link,
    exportingRowId,
    exportLabel,
    onExport
}) => {
    const [expanded, setExpanded] = useState(false);
    const showCardBadges = selectedStatus === 'returned'
        || (selectedStatus === 'pending' && row.returnCount >= 1)
        || Boolean(row.nteIssuedAt)
        || (isDraftTab && !row.isOverdue);

    return (
        <div className={styles.gridCard}>
            <div className={styles.cardMain}>
                <div className={styles.cardHeader}>
                    {renderReviewCodeWithOverdue(row, selectedStatus)}
                    <span className={styles.cardDate} title={`${dateLabel}: ${formatDate(rowDateValue)}`}>
                        {formatDate(rowDateValue)}
                    </span>
                </div>
                <div className={tos.cardTopGroup}>
                    <div className={`${styles.cardTitle} ${tos.cardTitleTight}`} title={row.name}>{row.name}</div>
                    {row.instructor && <div className={tos.cardMeta}>{row.instructor}</div>}
                    {showCardBadges && (
                        <div className={tos.cardBadges}>
                            <TosRowBadges row={row} selectedStatus={selectedStatus} long includeOverdue={false} includeLate={false} />
                        </div>
                    )}
                </div>
                <div className={styles.cardFooter}>
                    <div className={styles.cardActionsGroup}>
                        {!isDraftTab && (
                            <Link className={styles.gridActionBtn} to={link.to} state={link.state}>
                                {actionLabel} <ChevronRight size={16} />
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
                    {!isDraftTab && (
                        <button
                            type="button"
                            className={styles.toggleDetailsBtn}
                            onClick={() => setExpanded((v) => !v)}
                            title={expanded ? 'Hide details' : 'Show details'}
                            aria-expanded={expanded}
                        >
                            {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                        </button>
                    )}
                </div>
            </div>

            {!isDraftTab && expanded && (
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
                        {(row.status === 'approved' || row.status === 'returned') && (
                            <div className={styles.detailRowApprover}>
                                <div className={styles.approverTitle}>{reviewerRoleLabel}</div>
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
                                </div>
                            </div>
                        )}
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

/**
 * The Program Head's and the Dean's TOS review list. Only presentation: each page keeps its own
 * loading, filtering and escalation rules and passes the rows in.
 */
export default function TosReviewListView({
    title,
    subtitle,
    reviewRole,            // 'program-head' | 'dean' (link path and workspace role)
    statusTabs,
    selectedStatus,
    onStatusChange,
    statusCounts,
    examType,
    onExamTypeChange,
    searchQuery,
    onSearchChange,
    viewMode,
    onViewModeChange,
    loading,
    errorMsg,
    displayedCourses,
    filteredCourses,
    schoolYear,
    semester,
    exportingRowId,
    onExport,
}) {
    const fit = useTableFit();
    const [popup, setPopup] = useState({ open: false, row: null });
    const openPopup = (row) => setPopup({ open: true, row });
    const closePopup = () => setPopup({ open: false, row: null });

    useEffect(() => {
        setPopup({ open: false, row: null });
    }, [selectedStatus, examType, schoolYear, semester]);

    const isDraftTab = selectedStatus === 'draft';
    const dateHeader = isDraftTab
        ? 'DUE DATE'
        : selectedStatus === 'returned'
            ? 'DATE RETURNED'
            : selectedStatus === 'approved'
                ? 'DATE APPROVED'
                : 'DATE SUBMITTED';
    const dateLabel = isDraftTab
        ? 'Due'
        : selectedStatus === 'returned'
            ? 'Returned'
            : selectedStatus === 'approved'
                ? 'Approved'
                : 'Submitted';
    const rowDate = (row) => {
        if (isDraftTab) return row.deadline || '';
        return selectedStatus === 'pending' ? row.dateSubmitted : row.dateStatus;
    };
    const reviewerRoleLabel = reviewRole === 'dean' ? 'Dean' : 'Program Head';
    const actionLabel = (row) => (row.status === 'pending' ? 'Review' : row.status === 'returned' ? 'View Comments' : 'View');
    const exportLabel = (row) => (exportingRowId && String(exportingRowId) === String(row.pcOfferingId || row.code) ? 'Exporting…' : 'Export');
    const tosLink = (row) => ({
        to: `/${reviewRole}/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`,
        state: { pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: reviewRole },
    });

    const rowActions = (row) => {
        const link = tosLink(row);
        return (
            <div className={dt.rowActions}>
                <TosRowBadges row={row} selectedStatus={selectedStatus} includeOverdue={false} includeLate={false} />
                {!isDraftTab && (
                    <Link className={`${dt.btn} ${dt.btnOutline}`} to={link.to} state={link.state} style={{ textDecoration: 'none' }}>
                        <Eye size={14} aria-hidden="true" /> {actionLabel(row)}
                    </Link>
                )}
                {selectedStatus === 'approved' && (
                    <button type="button" className={`${dt.btn} ${dt.btnSolid}`} title="Export Table of Specifications"
                        disabled={Boolean(exportingRowId)} onClick={() => onExport(row)}>
                        {exportingRowId && String(exportingRowId) === String(row.pcOfferingId || row.code)
                            ? <ShimmerProgressBar inline width={22} label="Preparing Table of Specifications…" />
                            : <Download size={14} aria-hidden="true" />} {exportLabel(row)}
                    </button>
                )}
                {!isDraftTab && (
                    <button type="button" onClick={() => openPopup(row)} className={styles.info} title="View details" aria-label="View approval details">
                        <HelpCircle opacity={0.8} size={16} />
                    </button>
                )}
            </div>
        );
    };

    const emptyRow = (colSpan) => {
        if (errorMsg) {
            return <EmptyState colSpan={colSpan} icon={<XCircle size={22} strokeWidth={1.6} />} title="Could not load the courses" hint={errorMsg} />;
        }
        if (displayedCourses.length > 0) {
            return <EmptyState colSpan={colSpan} icon={<Clock size={22} strokeWidth={1.6} />} title="No course matches your search" hint="Change or clear the search." />;
        }
        return <EmptyState colSpan={colSpan} icon={EMPTY_ICON[selectedStatus]} title={isDraftTab ? 'All assigned courses have submitted their TOS.' : 'No courses in this status.'} />;
    };

    const isEmpty = Boolean(errorMsg) || filteredCourses.length === 0;

    const headerStatusTabs = statusTabs.map((tab) => ({
        key: tab.value,
        label: tab.label,
        count: loading ? '' : (statusCounts[tab.value] || 0),
    }));

    return (
        <div className={styles['courses-table']}>
            {/* PAGE-02: Two-Tier Studio Header matching Instructor Assigned TOS */}
            <Page02Header
                title={title}
                subtitle={subtitle}
                statusTabs={headerStatusTabs}
                selectedStatus={selectedStatus}
                onSelectStatus={onStatusChange}
                searchValue={searchQuery}
                onSearchChange={onSearchChange}
                searchPlaceholder="Search course code, name, or instructor..."
                searchLabel="Search course code, name, or instructor"
                viewMode={viewMode === 'cards' ? 'grid' : 'list'}
                onViewModeChange={(mode) => onViewModeChange(mode === 'grid' ? 'cards' : 'list')}
                examPeriod={{
                    value: examType,
                    options: [
                        { value: 'Midterm', label: 'Midterm' },
                        { value: 'Finals', label: 'Finals' },
                    ],
                    onChange: onExamTypeChange,
                }}
            />

            <div className={styles.workspaceBody}>
                {viewMode === 'cards' && (
                    loading ? (
                        <TosCourseGridSkeleton count={6} className={styles.gridContainer} showInstructor label="Loading tables of specifications…" />
                    ) : isEmpty ? (
                        <table><tbody>{emptyRow(1)}</tbody></table>
                    ) : (
                        <div className={styles.gridContainer}>
                            {filteredCourses.map((row, index) => (
                                <TosReviewCard
                                    key={row.pcOfferingId || index}
                                    row={row}
                                    isDraftTab={isDraftTab}
                                    selectedStatus={selectedStatus}
                                    dateLabel={dateLabel}
                                    rowDateValue={rowDate(row)}
                                    reviewerRoleLabel={reviewerRoleLabel}
                                    actionLabel={actionLabel(row)}
                                    link={tosLink(row)}
                                    exportingRowId={exportingRowId}
                                    exportLabel={exportLabel(row)}
                                    onExport={onExport}
                                />
                            ))}
                        </div>
                    )
                )}

                {viewMode === 'list' && (
                    <TableScrollRegion label={title} minWidth={0} className={`${styles['table-container']} ${dt.card}`}>
                        {loading && <Loading label="Loading tables of specifications…" />}
                        <table ref={fit} className={dt.table} aria-busy={loading || undefined}>
                            <thead>
                            <tr>
                                <th className={dt.cDate} style={{ minWidth: 132 }}>{dateHeader}</th>
                                <th className={dt.cMain}>COURSE</th>
                                <th className={dt.cPerson}>INSTRUCTOR</th>
                                <th className={dt.cActions}>ACTIONS</th>
                            </tr>
                            </thead>
                            <tbody>
                            {loading && (
                                <SkeletonRows
                                    rows={5}
                                    cols={['text', 'two', 'text', 'actions']}
                                    classes={[dt.cDate, dt.cMain, dt.cPerson, dt.cActions]}
                                />
                            )}
                            {!loading && !isEmpty && filteredCourses.map((row, index) => (
                                <tr key={row.pcOfferingId || index}>
                                    <td className={dt.cDate}>{formatDate(rowDate(row))}</td>
                                    <td className={dt.cMain} title={`${row.code} — ${row.name}`}>
                                        <TwoLine primary={renderReviewCodeWithOverdue(row, selectedStatus)} secondary={row.name} />
                                    </td>
                                    <td className={dt.cPerson} title={row.instructor || ''}>{row.instructor || '—'}</td>
                                    <td className={dt.cActions}>{rowActions(row)}</td>
                                </tr>
                            ))}
                            {!loading && isEmpty && emptyRow(4)}
                            </tbody>
                        </table>
                    </TableScrollRegion>
                )}

                {popup.open && <ReviewDetailsPopup row={popup.row} reviewerRoleLabel={reviewerRoleLabel} onClose={closePopup} />}
            </div>
        </div>
    );
}
