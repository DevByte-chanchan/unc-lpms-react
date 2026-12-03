import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Download, Eye, Clock, RotateCcw, CircleCheck as CheckCircle, CircleX as XCircle, TriangleAlert as AlertTriangle } from 'lucide-react';
// Match Instructor TOS page (PAGE-02 header, Muted Slate-Blue course pills, inline Overdue badges, clean grid/list).
import styles from '../../composition/styles/CoursesTable.module.sass';
import Page02Header from '../../composition/components/Page02Header.jsx';
import TableScrollRegion from '../../submissions/components/TableScrollRegion.jsx';
import EmptyState from '../../submissions/components/EmptyState.jsx';
import dt, { TwoLine, shortDate, useTableFit } from '../../../shared/table/DataTable.jsx';
import tos from '../styles/TosCourseList.module.sass';
import { TosRowBadges } from './TosStatusBadges.jsx';

const EMPTY_ICON = {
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
}) {
    const fit = useTableFit();

    const dateHeader = selectedStatus === 'returned' ? 'DATE RETURNED' : selectedStatus === 'approved' ? 'DATE APPROVED' : 'DATE SUBMITTED';
    const dateLabel = selectedStatus === 'returned' ? 'Returned' : selectedStatus === 'approved' ? 'Approved' : 'Submitted';
    const rowDate = (row) => (selectedStatus === 'pending' ? row.dateSubmitted : row.dateStatus);
    const actionLabel = (row) => (row.status === 'pending' ? 'Review' : row.status === 'returned' ? 'View Remarks' : 'View');
    const exportLabel = (row) => (exportingRowId && exportingRowId === row.code ? 'Exporting…' : 'Export');
    const tosLink = (row) => ({
        to: `/${reviewRole}/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`,
        state: { pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: reviewRole },
    });

    const renderCourseCodeWithOverdue = (row) => {
        const dueLabel = row.deadline ? shortDate(row.deadline) : '';
        return (
            <span className={styles.codeBadgeGroup}>
                <span className={styles.cardCode}>{row.code}</span>
                {row.isOverdue && (
                    <span
                        className={styles.inlineOverduePill}
                        title={dueLabel ? `Due ${dueLabel}` : 'Past due date'}
                    >
                        <AlertTriangle size={11} aria-hidden="true" />
                        Overdue
                    </span>
                )}
            </span>
        );
    };

    const rowActions = (row) => {
        const link = tosLink(row);
        return (
            <div className={dt.rowActions}>
                <TosRowBadges row={row} selectedStatus={selectedStatus} includeOverdue={false} />
                <Link className={`${dt.btn} ${dt.btnOutline}`} to={link.to} state={link.state} style={{ textDecoration: 'none' }}>
                    <Eye size={14} aria-hidden="true" /> {actionLabel(row)}
                </Link>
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
        return <EmptyState colSpan={colSpan} icon={EMPTY_ICON[selectedStatus]} title="No courses in this status." />;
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
                {loading && <div style={{ padding: '0 10px', color: '#666' }}>Loading...</div>}

                {!loading && viewMode === 'cards' && (
                    isEmpty
                        ? <table><tbody>{emptyRow(1)}</tbody></table>
                        : (
                            <div className={styles.gridContainer}>
                                {filteredCourses.map((row, index) => {
                                    const link = tosLink(row);
                                    return (
                                        <div key={index} className={styles.gridCard}>
                                            <div className={styles.cardMain}>
                                                <div className={styles.cardHeader}>
                                                    {renderCourseCodeWithOverdue(row)}
                                                    <span className={styles.cardDate} title={`${dateLabel}: ${shortDate(rowDate(row))}`}>
                                                        <span className={tos.dateLabel}>{dateLabel}</span>{shortDate(rowDate(row))}
                                                    </span>
                                                </div>
                                                <div className={styles.cardTitle} title={row.name}>{row.name}</div>
                                                {row.instructor && <div className={tos.cardMeta}>{row.instructor}</div>}
                                                {(selectedStatus === 'returned' || (selectedStatus === 'pending' && row.returnCount >= 1)) && (
                                                    <div className={tos.cardBadges}><TosRowBadges row={row} selectedStatus={selectedStatus} long includeOverdue={false} /></div>
                                                )}
                                                <div className={styles.cardFooter}>
                                                    <div className={styles.cardActionsGroup}>
                                                        <Link className={styles.gridActionBtn} to={link.to} state={link.state}>
                                                            {actionLabel(row)} <ChevronRight size={16} />
                                                        </Link>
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
                                <tr key={index}>
                                    <td className={dt.cDate}>{shortDate(rowDate(row))}</td>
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
        </div>
    );
}
