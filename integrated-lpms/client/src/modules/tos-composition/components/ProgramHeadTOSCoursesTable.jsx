import React, {useState, useEffect} from 'react';
import {Link, useLocation} from 'react-router-dom'
import styles from '../styles/CoursesTable.module.sass';
import { ChevronRight, Download, AlertTriangle, Search, List, Grid } from 'react-feather';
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

const ProgramHeadTOSCoursesTable = () => {
    const { currentPeriod, isCurrentTermActive } = usePeriod();
    const location = useLocation();
    const [courses, setCourses] = useState([]);
    const [loading, setLoading] = useState(true);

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
        fetchCourses({ scope: 'program-head', academicPeriodId: currentPeriod.id, roleHeader: 'Program Head' })
            .then(data => {
                if (cancelled) return;
                // Escalation rule: Program Head reviews courses of non-Program Head instructors only (PH-taught courses go to Dean)
                let result = (data || []).filter(c => c.reviewerRole !== 'dean' && !c.instructorIsProgramHead);
                if (navUpdate) {
                    result = result.map(c => {
                        if ((navUpdate.pcOfferingId && Number(c.pcOfferingId) === Number(navUpdate.pcOfferingId)) || c.code === navUpdate.courseCode) {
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
    const [selectedStatus, setSelectedStatus] = useState(location.state?.initialStatus || queryStatus || (isCurrentTermActive ? 'pending' : 'approved'));

    useEffect(() => {
        if (!isCurrentTermActive) setSelectedStatus('approved');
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

        const displayedCourses = courses
        .map(row => {
            const tos = examType === 'Midterm' ? row.midtermTos : row.finalsTos;
            const deadline = examType === 'Midterm' ? row.midtermDeadline : row.finalsDeadline;
            const openComments = examType === 'Midterm' ? (row.midtermOpenComments || 0) : (row.finalsOpenComments || 0);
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
                ...row,
                status,
                deadline,
                openComments,
                returnCount,
                isOverdue,
                dateSubmitted: tos ? fmt(tos.submittedAt) : '',
                dateStatus: tos ? fmt(tos.status === 'approved' ? tos.approvedAt : tos.returnedAt) : ''
            };
        })
        .filter(row => row.status === selectedStatus);

    const normalizedSearch = searchQuery.trim().toLowerCase();
    const filteredCourses = normalizedSearch
        ? displayedCourses.filter(row =>
            (row.code || '').toLowerCase().includes(normalizedSearch) ||
            (row.name || '').toLowerCase().includes(normalizedSearch) ||
            (row.instructor || '').toLowerCase().includes(normalizedSearch)
        )
        : displayedCourses;

    const statusHeader = selectedStatus === 'returned' ? 'DATE RETURNED' : selectedStatus === 'approved' ? 'DATE APPROVED' : 'DATE SUBMITTED';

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
                approverName: row?.reviewerName || row?.programHeadName,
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
            { value: 'pending', label: 'Pending' },
            { value: 'returned', label: 'Returned' },
            { value: 'approved', label: 'Approved' }
        ]
        : [{ value: 'approved', label: 'Approved' }];

    const dateLabel = selectedStatus === 'returned'
        ? 'Returned'
        : selectedStatus === 'approved'
        ? 'Approved'
        : 'Submitted';

    return (
        <div className={styles['courses-table']}>

            <div className={`${styles.header} ${styles.ctToolbar}`}>
                <div className={styles.ctToolbarLeft}>
                    <h1 className={`${titleClass} ${styles.ctTitle}`}>Table of Specifications Review</h1>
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
                            onClick={() => setSelectedStatus(tab.value)}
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
                        aria-label="Search course code, name, or instructor"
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
                        const cardDate = selectedStatus === 'pending' ? row.dateSubmitted : row.dateStatus;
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
                                    {row.instructor && (
                                        <p className={styles.ctCardMeta}>{row.instructor}</p>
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
                                        {row.status === 'pending' ? (
                                            <span className={styles.ctActionPill}>
                                                <Link className="actionLink" to={`/program-head/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`} state={{ pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: 'program-head' }}>
                                                    Review
                                                    <ChevronRight size={18} />
                                                </Link>
                                            </span>
                                        ) : (
                                            <span className={styles.ctActionPill}>
                                                <Link className="actionLink" to={`/program-head/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`} state={{ pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: 'program-head' }}>
                                                    {row.status === 'returned' ? 'View Remarks' : 'View'}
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
                        <th width={130}>{statusHeader}</th>
                        <th width={105}>CODE</th>
                        <th width={260}>COURSE NAME</th>
                        <th width={155}>INSTRUCTOR</th>
                        <th className={styles.fill}></th>
                    </tr>
                    </thead>

                    <tbody>
                    {filteredCourses
                        .map((row, index) => (
                            <tr key={index}>
                                <td width={130}>{selectedStatus === 'pending' ? row.dateSubmitted : row.dateStatus}</td>
                                <td width={105}>{row.code}</td>
                                <td width={260}>{row.name}</td>
                                <td width={155}>{row.instructor}</td>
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
                                    {row.status === 'pending' ? (
                                        <Link className="actionLink" to={`/program-head/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`} state={{ pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: 'program-head' }}>
                                            Review
                                            <ChevronRight size={18} />
                                        </Link>
                                    ) : (
                                        <Link className="actionLink" to={`/program-head/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`} state={{ pcOfferingId: row.pcOfferingId, courseCode: row.code, tosStatus: row.status, courseName: row.name, examType, schoolYear: row.schoolYear || schoolYear, semester: row.semester || semester, role: 'program-head' }}>
                                            {row.status === 'returned' ? 'View Remarks' : 'View'}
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

export default ProgramHeadTOSCoursesTable;
