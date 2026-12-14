import React, { useCallback, useEffect, useState } from 'react';
import PeriodSelector from '../../../shared/PeriodSelector.jsx';
import { useTermFilter } from '../../../shared/period.jsx';
import { offeringPath } from '../utils/offeringKey.js'
import { Loading, CardGridSkeleton, SkeletonRows, ShimmerProgressBar } from './LoadingSkeleton.jsx';
import useBusyIds from '../../../shared/useBusyIds.js';
import Select from './Select.jsx';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import styles from '../styles/CoursesTable.module.sass';
import TermBar from '../../../shared/TermBar.jsx';
import Reveal from './Reveal.jsx';
import { ChevronRight, Pencil as Edit, CircleX as XCircle, CircleQuestionMark as HelpCircle, Download, FileText, Clock, RotateCcw, CircleCheck as CheckCircle, TriangleAlert as AlertTriangle, List, LayoutGrid as Grid, ChevronDown, Search, Eye } from 'lucide-react';
import EmptyState from './EmptyState.jsx';
import { fetchJson, apiErrorMessage } from "../utils/api.js";
import { revisionLabel } from '../utils/offeringLabels.js';
import { buildSyllabusExportFile } from "../utils/exportSyllabus.js";
import PDFViewerModal from "./PDFViewerModal.jsx";
import unclogo from '../assets/unclogo.png';
import TableScrollRegion from './TableScrollRegion.jsx';
import dt, { TwoLine, SearchBox, ShowingCount, shortDate, useTableFit } from '../../../shared/table/DataTable.jsx';
import SortableTh from './SortableTh.jsx';
import ApprovalDetailsPopup from './ApprovalDetailsPopup.jsx';
import { instructorCourseColumns, nextSort, sortRows } from '../utils/tableSort.js';
import { buildApproverStatus, canExportRow, computeOverallStatus, latestSubmissionAt } from '../utils/assignmentStatus.js';
import { alertDialog } from '../utils/appDialog.jsx';
import { titleClass } from '../../../shared/PageTitle.jsx';

const SEM_OPTIONS = ['1st Sem', '2nd Sem'];
const STATUS_OPTIONS = ["DRAFT", "PENDING", "RETURNED", "APPROVED"];

// --- Custom Date Formatters to Ensure Global Consistency ---
// Short dates, e.g. "Jun 17, 2026" (shared table design).
const formatDate = (dateString) => (dateString ? shortDate(dateString) : '-');

const CoursesTable = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const currentYear = new Date().getFullYear();
    const startYear = 2000;
    const yearOptions = [];
    for (let i = currentYear; i >= startYear; i--) {
        const schoolYearLabel = `${i} - ${i + 1}`;
        yearOptions.push(
            <option key={i} value={i}>
                {schoolYearLabel}
            </option>
        );
    }

    // The term comes from the app-wide Current Term selector (shared/period.jsx).
    const termFilter = useTermFilter();
    const selectedYear = termFilter.year || String(currentYear);
    const selectedSem = termFilter.sem || SEM_OPTIONS[0];

    const [statuses, setStatuses] = useState(STATUS_OPTIONS);
    const urlStatus = searchParams.get('status');
    const [selectedStatus, setSelectedStatus] = useState(() => {
        if (urlStatus) {
            const found = STATUS_OPTIONS.find(s => s.toLowerCase() === urlStatus.toLowerCase());
            if (found) return found;
        }
        return 'DRAFT';
    });

    const [assignments, setAssignments] = useState([]);
    // true from the first render: the list is fetched on mount, so the empty state must not flash first.
    const [loading, setLoading] = useState(true);
    // The list could not be loaded: an error, not "nothing here yet".
    const [loadError, setLoadError] = useState('');
    const [popup, setPopup] = useState({ open: false, data: null });
    const [sort, setSort] = useState({ sortKey: 'date_assigned', sortDir: 'desc' });
    // One of the two list tables shows at a time; both use this.
    const fit = useTableFit();
    // Card (grid) or table (list) view, and the code/name search (weekly-planner branch).
    const [layoutMode, setLayoutMode] = useState('grid');
    const [searchTerm, setSearchTerm] = useState('');

    // Handle Status Constraints based on Year Selection
    useEffect(() => {
        if (termFilter.isPastTerm) {
            setStatuses(["APPROVED"]);
            setSelectedStatus("APPROVED");
        } else {
            setStatuses(STATUS_OPTIONS);
            if (!urlStatus) setSelectedStatus("DRAFT");
        }
    }, [selectedYear, currentYear, urlStatus]);

    const loadAssignments = useCallback(async () => {
        // Terms not answered yet: keep the skeleton (the year and semester above are only a fallback until then).
        if (!termFilter.periodsLoaded) return;
        setLoading(true);
        setLoadError('');
        try {
            const url = `/api/assignments?year=${selectedYear}&semester=${encodeURIComponent(selectedSem)}`;
            const data = await fetchJson(url);
            const rows = Array.isArray(data) ? data : (data.data || data.rows || []);
            setAssignments(rows);
        } catch (err) {
            console.error("Error loading assignments architecture:", err);
            setAssignments([]);
            setLoadError(apiErrorMessage(err, 'Your learning plans could not be loaded.'));
        } finally {
            setLoading(false);
        }
    }, [selectedYear, selectedSem, termFilter.periodsLoaded]);

    // Fetch data whenever Year or Semester changes
    useEffect(() => {
        loadAssignments();
    }, [loadAssignments]);

    const handleStatusChange = (e) => {
        const val = e.target.value;
        setSelectedStatus(val);
        setSearchParams({ status: val.toLowerCase() }, { replace: true });
    };

    const getCode = (assignment) => {
        const pco = assignment.ProgramCourseOffering || {};
        const course = pco.Course || {};
        return course.course_no || course.code || course.course_id || pco.course_id || assignment.pc_offering_id || '-';
    };

    const getOfferingID = (assignment) => {
        return assignment.ProgramCourseOffering.pc_offering_id;
    };

    const getRevNum = (assignment) => {
        return assignment.ProgramCourseOffering.revision_number;
    };

    const getName = (assignment) => {
        const pco = assignment.ProgramCourseOffering || {};
        const course = pco.Course || {};
        return course.course_title || course.title || course.name || pco.course_description || '-';
    };

    // ── Row Export (same output as the Export inside the Learning Plan page) ──
    const [exportFile, setExportFile] = useState(null);
    // Per row: only the plan whose Export was pressed shows its progress.
    const exports = useBusyIds();
    const closeExportModal = () => {
        if (exportFile) URL.revokeObjectURL(exportFile.file_url);
        setExportFile(null);
    };
    // The lead instructor starts a revision from an approved (or carried-over) syllabus: a working copy
    // with no revision number yet. The server enforces one working copy at a time and one new approved
    // revision per term, and says so if either rule stops it.
    const navigate = useNavigate();
    const [startingId, setStartingId] = useState(null);
    const startRevision = async (row) => {
        setStartingId(getOfferingID(row));
        try {
            const result = await fetchJson(`/api/offerings/${getOfferingID(row)}/start-revision`, { method: 'POST' });
            navigate(offeringPath(result.offeringId, null, 'draft'));
        } catch (error) {
            alertDialog(apiErrorMessage(error, 'Could not start a revision.'), { title: 'Revision not started' });
        } finally {
            setStartingId(null);
        }
    };

    const handleExport = (row) => exports.run(getOfferingID(row), async () => {
        try {
            const logoUrl = new URL(unclogo, window.location.origin).href;
            const file = await buildSyllabusExportFile({
                pcId: getOfferingID(row),
                revNum: getRevNum(row),
                code: getCode(row),
                workflow: null,
                logoUrl,
            });
            if (!exports.alive()) { URL.revokeObjectURL(file.file_url); return; }
            setExportFile(prev => { if (prev) URL.revokeObjectURL(prev.file_url); return {
                ...file,
                course_name: file.course_name || getName(row),
                submission_date: file.submission_date || row.date_submitted || null,
            }; });
        } catch (err) {
            console.warn('Export failed:', err);
            if (exports.alive()) alertDialog(`The learning plan ${getCode(row)} could not be exported. ${apiErrorMessage(err, 'Try again.')}`, { title: 'Export failed' });
        }
    });

    const openPopup = (row) => {
        const submittedAt = latestSubmissionAt(row);
        const approverStatuses = buildApproverStatus(row);

        setPopup({ open: true, data: { submittedAt, approverStatuses } });
    };

    const closePopup = () => setPopup({ open: false, data: null });

    const lowerSearch = searchTerm.trim().toLowerCase();
    const filteredRows = assignments.filter(row => {
        const overall = computeOverallStatus(row);
        if (overall.toUpperCase() !== selectedStatus) return false;
        if (!lowerSearch) return true;
        return getCode(row).toLowerCase().includes(lowerSearch) || getName(row).toLowerCase().includes(lowerSearch);
    });
    const columns = instructorCourseColumns({
        approved: selectedStatus === 'APPROVED',
        getCode,
        getName
    })
        // Code and name share one two-line cell (bold code, grey name); it sorts by code.
        .filter((column) => column.key !== 'name')
        // Column types from the shared table layout set the widths.
        .map(column => column.key === 'actions'
        ? { ...column, className: dt.cActions }
        : column.key === 'code'
            ? { ...column, label: 'COURSE', className: dt.cMain, sortValue: (r) => `${getCode(r)} ${getName(r)}` }
            : (column.key === 'date_assigned' || column.key === 'date_approved')
                ? { ...column, className: dt.cDate }
                : column);
    const sortedRows = sortRows(filteredRows, columns, sort.sortKey, sort.sortDir);
    const handleSort = (key) => setSort(current => nextSort(current, key));

    // The instructor's own table was the one screen still showing a bare
    // column header with nothing under it when a tab was empty — the approver's
    // table has said which list is empty and why since the empty-state pass,
    // and an instructor looking at four blank tabs cannot tell "nothing
    // assigned" from "the backend is down".
    const EMPTY_BY_STATUS = {
        DRAFT: {
            icon: <FileText size={22} strokeWidth={1.6} />,
            title: 'No drafts to work on',
            hint: 'A learning plan appears here as soon as your Program Head assigns you a course offering for this term and semester.'
        },
        PENDING: {
            icon: <Clock size={22} strokeWidth={1.6} />,
            title: 'Nothing waiting for approval',
            hint: 'Plans you have submitted sit here until the Program Head, Library Director and Dean have reviewed them.'
        },
        RETURNED: {
            icon: <RotateCcw size={22} strokeWidth={1.6} />,
            title: 'Nothing has been returned to you',
            hint: 'If a reviewer sends a plan back with comments, it lands here so you can update and resubmit it.'
        },
        APPROVED: {
            icon: <CheckCircle size={22} strokeWidth={1.6} />,
            title: 'No approved learning plans yet',
            hint: 'A plan moves here once the Dean has given the final approval.'
        }
    };

    const emptyRow = (colSpan) => {
        if (loadError) return <EmptyState colSpan={colSpan} icon={<AlertTriangle size={22} strokeWidth={1.6} />} title="Could not load your learning plans" hint={loadError} />;
        const meta = EMPTY_BY_STATUS[selectedStatus] || EMPTY_BY_STATUS.DRAFT;
        return <EmptyState colSpan={colSpan} icon={meta.icon} title={meta.title} hint={meta.hint} />;
    };

    // One course as a card (grid view). Same actions as the table row: compose / update / view, export,
    // start a revision, and the reviewers' progress folded under the card.
    const CourseCard = ({ row }) => {
        const [expanded, setExpanded] = useState(false);
        const overallStatus = computeOverallStatus(row);
        const isDraft = selectedStatus === 'DRAFT';
        const isApproved = selectedStatus === 'APPROVED';
        const approverStatuses = isDraft ? [] : buildApproverStatus(row);
        const submittedAt = latestSubmissionAt(row);
        const to = offeringPath(getOfferingID(row), getRevNum(row), selectedStatus.toLowerCase());
        const label = isDraft ? 'Compose' : (overallStatus === 'Returned' ? 'Update' : 'View');
        const revision = revisionLabel(row.ProgramCourseOffering || row);

        return (
            <div className={styles.gridCard}>
                <div className={styles.cardMain}>
                    <div className={styles.cardHeader}>
                        <span className={styles.cardCode}>{getCode(row)}</span>
                        <span className={styles.cardDate}>{formatDate(row.date_assigned)}</span>
                    </div>
                    <div className={styles.cardTitle} title={getName(row)}>{getName(row)}</div>
                    {revision && <div className={styles.cardDate}>{revision}</div>}
                    <div className={styles.cardFooter}>
                        <div className={styles.cardActionsGroup}>
                            <Link className={styles.gridActionBtn} to={to}>
                                {label}
                                {label === 'Update' ? <Edit size={16} /> : <ChevronRight size={16} />}
                            </Link>
                            {(isApproved || canExportRow(row)) && (
                                <button
                                    type="button"
                                    className={styles.gridExportBtn}
                                    title="Export Learning Plan"
                                    disabled={exports.isBusy(getOfferingID(row))}
                                    aria-busy={exports.isBusy(getOfferingID(row)) || undefined}
                                    onClick={() => handleExport(row)}
                                >
                                    {exports.isBusy(getOfferingID(row)) ? 'Exporting…' : 'Export'}
                                    {exports.isBusy(getOfferingID(row)) ? <ShimmerProgressBar inline width={24} label={`Exporting ${getCode(row)}`} /> : <Download size={14} />}
                                </button>
                            )}
                            {isApproved && (
                                <button
                                    type="button"
                                    className={styles.gridExportBtn}
                                    title="Start a revision of this approved learning plan"
                                    disabled={!!startingId}
                                    onClick={() => !startingId && startRevision(row)}
                                >
                                    Revise
                                    {startingId === getOfferingID(row) && <ShimmerProgressBar inline width={24} label="Starting a revision" />}
                                </button>
                            )}
                        </div>
                        {!isDraft && (
                            <button
                                type="button"
                                className={styles.toggleDetailsBtn}
                                onClick={() => setExpanded(!expanded)}
                                title={expanded ? 'Hide details' : 'Show details'}
                                aria-expanded={expanded}
                            >
                                <ChevronDown size={16} className="chevron-turn" data-open={expanded || undefined} aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </div>

                {!isDraft && (<Reveal open={expanded}>
                    <div className={styles.cardDetails}>
                        <div className={styles.detailsContent}>
                            {!isApproved && (
                                <div className={styles.detailRow}>
                                    <span style={{ fontWeight: 400 }}>Submitted</span>
                                    <span>{formatDate(submittedAt)}</span>
                                </div>
                            )}
                            {approverStatuses.map((a, idx) => (
                                <div key={idx} className={styles.detailRowApprover}>
                                    <div className={styles.approverTitle}>{a.title}</div>
                                    <div className={styles.approverDates}>
                                        {a.status === 'Accepted' && <div>Approved: {formatDate(a.acceptedAt)}</div>}
                                        {a.status === 'Returned' && (
                                            <>
                                                <div>Returned: {formatDate(a.returnedAt)}</div>
                                                {a.updatedAt && <div>Resubmitted: {formatDate(a.updatedAt)}</div>}
                                            </>
                                        )}
                                        {a.status !== 'Accepted' && a.status !== 'Returned' && (
                                            <div className={styles.pendingText}>Pending</div>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </Reveal>)}
            </div>
        );
    };

    return (
        <div className={styles['courses-table']}>
            <div className={`${styles.header} ${styles.listHeader}`}>
                <h1 className={titleClass}>Assigned Course Offerings</h1>

                <div className={styles.fill}></div>

                <div className={styles['filter-container']}>
                    <div className={styles['segmented-control']}>
                        {statuses.map((status) => {
                            return (
                                <button
                                    key={status}
                                    type="button"
                                    className={`${styles['control-item']} ${selectedStatus === status ? styles['active'] : ''}`}
                                    onClick={() => handleStatusChange({ target: { value: status } })}
                                >
                                    {status.charAt(0) + status.slice(1).toLowerCase()}
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>

            {/* Current Term row under the title (shared/TermBar.jsx), as on every page. */}
            <TermBar />

            <div className={styles.tableControlsOuter}>
                <SearchBox value={searchTerm} onChange={setSearchTerm} placeholder="Search course code or name…" label="Search course code or name" />
                {!loading && <ShowingCount count={sortedRows.length} noun="learning plans" />}

                <div className={styles.layoutToggles}>
                    <button
                        type="button"
                        className={`${styles.toggleBtn} ${layoutMode === 'list' ? styles.active : ''}`}
                        onClick={() => setLayoutMode('list')}
                        title="List view"
                        aria-pressed={layoutMode === 'list'}
                    >
                        <List size={16} />
                    </button>
                    <button
                        type="button"
                        className={`${styles.toggleBtn} ${layoutMode === 'grid' ? styles.active : ''}`}
                        onClick={() => setLayoutMode('grid')}
                        title="Grid view"
                        aria-pressed={layoutMode === 'grid'}
                    >
                        <Grid size={16} />
                    </button>
                </div>
            </div>

            {layoutMode === 'grid' && (
                loading
                    ? <Loading label="Loading course offerings…"><CardGridSkeleton count={6} className={styles.gridContainer} /></Loading>
                    : filteredRows.length === 0
                        ? <table><tbody>{emptyRow(1)}</tbody></table>
                        : (
                            <div className={styles.gridContainer}>
                                {sortedRows.map((row) => <CourseCard key={getOfferingID(row)} row={row} />)}
                            </div>
                        )
            )}

            {layoutMode === 'list' && (
            <TableScrollRegion
                label="Assigned course offerings"
                minWidth={0}
                className={`${styles['table-container']} ${dt.card}`}
            >
                {/* While loading: the real header, with placeholder rows shaped like the real ones. */}
                {loading && <Loading label="Loading course offerings…">
                    <table className={dt.table}>
                        <thead><tr>{columns.map(column => <SortableTh key={column.key} col={column} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={() => {}} />)}</tr></thead>
                        <tbody><SkeletonRows rows={5}
                            cols={selectedStatus === 'APPROVED' ? ['text', 'two', 'text', 'actions'] : ['text', 'two', 'actions']}
                            classes={selectedStatus === 'APPROVED' ? [dt.cDate, dt.cMain, dt.cDate, dt.cActions] : [dt.cDate, dt.cMain, dt.cActions]} /></tbody>
                    </table>
                </Loading>}

                {/* DRAFT and APPROVED TABLE.
                    `!loading` matters: without it the skeleton and an empty
                    table are on screen together, which says two different
                    things at once. */}
                {!loading && (selectedStatus === 'DRAFT' || selectedStatus === 'APPROVED') &&
                    <table ref={fit} className={dt.table}>
                        <thead>
                        <tr>
                            {columns.map(column => (
                                <SortableTh
                                    key={column.key}
                                    col={column}
                                    sortKey={sort.sortKey}
                                    sortDir={sort.sortDir}
                                    onSort={handleSort}
                                />
                            ))}
                        </tr>
                        </thead>
                        <tbody>
                        {sortedRows.map((row, index) => (
                            <tr key={index}>
                                <td className={dt.cDate}>{formatDate(row.date_assigned)}</td>
                                <td className={dt.cMain} title={`${getCode(row)} — ${getName(row)}`}><TwoLine primary={getCode(row)} secondary={getName(row)} /></td>
                                {selectedStatus === 'APPROVED' && <td className={dt.cDate}>{formatDate(row.date_approved)}</td>}
                                <td className={dt.cActions}>
                                    <div className={dt.rowActions}>
                                        <Link
                                            className={`${dt.btn} ${selectedStatus === 'DRAFT' ? dt.btnSolid : dt.btnOutline}`}
                                            style={{ textDecoration: 'none' }}
                                            to={offeringPath(getOfferingID(row), getRevNum(row), selectedStatus.toLowerCase())}
                                            state={{ fromStatus: selectedStatus.toLowerCase() }}
                                        >
                                            {selectedStatus === 'DRAFT' ? <Edit size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                                            {selectedStatus === 'DRAFT' ? 'Compose' : 'View'}
                                        </Link>

                                        {(selectedStatus === 'APPROVED' || canExportRow(row)) &&
                                            <button type="button" className={`${dt.btn} ${dt.btnSolid}`} disabled={exports.isBusy(getOfferingID(row))}
                                                aria-busy={exports.isBusy(getOfferingID(row)) || undefined}
                                                onClick={() => handleExport(row)}
                                            >
                                                {exports.isBusy(getOfferingID(row)) ? <ShimmerProgressBar inline width={28} label={`Exporting ${getCode(row)}`} /> : <Download size={14} aria-hidden="true" />} {exports.isBusy(getOfferingID(row)) ? 'Exporting…' : 'Export'}
                                            </button>
                                        }

                                        {selectedStatus === 'APPROVED' &&
                                            <span style={{ fontSize: 12, color: '#374151' }}>{revisionLabel(row.ProgramCourseOffering)}</span>
                                        }

                                        {selectedStatus === 'APPROVED' &&
                                            <button type="button" className={`${dt.btn} ${dt.btnOutline}`} disabled={Boolean(startingId)}
                                                onClick={() => !startingId && startRevision(row)}
                                            >
                                                {startingId === getOfferingID(row) && <ShimmerProgressBar inline width={28} label="Starting a revision" />}
                                                {startingId === getOfferingID(row) ? 'Starting…' : 'Start revision'}
                                            </button>
                                        }

                                        {selectedStatus === 'APPROVED' &&
                                            <button onClick={() => openPopup(row)} className={styles.info}>
                                                <HelpCircle size={16} />
                                            </button>
                                        }
                                    </div>
                                </td>
                            </tr>
                        ))}
                        {sortedRows.length === 0 && emptyRow(selectedStatus === 'APPROVED' ? 4 : 3)}
                        </tbody>
                    </table>
                }

                {/* PENDING and RETURNED TABLE (Status column completely removed) */}
                {!loading && (selectedStatus === 'PENDING' || selectedStatus === 'RETURNED') &&
                    <table ref={fit} className={dt.table}>
                        <thead>
                        <tr>
                            {columns.map(column => (
                                <SortableTh
                                    key={column.key}
                                    col={column}
                                    sortKey={sort.sortKey}
                                    sortDir={sort.sortDir}
                                    onSort={handleSort}
                                />
                            ))}
                        </tr>
                        </thead>
                        <tbody>
                        {sortedRows.map((row, index) => {
                            const overallStatus = computeOverallStatus(row);
                            return (
                                <tr key={index}>
                                    <td className={dt.cDate}>{formatDate(row.date_assigned)}</td>
                                    <td className={dt.cMain} title={`${getCode(row)} — ${getName(row)}`}><TwoLine primary={getCode(row)} secondary={getName(row)} /></td>

                                    <td className={dt.cActions}>
                                        <div className={dt.rowActions}>
                                            {overallStatus === 'Returned' ? (
                                                <Link className={`${dt.btn} ${dt.btnSolid}`} style={{ textDecoration: 'none' }}
                                                      to={offeringPath(getOfferingID(row), getRevNum(row), selectedStatus.toLowerCase())}
                                                      state={{ fromStatus: selectedStatus.toLowerCase() }}
                                                >
                                                    <Edit size={14} aria-hidden="true" /> Update
                                                </Link>
                                            ) : (
                                                <Link className={`${dt.btn} ${dt.btnOutline}`} style={{ textDecoration: 'none' }}
                                                      to={offeringPath(getOfferingID(row), getRevNum(row), selectedStatus.toLowerCase())}
                                                      state={{ fromStatus: selectedStatus.toLowerCase() }}
                                                >
                                                    <Eye size={14} aria-hidden="true" /> View
                                                </Link>
                                            )}
                                            <button onClick={() => openPopup(row)} className={styles.info}>
                                                <HelpCircle opacity={.8} size={16} />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                        {sortedRows.length === 0 && emptyRow(3)}
                        </tbody>
                    </table>
                }
            </TableScrollRegion>
            )}

            {popup.open && <ApprovalDetailsPopup data={popup.data} onClose={closePopup} />}

            {exportFile && (
                <PDFViewerModal
                    file={exportFile}
                    kind="Syllabus Export"
                    onClose={closeExportModal}
                    onExport={(f) => {
                        if (f.file_url) {
                            const a = document.createElement('a');
                            a.href = f.file_url;
                            a.download = f.file_name || 'syllabus.html';
                            a.click();
                        }
                    }}
                />
            )}
        </div>
    );
};

export default CoursesTable;
