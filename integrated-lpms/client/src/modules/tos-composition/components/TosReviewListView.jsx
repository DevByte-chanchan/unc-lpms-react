import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
    ChevronRight, Download, Eye, Clock, RotateCcw,
    CircleCheck as CheckCircle, CircleX as XCircle, TriangleAlert as AlertTriangle,
    FileWarning, Mail
} from 'lucide-react';
// Match Instructor TOS page (PAGE-02 header, Muted Slate-Blue course pills, inline Overdue badges, clean grid/list).
import styles from '../../composition/styles/CoursesTable.module.sass';
import Page02Header from '../../composition/components/Page02Header.jsx';
import TableScrollRegion from '../../submissions/components/TableScrollRegion.jsx';
import EmptyState from '../../submissions/components/EmptyState.jsx';
import dt, { TwoLine, shortDate, useTableFit } from '../../../shared/table/DataTable.jsx';
import tos from '../styles/TosCourseList.module.sass';
import { TosRowBadges } from './TosStatusBadges.jsx';
import ConfirmModal from './ConfirmModal.jsx';

const EMPTY_ICON = {
    draft: <FileWarning size={22} strokeWidth={1.6} />,
    pending: <Clock size={22} strokeWidth={1.6} />,
    returned: <RotateCcw size={22} strokeWidth={1.6} />,
    approved: <CheckCircle size={22} strokeWidth={1.6} />,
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
    onIssueNte = null,
}) {
    const fit = useTableFit();
    const [nteTarget, setNteTarget] = useState(null);
    const [nteSending, setNteSending] = useState(false);
    const [nteFeedback, setNteFeedback] = useState(null); // { tone: 'ok' | 'error', text: string }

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
    const actionLabel = (row) => (row.status === 'pending' ? 'Review' : row.status === 'returned' ? 'View Remarks' : 'View');
    const exportLabel = (row) => (exportingRowId && String(exportingRowId) === String(row.pcOfferingId || row.code) ? 'Exporting…' : 'Export');
    const tosLink = (row) => ({
        to: `/${reviewRole}/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`,
        state: { pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: reviewRole },
    });

    const handleConfirmNte = async () => {
        if (!nteTarget || !onIssueNte || nteSending) return;
        setNteSending(true);
        setNteFeedback(null);
        try {
            const res = await onIssueNte(nteTarget);
            const emailNote = res?.emailSent === false ? ' (recorded in-app; email delivery unavailable)' : ' with official UNC-FM-HR-45 form attached';
            setNteFeedback({
                tone: 'ok',
                text: `Notice to Explain issued to ${nteTarget.instructor || 'instructor'} for ${nteTarget.code} (${examType})${emailNote}.`
            });
            setNteTarget(null);
        } catch (err) {
            setNteFeedback({
                tone: 'error',
                text: err?.message || 'Failed to issue Notice to Explain.'
            });
            setNteTarget(null);
        } finally {
            setNteSending(false);
        }
    };

    const renderNteButton = (row, compact = false) => {
        if (!onIssueNte || !row.canIssueNte) return null;
        return (
            <button
                type="button"
                className={compact ? styles.gridExportBtn : `${dt.btn} ${dt.btnOutline}`}
                style={{
                    borderColor: '#FECACA',
                    color: '#B91C1C',
                    background: '#FEF2F2',
                }}
                title="Send official UNC-FM-HR-45 Notice to Explain to the instructor"
                onClick={() => setNteTarget(row)}
            >
                <Mail size={14} aria-hidden="true" /> Issue NTE
            </button>
        );
    };

    const renderCourseCodeWithOverdue = (row) => {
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

    const rowActions = (row) => {
        const link = tosLink(row);
        return (
            <div className={dt.rowActions}>
                <TosRowBadges row={row} selectedStatus={selectedStatus} includeOverdue={false} includeLate={false} />
                {renderNteButton(row, false)}
                {!isDraftTab && (
                    <Link className={`${dt.btn} ${dt.btnOutline}`} to={link.to} state={link.state} style={{ textDecoration: 'none' }}>
                        <Eye size={14} aria-hidden="true" /> {actionLabel(row)}
                    </Link>
                )}
                {selectedStatus === 'approved' && (
                    <button type="button" className={`${dt.btn} ${dt.btnSolid}`} title="Export Table of Specifications"
                        disabled={Boolean(exportingRowId)} onClick={() => onExport(row)}>
                        <Download size={14} aria-hidden="true" /> {exportLabel(row)}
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
                {nteFeedback && (
                    <div
                        role="status"
                        style={{
                            marginBottom: 12,
                            padding: '10px 14px',
                            borderRadius: 8,
                            border: `1px solid ${nteFeedback.tone === 'error' ? '#FECACA' : '#BBF7D0'}`,
                            background: nteFeedback.tone === 'error' ? '#FEF2F2' : '#F0FDF4',
                            color: nteFeedback.tone === 'error' ? '#991B1B' : '#166534',
                            fontSize: 13,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10
                        }}
                    >
                        <span>{nteFeedback.text}</span>
                        <button
                            type="button"
                            onClick={() => setNteFeedback(null)}
                            style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: 16, lineHeight: 1 }}
                            aria-label="Dismiss notice"
                        >
                            &times;
                        </button>
                    </div>
                )}

                {loading && <div style={{ padding: '0 10px', color: '#666' }}>Loading...</div>}

                {!loading && viewMode === 'cards' && (
                    isEmpty
                        ? <table><tbody>{emptyRow(1)}</tbody></table>
                        : (
                            <div className={styles.gridContainer}>
                                {filteredCourses.map((row, index) => {
                                    const link = tosLink(row);
                                    const showCardBadges = selectedStatus === 'returned'
                                        || (selectedStatus === 'pending' && row.returnCount >= 1)
                                        || Boolean(row.nteIssuedAt)
                                        || (isDraftTab && !row.isOverdue);
                                    return (
                                        <div key={row.pcOfferingId || index} className={styles.gridCard}>
                                            <div className={styles.cardMain}>
                                                <div className={styles.cardHeader}>
                                                    {renderCourseCodeWithOverdue(row)}
                                                    <span className={styles.cardDate} title={`${dateLabel}: ${shortDate(rowDate(row))}`}>
                                                        <span className={tos.dateLabel}>{dateLabel}</span>{shortDate(rowDate(row)) || '—'}
                                                    </span>
                                                </div>
                                                <div className={styles.cardTitle} title={row.name}>{row.name}</div>
                                                {row.instructor && <div className={tos.cardMeta}>{row.instructor}</div>}
                                                {showCardBadges && (
                                                    <div className={tos.cardBadges}>
                                                        <TosRowBadges row={row} selectedStatus={selectedStatus} long includeOverdue={false} includeLate={false} />
                                                    </div>
                                                )}
                                                <div className={styles.cardFooter}>
                                                    <div className={styles.cardActionsGroup}>
                                                        {renderNteButton(row, true)}
                                                        {!isDraftTab && (
                                                            <Link className={styles.gridActionBtn} to={link.to} state={link.state}>
                                                                {actionLabel(row)} <ChevronRight size={16} />
                                                            </Link>
                                                        )}
                                                        {selectedStatus === 'approved' && (
                                                            <button type="button" className={styles.gridExportBtn} title="Export Table of Specifications"
                                                                disabled={Boolean(exportingRowId)} onClick={() => onExport(row)}>
                                                                {exportLabel(row)} <Download size={14} />
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )
                )}

                {!loading && viewMode === 'list' && (
                    <TableScrollRegion label={title} minWidth={0} className={`${styles['table-container']} ${dt.card}`}>
                        <table ref={fit} className={dt.table}>
                            <thead>
                            <tr>
                                <th className={dt.cDate}>{dateHeader}</th>
                                <th className={dt.cMain}>COURSE</th>
                                <th className={dt.cPerson}>INSTRUCTOR</th>
                                <th className={dt.cActions}>ACTIONS</th>
                            </tr>
                            </thead>
                            <tbody>
                            {!isEmpty && filteredCourses.map((row, index) => (
                                <tr key={row.pcOfferingId || index}>
                                    <td className={dt.cDate}>{shortDate(rowDate(row)) || '—'}</td>
                                    <td className={dt.cMain} title={`${row.code} — ${row.name}`}>
                                        <TwoLine primary={renderCourseCodeWithOverdue(row)} secondary={row.name} />
                                    </td>
                                    <td className={dt.cPerson} title={row.instructor || ''}>{row.instructor || '—'}</td>
                                    <td className={dt.cActions}>{rowActions(row)}</td>
                                </tr>
                            ))}
                            {isEmpty && emptyRow(4)}
                            </tbody>
                        </table>
                    </TableScrollRegion>
                )}
            </div>

            <ConfirmModal
                open={Boolean(nteTarget)}
                tone="destructive"
                title="Issue Notice to Explain (NTE)?"
                message={nteTarget ? (
                    `Send an official Notice to Explain (UNC-FM-HR-45) to ${nteTarget.instructor || 'the assigned instructor'} for ${nteTarget.code} — ${nteTarget.name} (${examType} TOS${nteTarget.deadline ? `, due ${shortDate(nteTarget.deadline)}` : ''})? The blank official HR form will be attached via email and an in-app notification will be sent. This can only be issued once per exam period.`
                ) : ''}
                confirmLabel={nteSending ? 'Sending…' : 'Send NTE'}
                cancelLabel="Cancel"
                onConfirm={handleConfirmNte}
                onCancel={() => !nteSending && setNteTarget(null)}
            />
        </div>
    );
}
