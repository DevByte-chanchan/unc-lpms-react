import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Eye,
  FileText,
  Info,
  Search,
  X,
} from 'lucide-react';
import { useTermFilter } from '../../../../shared/period.jsx';
import { shortDate } from '../../../../shared/table/DataTable.jsx';
import {
  isLearningPlanOverdue,
  resolveLearningPlanDeadline,
} from '../../../../shared/deadlines.js';
import { fetchJson } from '../../../../modules/composition/utils/api.js';
import { useCurrentUser } from '../../../../modules/composition/services/currentUser.jsx';
import { buildSyllabusExportFile } from '../../../../modules/submissions/utils/exportSyllabus.js';
import { apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import unclogo from '../../../../modules/submissions/assets/unclogo.png';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import { MobileExportDocumentSheet } from '../../../components/MobileExportDocumentSheet.jsx';
import {
  buildApproverStatus,
  computeOverallStatus,
  formatDateTime,
  formatShortDate,
  getCode,
  getName,
  getOfferingID,
  getRevNum,
} from '../utils/workflowStatus.js';
import styles from '../styles/CompositionMobile.module.css';

const ALL_STATUSES = ['DRAFT', 'PENDING', 'RETURNED', 'APPROVED'];

export default function MobileAssignedCoursesPage() {
  const { user } = useCurrentUser();
  const termFilter = useTermFilter();
  const currentYear = new Date().getFullYear();
  const selectedYear = termFilter.year || String(currentYear);
  const selectedSem = termFilter.sem || '1st Sem';
  const isPastTerm = termFilter.isPastTerm;

  const [selectedStatus, setSelectedStatus] = useState(isPastTerm ? 'APPROVED' : 'DRAFT');
  const [searchTerm, setSearchTerm] = useState('');
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detailsSheet, setDetailsSheet] = useState(null);

  const [exportModal, setExportModal] = useState({ open: false, loading: false, file: null });
  const [exportingId, setExportingId] = useState(null);
  const exportFileRef = useRef(null);
  exportFileRef.current = exportModal.file;

  useEffect(() => () => {
    if (exportFileRef.current?.file_url) {
      URL.revokeObjectURL(exportFileRef.current.file_url);
    }
  }, []);

  const closeExportSheet = () => {
    if (exportModal.file?.file_url) {
      URL.revokeObjectURL(exportModal.file.file_url);
    }
    setExportModal({ open: false, loading: false, file: null });
  };

  useEffect(() => {
    if (isPastTerm) {
      setSelectedStatus('APPROVED');
    } else {
      setSelectedStatus('DRAFT');
    }
  }, [selectedYear, selectedSem, isPastTerm]);

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    try {
      const stakeholderParam = user?.id ? `&stakeholder=${encodeURIComponent(user.id)}` : '';
      const url = `/api/assignments?year=${encodeURIComponent(
        selectedYear
      )}&semester=${encodeURIComponent(selectedSem)}${stakeholderParam}`;
      const data = await fetchJson(url);
      const rows = Array.isArray(data) ? data : data.data || data.rows || [];
      setAssignments(rows);
    } catch (err) {
      console.error('Error loading assigned learning plans:', err);
      setAssignments([]);
    } finally {
      setLoading(false);
    }
  }, [selectedYear, selectedSem, user?.id]);

  useEffect(() => {
    loadAssignments();
  }, [loadAssignments]);

  const effectiveStatus = isPastTerm ? 'APPROVED' : selectedStatus;
  const visibleStatuses = isPastTerm ? ['APPROVED'] : ALL_STATUSES;

  const visibleAssignments = useMemo(() => {
    if (!isPastTerm) return assignments;
    return assignments.filter(
      (row) => (computeOverallStatus(row) || '').toUpperCase() === 'APPROVED'
    );
  }, [assignments, isPastTerm]);

  const statusCounts = useMemo(
    () =>
      visibleAssignments.reduce((acc, row) => {
        const key = (computeOverallStatus(row) || 'Draft').toUpperCase();
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {}),
    [visibleAssignments]
  );

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return visibleAssignments.filter((row) => {
      const overall = (computeOverallStatus(row) || 'Draft').toUpperCase();
      if (overall !== effectiveStatus) return false;
      if (!q) return true;
      return (
        getCode(row).toLowerCase().includes(q) || getName(row).toLowerCase().includes(q)
      );
    });
  }, [visibleAssignments, effectiveStatus, searchTerm]);

  const openDetails = (row) => {
    const logs = row.logs || row.workflowLogs || [];
    const submissionLogs = logs
      .filter((l) => l.action_type === 'SUBMITTED')
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const initialSubmissionAt =
      submissionLogs.length > 0 ? submissionLogs[0].createdAt : row.date_submitted;
    const latestSubmissionAt =
      submissionLogs.length > 0
        ? submissionLogs[submissionLogs.length - 1].createdAt
        : row.date_submitted;
    const overall = computeOverallStatus(row);
    const isApproved = overall === 'Approved' || effectiveStatus === 'APPROVED';
    setDetailsSheet({
      code: getCode(row),
      title: getName(row),
      initialSubmissionAt,
      latestSubmissionAt,
      isApproved,
      approverStatuses: buildApproverStatus(row, isApproved),
    });
  };

  const handleExport = async (row) => {
    if (exportingId !== null) return;
    const pcId = getOfferingID(row);
    const revNum = getRevNum(row);
    const code = getCode(row);
    setExportingId(pcId);
    setExportModal({
      open: true,
      loading: true,
      file: { title: `${code} — ${getName(row)}` },
    });
    try {
      const logoUrl = new URL(unclogo, window.location.origin).href;
      const file = await buildSyllabusExportFile({ pcId, revNum, code, workflow: null, logoUrl });
      setExportModal({
        open: true,
        loading: false,
        file: {
          ...file,
          instructor_name:
            file.instructor_name !== '—'
              ? file.instructor_name
              : row.instructor_name || user?.name || '—',
          course_name: file.course_name || getName(row),
          submission_date: file.submission_date || row.date_submitted || null,
        },
      });
    } catch (err) {
      closeExportSheet();
      mobileToast(apiErrorMessage(err, 'The learning plan could not be exported.'), 'error');
    } finally {
      setExportingId(null);
    }
  };

  return (
    <MobileShell
      title="Assigned Learning Plans"
      topBarTitle="Learning Plans"
      subtitle="Compose, submit, and monitor your assigned course learning plans."
    >
      <div className={styles.pageStack}>
        <MobileTermPicker fullWidth />

        <section className={`${styles.sectionBlock} ${styles.card} ${styles.cardCompact}`}>
          <div className={styles.scrollTabRail} role="tablist" aria-label="Filter by status">
            {visibleStatuses.map((st) => {
              const label = st.charAt(0) + st.slice(1).toLowerCase();
              const active = effectiveStatus === st;
              return (
                <button
                  key={st}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`${styles.filterPill} ${active ? styles.filterPillActive : ''}`}
                  onClick={() => setSelectedStatus(st)}
                >
                  <span>{label}</span>
                  <span className={styles.pillCount}>{statusCounts[st] || 0}</span>
                </button>
              );
            })}
          </div>

          <div className={styles.searchWrap}>
            <span className={styles.searchIcon} aria-hidden="true">
              <Search size={17} />
            </span>
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Search course code or name…"
              aria-label="Search course code or name"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                className={styles.searchClearBtn}
                onClick={() => setSearchTerm('')}
                aria-label="Clear search"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </section>

        <div className={styles.panelHeader}>
          <span style={{ fontSize: 13.5, fontWeight: 500, color: '#64748B' }}>
            {loading
              ? 'Loading learning plans…'
              : `Showing ${filteredRows.length} ${
                  filteredRows.length === 1 ? 'learning plan' : 'learning plans'
                }`}
          </span>
        </div>

        {loading ? (
          <MCardSkeleton count={4} />
        ) : filteredRows.length === 0 ? (
          <div className={styles.stateCard} role="status">
            <div className={styles.stateIcon}>
              <FileText size={24} aria-hidden="true" />
            </div>
            <h2 className={styles.stateTitle}>
              {searchTerm.trim()
                ? 'No matching offerings'
                : `No ${effectiveStatus.toLowerCase()} learning plans`}
            </h2>
            <p className={styles.stateText}>
              {searchTerm.trim()
                ? 'Try clearing or shortening your search query.'
                : `No offerings found in ${effectiveStatus.toLowerCase()} for ${selectedYear} - ${
                    Number(selectedYear) + 1
                  } (${selectedSem}).`}
            </p>
            {searchTerm.trim() && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                onClick={() => setSearchTerm('')}
              >
                Clear search
              </button>
            )}
          </div>
        ) : (
          <div className={styles.cardGrid}>
            {filteredRows.map((row, idx) => {
              const overallStatus = computeOverallStatus(row);
              const isApproved =
                effectiveStatus === 'APPROVED' || overallStatus === 'Approved';
              const isReturned = overallStatus === 'Returned';
              const isDraft = effectiveStatus === 'DRAFT';
              const hasWorkflow = !isDraft;

              const lpMeta = resolveLearningPlanDeadline(row, termFilter.period);
              const overdue = isLearningPlanOverdue(lpMeta, isApproved);
              const dueLabel = lpMeta.deadlineDate ? shortDate(lpMeta.deadlineDate) : '';
              const offeringId = getOfferingID(row);
              const revNum = getRevNum(row);

              const actionHref = isReturned
                ? `/courses/${offeringId}/${revNum}/returned?section=${encodeURIComponent(
                    'Intended Learning Outcomes'
                  )}`
                : `/courses/${offeringId}/${revNum}/${effectiveStatus.toLowerCase()}`;

              return (
                <article key={row.co_assign_id || offeringId || idx} className={styles.card}>
                  <div className={styles.courseCardHeader}>
                    <div className={styles.chipRow}>
                      <span className={styles.codeBadge}>{getCode(row)}</span>
                      {overdue && (
                        <span className={`${styles.pill} ${styles.pillOverdue}`}>
                          <AlertTriangle size={12} aria-hidden="true" />
                          <span>Overdue</span>
                        </span>
                      )}
                      {!isApproved && !overdue && dueLabel && (
                        <span className={`${styles.pill} ${styles.pillDue}`}>
                          <Clock size={12} aria-hidden="true" />
                          <span>Due {dueLabel}</span>
                        </span>
                      )}
                    </div>
                    <span className={styles.courseCardMeta}>
                      Assigned {formatShortDate(row.date_assigned)}
                    </span>
                  </div>

                  <h2 className={styles.courseCardTitle}>{getName(row)}</h2>

                  {isApproved && row.date_approved && (
                    <div className={styles.courseCardMeta}>
                      Approved {formatShortDate(row.date_approved)}
                    </div>
                  )}

                  <div className={styles.courseCardFooter}>
                    <Link
                      to={actionHref}
                      className={`${styles.btn} ${styles.btnCardAction} ${styles.btnFlex}`}
                    >
                      {isDraft || isReturned ? (
                        <Edit3 size={15} aria-hidden="true" />
                      ) : (
                        <Eye size={15} aria-hidden="true" />
                      )}
                      <span>{isDraft ? 'Compose' : isReturned ? 'Update' : 'View'}</span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </Link>

                    {isApproved && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary}`}
                        disabled={exportingId !== null}
                        onClick={() => handleExport(row)}
                      >
                        {exportingId === offeringId ? (
                          <MShimmerBar inline width={22} label="Exporting…" />
                        ) : (
                          <Download size={15} aria-hidden="true" />
                        )}
                        <span>{exportingId === offeringId ? 'Exporting…' : 'Export'}</span>
                      </button>
                    )}

                    {hasWorkflow && (
                      <button
                        type="button"
                        className={styles.iconBtn}
                        onClick={() => openDetails(row)}
                        aria-label={`View workflow status for ${getCode(row)}`}
                        title="Workflow status"
                      >
                        <Info size={18} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Workflow Status Details BottomSheet */}
      <BottomSheet
        open={Boolean(detailsSheet)}
        onClose={() => setDetailsSheet(null)}
        title={detailsSheet ? `${detailsSheet.code} · Workflow Status` : 'Workflow Status'}
        subtitle={detailsSheet?.title}
      >
        {detailsSheet && (
          <div className={styles.pageStack}>
            <div className={styles.detailRow}>
              <span className={styles.detailLabel}>Initial Submission</span>
              <span className={styles.detailValue}>
                {formatDateTime(detailsSheet.initialSubmissionAt)}
              </span>
            </div>

            {detailsSheet.approverStatuses.map((a, idx) => (
              <div key={idx} className={styles.approverRow}>
                <strong style={{ color: '#0F172A' }}>{a.title}</strong>
                <div style={{ textAlign: 'right', color: '#475569', fontSize: 13 }}>
                  {a.status === 'Accepted' && (
                    <div style={{ color: '#047857', fontWeight: 600 }}>
                      Accepted: {formatDateTime(a.acceptedAt)}
                    </div>
                  )}
                  {a.status === 'Suggested' && (
                    <div style={{ color: '#1D4ED8', fontWeight: 600 }}>
                      Suggested: {formatDateTime(a.suggestedAt)}
                    </div>
                  )}
                  {a.status === 'Returned' && (
                    <>
                      <div style={{ color: '#B45309', fontWeight: 600 }}>
                        Returned: {formatDateTime(a.returnedAt)}
                      </div>
                      {a.updatedAt && <div>Updated: {formatDateTime(a.updatedAt)}</div>}
                    </>
                  )}
                  {a.status === 'Pending' &&
                    (a.roleKey === 'DEAN' ? (
                      a.hasReachedDean && a.submittedAt ? (
                        <div>Submitted: {formatDateTime(a.submittedAt)}</div>
                      ) : (
                        <div>Pending</div>
                      )
                    ) : (
                      <div>Submitted: {formatDateTime(detailsSheet.latestSubmissionAt)}</div>
                    ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </BottomSheet>

      <MobileExportDocumentSheet
        open={exportModal.open}
        loading={exportModal.loading}
        file={exportModal.file}
        kind="Syllabus"
        onClose={closeExportSheet}
      />
    </MobileShell>
  );
}
