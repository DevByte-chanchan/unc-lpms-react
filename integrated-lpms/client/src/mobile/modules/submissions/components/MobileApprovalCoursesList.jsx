import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Archive,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  FileText,
  Filter,
  Info,
  RotateCcw,
  Search,
  User,
  X,
} from 'lucide-react';
import unclogo from '../../../../assets/unclogo.png';
import { useTermFilter } from '../../../../shared/period.jsx';
import { fetchJson, apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import { loadReviewAssignments } from '../../../../modules/submissions/utils/reviewAssignments.js';
import {
  buildApproverStatus,
  canExportRow,
  computeOverallStatus,
  isWithProgramHead,
  latestSubmissionAt,
} from '../../../../modules/submissions/utils/assignmentStatus.js';
import { buildSyllabusExportFile } from '../../../../modules/submissions/utils/exportSyllabus.js';
import { renderPdfOnServer } from '../../../../modules/submissions/utils/serverPdf.js';
import { joinPdfs } from '../../../../modules/submissions/utils/frontPages.js';
import { makeZip, uniqueName } from '../../../../modules/submissions/utils/zip.js';
import {
  filterAssignmentsByCourse,
  readAssignedCourseFilters,
} from '../../../../modules/submissions/utils/referenceCourseNavigation.js';
import {
  programShort,
  revisionLabel,
} from '../../../../modules/submissions/utils/offeringLabels.js';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileExportDocumentSheet } from '../../../components/MobileExportDocumentSheet.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

const EXPORT_ROLES = ['dean', 'vpaa', 'instructor', 'program-head'];

const TABS = [
  { key: 'PENDING', label: 'Pending' },
  { key: 'RETURNED', label: 'Returned' },
  { key: 'APPROVED', label: 'Approved' },
];

const formatShortDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatDateTime = (dateString) => {
  if (!dateString) return '—';
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return '—';
  const datePart = d.toISOString().split('T')[0];
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${datePart} ${String(hours).padStart(2, '0')}:${minutes} ${ampm}`;
};

const getCourseCode = (row) => {
  const pco = row.ProgramCourseOffering || {};
  const course = pco.Course || {};
  return (
    course.course_no ||
    course.code ||
    course.course_id ||
    pco.course_id ||
    row.pc_offering_id ||
    row.code ||
    '-'
  );
};

const getCourseName = (row) => {
  const pco = row.ProgramCourseOffering || {};
  const course = pco.Course || {};
  return course.course_title || course.name || row.course_title || row.name || '-';
};

const getInstructorName = (row) =>
  row.Instructor?.name || row.instructor_name || row.instructor || '—';

const getProgramName = (row) => {
  const pco = row.ProgramCourseOffering || {};
  return pco.Program?.name || row.program_name || '';
};

const getLatestLogDate = (row) => {
  const logs = Array.isArray(row.logs) ? row.logs : [];
  if (logs.length > 0) {
    const sorted = [...logs].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return sorted[0].createdAt;
  }
  return row.updatedAt || row.date_submitted || row.createdAt || null;
};

/**
 * Shared mobile & tablet Approval Courses queue list used by:
 * - Dean (/dean/learning-plans)
 * - Program Head (/program-head/learning-plans)
 * - Director of Libraries (/library/learning-plans)
 * - Industry Consultant (/consultant/learning-plans)
 * - VPAA Department Approved Plans drilldown (/vpaa/approved-plans?dept=...)
 */
export function MobileApprovalCoursesList({
  role = 'program-head',
  approvedOnly: approvedOnlyProp = false,
  rowFilter = null,
  selectedYear: selectedYearProp = null,
  selectedSem: selectedSemProp = null,
  showTermPicker = true,
  deptCode = '',
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const term = useTermFilter();

  const approvedOnly =
    approvedOnlyProp || role === 'vpaa' || role === 'industry-consultant';
  const canExport = EXPORT_ROLES.includes(role);

  const deepLinkFilters = useMemo(
    () => readAssignedCourseFilters(new URLSearchParams(location.search)),
    [location.search]
  );

  const effectiveYear = selectedYearProp || deepLinkFilters.year || term.year;
  const effectiveSem = selectedSemProp || deepLinkFilters.sem || term.sem;

  const initialTab = (() => {
    if (approvedOnly) return 'APPROVED';
    const raw = String(deepLinkFilters.status || '').toUpperCase();
    if (['PENDING', 'RETURNED', 'APPROVED'].includes(raw)) return raw;
    return 'PENDING';
  })();

  const [activeTab, setActiveTab] = useState(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [programFilter, setProgramFilter] = useState('ALL');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Workflow details BottomSheet
  const [detailsSheet, setDetailsSheet] = useState(null);

  // Single export MobileExportDocumentSheet
  const [exportFile, setExportFile] = useState(null);
  const [exportLoading, setExportLoading] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // Bulk ZIP export state
  const [zipState, setZipState] = useState(null); // { done, total, current }
  const zipAbortRef = useRef(false);

  useEffect(() => {
    if (approvedOnly) setActiveTab('APPROVED');
  }, [approvedOnly]);

  useEffect(() => {
    const raw = String(deepLinkFilters.status || '').toUpperCase();
    if (!approvedOnly && ['PENDING', 'RETURNED', 'APPROVED'].includes(raw)) {
      setActiveTab(raw);
    }
  }, [deepLinkFilters.status, approvedOnly]);

  const fetchRows = async () => {
    if (!term.periodsLoaded && !selectedYearProp) return;
    setLoading(true);
    setError('');
    try {
      const data = await loadReviewAssignments(fetchJson, effectiveYear, effectiveSem);
      setRows(data);
    } catch (err) {
      setRows([]);
      setError(apiErrorMessage(err, 'Could not load learning plans for this term.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (!term.periodsLoaded && !selectedYearProp) return undefined;
    setLoading(true);
    setError('');
    loadReviewAssignments(fetchJson, effectiveYear, effectiveSem)
      .then((data) => {
        if (active) setRows(data);
      })
      .catch((err) => {
        if (active) {
          setRows([]);
          setError(apiErrorMessage(err, 'Could not load learning plans for this term.'));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [effectiveYear, effectiveSem, term.periodsLoaded, selectedYearProp]);

  // Apply external department filter + library deep-link filter + hide Drafts from reviewer queues
  const scopedRows = useMemo(() => {
    let list = Array.isArray(rows) ? rows : [];
    if (rowFilter) list = list.filter(rowFilter);
    if (deepLinkFilters.course) {
      list = filterAssignmentsByCourse(list, deepLinkFilters.course);
    }
    list = list.filter((r) => computeOverallStatus(r).toUpperCase() !== 'DRAFT');

    if (approvedOnly) {
      const byCourse = new Map();
      list.forEach((r) => {
        if (computeOverallStatus(r).toUpperCase() !== 'APPROVED') return;
        const key = getCourseCode(r);
        const rev = (r.ProgramCourseOffering || {}).revision_number || 1;
        const prev = byCourse.get(key);
        const prevRev = prev ? (prev.ProgramCourseOffering || {}).revision_number || 1 : -1;
        if (rev > prevRev) byCourse.set(key, r);
      });
      return [...byCourse.values()];
    }
    return list;
  }, [rows, rowFilter, deepLinkFilters.course, approvedOnly]);

  // Program filter options (VPAA department view)
  const programs = useMemo(() => {
    if (role !== 'vpaa') return [];
    const set = new Set();
    scopedRows.forEach((r) => {
      const name = getProgramName(r);
      if (name) set.add(name);
    });
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [role, scopedRows]);

  useEffect(() => {
    if (programFilter !== 'ALL' && !programs.includes(programFilter)) {
      setProgramFilter('ALL');
    }
  }, [programs, programFilter]);

  // Tab counts
  const counts = useMemo(() => {
    const base = { PENDING: 0, RETURNED: 0, APPROVED: 0 };
    scopedRows.forEach((r) => {
      const st = computeOverallStatus(r).toUpperCase();
      if (base[st] != null) base[st] += 1;
    });
    return base;
  }, [scopedRows]);

  // Filtered + searched rows
  const displayedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedRows
      .filter((r) => {
        if (!approvedOnly && computeOverallStatus(r).toUpperCase() !== activeTab) return false;
        if (role === 'vpaa' && programFilter !== 'ALL' && getProgramName(r) !== programFilter) {
          return false;
        }
        if (!q) return true;
        const hay = [
          getCourseCode(r),
          getCourseName(r),
          getInstructorName(r),
          getProgramName(r),
          programShort(getProgramName(r)),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => new Date(getLatestLogDate(b) || 0) - new Date(getLatestLogDate(a) || 0));
  }, [scopedRows, approvedOnly, activeTab, role, programFilter, searchQuery]);

  const exportableApprovedRows = useMemo(() => {
    if (!canExport) return [];
    if (!approvedOnly && activeTab !== 'APPROVED') return [];
    return displayedRows.filter((r) => canExportRow(r));
  }, [canExport, approvedOnly, activeTab, displayedRows]);

  const openReview = (row) => {
    const pco = row.ProgramCourseOffering || {};
    const pcId = row.pc_offering_id || pco.pc_offering_id;
    const revNum = pco.revision_number ?? 1;
    const code = getCourseCode(row);
    const overall = computeOverallStatus(row).toLowerCase();
    const params = new URLSearchParams();
    if (pcId) params.set('pcId', String(pcId));
    if (revNum != null) params.set('revNum', String(revNum));
    params.set('code', code);
    params.set('status', overall);
    params.set('fromStatus', activeTab.toLowerCase());
    if (deptCode) params.set('dept', deptCode);
    navigate(`/role/${role}/courses/${encodeURIComponent(code)}?${params.toString()}`, {
      state: { from: `${location.pathname}${location.search}` },
    });
  };

  const handleSingleExport = async (row, e) => {
    e?.stopPropagation();
    const pco = row.ProgramCourseOffering || {};
    const pcId = row.pc_offering_id || pco.pc_offering_id;
    const revNum = pco.revision_number ?? 1;
    const code = getCourseCode(row);
    const logoUrl = new URL(unclogo, window.location.origin).href;

    setExportOpen(true);
    setExportLoading(true);
    setExportFile(null);
    try {
      const file = await buildSyllabusExportFile({ pcId, revNum, code, logoUrl });
      setExportFile(file);
    } catch (err) {
      setExportOpen(false);
      mobileToast(apiErrorMessage(err, 'Could not prepare syllabus export.'), 'error');
    } finally {
      setExportLoading(false);
    }
  };

  const handleBulkZipExport = async () => {
    if (zipState || exportableApprovedRows.length < 2) return;
    zipAbortRef.current = false;
    const total = exportableApprovedRows.length;
    setZipState({ done: 0, total, current: '' });
    const entries = [];
    const takenNames = new Set();
    const logoUrl = new URL(unclogo, window.location.origin).href;

    try {
      for (let i = 0; i < exportableApprovedRows.length; i++) {
        if (zipAbortRef.current) break;
        const row = exportableApprovedRows[i];
        const pco = row.ProgramCourseOffering || {};
        const pcId = row.pc_offering_id || pco.pc_offering_id;
        const revNum = pco.revision_number ?? 1;
        const code = getCourseCode(row);
        setZipState({ done: i, total, current: code });
        try {
          const file = await buildSyllabusExportFile({ pcId, revNum, code, logoUrl });
          const html = await (await fetch(file.file_url)).text();
          URL.revokeObjectURL(file.file_url);
          let bytes = await renderPdfOnServer(html);
          if (file.front_pdf) {
            bytes = await joinPdfs(file.front_pdf, bytes);
          }
          entries.push({
            name: uniqueName(takenNames, `Syllabus_${code}_Rev${revNum}`, '.pdf'),
            bytes: new Uint8Array(bytes),
          });
        } catch (itemErr) {
          console.warn(`Skipped ${code} in bulk export:`, itemErr);
        }
      }

      if (zipAbortRef.current) {
        mobileToast('Bulk ZIP export stopped.', 'info');
      } else if (entries.length === 0) {
        mobileToast('No PDFs could be generated right now.', 'error');
      } else {
        const zipBytes = makeZip(entries);
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([zipBytes], { type: 'application/zip' }));
        link.download = `Approved_Syllabi_${deptCode ? `${deptCode}_` : ''}${effectiveYear}_${effectiveSem.replace(/\s+/g, '')}.zip`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        mobileToast(`Exported ${entries.length} learning plan${entries.length === 1 ? '' : 's'} as ZIP.`);
      }
    } finally {
      setZipState(null);
    }
  };

  const openDetails = (row, e) => {
    e?.stopPropagation();
    setDetailsSheet({
      code: getCourseCode(row),
      title: getCourseName(row),
      submittedAt: latestSubmissionAt(row),
      approverStatuses: buildApproverStatus(row),
    });
  };

  const closeExportSheet = () => {
    if (exportFile?.file_url?.startsWith('blob:')) URL.revokeObjectURL(exportFile.file_url);
    setExportOpen(false);
    setExportFile(null);
  };

  return (
    <div className={styles.pageStack}>
      {/* Controls */}
      <div className={styles.toolbarStack}>
        {showTermPicker && <MobileTermPicker fullWidth hidePlanned />}

        {deepLinkFilters.course && (
          <MobileAlert tone="info">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <span>
                Filtered to course <strong>{deepLinkFilters.course}</strong>
              </span>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                onClick={() => navigate(location.pathname, { replace: true })}
              >
                Show all courses
              </button>
            </div>
          </MobileAlert>
        )}

        {!approvedOnly && (
          <div className={styles.segmentedBar} role="tablist" aria-label="Submission status">
            {TABS.map((t) => {
              const active = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`${styles.segTab} ${active ? styles.segTabActive : ''}`}
                  onClick={() => setActiveTab(t.key)}
                >
                  <span>{t.label}</span>
                  {!loading && <span className={styles.segBadge}>{counts[t.key]}</span>}
                </button>
              );
            })}
          </div>
        )}

        {role === 'vpaa' && programs.length > 1 && (
          <div className={styles.chipRail} role="group" aria-label="Filter by program">
            <button
              type="button"
              className={`${styles.filterChip} ${
                programFilter === 'ALL' ? styles.filterChipActive : ''
              }`}
              onClick={() => setProgramFilter('ALL')}
            >
              <Filter size={14} aria-hidden="true" />
              All programs
            </button>
            {programs.map((prog) => (
              <button
                key={prog}
                type="button"
                className={`${styles.filterChip} ${
                  programFilter === prog ? styles.filterChipActive : ''
                }`}
                onClick={() => setProgramFilter(prog)}
              >
                {programShort(prog) || prog}
              </button>
            ))}
          </div>
        )}

        <div className={styles.searchWrap}>
          <span className={styles.searchIcon} aria-hidden="true">
            <Search size={18} />
          </span>
          <input
            type="search"
            className={styles.searchInput}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search course code, title, or instructor…"
            aria-label="Search learning plans"
          />
          {searchQuery && (
            <button
              type="button"
              className={styles.searchClearBtn}
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
            >
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Bulk ZIP Export banner/button on Approved list with >= 2 exportable plans */}
        {exportableApprovedRows.length >= 2 && !zipState && (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnBlock}`}
            onClick={handleBulkZipExport}
          >
            <Archive size={17} aria-hidden="true" />
            <span>Export all ({exportableApprovedRows.length}) as ZIP</span>
          </button>
        )}

        {zipState && (
          <div className={styles.zipBar} role="status" aria-live="polite">
            <div className={styles.zipBarTop}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--m-ink)' }}>
                  Building ZIP ({zipState.done}/{zipState.total})
                </div>
                <div style={{ fontSize: 13, color: 'var(--m-ink-muted)' }}>
                  {zipState.current ? `Rendering ${zipState.current}…` : 'Preparing files…'}
                </div>
              </div>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnDangerOutline} ${styles.btnSm}`}
                onClick={() => {
                  zipAbortRef.current = true;
                }}
              >
                Stop
              </button>
            </div>
            <div className={styles.zipProgressTrack}>
              <div
                className={styles.zipProgressFill}
                style={{
                  width: `${Math.max(
                    8,
                    Math.round(((zipState.done + 0.5) / Math.max(1, zipState.total)) * 100)
                  )}%`,
                }}
              />
            </div>
          </div>
        )}
      </div>

      {error && (
        <MobileAlert tone="error">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span>{error}</span>
            <div>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                onClick={fetchRows}
              >
                Retry
              </button>
            </div>
          </div>
        </MobileAlert>
      )}

      {/* List */}
      {loading ? (
        <MCardSkeleton count={4} label="Loading learning plans…" />
      ) : displayedRows.length === 0 ? (
        <div className={styles.emptyBox}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <FileText size={22} />
          </span>
          <h3 className={styles.emptyTitle}>
            {searchQuery
              ? 'No matching learning plans'
              : approvedOnly
                ? 'No approved learning plans yet'
                : `No ${activeTab.toLowerCase()} learning plans`}
          </h3>
          <p className={styles.emptyHint}>
            {searchQuery
              ? 'Try another course code, course title, or instructor name.'
              : approvedOnly
                ? 'Plans approved by the Dean for this term will appear here.'
                : 'Plans submitted for this term will show up under their current review stage.'}
          </p>
        </div>
      ) : (
        <div className={styles.cardGrid}>
          {displayedRows.map((row) => {
            const pco = row.ProgramCourseOffering || {};
            const pcId = row.pc_offering_id || pco.pc_offering_id;
            const code = getCourseCode(row);
            const title = getCourseName(row);
            const instructor = getInstructorName(row);
            const prog = getProgramName(row);
            const revText = revisionLabel(pco);
            const overall = computeOverallStatus(row);
            const overallKey = overall.toUpperCase();
            const withPH = isWithProgramHead(row);
            const rowExportable = canExport && canExportRow(row);
            const dateStr = formatShortDate(getLatestLogDate(row));

            const statusPillClass =
              overallKey === 'APPROVED'
                ? styles.pillApproved
                : overallKey === 'RETURNED'
                  ? styles.pillReturned
                  : styles.pillPending;

            return (
              <article
                key={`${pcId}-${code}`}
                className={`${styles.card} ${styles.cardInteractive}`}
                onClick={() => openReview(row)}
              >
                <div className={styles.cardTopRow}>
                  <div style={{ minWidth: 0 }}>
                    <div className={styles.courseCode}>{code}</div>
                    <div className={styles.courseTitle}>{title}</div>
                  </div>
                  <ChevronRight
                    size={20}
                    color="var(--m-ink-faint)"
                    style={{ flexShrink: 0, marginTop: 2 }}
                    aria-hidden="true"
                  />
                </div>

                <div className={styles.pillRow}>
                  <span className={`${styles.pill} ${statusPillClass}`}>{overall}</span>
                  <span className={`${styles.pill} ${styles.pillNeutral}`}>{revText}</span>
                  {prog && (
                    <span className={`${styles.pill} ${styles.pillNeutral}`}>
                      {programShort(prog) || prog}
                    </span>
                  )}
                  {withPH && (
                    <span className={`${styles.pill} ${styles.pillReturned}`}>
                      With Program Head
                    </span>
                  )}
                  {row.late_reason && (
                    <span className={`${styles.pill} ${styles.pillDanger}`}>Overdue</span>
                  )}
                </div>

                <div className={styles.metaRow}>
                  <span className={styles.metaItem}>
                    <User size={14} aria-hidden="true" />
                    <span>{instructor}</span>
                  </span>
                  <span className={styles.metaItem}>
                    <Clock size={14} aria-hidden="true" />
                    <span>{dateStr}</span>
                  </span>
                </div>

                <div className={styles.cardActionsSplit} onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                    onClick={(e) => openDetails(row, e)}
                  >
                    <Info size={16} aria-hidden="true" />
                    <span>Status</span>
                  </button>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {rowExportable && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                        onClick={(e) => handleSingleExport(row, e)}
                      >
                        <Download size={15} aria-hidden="true" />
                        <span>Export</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnCardAction} ${styles.btnSm}`}
                      onClick={() => openReview(row)}
                    >
                      <span>{approvedOnly ? 'Open' : 'Review'}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Workflow Approval Details BottomSheet */}
      <BottomSheet
        open={Boolean(detailsSheet)}
        onClose={() => setDetailsSheet(null)}
        title={detailsSheet ? `${detailsSheet.code} · Approval Status` : 'Approval Status'}
        subtitle={detailsSheet?.title || ''}
      >
        {detailsSheet && (
          <div className={styles.pageStack}>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--m-radius-md)',
                background: 'var(--m-canvas)',
                border: '1px solid var(--m-border)',
                fontSize: 14,
                color: 'var(--m-ink-soft)',
              }}
            >
              <strong>Latest submission:</strong> {formatDateTime(detailsSheet.submittedAt)}
            </div>

            {detailsSheet.approverStatuses.map((step, idx) => {
              const Icon =
                step.status === 'Accepted'
                  ? CheckCircle2
                  : step.status === 'Returned'
                    ? RotateCcw
                    : Clock;
              const dotClass =
                step.status === 'Accepted'
                  ? styles.chainDotApproved
                  : step.status === 'Returned'
                    ? styles.chainDotReturned
                    : styles.chainDotPending;
              return (
                <div key={`${step.title}-${idx}`} className={styles.chainStepRow}>
                  <div className={styles.chainStepLeft}>
                    <span className={`${styles.chainDot} ${dotClass}`} aria-hidden="true">
                      <Icon size={15} />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--m-ink)' }}>
                        {step.title}
                      </div>
                      <div style={{ fontSize: 13, color: 'var(--m-ink-muted)' }}>
                        {step.status === 'Accepted' &&
                          `Accepted · ${formatDateTime(step.acceptedAt)}`}
                        {step.status === 'Returned' &&
                          `Returned · ${formatDateTime(step.returnedAt)}`}
                        {step.status === 'Pending' && 'Pending review'}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`${styles.pill} ${styles.pillNoWrap} ${
                      step.status === 'Accepted'
                        ? styles.pillApproved
                        : step.status === 'Returned'
                          ? styles.pillReturned
                          : styles.pillPending
                    }`}
                  >
                    {step.status}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </BottomSheet>

      {/* Single Syllabus Export Preview Sheet */}
      <MobileExportDocumentSheet
        open={exportOpen}
        file={exportFile}
        kind="Learning Plan"
        loading={exportLoading}
        onClose={closeExportSheet}
      />

      {exportLoading && !exportOpen && (
        <MShimmerBar label="Preparing learning plan export…" />
      )}
    </div>
  );
}

export default MobileApprovalCoursesList;
