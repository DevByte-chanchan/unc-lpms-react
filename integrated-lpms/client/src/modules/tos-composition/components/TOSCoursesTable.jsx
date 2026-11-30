import React, {useState, useEffect} from 'react';
import {Link, useLocation} from 'react-router-dom'
import styles from '../styles/CoursesTable.module.sass';
import { ChevronRight, Download, AlertTriangle, Lock, Search, List, Grid } from 'react-feather';
import { fetchCourses } from '../services/api.js';
import PeriodSelector from '../../../shared/PeriodSelector.jsx';
import { titleClass } from '../../../shared/PageTitle.jsx';
import { usePeriod } from '../../../shared/period.jsx';
import DocumentViewerModal from './DocumentViewerModal.jsx';
import { buildTosExportFiles, revokeExportFiles } from '../utils/exportTos.js';
const OverdueBadge = ({ deadline }) => {
    const dueLabel = deadline
        ? new Date(deadline).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
        : '';
    return (
        <span
            title={dueLabel ? `Due ${dueLabel}` : 'Past due date'}
            style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '2px 8px',
                fontSize: 11,
                fontWeight: 600,
                color: '#DC2626',
                background: '#FEF2F2',
                border: '1px solid #FECACA',
                borderRadius: 9999,
                whiteSpace: 'nowrap'
            }}
        >
            <AlertTriangle size={11} color="#DC2626" aria-hidden="true" />
            {dueLabel ? `Overdue · Due ${dueLabel}` : 'Overdue'}
        </span>
    );
};

const TOSCoursesTable = () => {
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

        const displayedCourses = courses.map(c => {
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
    }).filter(c => {
        if (selectedStatus === 'draft' && c.status !== 'draft') return false;
        if (selectedStatus === 'pending' && c.status !== 'pending') return false;
        if (selectedStatus === 'returned' && c.status !== 'returned') return false;
        if (selectedStatus === 'approved' && c.status !== 'approved') return false;
        return true;
    });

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

    return (
        <div className={styles['courses-table']}>

            <div className={`${styles.header} ${styles.ctToolbar}`}>
                <div className={styles.ctToolbarLeft}>
                    <h1 className={`${titleClass} ${styles.ctTitle}`}>Assigned Table of Specifications</h1>
                    <div className={`${styles.filterA} ${styles.ctSelectorsPill}`}>
                        <PeriodSelector prominent={false} />
                        <select className={styles['header-select']} value={examType} onChange={e => setExamType(e.target.value)} aria-label="Exam period">
                            <option key="Midterm" value="Midterm">Midterm</option>
                            <option key="Finals" value="Finals">Finals</option>
                        </select>
                    </div>
                </div>

                <div className={styles.ctStatusTabs} role="tablist" aria-label="Filter by status">
                    {statusTabs.map(tab => (
                        <button
                            key={tab.value}
                            type="button"
                            role="tab"
                            aria-selected={selectedStatus === tab.value}
                            className={`${styles.ctStatusTab} ${selectedStatus === tab.value ? styles.ctStatusTabActive : ''}`}
                            onClick={() => handleStatusChange({ target: { value: tab.value } })}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>
            </div>

            <div className={styles.ctControlsRow}>
                <div className={styles.ctSearchBox}>
                    <Search size={16} className={styles.ctSearchIcon} aria-hidden="true" />
                    <input
                        type="text"
                        className={styles.ctSearchInput}
                        placeholder="Search course code or name..."
                        aria-label="Search course code or name"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                    />
                </div>
                <div className={styles.ctViewToggle} role="group" aria-label="View mode">
                    <button
                        type="button"
                        className={`${styles.ctViewBtn} ${viewMode === 'list' ? styles.ctViewBtnActive : ''}`}
                        aria-label="List view"
                        aria-pressed={viewMode === 'list'}
                        onClick={() => setViewMode('list')}
                    >
                        <List size={16} aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        className={`${styles.ctViewBtn} ${viewMode === 'cards' ? styles.ctViewBtnActive : ''}`}
                        aria-label="Card view"
                        aria-pressed={viewMode === 'cards'}
                        onClick={() => setViewMode('cards')}
                    >
                        <Grid size={16} aria-hidden="true" />
                    </button>
                </div>
            </div>

                        <div className={styles['table-container']}>
                {loading ? (
                    <div className={styles.loadingCell}>Loading courses...</div>
                ) : errorMsg ? (
                    <div className={styles.loadingCell} style={{color: 'red'}}>{errorMsg}</div>
                ) : displayedCourses.length === 0 ? (
                    <div className={styles.loadingCell} style={{color: '#6B7280'}}>No courses in this status.</div>
                ) : filteredCourses.length === 0 ? (
                    <div className={styles.loadingCell} style={{color: '#6B7280'}}>No courses found</div>
                ) : viewMode === 'cards' ? (
                <div className={styles.ctCardGrid}>
                    {filteredCourses.map((row, index) => {
                        const cardDate = !nonDraft
                            ? row.dateAssigned
                            : selectedStatus === 'pending'
                            ? row.dateSubmitted
                            : (row.dateStatus || row.dateSubmitted);
                        return (
                            <div key={index} className={styles.ctCard}>
                                <div className={styles.ctCardHeader}>
                                    <span className={styles.ctCodePill}>{row.code}</span>
                                    <span className={styles.ctCardDate} title={`${dateLabel}: ${cardDate}`}>
                                        <span className={styles.ctCardDateLabel}>{dateLabel}:</span>
                                        {cardDate}
                                    </span>
                                </div>
                                <div className={styles.ctCardBody}>
                                    <h3 className={styles.ctCardTitle} title={row.name}>{row.name}</h3>
                                    {(selectedStatus === 'returned' || selectedStatus === 'approved') && (
                                        <div style={{ fontSize: 12, color: '#6B7280', marginTop: 4 }}>
                                            {(() => {
                                                const reviewer = row.reviewerName || (row.reviewerRole === 'dean' ? row.deanName : row.programHeadName) || 'Reviewer';
                                                return selectedStatus === 'returned' ? `Returned by ${reviewer}` : `Approved by ${reviewer}`;
                                            })()}
                                        </div>
                                    )}
                                    {selectedStatus === 'pending' && row.returnCount >= 1 && (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                                            <span
                                                title={`Resubmitted after ${row.returnCount} ${row.returnCount === 1 ? 'return' : 'returns'}`}
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    padding: '2px 8px',
                                                    borderRadius: 9999,
                                                    fontSize: 11,
                                                    fontWeight: 600,
                                                    background: '#EEF2FF',
                                                    border: '1px solid #C7D2FE',
                                                    color: '#4338CA'
                                                }}
                                            >
                                                Resubmitted
                                            </span>
                                        </div>
                                    )}
                                    {selectedStatus === 'returned' && (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                                            <span style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                padding: '2px 8px',
                                                borderRadius: 9999,
                                                fontSize: 11,
                                                fontWeight: 600,
                                                background: row.openComments > 0 ? '#FEF2F2' : '#ECFDF5',
                                                border: `1px solid ${row.openComments > 0 ? '#FECACA' : '#A7F3D0'}`,
                                                color: row.openComments > 0 ? '#DC2626' : '#059669'
                                            }}>
                                                {row.openComments > 0
                                                    ? `${row.openComments} open ${row.openComments === 1 ? 'comment' : 'comments'}`
                                                    : 'All comments resolved'}
                                            </span>
                                            {row.returnCount >= 2 && (
                                                <span style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    padding: '2px 8px',
                                                    borderRadius: 9999,
                                                    fontSize: 11,
                                                    fontWeight: 600,
                                                    background: '#F1F5F9',
                                                    border: '1px solid #E2E8F0',
                                                    color: '#475569'
                                                }}>
                                                    Return {row.returnCount}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>
                                <div className={styles.ctCardFooter}>
                                    <div className={styles.ctCardActions}>
                                        {selectedStatus === 'approved' && (
                                            <button type="button" className={`${styles.exportBtn} ${styles.ctExportPill}`} onClick={() => handleExportDemoPdf(row)}>
                                                Export <Download size={16} />
                                            </button>
                                        )}
                                        {row.status === 'draft' ? (
                                            (examType === 'Midterm' ? row.midtermLock?.locked : row.finalsLock?.locked) ? (
                                                <div
                                                    className={styles.ctLockPill}
                                                    title={examType === 'Midterm' ? row.midtermLock?.reason : row.finalsLock?.reason}
                                                >
                                                    <Lock size={13} aria-hidden="true" />
                                                    <span>{((examType === 'Midterm' ? row.midtermLock?.reason : row.finalsLock?.reason) || '').replace(/^Locked:\s*/i, '')}</span>
                                                </div>
                                            ) : (
                                                <span className={styles.ctActionPill}>
                                                    <Link className="actionLink" to={`/instructor/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`} state={{ pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: 'instructor' }}>
                                                        Compose
                                                        <ChevronRight size={18} />
                                                    </Link>
                                                </span>
                                            )
                                        ) : row.status === 'returned' ? (
                                            <span className={styles.ctActionPill}>
                                                <Link className="actionLink" to={`/instructor/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`} state={{ pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: 'instructor' }}>
                                                    Revise
                                                    <ChevronRight size={18} />
                                                </Link>
                                            </span>
                                        ) : (
                                            <span className={styles.ctActionPill}>
                                                <Link className="actionLink" to={`/instructor/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`} state={{ pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: 'instructor' }}>
                                                    View
                                                    <ChevronRight size={18} />
                                                </Link>
                                            </span>
                                        )}
                                    </div>
                                    {row.isOverdue && <OverdueBadge deadline={row.deadline} />}
                                </div>
                            </div>
                        );
                    })}
                </div>
                ) : (
                <table>
                    <thead>
                    <tr>
                        <th width={125}>{nonDraft ? 'DATE SUBMITTED' : 'DATE ASSIGNED'}</th>
                        <th width={105}>CODE</th>
                        <th width={240}>COURSE NAME</th>
                        {nonDraft && selectedStatus !== 'pending' && <th width={125}>{statusHeader}</th>}
                        {nonDraft && selectedStatus !== 'pending' && <th width={135} style={{ whiteSpace: 'nowrap' }}>{reviewerHeader}</th>}
                        {!nonDraft && <th width={130}>LAST UPDATED</th>}
                        <th className={styles.fill}></th>
                    </tr>
                    </thead>

                    <tbody>
                    {filteredCourses
                        .map((row, index) => (
                            <tr key={index}>
                                <td width={125}>{nonDraft ? row.dateSubmitted : row.dateAssigned}</td>
                                <td width={105}>{row.code}</td>
                                <td width={240}>{row.name}</td>
                                {nonDraft && selectedStatus !== 'pending' && (
                                    <td width={125}>{row.dateStatus || row.dateSubmitted}</td>
                                )}
                                {nonDraft && selectedStatus !== 'pending' && (
                                    <td width={135} style={{ whiteSpace: 'nowrap' }}>
                                        {row.reviewerName || (row.reviewerRole === 'dean' ? row.deanName : row.programHeadName) || 'Reviewer'}
                                    </td>
                                )}
                                {!nonDraft && <td width={130}>{row.update}</td>}
                                <td className={styles.fill} style={{ gap: 12 }}>
                                    {selectedStatus === 'pending' && row.returnCount >= 1 && (
                                        <span
                                            title={`Resubmitted after ${row.returnCount} ${row.returnCount === 1 ? 'return' : 'returns'}`}
                                            style={{ padding: '2px 8px', borderRadius: 9999, fontSize: 11, fontWeight: 600, background: '#EEF2FF', border: '1px solid #C7D2FE', color: '#4338CA', whiteSpace: 'nowrap' }}
                                        >
                                            Resubmitted
                                        </span>
                                    )}
                                    {selectedStatus === 'returned' && row.returnCount >= 2 && (
                                        <span style={{ padding: '2px 8px', borderRadius: 9999, fontSize: 11, fontWeight: 600, background: '#F1F5F9', border: '1px solid #E2E8F0', color: '#475569', whiteSpace: 'nowrap' }}>
                                            Return {row.returnCount}
                                        </span>
                                    )}
                                    {selectedStatus === 'returned' && (
                                        <span style={{ padding: '2px 8px', borderRadius: 9999, fontSize: 11, fontWeight: 600, background: row.openComments > 0 ? '#FEF2F2' : '#ECFDF5', border: `1px solid ${row.openComments > 0 ? '#FECACA' : '#A7F3D0'}`, color: row.openComments > 0 ? '#DC2626' : '#059669', whiteSpace: 'nowrap' }}>
                                            {row.openComments > 0 ? `${row.openComments} open` : 'All resolved'}
                                        </span>
                                    )}
                                    {row.isOverdue && <OverdueBadge deadline={row.deadline} />}
                                    {selectedStatus === 'approved' && (
                                        <button className={styles.exportBtn} onClick={() => handleExportDemoPdf(row)}>
                                            Export <Download size={16} />
                                        </button>
                                    )}
                                    {row.status === 'draft' ? (
                                        (examType === 'Midterm' ? row.midtermLock?.locked : row.finalsLock?.locked) ? (
                                            <div
                                                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#9CA3AF', fontSize: 13, fontStyle: 'italic', cursor: 'not-allowed' }}
                                                title={examType === 'Midterm' ? row.midtermLock?.reason : row.finalsLock?.reason}
                                            >
                                                <Lock size={13} aria-hidden="true" />
                                                <span>{((examType === 'Midterm' ? row.midtermLock?.reason : row.finalsLock?.reason) || '').replace(/^Locked:\s*/i, '')}</span>
                                            </div>
                                        ) : (
                                        <Link className="actionLink" to={`/instructor/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`} state={{ pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: 'instructor' }}>
                                            Compose
                                            <ChevronRight size={18} />
                                        </Link>
                                        )
                                    ) : row.status === 'returned' ? (
                                        <Link className="actionLink" to={`/instructor/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`} state={{ pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: 'instructor' }}>
                                            Revise
                                            <ChevronRight size={18} />
                                        </Link>
                                    ) : (
                                        <Link className="actionLink" to={`/instructor/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`} state={{ pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: 'instructor' }}>
                                            View
                                            <ChevronRight size={18} />
                                        </Link>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                )}
            </div>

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
