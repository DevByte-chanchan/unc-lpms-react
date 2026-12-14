import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bookmark,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Edit3,
  FileText,
  Lock,
  Table2,
} from 'lucide-react';
import { usePeriod, useTermFilter } from '../../../../shared/period.jsx';
import { shortDate } from '../../../../shared/table/DataTable.jsx';
import {
  isLearningPlanOverdue,
  isTosOverdue,
  resolveLearningPlanDeadline,
  toManilaDay,
} from '../../../../shared/deadlines.js';
import { fetchJson } from '../../../../modules/composition/utils/api.js';
import { useCurrentUser } from '../../../../modules/composition/services/currentUser.jsx';
import { fmtDate, formatSemester } from '../../../../modules/composition/services/periodLabel.js';
import {
  calendarChecks,
  calendarRows,
  manilaToday,
  nextCalendarDate,
  progressText,
  termDeadlines,
  termProgress,
  termWeeks,
} from '../../../../modules/composition/services/termCalendar.js';
import { buildSyllabusExportFile } from '../../../../modules/submissions/utils/exportSyllabus.js';
import { apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import unclogo from '../../../../modules/submissions/assets/unclogo.png';
import { fetchCourses as fetchTosCourses } from '../../../../modules/tos-composition/services/api.js';
import {
  buildTosExportFiles,
  revokeExportFiles,
} from '../../../../modules/tos-composition/utils/exportTos.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MBone, MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import { MobileExportDocumentSheet } from '../../../components/MobileExportDocumentSheet.jsx';
import {
  buildApproverStatus,
  computeOverallStatus,
  formatIsoDate,
  getCode,
  getName,
  getOfferingID,
  getRevNum,
} from '../utils/workflowStatus.js';
import styles from '../styles/CompositionMobile.module.css';

function MobileCurrentTermCard({ term, loading }) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const today = manilaToday();

  if (loading) {
    return (
      <div className={styles.card} aria-busy="true">
        <MBone width="45%" height={18} />
        <MBone width="70%" height={28} />
        <MBone width="100%" height={84} radius={10} />
        <MBone width="100%" height={44} radius={10} />
      </div>
    );
  }

  if (!term) {
    return (
      <div className={styles.stateCard}>
        <div className={styles.stateIcon}>
          <Calendar size={22} aria-hidden="true" />
        </div>
        <h2 className={styles.stateTitle}>No active term</h2>
        <p className={styles.stateText}>No current academic term is set right now.</p>
      </div>
    );
  }

  const weeksCount = termWeeks(term);
  const progress = termProgress(term, today);
  const pText = progressText(progress);
  const pct = progress ? Math.round(progress.ratio * 100) : 0;
  const nextDate = nextCalendarDate(term, today);
  const rows = calendarRows(term, today);
  const checks = calendarChecks(term);
  const deadlines = termDeadlines(term, today);

  const daysLeftText =
    progress?.daysLeft != null
      ? progress.daysLeft === 0
        ? 'Last day'
        : `${progress.daysLeft} days left`
      : pText?.rest || null;

  return (
    <>
      <section className={styles.termHeroCard} aria-label="Current Academic Term">
        <div className={styles.termHeroHeader}>
          <div className={styles.termHeroHeaderLeft}>
            <Calendar size={15} color="#DC2626" aria-hidden="true" />
            <span>Current Term</span>
          </div>
          {term.status === 'Active' && (
            <span className={styles.activeBadge}>
              <span className={styles.activeDot} aria-hidden="true" />
              <span>Active</span>
            </span>
          )}
        </div>

        <div className={styles.termHeroBody}>
          <div className={styles.termCenter}>
            <div className={styles.termYearText}>
              {String(term.school_year || '').replace('-', '–')}
            </div>
            <span className={styles.termSemPill}>{formatSemester(term.semester)}</span>
          </div>

          <div className={styles.deadlinesBox}>
            <div className={styles.deadlinesHeading}>
              <Bookmark size={13} aria-hidden="true" />
              <span>Pinned Deadlines</span>
            </div>
            {deadlines.map((dl) => (
              <div key={dl.key} className={styles.deadlineRow}>
                <span className={styles.deadlineLabel}>{dl.shortLabel}</span>
                <span className={styles.deadlineRight}>
                  {dl.day ? (
                    <>
                      <span className={styles.deadlineDate}>{shortDate(dl.day)}</span>
                      <span
                        className={`${styles.deadlineHint} ${
                          dl.state === 'past' || dl.state === 'today'
                            ? styles.deadlineHintUrgent
                            : ''
                        }`}
                      >
                        ({dl.hint.toLowerCase()})
                      </span>
                    </>
                  ) : (
                    <span className={styles.deadlineHint}>Not set</span>
                  )}
                </span>
              </div>
            ))}
          </div>

          {nextDate && (
            <div className={styles.nextMilestoneBox}>
              <div className={styles.nextMilestoneEyebrow}>
                <Clock size={12} aria-hidden="true" />
                <span>{nextDate.isDeadline ? 'Upcoming Deadline' : 'Upcoming Milestone'}</span>
              </div>
              <div className={styles.nextMilestoneText}>
                Next: <strong>{nextDate.label}</strong> · {fmtDate(nextDate.day)} ({nextDate.hint})
              </div>
            </div>
          )}

          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
            onClick={() => setCalendarOpen(true)}
          >
            <Calendar size={16} aria-hidden="true" />
            <span>View School Calendar</span>
          </button>
        </div>
      </section>

      <FullScreenSheet
        open={calendarOpen}
        onClose={() => setCalendarOpen(false)}
        title="School Calendar"
        subtitle={`${String(term.school_year || '').replace('-', '–')} · ${formatSemester(term.semester)}`}
      >
        <div className={styles.pageStack}>
          {/* Progress Summary Card */}
          <div className={styles.card}>
            <div className={styles.panelHeader}>
              <strong style={{ fontSize: 15.5, color: '#0F172A' }}>
                {pText?.strong ||
                  (progress?.week ? `Week ${progress.week} of ${progress.weeks}` : 'Term Progress')}
              </strong>
              {daysLeftText && (
                <span className={`${styles.pill} ${styles.pillDue}`}>{daysLeftText}</span>
              )}
            </div>
            <div
              className={styles.progressTrack}
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className={styles.progressFill} style={{ width: `${pct}%` }} />
            </div>
            <div style={{ fontSize: 13.5, color: '#475569' }}>
              <strong>Semester Duration:</strong> {fmtDate(term.start_date)} —{' '}
              {fmtDate(term.end_date)}
              {weeksCount != null ? ` · ${weeksCount} weeks` : ''}
            </div>
          </div>

          {/* Pinned Deadlines */}
          <div className={styles.deadlinesBox}>
            <div className={styles.deadlinesHeading}>
              <Bookmark size={13} aria-hidden="true" />
              <span>Submission Deadlines</span>
            </div>
            {deadlines.map((dl) => (
              <div key={dl.key} className={styles.deadlineRow}>
                <div>
                  <div style={{ fontWeight: 600, color: '#0F172A' }}>{dl.shortLabel}</div>
                  <div style={{ fontSize: 12.5, color: '#64748B' }}>{dl.anchorNote}</div>
                </div>
                <span className={styles.deadlineRight}>
                  {dl.day ? (
                    <>
                      <span className={styles.deadlineDate}>{shortDate(dl.day)}</span>
                      <span
                        className={`${styles.deadlineHint} ${
                          dl.state === 'past' || dl.state === 'today'
                            ? styles.deadlineHintUrgent
                            : ''
                        }`}
                      >
                        ({dl.hint.toLowerCase()})
                      </span>
                    </>
                  ) : (
                    <span className={styles.deadlineHint}>Not set</span>
                  )}
                </span>
              </div>
            ))}
          </div>

          {/* Chronological Milestones */}
          <div className={styles.sectionBlock}>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#334155' }}>
              Academic Timeline
            </h3>
            <ol className={styles.timelineList} aria-label="School calendar milestones">
              {rows.map((r) => {
                const isNext = r.state === 'next';
                const isDone = r.state === 'done';
                const isUnset = r.state === 'unset';
                const isDeadline = Boolean(r.isDeadline);
                return (
                  <li
                    key={r.key}
                    className={`${styles.timelineRow} ${
                      isNext
                        ? styles.timelineRowNext
                        : isDeadline
                          ? styles.timelineRowDeadline
                          : ''
                    } ${isDone ? styles.timelineRowDone : ''}`}
                  >
                    <div style={{ marginTop: 2, flexShrink: 0 }}>
                      {isDone ? (
                        <CheckCircle2 size={17} color="#64748B" aria-hidden="true" />
                      ) : isNext ? (
                        <Clock size={17} color="#DC2626" aria-hidden="true" />
                      ) : isDeadline ? (
                        <Bookmark size={16} color="#B45309" aria-hidden="true" />
                      ) : (
                        <Calendar size={16} color="#64748B" aria-hidden="true" />
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <strong style={{ fontSize: 14.5, color: '#0F172A' }}>{r.label}</strong>
                        {isNext && (
                          <span className={`${styles.pill} ${styles.pillOverdue}`}>Next</span>
                        )}
                        {!isNext && isDone && (
                          <span className={`${styles.pill} ${styles.pillApproved}`}>Done</span>
                        )}
                        {!isNext && !isDone && isDeadline && (
                          <span className={`${styles.pill} ${styles.pillReturned}`}>Deadline</span>
                        )}
                      </div>
                      <div style={{ fontSize: 13.5, color: '#475569', marginTop: 3 }}>
                        {isUnset ? (
                          <em>Not set</em>
                        ) : (
                          <>
                            <span>{fmtDate(r.day)}</span>
                            {r.hint && !isDone && (
                              <span style={{ color: '#64748B' }}> · {r.hint}</span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          {checks.length > 0 && (
            <MobileAlert tone="warning" title="Calendar notice">
              {checks.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </MobileAlert>
          )}
        </div>
      </FullScreenSheet>
    </>
  );
}

function DashboardLpCard({ row, selectedStatus, fallbackTerm, onExport, exportingId }) {
  const [expanded, setExpanded] = useState(false);
  const offeringId = getOfferingID(row);
  const revNum = getRevNum(row);
  const statusParam = selectedStatus.toLowerCase();
  const overall = (row.overallStatus || computeOverallStatus(row) || 'Draft').toLowerCase();
  const isDraft = selectedStatus === 'DRAFT';
  const isApproved = selectedStatus === 'APPROVED' || overall === 'approved';
  const hasDetails = !isDraft;

  const lpMeta = resolveLearningPlanDeadline(row, fallbackTerm);
  const isOverdue = isLearningPlanOverdue(lpMeta, isApproved);

  const logs = row.logs || row.workflowLogs || [];
  const submissionLogs = logs
    .filter((l) => l.action_type === 'SUBMITTED')
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const latestSubmissionAt =
    submissionLogs.length > 0 ? submissionLogs[0].createdAt : row.date_submitted;
  const initialSubmissionLog =
    submissionLogs.length > 0 ? submissionLogs[submissionLogs.length - 1] : null;
  const initialSubmissionAt = initialSubmissionLog
    ? initialSubmissionLog.createdAt
    : row.date_submitted;

  const approverStatuses = buildApproverStatus(row, isApproved);

  const primaryHref =
    selectedStatus === 'RETURNED' || overall === 'returned'
      ? `/courses/${offeringId}/${revNum}/returned?section=${encodeURIComponent(
          'Intended Learning Outcomes'
        )}`
      : `/courses/${offeringId}/${revNum}/${statusParam}`;

  const primaryLabel =
    selectedStatus === 'DRAFT'
      ? 'Compose'
      : selectedStatus === 'RETURNED' || overall === 'returned'
        ? 'Update'
        : 'View';

  return (
    <article className={`${styles.card} ${styles.cardCompact}`}>
      <div className={styles.courseCardHeader}>
        <div className={styles.chipRow}>
          <span className={styles.codeBadge}>{getCode(row)}</span>
          {isOverdue && (
            <span className={`${styles.pill} ${styles.pillOverdue}`}>
              <AlertTriangle size={12} aria-hidden="true" />
              <span>Overdue</span>
            </span>
          )}
        </div>
        <span className={styles.courseCardMeta}>{formatIsoDate(row.date_assigned)}</span>
      </div>

      <h3 className={styles.courseCardTitle}>{getName(row)}</h3>

      <div className={styles.courseCardFooter}>
        <Link
          to={primaryHref}
          className={`${styles.btn} ${styles.btnCardAction} ${styles.btnFlex}`}
        >
          {selectedStatus === 'RETURNED' || overall === 'returned' ? (
            <Edit3 size={15} aria-hidden="true" />
          ) : null}
          <span>{primaryLabel}</span>
          {selectedStatus !== 'RETURNED' && overall !== 'returned' ? (
            <ChevronRight size={15} aria-hidden="true" />
          ) : null}
        </Link>

        {isApproved && typeof onExport === 'function' && (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary}`}
            disabled={exportingId !== null}
            onClick={() => onExport(row)}
          >
            {exportingId === offeringId ? (
              <MShimmerBar inline width={22} label="Exporting…" />
            ) : (
              <Download size={15} aria-hidden="true" />
            )}
            <span>{exportingId === offeringId ? 'Exporting…' : 'Export'}</span>
          </button>
        )}

        {hasDetails && (
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-label={expanded ? 'Hide workflow details' : 'Show workflow details'}
          >
            {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        )}
      </div>

      {hasDetails && expanded && (
        <div className={styles.detailsBox}>
          {!isApproved && (
            <div className={styles.detailRow}>
              <span className={styles.detailLabel}>Initial Submission</span>
              <span className={styles.detailValue}>{formatIsoDate(initialSubmissionAt)}</span>
            </div>
          )}
          {approverStatuses.map((a, idx) => (
            <div key={idx} className={styles.approverRow}>
              <strong style={{ color: '#0F172A' }}>{a.title}</strong>
              <div style={{ textAlign: 'right', color: '#475569' }}>
                {a.status === 'Accepted' && <div>Approved: {formatIsoDate(a.acceptedAt)}</div>}
                {a.status === 'Suggested' && <div>Suggested: {formatIsoDate(a.suggestedAt)}</div>}
                {a.status === 'Returned' && (
                  <>
                    <div style={{ color: '#B45309', fontWeight: 600 }}>
                      Returned: {formatIsoDate(a.returnedAt)}
                    </div>
                    {a.updatedAt && <div>Resubmitted: {formatIsoDate(a.updatedAt)}</div>}
                  </>
                )}
                {a.status === 'Pending' &&
                  (isApproved ? (
                    <div>Approved</div>
                  ) : a.roleKey === 'DEAN' ? (
                    a.hasReachedDean && a.submittedAt ? (
                      <div>Submitted: {formatIsoDate(a.submittedAt)}</div>
                    ) : (
                      <div>Pending</div>
                    )
                  ) : (
                    <div>Submitted: {formatIsoDate(latestSubmissionAt)}</div>
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

function DashboardTosCard({ row, onOpen, onExport, exportingId }) {
  const [expanded, setExpanded] = useState(false);
  const isDraft = row.status === 'DRAFT';
  const isApproved = row.status === 'APPROVED';
  const hasDetails = !isDraft;
  const reviewerRoleLabel = row.reviewerRole === 'dean' ? 'Dean' : 'Program Head';
  const reviewerName =
    row.reviewerName ||
    (row.reviewerRole === 'dean' ? row.deanName : row.programHeadName) ||
    'Reviewer';

  return (
    <article className={`${styles.card} ${styles.cardCompact}`}>
      <div className={styles.courseCardHeader}>
        <div className={styles.chipRow}>
          <span className={styles.codeBadge}>{row.code}</span>
          {row.isOverdue && (
            <span className={`${styles.pill} ${styles.pillOverdue}`}>
              <AlertTriangle size={12} aria-hidden="true" />
              <span>Overdue</span>
            </span>
          )}
        </div>
        <span className={styles.courseCardMeta}>{row.displayDate}</span>
      </div>

      <h3 className={styles.courseCardTitle}>{row.name}</h3>

      {row.status === 'DRAFT' && row.locked && row.lockReason && (
        <div style={{ fontSize: 13, color: '#64748B', display: 'flex', alignItems: 'center', gap: 6 }}>
          <Lock size={13} aria-hidden="true" />
          <span>{row.lockReason}</span>
        </div>
      )}

      <div className={styles.courseCardFooter}>
        {row.status === 'DRAFT' && row.locked ? (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
            disabled
          >
            <Lock size={15} aria-hidden="true" />
            <span>Locked</span>
          </button>
        ) : (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnCardAction} ${styles.btnFlex}`}
            onClick={() => onOpen(row)}
          >
            {row.status === 'RETURNED' && <Edit3 size={15} aria-hidden="true" />}
            <span>
              {row.status === 'DRAFT' ? 'Compose' : row.status === 'RETURNED' ? 'Revise' : 'View'}
            </span>
            {row.status !== 'RETURNED' && <ChevronRight size={15} aria-hidden="true" />}
          </button>
        )}

        {isApproved && typeof onExport === 'function' && (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary}`}
            disabled={exportingId !== null}
            onClick={() => onExport(row)}
          >
            {exportingId === row.pcOfferingId ? (
              <MShimmerBar inline width={22} label="Exporting…" />
            ) : (
              <Download size={15} aria-hidden="true" />
            )}
            <span>{exportingId === row.pcOfferingId ? 'Exporting…' : 'Export'}</span>
          </button>
        )}

        {hasDetails && (
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-label={expanded ? 'Hide TOS details' : 'Show TOS details'}
          >
            {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        )}
      </div>

      {hasDetails && expanded && (
        <div className={styles.detailsBox}>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Submitted</span>
            <span className={styles.detailValue}>{toManilaDay(row.midtermTos?.submittedAt) || '—'}</span>
          </div>
          {row.deadline && (
            <div className={styles.detailRow}>
              <span className={styles.detailLabel}>Due Date</span>
              <span className={styles.detailValue}>{toManilaDay(row.deadline) || '—'}</span>
            </div>
          )}
          <div className={styles.approverRow}>
            <strong style={{ color: '#0F172A' }}>
              {reviewerRoleLabel} · {reviewerName}
            </strong>
            <div style={{ textAlign: 'right', color: '#475569' }}>
              {row.status === 'APPROVED' && (
                <div>
                  Approved: {toManilaDay(row.midtermTos?.approvedAt || row.midtermTos?.submittedAt) || '—'}
                </div>
              )}
              {row.status === 'RETURNED' && (
                <>
                  <div style={{ color: '#B45309', fontWeight: 600 }}>
                    Returned: {toManilaDay(row.midtermTos?.returnedAt || row.midtermTos?.submittedAt) || '—'}
                  </div>
                  {row.midtermOpenComments > 0 && (
                    <div>
                      {row.midtermOpenComments} open{' '}
                      {row.midtermOpenComments === 1 ? 'comment' : 'comments'}
                    </div>
                  )}
                </>
              )}
              {row.status === 'PENDING' && <div>Pending review</div>}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

export default function MobileInstructorDashboardPage() {
  const navigate = useNavigate();
  const { activeTerm, currentPeriod } = usePeriod();
  const termFilter = useTermFilter();
  const { user } = useCurrentUser();

  const currentYear = new Date().getFullYear();
  const selectedYear = termFilter.year || String(currentYear);
  const selectedSem = termFilter.sem || '1st Sem';
  const isPastTerm = termFilter.isPastTerm;

  // Dashboard summary (active term LP assignments)
  const [summary, setSummary] = useState({
    currentTerm: null,
    counts: { total: 0, draft: 0, pending: 0, returned: 0, approved: 0 },
    assignments: [],
  });
  const [summaryLoading, setSummaryLoading] = useState(true);

  // Past-term LP assignments
  const [pastLpRows, setPastLpRows] = useState(null);
  const [pastLpLoading, setPastLpLoading] = useState(false);
  const [lpStatus, setLpStatus] = useState('DRAFT');

  // Midterm TOS assignments
  const [tosRows, setTosRows] = useState([]);
  const [tosLoading, setTosLoading] = useState(true);
  const [tosStatus, setTosStatus] = useState('DRAFT');

  // Shared export modal state (handles both LP and TOS exports)
  const [exportModal, setExportModal] = useState({ open: false, loading: false, file: null, kind: 'Syllabus' });
  const [exportingLpId, setExportingLpId] = useState(null);
  const [exportingTosId, setExportingTosId] = useState(null);
  const exportFileRef = useRef(null);
  exportFileRef.current = exportModal.file;

  useEffect(() => () => {
    if (exportFileRef.current) {
      if (exportFileRef.current.documents) revokeExportFiles(exportFileRef.current);
      else if (exportFileRef.current.file_url) URL.revokeObjectURL(exportFileRef.current.file_url);
    }
  }, []);

  const closeExportSheet = () => {
    if (exportModal.file) {
      if (exportModal.file.documents) revokeExportFiles(exportModal.file);
      else if (exportModal.file.file_url) URL.revokeObjectURL(exportModal.file.file_url);
    }
    setExportModal({ open: false, loading: false, file: null, kind: 'Syllabus' });
  };

  useEffect(() => {
    let mounted = true;
    setSummaryLoading(true);
    const stakeholderParam = user?.id ? `?stakeholder=${encodeURIComponent(user.id)}` : '';
    fetchJson(`/api/dashboard/summary${stakeholderParam}`)
      .then((data) => {
        if (!mounted || !data) return;
        setSummary({
          currentTerm: data.currentTerm || null,
          counts: data.counts || { total: 0, draft: 0, pending: 0, returned: 0, approved: 0 },
          assignments: data.assignments || [],
        });
      })
      .catch((err) => console.error('Dashboard summary error:', err))
      .finally(() => {
        if (mounted) setSummaryLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [user?.id]);

  useEffect(() => {
    if (isPastTerm) {
      setLpStatus('APPROVED');
      setTosStatus('APPROVED');
    } else {
      setLpStatus('DRAFT');
      setTosStatus('DRAFT');
    }
  }, [selectedYear, selectedSem, isPastTerm]);

  useEffect(() => {
    if (!isPastTerm) {
      setPastLpRows(null);
      return undefined;
    }
    let mounted = true;
    setPastLpLoading(true);
    const stakeholderParam = user?.id ? `&stakeholder=${encodeURIComponent(user.id)}` : '';
    fetchJson(
      `/api/assignments?year=${encodeURIComponent(selectedYear)}&semester=${encodeURIComponent(
        selectedSem
      )}${stakeholderParam}`
    )
      .then((data) => {
        if (!mounted) return;
        const rows = Array.isArray(data) ? data : data.data || data.rows || [];
        setPastLpRows(rows);
      })
      .catch(() => {
        if (mounted) setPastLpRows([]);
      })
      .finally(() => {
        if (mounted) setPastLpLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [selectedYear, selectedSem, user?.id, isPastTerm]);

  useEffect(() => {
    if (!currentPeriod?.id || !user?.id) {
      setTosLoading(false);
      return undefined;
    }
    let mounted = true;
    setTosLoading(true);
    fetchTosCourses({
      scope: 'instructor',
      academicPeriodId: currentPeriod.id,
      roleHeader: 'Instructor',
    })
      .then((data) => {
        if (mounted) setTosRows(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (mounted) setTosRows([]);
      })
      .finally(() => {
        if (mounted) setTosLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [currentPeriod?.id, user?.id]);

  // Derived LP lists
  const rawLpRows = !isPastTerm ? summary.assignments : pastLpRows || [];
  const activeLpRows = isPastTerm
    ? rawLpRows.filter((r) => String(computeOverallStatus(r)).toUpperCase() === 'APPROVED')
    : rawLpRows;
  const lpLoading = !isPastTerm ? summaryLoading : pastLpLoading;
  const computedLpCounts = activeLpRows.reduce(
    (acc, r) => {
      const k = String(computeOverallStatus(r)).toLowerCase();
      if (acc[k] !== undefined) acc[k] += 1;
      acc.total += 1;
      return acc;
    },
    { total: 0, draft: 0, pending: 0, returned: 0, approved: 0 }
  );
  const lpCounts =
    !isPastTerm && typeof summary.counts?.total === 'number' ? summary.counts : computedLpCounts;
  const effectiveLpStatus = isPastTerm ? 'APPROVED' : lpStatus;
  const lpTabs = (
    isPastTerm
      ? [{ key: 'APPROVED', label: 'Approved', countKey: 'approved' }]
      : [
          { key: 'DRAFT', label: 'Draft', countKey: 'draft' },
          { key: 'PENDING', label: 'Pending', countKey: 'pending' },
          { key: 'RETURNED', label: 'Returned', countKey: 'returned' },
          { key: 'APPROVED', label: 'Approved', countKey: 'approved' },
        ]
  ).map((t) => ({ ...t, count: lpCounts[t.countKey] ?? 0 }));
  const filteredLpRows = activeLpRows.filter(
    (r) => String(computeOverallStatus(r)).toUpperCase() === effectiveLpStatus
  );

  // Derived TOS lists
  const normalizedTos = tosRows.map((c) => {
    const tos = c.midtermTos;
    const status = String(tos?.status || 'draft').toUpperCase();
    const locked = Boolean(c.midtermLock?.locked);
    const lockReason = c.midtermLock?.reason || 'Locked: Learning Plan not approved';
    const dateVal =
      status === 'APPROVED'
        ? tos?.approvedAt || c.dateAssigned
        : status === 'RETURNED'
          ? tos?.returnedAt || tos?.submittedAt || c.dateAssigned
          : status === 'PENDING'
            ? tos?.submittedAt || c.dateAssigned
            : c.dateAssigned || c.updatedAt;
    const deadline = c.midtermDeadline || tos?.deadline || null;
    const overdueAt = c.midtermOverdueAt || tos?.overdueAt || c.midtermExamDate || tos?.examDate;
    return {
      ...c,
      status,
      locked,
      lockReason,
      deadline,
      deadlineDate: toManilaDay(deadline),
      isOverdue: !locked && isTosOverdue(overdueAt, status.toLowerCase()),
      displayDate: toManilaDay(dateVal) || '—',
    };
  });
  const tosCounts = normalizedTos.reduce(
    (acc, r) => {
      if (acc[r.status] !== undefined) acc[r.status] += 1;
      acc.total += 1;
      return acc;
    },
    { total: 0, DRAFT: 0, PENDING: 0, RETURNED: 0, APPROVED: 0 }
  );
  const effectiveTosStatus = isPastTerm ? 'APPROVED' : tosStatus;
  const tosTabs = isPastTerm
    ? [{ key: 'APPROVED', label: 'Approved', count: tosCounts.APPROVED }]
    : [
        { key: 'DRAFT', label: 'Draft', count: tosCounts.DRAFT },
        { key: 'PENDING', label: 'Pending', count: tosCounts.PENDING },
        { key: 'RETURNED', label: 'Returned', count: tosCounts.RETURNED },
        { key: 'APPROVED', label: 'Approved', count: tosCounts.APPROVED },
      ];
  const filteredTosRows = normalizedTos.filter((r) => r.status === effectiveTosStatus);

  const handleExportLp = async (row) => {
    if (exportingLpId !== null) return;
    const pcId = getOfferingID(row);
    const revNum = getRevNum(row);
    const code = getCode(row);
    setExportingLpId(pcId);
    setExportModal({ open: true, loading: true, file: { title: `${code} — ${getName(row)}` }, kind: 'Syllabus' });
    try {
      const logoUrl = new URL(unclogo, window.location.origin).href;
      const file = await buildSyllabusExportFile({ pcId, revNum, code, workflow: null, logoUrl });
      setExportModal({
        open: true,
        loading: false,
        kind: 'Syllabus',
        file: {
          ...file,
          instructor_name:
            file.instructor_name !== '—' ? file.instructor_name : row.instructor_name || user?.name || '—',
          course_name: file.course_name || getName(row),
          submission_date: file.submission_date || row.date_submitted || null,
        },
      });
    } catch (err) {
      closeExportSheet();
      mobileToast(apiErrorMessage(err, 'Could not export learning plan.'), 'error');
    } finally {
      setExportingLpId(null);
    }
  };

  const handleExportTos = async (row) => {
    if (exportingTosId !== null) return;
    setExportingTosId(row.pcOfferingId);
    setExportModal({
      open: true,
      loading: true,
      file: { title: `${row.code} — ${row.name}` },
      kind: 'Table of Specifications',
    });
    try {
      const tos = row.midtermTos;
      const file = await buildTosExportFiles({
        row,
        pcOfferingId: row.pcOfferingId,
        courseCode: row.code,
        courseName: row.name,
        period: 'Midterm',
        semester: row.semester || currentPeriod?.semester || '1st Semester',
        schoolYear: row.schoolYear || currentPeriod?.school_year || '',
        yearLevel: row.yearLevel,
        instructorName: row.instructor || user?.name,
        approverName: row.reviewerName,
        submittedAt: tos?.submittedAt,
        approvedAt: tos?.approvedAt,
      });
      setExportModal({
        open: true,
        loading: false,
        kind: 'Table of Specifications',
        file,
      });
    } catch (err) {
      closeExportSheet();
      mobileToast(err?.message || 'Failed to export TOS.', 'error');
    } finally {
      setExportingTosId(null);
    }
  };

  const openTosWorkspace = (row) => {
    navigate(`/instructor/tos/${row.pcOfferingId}?period=Midterm`, {
      state: {
        pcOfferingId: row.pcOfferingId,
        courseCode: row.code,
        courseName: row.name,
        tosStatus: row.status.toLowerCase(),
        examType: 'Midterm',
        schoolYear: row.schoolYear,
        semester: row.semester,
        isPastTerm,
        role: 'instructor',
      },
    });
  };

  return (
    <MobileShell
      title="Dashboard"
      topBarTitle="Dashboard"
      subtitle="Overview of the current academic term and your assigned course offerings."
    >
      <div className={styles.pageStack}>
        <MobileCurrentTermCard
          term={activeTerm || summary.currentTerm}
          loading={summaryLoading && !activeTerm}
        />

        <MobileTermPicker fullWidth />

        {/* Section 1: Assigned Learning Plans */}
        <section className={styles.sectionBlock} aria-label="Assigned Learning Plans">
          <div className={styles.panelHeader}>
            <div className={styles.panelTitleWrap}>
              <FileText size={18} color="#C81E1E" aria-hidden="true" />
              <h2 className={styles.panelTitle}>Assigned Learning Plans</h2>
              <span className={styles.countChip}>{lpCounts.total ?? activeLpRows.length}</span>
            </div>
            <Link to="/instructor/assigned-courses" className={styles.linkBtn}>
              <span>View all</span>
              <ChevronRight size={15} aria-hidden="true" />
            </Link>
          </div>

          <div className={styles.scrollTabRail} role="tablist" aria-label="Learning plan status">
            {lpTabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={effectiveLpStatus === t.key}
                className={`${styles.filterPill} ${
                  effectiveLpStatus === t.key ? styles.filterPillActive : ''
                }`}
                onClick={() => setLpStatus(t.key)}
              >
                <span>{t.label}</span>
                <span className={styles.pillCount}>{t.count}</span>
              </button>
            ))}
          </div>

          {lpLoading ? (
            <MCardSkeleton count={2} />
          ) : filteredLpRows.length === 0 ? (
            <div className={styles.stateCard} role="status">
              <p className={styles.stateText}>
                No {lpTabs.find((t) => t.key === effectiveLpStatus)?.label || effectiveLpStatus}{' '}
                learning plans found for {selectedYear} - {Number(selectedYear) + 1} ({selectedSem}).
              </p>
            </div>
          ) : (
            <div className={styles.cardGrid}>
              {filteredLpRows.map((row, idx) => (
                <DashboardLpCard
                  key={row.co_assign_id || getOfferingID(row) || idx}
                  row={row}
                  selectedStatus={effectiveLpStatus}
                  fallbackTerm={termFilter.period}
                  onExport={handleExportLp}
                  exportingId={exportingLpId}
                />
              ))}
            </div>
          )}
        </section>

        {/* Section 2: Assigned Table of Specifications */}
        <section className={styles.sectionBlock} aria-label="Assigned Table of Specifications">
          <div className={styles.panelHeader}>
            <div className={styles.panelTitleWrap}>
              <Table2 size={18} color="#C81E1E" aria-hidden="true" />
              <h2 className={styles.panelTitle}>Assigned TOS</h2>
              <span className={styles.countChip}>
                {isPastTerm ? tosCounts.APPROVED : tosCounts.total}
              </span>
            </div>
            <button
              type="button"
              className={styles.linkBtn}
              onClick={() =>
                navigate('/instructor/assigned-tos', {
                  state: { initialStatus: effectiveTosStatus.toLowerCase() },
                })
              }
            >
              <span>View all</span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>

          <div className={styles.scrollTabRail} role="tablist" aria-label="TOS status">
            {tosTabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={effectiveTosStatus === t.key}
                className={`${styles.filterPill} ${
                  effectiveTosStatus === t.key ? styles.filterPillActive : ''
                }`}
                onClick={() => setTosStatus(t.key)}
              >
                <span>{t.label}</span>
                <span className={styles.pillCount}>{t.count}</span>
              </button>
            ))}
          </div>

          {tosLoading ? (
            <MCardSkeleton count={2} />
          ) : filteredTosRows.length === 0 ? (
            <div className={styles.stateCard} role="status">
              <p className={styles.stateText}>
                No {(tosTabs.find((t) => t.key === effectiveTosStatus)?.label || effectiveTosStatus).toLowerCase()}{' '}
                TOS found for {selectedYear} - {Number(selectedYear) + 1} ({selectedSem}).
              </p>
            </div>
          ) : (
            <div className={styles.cardGrid}>
              {filteredTosRows.map((row) => (
                <DashboardTosCard
                  key={row.pcOfferingId}
                  row={row}
                  onOpen={openTosWorkspace}
                  onExport={handleExportTos}
                  exportingId={exportingTosId}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      <MobileExportDocumentSheet
        open={exportModal.open}
        loading={exportModal.loading}
        file={exportModal.file}
        kind={exportModal.kind}
        onClose={closeExportSheet}
      />
    </MobileShell>
  );
}
