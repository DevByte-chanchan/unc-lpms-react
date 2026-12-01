import React, {useState, useEffect} from 'react';
import {Link, useLocation} from 'react-router-dom'
// Same list design as the Learning Plan "Assigned Learning Plans" page (composition CoursesTable).
import styles from '../../composition/styles/CoursesTable.module.sass';
import Select from '../../composition/components/Select.jsx';
import tos from '../styles/TosCourseList.module.sass';
import { ChevronRight, Download, Edit, Eye, List, Grid } from 'react-feather';
import { fetchCourses } from '../services/api.js';
import TermBar from '../../../shared/TermBar.jsx';
import dt, { TwoLine, SearchBox, ShowingCount, shortDate, useTableFit } from '../../../shared/table/DataTable.jsx';
import { titleClass } from '../../../shared/PageTitle.jsx';
import { usePeriod } from '../../../shared/period.jsx';
import DocumentViewerModal from './DocumentViewerModal.jsx';
import { TosRowBadges, LockedNote } from './TosStatusBadges.jsx';
import { buildTosExportFiles, revokeExportFiles } from '../utils/exportTos.js';

const TOSCoursesTable = () => {
    const fit = useTableFit();
    const { currentPeriod, isCurrentTermActive } = usePeriod();
    const [courses, setCourses] = useState([]);
    const [loading, setLoading] = useState(true);

    const location = useLocation();
    const [errorMsg, setErrorMsg] = useState(null);
    const [docFile, setDocFile] = useState(null);
    const [exportingRowId, setExportingRowId] = useState(null);
    const docFileRef = React.useRef(null);
    docFileRef.current = docFile;
    useEffect(() => () => { revokeExportFiles(docFileRef.current); }, []);

    const closeDoc = React.useCallback(() => {
        setDocFile((f) => { revokeExportFiles(f); return null; });
    }, []);

    useEffect(() => {
        if (!currentPeriod?.id) return;
        let cancelled = false;
        setLoading(true);
        const navUpdate = location.state?.tosStatusUpdate;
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
    const [selectedStatus, setSelectedStatus] = useState(location.state?.initialStatus || queryStatus || (isCurrentTermActive ? 'draft' : 'approved'));

    useEffect(() => {
        if (!isCurrentTermActive) {
            setSelectedStatus('approved');
        }
    }, [isCurrentTermActive, currentPeriod?.id]);

    useEffect(() => {
        const nextStatus = location.state?.initialStatus || new URLSearchParams(location.search).get('status');
        if (nextStatus) {
            setSelectedStatus(nextStatus);
        }
    }, [location.state, location.search]);
    const [examType, setExamType] = useState(location.state?.examType || 'Midterm');
    const schoolYear = currentPeriod?.school_year || '';
    const semester = currentPeriod?.semester || '1st Semester';
    const [searchQuery, setSearchQuery] = useState('');
    const [viewMode, setViewMode] = useState('cards');
    const handleStatusChange = (e) => {
        setSelectedStatus(e.target.value)
    }

    const mappedCourses = courses.map(c => {
        const tos = examType === 'Midterm' ? c.midtermTos : c.finalsTos;
        const deadline = examType === 'Midterm' ? c.midtermDeadline : c.finalsDeadline;
        const openComments = examType === 'Midterm' ? (c.midtermOpenComments || 0) : (c.finalsOpenComments || 0);
        const returnCount = tos?.returnCount || 0;
        const status = tos ? tos.status : 'draft';
        const isOverdue = (() => {
            if (!deadline || status === 'approved') return false;
            if (status === 'pending') {
                return Boolean(tos?.submittedAt && new Date(tos.submittedAt) > new Date(deadline));
            }
            return new Date(deadline) < new Date();
        })();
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
        setExportingRowId(code || 'export');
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
            setDocFile(file);
        } catch (err) {
            console.error('Failed to export TOS:', err);
        } finally {
            setExportingRowId(null);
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
    const reviewerOf = (row) => row.reviewerName || (row.reviewerRole === 'dean' ? row.deanName : row.programHeadName) || 'Reviewer';
    const actionLabel = (row) => (row.status === 'draft' ? 'Compose' : row.status === 'returned' ? 'Revise' : 'View');
    const exportLabel = (row) => (exportingRowId && exportingRowId === row.code ? 'Exporting…' : 'Export');

    // Row actions in the Learning Plan list's button style: the main action solid, View outlined.
    const rowActions = (row) => {
        const lock = lockFor(row);
        const link = tosLink(row);
        const solid = row.status === 'draft' || row.status === 'returned';
        return (
            <div className={dt.rowActions}>
                <TosRowBadges row={row} selectedStatus={selectedStatus} />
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
                        <Download size={14} aria-hidden="true" /> {exportLabel(row)}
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

    return (
        <div className={styles['courses-table']}>
            <div className={`${styles.header} ${styles.listHeader}`}>
                <div className={styles.headerLeft}>
                    <h1 className={titleClass}>Assigned Table of Specifications</h1>
                </div>
            </div>

            {/* Current Term row under the title (shared/TermBar.jsx): exam period beside it, status filter on the right. */}
            <TermBar
                right={
                    <div className={styles['filter-container']}>
                        <div className={styles['segmented-control']} role="tablist" aria-label="Filter by status">
                            {statusTabs.map(tab => (
                                <button
                                    key={tab.value}
                                    type="button"
                                    role="tab"
                                    aria-selected={selectedStatus === tab.value}
                                    className={`${styles['control-item']} ${selectedStatus === tab.value ? styles['active'] : ''}`}
                                    onClick={() => handleStatusChange({ target: { value: tab.value } })}
                                >
                                    <span>{tab.label}</span>
                                    <span className={styles.itemBadge}>{loading ? '' : (statusCounts[tab.value] || 0)}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                }
            >
                <Select variant="pill" value={examType} onChange={e => setExamType(e.target.value)} aria-label="Exam period">
                    <option value="Midterm">Midterm</option>
                    <option value="Finals">Finals</option>
                </Select>
            </TermBar>

            <div className={styles.tableControlsOuter}>
                <SearchBox value={searchQuery} onChange={setSearchQuery} placeholder="Search course code or name…" label="Search course code or name" />
                {!loading && !errorMsg && <ShowingCount count={filteredCourses.length} noun="courses" />}

                <div className={styles.layoutToggles}>
                    <button
                        type="button"
                        className={`${styles.toggleBtn} ${viewMode === 'list' ? styles.active : ''}`}
                        onClick={() => setViewMode('list')}
                        title="List View"
                        aria-pressed={viewMode === 'list'}
                    >
                        <List size={18} />
                    </button>
                    <button
                        type="button"
                        className={`${styles.toggleBtn} ${viewMode === 'cards' ? styles.active : ''}`}
                        onClick={() => setViewMode('cards')}
                        title="Grid View"
                        aria-pressed={viewMode === 'cards'}
                    >
                        <Grid size={18} />
                    </button>
                </div>
            </div>

            {loading && <div style={{ padding: '0 10px', color: '#666' }}>Loading...</div>}

            {!loading && viewMode === 'list' && (
                <div className={`${styles['table-container']} ${dt.card}`}>
                    <table ref={fit} className={dt.table}>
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
                        {!errorMsg && filteredCourses.map((row, index) => (
                            <tr key={index}>
                                <td className={dt.cDate}>{shortDate(nonDraft ? row.dateSubmitted : row.dateAssigned)}</td>
                                <td className={dt.cMain} title={`${row.code} — ${row.name}`}><TwoLine primary={row.code} secondary={row.name} /></td>
                                {showReviewer && <td className={dt.cDate}>{shortDate(row.dateStatus || row.dateSubmitted)}</td>}
                                {showReviewer && <td className={dt.cPerson} title={reviewerOf(row)}>{reviewerOf(row)}</td>}
                                {!nonDraft && <td className={dt.cDate}>{shortDate(row.update)}</td>}
                                <td className={dt.cActions}>{rowActions(row)}</td>
                            </tr>
                        ))}
                        {(errorMsg || filteredCourses.length === 0) && (
                            <tr>
                                <td colSpan={colCount} className={dt.empty} style={errorMsg ? { color: '#DC2626' } : undefined}>{emptyMessage}</td>
                            </tr>
                        )}
                        </tbody>
                    </table>
                </div>
            )}

            {!loading && viewMode === 'cards' && (
                <div className={styles.gridContainer}>
                    {!errorMsg && filteredCourses.map((row, index) => {
                        const cardDate = !nonDraft
                            ? row.dateAssigned
                            : selectedStatus === 'pending'
                            ? row.dateSubmitted
                            : (row.dateStatus || row.dateSubmitted);
                        const lock = lockFor(row);
                        const link = tosLink(row);
                        return (
                            <div key={index} className={styles.gridCard}>
                                <div className={styles.cardMain}>
                                    <div className={styles.cardHeader}>
                                        <span className={styles.cardCode}>{row.code}</span>
                                        <span className={styles.cardDate} title={`${dateLabel}: ${shortDate(cardDate)}`}>
                                            <span className={tos.dateLabel}>{dateLabel}</span>{shortDate(cardDate)}
                                        </span>
                                    </div>
                                    <div className={styles.cardTitle} title={row.name}>{row.name}</div>
                                    {showReviewer && (
                                        <div className={tos.cardMeta}>{selectedStatus === 'returned' ? 'Returned by' : 'Approved by'} {reviewerOf(row)}</div>
                                    )}
                                    {(row.isOverdue || selectedStatus === 'returned' || (selectedStatus === 'pending' && row.returnCount >= 1)) && (
                                        <div className={tos.cardBadges}><TosRowBadges row={row} selectedStatus={selectedStatus} long /></div>
                                    )}
                                    <div className={styles.cardFooter}>
                                        <div className={styles.cardActionsGroup}>
                                            {row.status === 'draft' && lock?.locked ? (
                                                <LockedNote reason={lock.reason} card />
                                            ) : (
                                                <Link className={styles.gridActionBtn} to={link.to} state={link.state}>
                                                    {actionLabel(row)}
                                                    <ChevronRight size={16} />
                                                </Link>
                                            )}
                                            {selectedStatus === 'approved' && (
                                                <button type="button" className={styles.gridExportBtn} title="Export Table of Specifications"
                                                    disabled={Boolean(exportingRowId)} onClick={() => handleExportDemoPdf(row)}>
                                                    {exportLabel(row)}
                                                    <Download size={14} />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                    {(errorMsg || filteredCourses.length === 0) && (
                        <div style={{ padding: '20px', color: errorMsg ? '#DC2626' : '#666', gridColumn: '1 / -1' }}>{emptyMessage}</div>
                    )}
                </div>
            )}

            {docFile && (
                <DocumentViewerModal
                    file={docFile}
                    kind="Table of Specifications"
                    onClose={closeDoc}
                />
            )}
        </div>
    );
};

export default TOSCoursesTable;
