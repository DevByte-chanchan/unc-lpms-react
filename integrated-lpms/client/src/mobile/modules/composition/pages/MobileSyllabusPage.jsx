import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  MessageSquare,
  MoreVertical,
  Send,
} from 'lucide-react';
import { fetchJson } from '../../../../modules/composition/utils/api.js';
import { shortDate } from '../../../../shared/table/DataTable.jsx';
import { isDueToday, isLearningPlanOverdue } from '../../../../shared/deadlines.js';
import { buildSyllabusExportFile } from '../../../../modules/submissions/utils/exportSyllabus.js';
import { apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import unclogo from '../../../../modules/submissions/assets/unclogo.png';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MBone, MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import { MobileExportDocumentSheet } from '../../../components/MobileExportDocumentSheet.jsx';
import { MobileCourseDetailsSection } from '../components/MobileCourseDetailsSection.jsx';
import { MobileOutcomeAlignmentSection } from '../components/MobileOutcomeAlignmentSection.jsx';
import { MobileILOsBoardSection } from '../components/MobileILOsBoardSection.jsx';
import { MobileCourseCoverageReadOnly } from '../components/MobileCourseCoverageReadOnly.jsx';
import { MobileReferenceSummarySection } from '../components/MobileReferenceSummarySection.jsx';
import { MobileCriteriaForGradingSection } from '../components/MobileCriteriaForGradingSection.jsx';
import {
  MobileRevisionsSheet,
  MobileSyllabusPreviewSheet,
} from '../components/MobileSyllabusModals.jsx';
import styles from '../styles/CompositionMobile.module.css';

export default function MobileSyllabusPage() {
  const { status, revNum: revisionNum, pcId: offeringID } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const defaultSection =
    status === 'returned' ? 'Intended Learning Outcomes' : 'Course Details';
  const selectedSection = searchParams.get('section') || defaultSection;
  const isEditableStatus = status === 'draft' || status === 'returned';
  const isDraftCoverage =
    status === 'draft' && selectedSection === 'Intended Learning Outcomes';

  const [courseInfoLoading, setCourseInfoLoading] = useState(
    Boolean(offeringID && revisionNum)
  );
  const [courseInfo, setCourseInfo] = useState({
    code: '',
    name: '',
    deadline: null,
    deadlineDate: null,
    classesStartDate: null,
    overdueDate: null,
    overdueAt: null,
    approvedAt: null,
  });

  const [weeklyValidation, setWeeklyValidation] = useState({
    loading: isEditableStatus,
    data: null,
    error: null,
  });

  const [moreOpen, setMoreOpen] = useState(false);
  const [readinessOpen, setReadinessOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [suggestionsSheet, setSuggestionsSheet] = useState({
    open: false,
    loading: false,
    data: [],
  });
  const [infoSheet, setInfoSheet] = useState({
    open: false,
    loading: false,
    title: '',
    message: '',
  });
  const [importAllSheet, setImportAllSheet] = useState({
    open: false,
    importing: false,
    error: '',
  });
  const [iloRefreshKey, setIloRefreshKey] = useState(0);

  // 4-phase Submit flow: IDLE | CHECKING | CONFIRM | SUBMITTING | DONE
  const [submitPhase, setSubmitPhase] = useState('IDLE');
  const [submitCheck, setSubmitCheck] = useState(null);

  // Approved Export sheet
  const [exportModal, setExportModal] = useState({ open: false, loading: false, file: null });
  const [exportingPdf, setExportingPdf] = useState(false);
  const exportFileRef = useRef(null);
  exportFileRef.current = exportModal.file;

  useEffect(() => () => {
    if (exportFileRef.current?.file_url) {
      URL.revokeObjectURL(exportFileRef.current.file_url);
    }
  }, []);

  const closeExportSheet = () => {
    if (exportModal.file?.file_url) URL.revokeObjectURL(exportModal.file.file_url);
    setExportModal({ open: false, loading: false, file: null });
  };

  useEffect(() => {
    if (!offeringID || !revisionNum) {
      setCourseInfoLoading(false);
      return undefined;
    }
    let mounted = true;
    setCourseInfoLoading(true);
    fetchJson(`/api/course-details/${offeringID}/${revisionNum}`)
      .then((data) => {
        if (!mounted) return;
        setCourseInfo({
          code: data?.code ?? '',
          name: data?.name ?? '',
          deadline: data?.deadline ?? null,
          deadlineDate: data?.deadlineDate ?? null,
          classesStartDate: data?.classesStartDate ?? null,
          overdueDate: data?.overdueDate ?? null,
          overdueAt: data?.overdueAt ?? null,
          approvedAt: data?.approvedAt ?? null,
        });
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setCourseInfoLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [offeringID, revisionNum]);

  const fetchWeeklyValidation = useCallback(async () => {
    if (!offeringID || !revisionNum || !isEditableStatus) {
      setWeeklyValidation({ loading: false, data: null, error: null });
      return;
    }
    setWeeklyValidation((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const data = await fetchJson(
        `/api/courses/${offeringID}/${revisionNum}/weekly-validation`
      );
      setWeeklyValidation({ loading: false, data, error: null });
    } catch (err) {
      setWeeklyValidation({
        loading: false,
        data: null,
        error: err?.message || 'Unable to verify weekly content validity.',
      });
    }
  }, [offeringID, revisionNum, isEditableStatus]);

  useEffect(() => {
    fetchWeeklyValidation();
  }, [fetchWeeklyValidation, selectedSection]);

  useEffect(() => {
    if (!isEditableStatus) return undefined;
    const onFocus = () => fetchWeeklyValidation();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [fetchWeeklyValidation, isEditableStatus]);

  const invalidSlicesCount = Number(weeklyValidation.data?.invalidSlicesCount || 0);
  const totalSlices = Number(weeklyValidation.data?.totalSlices || 0);
  const unresolvedCommentCount =
    status === 'returned' ? Number(weeklyValidation.data?.unresolvedCommentCount || 0) : 0;
  const isWeeklyContentValid =
    Boolean(weeklyValidation.data?.allValid) && unresolvedCommentCount === 0;
  const isSubmitDisabled = weeklyValidation.loading || !isWeeklyContentValid;

  const statusLabel = status
    ? String(status).charAt(0).toUpperCase() + String(status).slice(1)
    : '';
  const isPlanApproved =
    String(status || '').toLowerCase() === 'approved' || Boolean(courseInfo.approvedAt);
  const isPlanOverdue = isLearningPlanOverdue(courseInfo, isPlanApproved);
  const isPlanDueToday = isDueToday(
    courseInfo.deadline || courseInfo.deadlineDate,
    isPlanApproved
  );
  const planDueLabel = courseInfo.deadlineDate ? shortDate(courseInfo.deadlineDate) : '';
  const classesStartLabel = courseInfo.classesStartDate
    ? shortDate(courseInfo.classesStartDate)
    : '';

  const sectionTabs = [
    { value: 'Course Details', label: 'Course Details' },
    { value: 'Course and Program Outcome Alignment', label: 'Outcome Alignment' },
    ...(status === 'approved' || status === 'pending'
      ? [
          { value: 'Course Coverage', label: 'Course Coverage' },
          { value: 'References Summary', label: 'References' },
        ]
      : []),
    ...(status === 'draft' || status === 'returned'
      ? [{ value: 'Intended Learning Outcomes', label: 'Course Coverage' }]
      : []),
    { value: 'Criteria for Grading', label: 'Criteria for Grading' },
  ];

  const handleExportPdf = async () => {
    if (exportingPdf || !offeringID) return;
    setExportingPdf(true);
    setExportModal({
      open: true,
      loading: true,
      file: { title: `${courseInfo.code || offeringID} — ${courseInfo.name || 'Learning Plan'}` },
    });
    try {
      const logoUrl = new URL(unclogo, window.location.origin).href;
      const file = await buildSyllabusExportFile({
        pcId: offeringID,
        revNum: revisionNum || 1,
        code: courseInfo.code || String(offeringID),
        workflow: null,
        logoUrl,
      });
      setExportModal({
        open: true,
        loading: false,
        file: { ...file, course_name: file.course_name || courseInfo.name || '' },
      });
    } catch (err) {
      closeExportSheet();
      mobileToast(apiErrorMessage(err, 'The learning plan could not be exported.'), 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleRevisionsClick = async () => {
    setMoreOpen(false);
    if (Number(revisionNum || 1) > 1) {
      setRevisionsOpen(true);
      return;
    }
    setInfoSheet({ open: true, loading: true, title: 'Revisions', message: '' });
    try {
      const res = await fetchJson(`/api/revisions/${offeringID}`);
      const list = Array.isArray(res?.revisions) ? res.revisions : [];
      if (list.length > 1) {
        setInfoSheet({ open: false, loading: false, title: '', message: '' });
        setRevisionsOpen(true);
      } else {
        setInfoSheet({
          open: true,
          loading: false,
          title: 'Revisions',
          message: 'This learning plan has no revisions yet. It is the first submission.',
        });
      }
    } catch {
      setInfoSheet({
        open: true,
        loading: false,
        title: 'Revisions',
        message: 'This learning plan has no revisions yet. It is the first submission.',
      });
    }
  };

  const handleSuggestionsClick = async () => {
    setMoreOpen(false);
    setSuggestionsSheet({ open: true, loading: true, data: [] });
    try {
      const res = await fetchJson(`/api/comments/suggestions/${offeringID}`);
      const suggestions = Array.isArray(res?.suggestions) ? res.suggestions : [];
      setSuggestionsSheet({ open: true, loading: false, data: suggestions });
    } catch {
      setSuggestionsSheet({ open: true, loading: false, data: [] });
    }
  };

  const handleConfirmImportAll = async () => {
    if (importAllSheet.importing) return;
    setImportAllSheet((prev) => ({ ...prev, importing: true, error: '' }));
    try {
      const res = await fetchJson(
        `/api/courses/${offeringID}/${revisionNum}/import-previous-all-weeks`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        }
      );
      setImportAllSheet({ open: false, importing: false, error: '' });
      setIloRefreshKey((k) => k + 1);
      await fetchWeeklyValidation();
      setInfoSheet({
        open: true,
        loading: false,
        title: 'Previous Term Contents Imported',
        message:
          res?.message ||
          'Previous term weekly contents have been imported to all weeks.',
      });
    } catch (err) {
      setImportAllSheet((prev) => ({
        ...prev,
        importing: false,
        error: err?.message || 'Failed to import previous term weekly contents.',
      }));
    }
  };

  const handleSubmitTap = async () => {
    if (isSubmitDisabled) {
      setReadinessOpen(true);
      return;
    }
    setSubmitCheck(null);
    setSubmitPhase('CHECKING');
    const checkRes = await fetchJson(`/api/assignments/${offeringID}/submit-check`).catch(
      () => null
    );
    setSubmitCheck(checkRes);
    setSubmitPhase('CONFIRM');
  };

  const executeFinalSubmission = async () => {
    setSubmitPhase('SUBMITTING');
    try {
      await fetchJson(`/api/submit-learning-plan/${offeringID}/${revisionNum}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      setSubmitPhase('DONE');
    } catch (err) {
      setSubmitPhase('IDLE');
      mobileToast(err?.message || 'Failed to submit the learning plan.', 'error');
    }
  };

  const statusPillClass =
    status === 'approved'
      ? styles.pillApproved
      : status === 'returned'
        ? styles.pillReturned
        : status === 'pending'
          ? styles.pillPending
          : styles.pillDraft;

  const blockers = submitCheck?.blockers || [];
  const allGroups = Array.isArray(weeklyValidation.data?.groups)
    ? weeklyValidation.data.groups
    : [];
  const orientGroup = allGroups.find((g) => g.isOrientation);
  const coGroups = allGroups.filter((g) => !g.isOrientation);
  const orientWeek = orientGroup?.weeks?.[0] || null;
  const readySlices = Math.max(0, totalSlices - invalidSlicesCount);

  return (
    <MobileShell
      bleed
      hideBottomNav
      topBarTitle={courseInfo.code || 'Learning Plan'}
      onBack={() => navigate('/instructor/assigned-courses')}
      backLabel="Back to Assigned Learning Plans"
      headerRight={
        <button
          type="button"
          className={styles.iconBtn}
          style={{ border: 'none', background: 'transparent' }}
          onClick={() => setMoreOpen(true)}
          aria-label="More options"
        >
          <MoreVertical size={20} aria-hidden="true" />
        </button>
      }
    >
      {/* Sticky Workspace Header: Identity, Status Pills & Section Tab Rail */}
      <div className={styles.workspaceStickyTop}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          {courseInfoLoading && !courseInfo.code && !courseInfo.name ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <MBone width="35%" height={18} />
              <MBone width="75%" height={15} />
            </div>
          ) : (
            <>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#0F172A', lineHeight: 1.3 }}>
                {courseInfo.code}
                {courseInfo.code && courseInfo.name ? ' — ' : ''}
                {courseInfo.name}
              </div>
              <div className={styles.chipRow}>
                {statusLabel && (
                  <span className={`${styles.pill} ${statusPillClass}`}>{statusLabel}</span>
                )}
                {!isPlanApproved && isPlanOverdue && (
                  <span className={`${styles.pill} ${styles.pillOverdue}`}>
                    <AlertTriangle size={12} aria-hidden="true" />
                    <span>
                      {classesStartLabel ? `Overdue · Started ${classesStartLabel}` : 'Overdue'}
                    </span>
                  </span>
                )}
                {!isPlanApproved && !isPlanOverdue && planDueLabel && (
                  <span
                    className={`${styles.pill} ${
                      isPlanDueToday ? styles.pillDueToday : styles.pillDue
                    }`}
                  >
                    <Clock size={12} aria-hidden="true" />
                    <span>
                      {isPlanDueToday ? `Submit today · ${planDueLabel}` : `Due ${planDueLabel}`}
                    </span>
                  </span>
                )}
                {isEditableStatus && !weeklyValidation.loading && totalSlices > 0 && (
                  <button
                    type="button"
                    onClick={() => setReadinessOpen(true)}
                    className={`${styles.pill} ${
                      isWeeklyContentValid ? styles.pillApproved : styles.pillOverdue
                    }`}
                    style={{ cursor: 'pointer', fontFamily: 'inherit' }}
                  >
                    {readySlices}/{totalSlices} slices ready
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <div className={styles.scrollTabRail} role="tablist" aria-label="Learning plan section">
          {sectionTabs.map((tab) => {
            const active = selectedSection === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                className={`${styles.filterPill} ${active ? styles.filterPillActive : ''}`}
                onClick={() => setSearchParams({ section: tab.value })}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Dynamic Section Body */}
      <div
        className={`${styles.workspaceBody} ${
          isEditableStatus || isPlanApproved ? styles.workspaceBodyWithBar : ''
        }`}
      >
        {selectedSection === 'Course Details' && (
          <MobileCourseDetailsSection
            offeringID={offeringID}
            revisionNum={revisionNum}
            fetchJson={fetchJson}
            isReadOnly={!isEditableStatus}
          />
        )}

        {selectedSection === 'Course and Program Outcome Alignment' && (
          <MobileOutcomeAlignmentSection
            offeringID={offeringID}
            revisionNum={revisionNum}
            fetchJson={fetchJson}
            isReadOnly={!isEditableStatus}
          />
        )}

        {selectedSection === 'Intended Learning Outcomes' && (
          <MobileILOsBoardSection
            key={iloRefreshKey}
            offeringID={offeringID}
            revisionNum={revisionNum}
            status={status}
            fetchJson={fetchJson}
          />
        )}

        {selectedSection === 'Criteria for Grading' && (
          <MobileCriteriaForGradingSection
            offeringID={offeringID}
            revisionNum={revisionNum}
            fetchJson={fetchJson}
            isReadOnly={!isEditableStatus}
          />
        )}

        {selectedSection === 'Course Coverage' && (
          <MobileCourseCoverageReadOnly
            offeringID={offeringID}
            revisionNum={revisionNum}
            status={status}
            fetchJson={fetchJson}
          />
        )}

        {selectedSection === 'References Summary' && (
          <MobileReferenceSummarySection
            offeringID={offeringID}
            revisionNum={revisionNum}
            status={status}
            fetchJson={fetchJson}
          />
        )}
      </div>

      {/* Sticky Bottom Action Bar */}
      {(isEditableStatus || isPlanApproved) && (
        <div className={styles.stickyBottomBar}>
          {isPlanApproved ? (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
              disabled={exportingPdf}
              onClick={handleExportPdf}
            >
              {exportingPdf ? (
                <MShimmerBar inline width={26} label="Exporting…" />
              ) : (
                <Download size={16} aria-hidden="true" />
              )}
              <span>{exportingPdf ? 'Exporting PDF…' : 'Export Official PDF'}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
                onClick={() => setPreviewOpen(true)}
              >
                <Eye size={16} aria-hidden="true" />
                <span>Preview</span>
              </button>
              <button
                type="button"
                className={`${styles.btn} ${
                  isSubmitDisabled ? styles.btnSecondary : styles.btnCrimson
                } ${styles.btnFlex}`}
                aria-disabled={isSubmitDisabled}
                onClick={handleSubmitTap}
              >
                {isSubmitDisabled ? (
                  <AlertCircle size={16} aria-hidden="true" />
                ) : (
                  <Send size={16} aria-hidden="true" />
                )}
                <span>{isSubmitDisabled ? 'Submit (Incomplete)' : 'Submit Plan'}</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* More Tools BottomSheet */}
      <BottomSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="More Tools"
        subtitle={courseInfo.code || 'Learning Plan'}
      >
        <div className={styles.menuList}>
          <button type="button" className={styles.menuItemBtn} onClick={handleSuggestionsClick}>
            <span className={styles.menuItemIcon}>
              <MessageSquare size={18} aria-hidden="true" />
            </span>
            <span className={styles.menuItemText}>
              <span className={styles.menuItemTitle}>Future Suggestions</span>
              <span className={styles.menuItemSub}>Industry consultant feedback for upcoming terms</span>
            </span>
          </button>

          <button type="button" className={styles.menuItemBtn} onClick={handleRevisionsClick}>
            <span className={styles.menuItemIcon}>
              <Clock size={18} aria-hidden="true" />
            </span>
            <span className={styles.menuItemText}>
              <span className={styles.menuItemTitle}>Revisions</span>
              <span className={styles.menuItemSub}>Compare saved snapshots &amp; workflow logs</span>
            </span>
          </button>

          {isDraftCoverage && (
            <button
              type="button"
              className={styles.menuItemBtn}
              disabled={!weeklyValidation.data?.hasPreviousTerm}
              onClick={() => {
                setMoreOpen(false);
                setImportAllSheet({ open: true, importing: false, error: '' });
              }}
            >
              <span className={styles.menuItemIcon}>
                <Download size={18} aria-hidden="true" />
              </span>
              <span className={styles.menuItemText}>
                <span className={styles.menuItemTitle}>Import Previous Contents (DEV)</span>
                <span className={styles.menuItemSub}>
                  {weeklyValidation.data?.hasPreviousTerm
                    ? `Import ${
                        weeklyValidation.data?.previousSource?.termLabel || 'previous term'
                      } into all weeks`
                    : 'No previous term offering found for this course'}
                </span>
              </span>
            </button>
          )}
        </div>
      </BottomSheet>

      {/* Tappable Submit Requirements Sheet (Mobile replacement for desktop hover tooltip) */}
      <BottomSheet
        open={readinessOpen}
        onClose={() => setReadinessOpen(false)}
        title="Submit Requirements"
        subtitle="Complete all weekly slices before submitting"
        footer={
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
            onClick={() => setReadinessOpen(false)}
          >
            Close
          </button>
        }
      >
        <div className={styles.pageStack}>
          {weeklyValidation.loading ? (
            <MCardSkeleton count={2} />
          ) : weeklyValidation.error ? (
            <MobileAlert tone="error">{weeklyValidation.error}</MobileAlert>
          ) : (
            <>
              {totalSlices > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className={styles.panelHeader}>
                    <span style={{ fontSize: 14, fontWeight: 600, color: '#0F172A' }}>
                      Weekly Completion
                    </span>
                    <span
                      className={`${styles.pill} ${
                        invalidSlicesCount === 0 ? styles.pillApproved : styles.pillOverdue
                      }`}
                    >
                      {readySlices}/{totalSlices} ready
                    </span>
                  </div>
                  <div className={styles.progressTrack}>
                    <div
                      className={`${styles.progressFill} ${
                        invalidSlicesCount === 0 ? styles.progressFillGood : ''
                      }`}
                      style={{
                        width: `${Math.round((readySlices / totalSlices) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {orientGroup && orientWeek && (
                <button
                  type="button"
                  className={styles.menuItemBtn}
                  onClick={() => {
                    setReadinessOpen(false);
                    navigate(`/topics/form/${orientWeek.week_id}/${status}?orientation=true`);
                  }}
                >
                  <span className={styles.menuItemText}>
                    <span className={styles.menuItemTitle}>Course Orientation (W1)</span>
                    <span className={styles.menuItemSub}>
                      {orientWeek.isValid
                        ? 'Complete'
                        : Array.isArray(orientWeek.invalidColumns) &&
                            orientWeek.invalidColumns.length > 0
                          ? `Needs: ${orientWeek.invalidColumns.join(', ')}`
                          : 'Incomplete'}
                    </span>
                  </span>
                  <span
                    className={`${styles.pill} ${
                      orientWeek.isValid ? styles.pillApproved : styles.pillOverdue
                    }`}
                  >
                    {orientWeek.isValid ? 'Done' : 'Open'}
                  </span>
                </button>
              )}

              {coGroups.map((group) => {
                const weeksList = Array.isArray(group.weeks) ? group.weeks : [];
                const validCount = weeksList.filter((w) => w.isValid).length;
                const isDone = weeksList.length > 0 && validCount === weeksList.length;
                return (
                  <div
                    key={group.key}
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      background: '#F8FAFC',
                      border: `1px solid ${isDone ? '#BBF7D0' : '#FECACA'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div className={styles.panelHeader}>
                      <strong style={{ fontSize: 14, color: '#0F172A' }}>
                        {String(group.label || '').replace(/^CO\s+/i, 'CO ')}
                      </strong>
                      <span
                        className={`${styles.pill} ${
                          isDone ? styles.pillApproved : styles.pillOverdue
                        }`}
                      >
                        {validCount}/{weeksList.length}
                      </span>
                    </div>
                    <div className={styles.chipRow}>
                      {weeksList.map((w) => (
                        <button
                          key={w.week_id || w.weekNumber}
                          type="button"
                          onClick={() => {
                            setReadinessOpen(false);
                            navigate(`/topics/form/${w.week_id}/${status}`);
                          }}
                          className={`${styles.pill} ${
                            w.isValid ? styles.pillApproved : styles.pillOverdue
                          }`}
                          style={{ minHeight: 36, padding: '4px 12px', cursor: 'pointer', fontFamily: 'inherit' }}
                        >
                          W{w.weekNumber}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}

              {unresolvedCommentCount > 0 && (
                <MobileAlert tone="warning">
                  <strong>{unresolvedCommentCount}</strong> unresolved review{' '}
                  {unresolvedCommentCount === 1 ? 'comment' : 'comments'} must be addressed before
                  resubmitting.
                </MobileAlert>
              )}
            </>
          )}
        </div>
      </BottomSheet>

      {/* Future Suggestions Sheet */}
      <BottomSheet
        open={suggestionsSheet.open}
        onClose={() => setSuggestionsSheet({ open: false, loading: false, data: [] })}
        title="Future Suggestions"
        subtitle="Industry consultant recommendations for upcoming terms"
        footer={
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
            onClick={() => setSuggestionsSheet({ open: false, loading: false, data: [] })}
          >
            Close
          </button>
        }
      >
        {suggestionsSheet.loading ? (
          <MCardSkeleton count={2} />
        ) : suggestionsSheet.data.length === 0 ? (
          <div className={styles.stateCard}>
            <p className={styles.stateText}>This learning plan has no suggestions yet.</p>
          </div>
        ) : (
          <div className={styles.pageStack}>
            {suggestionsSheet.data.map((item) => (
              <div
                key={item.id}
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: '#F8FAFC',
                  border: '1px solid #E5E7EB',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div className={styles.panelHeader}>
                  <strong style={{ fontSize: 14, color: '#0F172A' }}>{item.commenterName}</strong>
                  <span style={{ fontSize: 12, color: '#64748B' }}>
                    {new Date(item.date).toLocaleDateString('en-US', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </span>
                </div>
                <span
                  className={`${styles.pill} ${styles.pillReturned}`}
                  style={{ alignSelf: 'flex-start' }}
                >
                  {item.commenterRole}
                </span>
                <div style={{ fontSize: 13, color: '#475569' }}>
                  <strong>Target:</strong> {item.targetTitle}{' '}
                  {item.weekNumber ? `(Week ${item.weekNumber})` : ''}
                </div>
                <div
                  style={{
                    fontSize: 14,
                    color: '#1E293B',
                    fontStyle: 'italic',
                    background: '#FFFFFF',
                    padding: '8px 10px',
                    borderRadius: 8,
                    borderLeft: '3px solid #F59E0B',
                  }}
                >
                  &ldquo;{item.message}&rdquo;
                </div>
              </div>
            ))}
          </div>
        )}
      </BottomSheet>

      {/* Info / Notice BottomSheet */}
      <BottomSheet
        open={infoSheet.open}
        onClose={() =>
          !infoSheet.loading && setInfoSheet({ open: false, loading: false, title: '', message: '' })
        }
        title={infoSheet.title || 'Notice'}
        footer={
          !infoSheet.loading ? (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
              onClick={() => setInfoSheet({ open: false, loading: false, title: '', message: '' })}
            >
              Close
            </button>
          ) : null
        }
      >
        {infoSheet.loading ? (
          <MShimmerBar label="Checking revisions…" />
        ) : (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
            {infoSheet.message}
          </p>
        )}
      </BottomSheet>

      {/* DEV Bulk Import Confirmation */}
      <MobileConfirmSheet
        open={importAllSheet.open}
        title="Import Previous Term Contents"
        tone="warning"
        confirmLabel="Confirm & Import All"
        busyLabel="Importing…"
        busy={importAllSheet.importing}
        onConfirm={handleConfirmImportAll}
        onCancel={() =>
          !importAllSheet.importing &&
          setImportAllSheet({ open: false, importing: false, error: '' })
        }
      >
        <div className={styles.pageStack}>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
            Import previous term weekly contents
            {weeklyValidation.data?.previousSource?.termLabel
              ? ` from ${weeklyValidation.data.previousSource.termLabel} (Rev ${weeklyValidation.data.previousSource.revision_number})`
              : ''}{' '}
            into <strong>all weeks</strong> (Course Orientation and Weeks 1–16)? Existing weekly
            contents will be replaced.
          </p>
          {importAllSheet.error && <MobileAlert tone="error">{importAllSheet.error}</MobileAlert>}
        </div>
      </MobileConfirmSheet>

      {/* 4-Phase Submit Flow Sheet */}
      <BottomSheet
        open={submitPhase !== 'IDLE'}
        onClose={() => {
          if (submitPhase === 'CONFIRM') setSubmitPhase('IDLE');
          else if (submitPhase === 'DONE') navigate('/instructor/assigned-courses');
        }}
        preventDismiss={submitPhase === 'CHECKING' || submitPhase === 'SUBMITTING'}
        title={
          submitPhase === 'CHECKING'
            ? 'Checking Readiness'
            : submitPhase === 'SUBMITTING'
              ? 'Submitting Learning Plan'
              : submitPhase === 'DONE'
                ? 'Learning Plan Submitted'
                : 'Submit Learning Plan'
        }
        footer={
          submitPhase === 'CONFIRM' ? (
            <div className={styles.sheetFooterRow}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
                onClick={() => setSubmitPhase('IDLE')}
              >
                {blockers.length > 0 ? 'Close' : 'Cancel'}
              </button>
              {blockers.length === 0 && (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnCrimson} ${styles.btnFlex}`}
                  onClick={executeFinalSubmission}
                >
                  Yes, Submit
                </button>
              )}
            </div>
          ) : submitPhase === 'DONE' ? (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
              onClick={() => navigate('/instructor/assigned-courses')}
            >
              Back to Assigned Learning Plans
            </button>
          ) : null
        }
      >
        {submitPhase === 'CHECKING' && (
          <MShimmerBar label="Checking submission readiness…" sublabel="Verifying grading & consultant requirements" />
        )}

        {submitPhase === 'CONFIRM' &&
          (blockers.length > 0 ? (
            <MobileAlert tone="error" title="This learning plan cannot be submitted yet">
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {blockers.map((b) => (
                  <li key={b} style={{ marginBottom: 4 }}>
                    {b}
                  </li>
                ))}
              </ul>
            </MobileAlert>
          ) : (
            <div className={styles.pageStack}>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
                Are you sure you want to finalize and submit this learning plan for review? You
                will no longer be able to edit it unless it is returned.
              </p>
              {submitCheck?.late && (
                <MobileAlert tone="error" title="Overdue submission">
                  This plan is {submitCheck.daysLate} day{submitCheck.daysLate === 1 ? '' : 's'}{' '}
                  late (due {submitCheck.dueDate}). You can still submit it; it is marked late and
                  your Program Head may issue a Notice to Explain.
                </MobileAlert>
              )}
            </div>
          ))}

        {submitPhase === 'SUBMITTING' && (
          <MShimmerBar
            label="Processing submission…"
            sublabel="Sending your learning plan for review"
          />
        )}

        {submitPhase === 'DONE' && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '8px 0', textAlign: 'center' }}>
            <CheckCircle2 size={44} color="#059669" aria-hidden="true" />
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
              Your learning plan has been sent for review. You&apos;ll be notified when it is
              approved or returned.
            </p>
          </div>
        )}
      </BottomSheet>

      <MobileSyllabusPreviewSheet
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        pcId={offeringID}
        revNum={revisionNum}
        status={status}
      />

      <MobileRevisionsSheet
        open={revisionsOpen}
        onClose={() => setRevisionsOpen(false)}
        pcId={offeringID}
        revNum={revisionNum}
        status={status}
      />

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
