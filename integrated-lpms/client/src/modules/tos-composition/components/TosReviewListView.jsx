import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Download, Eye, List, LayoutGrid as Grid, Clock, RotateCcw, CircleCheck as CheckCircle, CircleX as XCircle, TriangleAlert as AlertTriangle } from 'lucide-react';
// Same list design as the Learning Plan approval page (submissions ApprovalCoursesTable).
import styles from '../../submissions/styles/CoursesTable.module.sass';
import Select from '../../submissions/components/Select.jsx';
import TableScrollRegion from '../../submissions/components/TableScrollRegion.jsx';
import EmptyState from '../../submissions/components/EmptyState.jsx';
import TermBar from '../../../shared/TermBar.jsx';
import dt, { TwoLine, SearchBox, ShowingCount, shortDate, useTableFit } from '../../../shared/table/DataTable.jsx';
import { titleClass } from '../../../shared/PageTitle.jsx';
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

    const rowActions = (row) => {
        const link = tosLink(row);
        return (
            <div className={dt.rowActions}>
                <TosRowBadges row={row} selectedStatus={selectedStatus} />
                <Link className={`${dt.btn} ${dt.btnOutline}`} to={link.to} state={link.state} style={{ textDecoration: 'none', borderRadius: 20 }}>
                    <Eye size={14} aria-hidden="true" /> {actionLabel(row)}
                </Link>
                {selectedStatus === 'approved' && (
                    <button type="button" className={`${dt.btn} ${dt.btnOutline}`} style={{ borderRadius: 20 }} title="Export Table of Specifications"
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

    return (
        <div className={styles['courses-table']}>
            <div className={`${styles.header} ${styles.listHeader}`}>
                <h1 className={titleClass}>{title}</h1>

                <div className={styles.fill}></div>

                <div className={styles['filter-container']}>
                    <div className={styles['segmented-control']} role="tablist" aria-label="Filter by status">
                        {statusTabs.map((tab) => (
                            <button
                                key={tab.value}
                                type="button"
                                role="tab"
                                aria-selected={selectedStatus === tab.value}
                                aria-pressed={selectedStatus === tab.value}
                                className={`${styles['control-item']} ${selectedStatus === tab.value ? styles['active'] : ''}`}
                                onClick={() => onStatusChange(tab.value)}
                            >
                                {tab.label}
                                {!loading && <span className={styles.segCount}>{statusCounts[tab.value] || 0}</span>}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Current Term row under the title (shared/TermBar.jsx), with the exam period beside it. */}
            <TermBar>
                <Select variant="pill" value={examType} onChange={(e) => onExamTypeChange(e.target.value)} aria-label="Exam period">
                    <option value="Midterm">Midterm</option>
                    <option value="Finals">Finals</option>
                </Select>
            </TermBar>

            <div className={styles.tableControlsOuter}>
                <SearchBox value={searchQuery} onChange={onSearchChange} placeholder="Search course code or name…" label="Search course code, name, or instructor" />
                {!loading && !errorMsg && <ShowingCount count={filteredCourses.length} noun="courses" />}
                <div className={styles.layoutToggles}>
                    <button type="button" className={`${styles.toggleBtn} ${viewMode === 'list' ? styles.active : ''}`}
                        onClick={() => onViewModeChange('list')} title="List view" aria-pressed={viewMode === 'list'}>
                        <List size={16} />
                    </button>
                    <button type="button" className={`${styles.toggleBtn} ${viewMode === 'cards' ? styles.active : ''}`}
                        onClick={() => onViewModeChange('cards')} title="Grid view" aria-pressed={viewMode === 'cards'}>
                        <Grid size={16} />
                    </button>
                </div>
            </div>

            {loading && <div style={{ padding: '0 10px', color: '#666' }}>Loading...</div>}

            {!loading && viewMode === 'cards' && (
                isEmpty
                    ? <table><tbody>{emptyRow(1)}</tbody></table>
                    : (
                        <div className={styles.gridContainer}>
                            {filteredCourses.map((row, index) => {
                                const link = tosLink(row);
                                const dueLabel = row.deadline ? shortDate(row.deadline) : '';
                                return (
                                    <div key={index} className={styles.gridCard}>
                                        {row.isOverdue && (
                                            <span
                                                className={styles.overdueStickyNote}
                                                title={dueLabel ? `Due ${dueLabel}` : 'Overdue'}
                                            >
                                                <AlertTriangle size={10} aria-hidden="true" />
                                                Overdue
                                            </span>
                                        )}
                                        <div className={styles.cardMain}>
                                            <div className={styles.cardHeader}>
                                                <span className={styles.cardCode}>{row.code}</span>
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
                                                            {exportLabel(row)} <Download size={16} />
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
                <TableScrollRegion label={title} minWidth={0} className={`${styles['table-container']} ${styles.approvalRegion} ${dt.card}`}>
                    <table ref={fit} className={`${styles.truncate} ${dt.table}`}>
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
                                <td className={dt.cMain} title={`${row.code} — ${row.name}`}><TwoLine primary={row.code} secondary={row.name} /></td>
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
    );
}
