import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Download,
  History,
  Lock,
  MessageSquare,
  MoreHorizontal,
  RotateCcw,
  Save,
  Send,
} from 'lucide-react';
import { useAuth } from '../../../../shared/AuthContext.jsx';
import {
  createComment,
  deleteComment,
  fetchAlignmentResults,
  fetchAttachments,
  fetchComments,
  fetchCourseWithStatus,
  fetchItems,
  fetchOutcomes,
  fetchStatus,
  resolveComment,
  saveItems,
  saveOutcomes,
  updateCourse,
  updateStatus,
} from '../../../../modules/tos-composition/services/api.js';
import {
  BLOOM_ORDER,
  buildPresetIloModes,
  distributeCoPointsByHours,
  distributeIloPointsByHoursAndPct,
  filterActiveModeItems,
  getAllowedCognitiveLevels,
  getIloEffectiveMode,
} from '../../../../modules/tos-composition/utils/bloomUtils.js';
import {
  encodeCommentType,
  normalizeAlignmentTag,
  parseCommentType,
} from '../../../../modules/tos-composition/utils/alignmentComment.js';
import {
  trimBlankMcChoices,
  validateBuilderItem,
  validateOutputAssessment,
} from '../../../../modules/tos-composition/utils/localAlignment.js';
import { buildTosExportFiles, revokeExportFiles } from '../../../../modules/tos-composition/utils/exportTos.js';
import { isTosOverdue } from '../../../../shared/deadlines.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { MobileExportDocumentSheet } from '../../../components/MobileExportDocumentSheet.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import MobileTosOverviewTab from '../components/MobileTosOverviewTab.jsx';
import MobileTosAssessmentsTab from '../components/MobileTosAssessmentsTab.jsx';
import MobileTosSummaryTab from '../components/MobileTosSummaryTab.jsx';
import MobileTosReportTab from '../components/MobileTosReportTab.jsx';
import {
  MobileTosAiSuggestSheet,
  MobileTosAttachmentSheet,
  MobileTosCommentsSheet,
  MobileTosHistorySheet,
  MobileTosOutputAiSheet,
  MobileTosSubmitPreviewSheet,
  MobileTosValidationSheet,
} from '../components/MobileTosModals.jsx';
import { fmtTosDate, formatPersonName, TOS_STATUS_LABELS } from '../utils/tosMobileHelpers.js';
import styles from '../styles/TosMobile.module.css';

let _wsUid = 0;
const nextUid = (prefix = 'w') => `${prefix}_${Date.now()}_${++_wsUid}`;

/**
 * Dedicated Mobile & Tablet TOS Studio shared cleanly across:
 *   - Instructor (`/instructor/tos/:pcOfferingId`)
 *   - Program Head (`/program-head/tos/:pcOfferingId`)
 *   - Dean (`/dean/tos/:pcOfferingId`)
 */
export default function MobileTosWorkspacePage({
  mode = 'instructor', // 'instructor' | 'program_head' | 'dean'
}) {
  const isReviewer = mode === 'program_head' || mode === 'dean';
  const isDean = mode === 'dean';
  const backRoute = isDean ? '/dean/tos' : isReviewer ? '/program-head/tos' : '/instructor/assigned-tos';

  const { pcOfferingId: rawOfferingId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user: authUser } = useAuth();

  const pcOfferingId = Number(rawOfferingId) || Number(location.state?.pcOfferingId) || null;
  const fromExamType = searchParams.get('period') || location.state?.examType || 'Midterm';

  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState(null);
  const [periodLock, setPeriodLock] = useState(null);
  const [isPastTerm, setIsPastTerm] = useState(false);

  const [courseCode, setCourseCode] = useState(location.state?.courseCode || '');
  const [courseName, setCourseName] = useState(location.state?.courseName || '');
  const [courseInstructor, setCourseInstructor] = useState('');
  const [courseReviewerRole, setCourseReviewerRole] = useState('');
  const [courseReviewerName, setCourseReviewerName] = useState('');
  const [courseDateAssigned, setCourseDateAssigned] = useState('');
  const [courseYearLevel, setCourseYearLevel] = useState('');
  const [semester, setSemester] = useState(location.state?.semester || '1st Semester');
  const [schoolYear, setSchoolYear] = useState(location.state?.schoolYear || '');
  const [deadline, setDeadline] = useState(null);
  const [overdueAt, setOverdueAt] = useState(null);

  const [effectiveStatus, setEffectiveStatus] = useState(location.state?.status || 'draft');
  const [returnCount, setReturnCount] = useState(location.state?.returnCount || 0);
  const [returnDates, setReturnDates] = useState([]);
  const [statusTimestamps, setStatusTimestamps] = useState({
    createdAt: null,
    submittedAt: null,
    returnedAt: null,
    approvedAt: null,
  });

  const [rows, setRows] = useState([]);
  const [outcomesLoaded, setOutcomesLoaded] = useState(false);
  const [tosTotalPoints, setTosTotalPoints] = useState('');
  const [tosTotalError, setTosTotalError] = useState('');
  const [assessmentName, setAssessmentName] = useState('');
  const [assessmentFormat, setAssessmentFormat] = useState('written');
  const [iloModes, setIloModes] = useState({});
  const [outputSpec, setOutputSpec] = useState({});

  const [questions, setQuestions] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [comments, setComments] = useState([]);
  const [alignmentByIlo, setAlignmentByIlo] = useState({});

  // Draft auto-save refs & state
  const [isDirty, setIsDirty] = useState(false);
  const [draftSaveState, setDraftSaveState] = useState('idle'); // idle | saving | saved | error
  const [autoSaveTick, setAutoSaveTick] = useState(0);
  const initialLoadSettledRef = useRef(false);
  const editSeqRef = useRef(0);
  const inFlightSaveRef = useRef(null);
  const draftTimerRef = useRef(null);
  const mountedRef = useRef(true);
  const iloLookupRef = useRef({});
  const outcomesLoadedRef = useRef(false);
  const itemsLoadedRef = useRef(false);

  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const questionsRef = useRef(questions);
  questionsRef.current = questions;
  const assessmentNameRef = useRef(assessmentName);
  assessmentNameRef.current = assessmentName;
  const assessmentFormatRef = useRef(assessmentFormat);
  assessmentFormatRef.current = assessmentFormat;
  const iloModesRef = useRef(iloModes);
  iloModesRef.current = iloModes;
  const outputSpecRef = useRef(outputSpec);
  outputSpecRef.current = outputSpec;
  const tosTotalErrorRef = useRef(tosTotalError);
  tosTotalErrorRef.current = tosTotalError;

  // Sheets & Modals state
  const [showCommentsSheet, setShowCommentsSheet] = useState(false);
  const [draftCommentSeed, setDraftCommentSeed] = useState(null);
  const [showValidationSheet, setShowValidationSheet] = useState(false);
  const [validationErrors, setValidationErrors] = useState({ outcomeOverview: [], assessmentMapping: [] });
  const [showSubmitPreview, setShowSubmitPreview] = useState(false);
  const [showHistorySheet, setShowHistorySheet] = useState(false);
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [aiSuggestCtx, setAiSuggestCtx] = useState(null);
  const [outputAiCtx, setOutputAiCtx] = useState(null);
  const [previewAttachment, setPreviewAttachment] = useState(null);

  const [showApproveConfirm, setShowApproveConfirm] = useState(false);
  const [showReturnConfirm, setShowReturnConfirm] = useState(false);
  const [reviewActionBusy, setReviewActionBusy] = useState(false);

  // Export sheet
  const [docFile, setDocFile] = useState(null);
  const [pendingDoc, setPendingDoc] = useState(null);
  const buildRef = useRef(0);
  const docFileRef = useRef(null);
  docFileRef.current = docFile;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
      revokeExportFiles(docFileRef.current);
    };
  }, []);

  /* ── Data Hydration ── */
  useEffect(() => {
    if (!pcOfferingId) return;
    let cancelled = false;
    initialLoadSettledRef.current = false;
    outcomesLoadedRef.current = false;
    itemsLoadedRef.current = false;
    setLoading(true);
    setAccessError(null);

    const pCourse = fetchCourseWithStatus(pcOfferingId).then((res) => {
      if (cancelled) return null;
      if (!res.ok) {
        if (res.status === 403 || res.status === 404) {
          setAccessError({
            status: res.status,
            message:
              res.error ||
              (res.status === 404
                ? 'This course offering could not be found.'
                : 'You do not have access to this Table of Specifications.'),
          });
        }
        return null;
      }
      const course = res.data;
      if (course?.code) setCourseCode(course.code);
      if (course?.name) setCourseName(course.name);
      if (course?.assessmentName) setAssessmentName(course.assessmentName);
      if (course?.instructor) setCourseInstructor(course.instructor);
      if (course?.dateAssigned) setCourseDateAssigned(course.dateAssigned);
      if (course?.reviewerRole) setCourseReviewerRole(course.reviewerRole);
      else if (course?.instructorIsProgramHead) setCourseReviewerRole('dean');
      if (course?.reviewerName) setCourseReviewerName(course.reviewerName);
      if (course?.yearLevel) setCourseYearLevel(course.yearLevel);
      if (course?.semester) setSemester(course.semester);
      if (course?.schoolYear) setSchoolYear(String(course.schoolYear));
      if (typeof course?.isPastTerm === 'boolean') setIsPastTerm(course.isPastTerm);

      const lock = fromExamType === 'Finals' ? course?.finalsLock : course?.midtermLock;
      setPeriodLock(lock?.locked ? lock : null);

      const periodTos = fromExamType === 'Finals' ? course?.finalsTos : course?.midtermTos;
      if (periodTos?.status) setEffectiveStatus(periodTos.status);
      else if (course?.tosStatus?.status) setEffectiveStatus(course.tosStatus.status);
      if (periodTos?.assessmentName) setAssessmentName(periodTos.assessmentName);
      if (periodTos?.assessmentFormat && fromExamType === 'Finals') setAssessmentFormat(periodTos.assessmentFormat);
      if (periodTos?.iloModes && typeof periodTos.iloModes === 'object') setIloModes(periodTos.iloModes);
      if (periodTos?.outputSpec && typeof periodTos.outputSpec === 'object') setOutputSpec(periodTos.outputSpec);
      if (periodTos?.reviewedByName) setCourseReviewerName(periodTos.reviewedByName);

      const dl = fromExamType === 'Finals' ? course?.finalsDeadline : course?.midtermDeadline;
      if (dl) setDeadline(dl);
      const ov =
        fromExamType === 'Finals'
          ? course?.finalsOverdueAt || periodTos?.overdueAt || course?.finalsExamDate || periodTos?.examDate
          : course?.midtermOverdueAt || periodTos?.overdueAt || course?.midtermExamDate || periodTos?.examDate;
      if (ov) setOverdueAt(ov);
      return course;
    }).catch(() => null);

    const pStatus = fetchStatus(pcOfferingId, fromExamType).then((s) => {
      if (cancelled || !s) return s;
      if (s.status) setEffectiveStatus(s.status);
      if (s.deadline) setDeadline(s.deadline);
      if (s.overdueAt || s.examDate) setOverdueAt(s.overdueAt || s.examDate);
      if (s.reviewedByName) setCourseReviewerName(s.reviewedByName);
      if (s.assessmentFormat && fromExamType === 'Finals') setAssessmentFormat(s.assessmentFormat);
      if (s.iloModes && typeof s.iloModes === 'object') setIloModes(s.iloModes);
      if (s.outputSpec && typeof s.outputSpec === 'object') setOutputSpec(s.outputSpec);
      setReturnCount(s.returnCount || 0);
      setStatusTimestamps({
        createdAt: s.created_at || s.createdAt || null,
        submittedAt: s.submittedAt || s.submitted_at || null,
        returnedAt: s.returnedAt || s.returned_at || null,
        approvedAt: s.approvedAt || s.approved_at || null,
      });
      try {
        setReturnDates(JSON.parse(s.returnDates || '[]'));
      } catch {
        setReturnDates([]);
      }
      return s;
    }).catch(() => null);

    const pOutcomes = Promise.all([fetchOutcomes(pcOfferingId, fromExamType), pStatus, pCourse])
      .then(([data, statusData, courseData]) => {
        if (cancelled) return;
        const safe = Array.isArray(data) ? data : [];
        const mapped = safe.map((o) => ({
          dbId: o.id,
          co: o.co,
          description: o.description || '',
          rawDescription: o.rawDescription || o.description || '',
          bloomLevel: o.bloomLevel || null,
          topics: o.topics && o.topics !== '[]' ? (() => { try { return JSON.parse(o.topics); } catch { return []; } })() : [],
          totalHours: (o.ilos || []).reduce((s, i) => s + (i.hours || 0), 0),
          totalPercentage: (o.ilos || []).reduce((s, i) => s + (i.percentage || 0), 0),
          totalPoints: (o.ilos || []).reduce((s, i) => s + (i.items || 0), 0),
          ilos: (o.ilos || []).map((ilo, idx) => ({
            id: `ILO${idx + 1}`,
            iloDbId: ilo.id,
            description: ilo.description || '',
            rawDescription: ilo.rawDescription || ilo.description || '',
            bloomLevel: ilo.bloomLevel || null,
            allowedCognitiveLevels:
              Array.isArray(ilo.allowedCognitiveLevels) && ilo.allowedCognitiveLevels.length > 0
                ? ilo.allowedCognitiveLevels
                : getAllowedCognitiveLevels(`ILO${idx + 1}`, ilo.rawDescription || ilo.description || ''),
            hours: ilo.hours || 0,
            percentage: ilo.percentage || 0,
            items: ilo.items || 0,
          })),
        }));

        let filtered = mapped;
        if (fromExamType === 'Midterm') filtered = mapped.filter((c) => c.co === 'CO1' || c.co === 'CO2');
        else if (fromExamType === 'Finals') filtered = mapped.filter((c) => c.co === 'CO3' || c.co === 'CO4');
        if (filtered.length === 0) filtered = mapped;

        const tosTotal = filtered.reduce((s, co) => s + co.totalPoints, 0);
        setTosTotalPoints(tosTotal > 0 ? tosTotal : '');

        const resolvedStatus = statusData?.status || location.state?.status || 'draft';
        const isLockedSnapshot = isReviewer || Boolean(courseData?.isPastTerm) || resolvedStatus === 'approved' || resolvedStatus === 'pending';
        const hasStoredPoints = tosTotal > 0 && filtered.every((co) => (co.ilos || []).every((ilo) => Number(ilo.items) > 0));

        let synced;
        if (isLockedSnapshot && hasStoredPoints) {
          synced = filtered;
        } else {
          const coSplits = distributeCoPointsByHours(tosTotal, filtered.map((co) => co.totalHours || 0));
          synced = filtered.map((co, idx) => ({
            ...co,
            totalPoints: coSplits[idx] || 0,
            ilos: distributeIloPointsByHoursAndPct(co.ilos, coSplits[idx] || 0),
          }));
        }

        const lookup = {};
        safe.forEach((o) => {
          (o.ilos || []).forEach((ilo, idx) => {
            lookup[ilo.id] = { co: o.co, iloLabel: `ILO${idx + 1}` };
          });
        });
        iloLookupRef.current = lookup;
        setRows(synced);
        outcomesLoadedRef.current = true;
        setOutcomesLoaded(true);

        // Hydrate persisted alignment scores for reviewers (read-only, zero extra tokens)
        if (isReviewer && synced.length > 0) {
          fetchAlignmentResults(pcOfferingId, fromExamType)
            .then((saved) => {
              if (cancelled || !saved) return;
              const idToKey = {};
              synced.forEach((co) => {
                (co.ilos || []).forEach((ilo) => {
                  if (ilo.iloDbId) idToKey[Number(ilo.iloDbId)] = `${co.co}|${ilo.id}`;
                });
              });
              const nextMap = {};
              Object.entries(saved.ilo || {}).forEach(([iloDbId, entry]) => {
                const k = idToKey[Number(iloDbId)];
                if (k && entry?.result) nextMap[k] = { loading: false, result: entry.result, error: '' };
              });
              setAlignmentByIlo(nextMap);
            })
            .catch(() => {});
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRows([]);
          setOutcomesLoaded(true);
        }
      });

    const pItems = fetchItems(pcOfferingId, fromExamType)
      .then((data) => {
        if (cancelled) return;
        itemsLoadedRef.current = true;
        if (Array.isArray(data)) {
          const lookup = iloLookupRef.current;
          setQuestions(
            data.map((q) => {
              const info = lookup[q.iloId] || {};
              return {
                ...q,
                co: info.co || q.iloItem?.courseOutcome?.co || q.iloItem?.outcome?.co || '',
                ilo: info.iloLabel || '',
              };
            })
          );
        }
      })
      .catch(() => {});

    const pComments = fetchComments(pcOfferingId, fromExamType)
      .then((data) => {
        if (cancelled || !Array.isArray(data)) return;
        setComments(
          data.map((c) => {
            const outputSection =
              c.cognitiveLevel === 'Output Instructions'
                ? 'instructions'
                : c.cognitiveLevel === 'Scoring Rubric'
                ? 'rubric'
                : '';
            const { itemType: parsedItemType, alignmentTag } = parseCommentType(c.type);
            return {
              id: c.id,
              scope: {
                co: c.co,
                ilo: c.ilo,
                cognitiveLevel: c.cognitiveLevel,
                outputSection,
                alignmentTag,
                filename:
                  !outputSection &&
                  !BLOOM_ORDER.includes(c.cognitiveLevel) &&
                  c.cognitiveLevel !== 'Points' &&
                  c.cognitiveLevel !== 'Number of Items'
                    ? c.cognitiveLevel
                    : '',
                itemNumber: c.itemNumber,
                courseOutcomeId: c.courseOutcomeId,
                assessmentItemId: c.assessmentItemId,
                returnNumber: c.returnNumber || 0,
              },
              type: parsedItemType,
              body: c.body,
              resolved: Boolean(c.resolved),
              authorName: c.authorName || '',
              authorRole: c.authorRole || '',
              createdAt: c.created_at || c.createdAt || null,
              timestamp:
                c.created_at
                  ? `${new Date(c.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · ${new Date(c.created_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}`
                  : '',
            };
          })
        );
      })
      .catch(() => {});

    const pAtts = fetchAttachments(pcOfferingId, fromExamType)
      .then((data) => {
        if (!cancelled) setAttachments(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setAttachments([]);
      });

    Promise.allSettled([pCourse, pOutcomes, pItems, pComments, pStatus, pAtts]).finally(() => {
      if (cancelled) return;
      setLoading(false);
      setTimeout(() => {
        initialLoadSettledRef.current = true;
      }, 250);
    });

    return () => {
      cancelled = true;
    };
  }, [pcOfferingId, fromExamType, isReviewer]);

  // Backfill CO/ILO labels on items if outcomes resolved after items
  useEffect(() => {
    const lookup = iloLookupRef.current;
    if (!Object.keys(lookup).length) return;
    setQuestions((prev) => {
      let changed = false;
      const next = prev.map((q) => {
        if (q.co && q.ilo) return q;
        const info = lookup[q.iloId] || {};
        if (!info.co && !info.iloLabel) return q;
        changed = true;
        return { ...q, co: info.co || q.co, ilo: info.iloLabel || q.ilo };
      });
      return changed ? next : prev;
    });
  }, [rows]);

  /* ── Mode & Permission Rules ── */
  const isDeanReviewed = courseReviewerRole === 'dean';
  const reviewerRoleLabel = isDeanReviewed ? 'Dean' : 'Program Head';
  const reviewerDisplayName = courseReviewerName || reviewerRoleLabel;
  const isWrongReviewerTier = isReviewer && ((isDean && !isDeanReviewed && courseReviewerRole) || (!isDean && isDeanReviewed));
  const isReviewerReadOnly = isReviewer && (isPastTerm || effectiveStatus !== 'pending' || isWrongReviewerTier);
  const isInstructorEditable = !isReviewer && !isPastTerm && !periodLock && (effectiveStatus === 'draft' || effectiveStatus === 'returned');
  const isReviewLayout = isReviewer || !isInstructorEditable;

  const effectiveFormat =
    fromExamType === 'Finals' && ['written', 'output', 'mixed'].includes(assessmentFormat)
      ? assessmentFormat
      : 'written';

  const activeQuestions = useMemo(
    () =>
      filterActiveModeItems(questions, {
        examPeriod: fromExamType,
        assessmentFormat: effectiveFormat,
        iloModes,
        outcomes: rows,
      }),
    [questions, fromExamType, effectiveFormat, iloModes, rows]
  );

  const parkedItemsCount = Math.max(0, (questions || []).length - activeQuestions.length);

  /* ── Section Navigation ── */
  const hasValidTotalPoints =
    isReviewLayout ||
    (outcomesLoaded &&
      Number(tosTotalPoints) > 0 &&
      !tosTotalError &&
      rows.length > 0 &&
      rows.every((co) => Number(co.totalPoints) > 0 && (co.ilos || []).every((ilo) => Number(ilo.items) > 0)));

  const defaultSection = isReviewLayout ? 'Table of Specifications Report' : 'Outcome Overview';
  const [selectedSection, setSelectedSection] = useState(
    searchParams.get('section') || defaultSection
  );

  useEffect(() => {
    const validIds = isReviewLayout
      ? ['Table of Specifications Report', 'Assessments']
      : ['Outcome Overview', 'Assessments', 'TOS Summary'];
    if (!validIds.includes(selectedSection)) {
      setSelectedSection(validIds[0]);
    }
  }, [isReviewLayout, selectedSection]);

  const handleSelectSection = (id) => {
    if (!isReviewLayout && !hasValidTotalPoints && id !== 'Outcome Overview') {
      mobileToast.info('Enter valid total points first.');
      return;
    }
    setSelectedSection(id);
    if (!isReviewer) {
      const next = new URLSearchParams(searchParams);
      next.set('section', id);
      setSearchParams(next, { replace: true });
    }
  };

  /* ── Draft Auto-Save (serialized, exact desktop parity) ── */
  const markDraftDirty = useCallback(() => {
    editSeqRef.current += 1;
    if (initialLoadSettledRef.current) {
      setIsDirty(true);
      setAutoSaveTick((n) => n + 1);
    }
  }, []);

  const persistDraftToDb = useCallback(
    async ({ silent = false } = {}) => {
      if (!pcOfferingId || !isInstructorEditable) return true;
      if (inFlightSaveRef.current) {
        try {
          await inFlightSaveRef.current;
        } catch {
          // continue with latest state
        }
      }

      const run = async () => {
        const saveStartSeq = editSeqRef.current;
        const latestRows = rowsRef.current;
        const rawQs = questionsRef.current || [];
        const latestQuestions = silent ? rawQs : rawQs.map(trimBlankMcChoices);
        const canSaveOutcomes =
          outcomesLoadedRef.current &&
          !tosTotalErrorRef.current &&
          latestRows.every((r) => r.dbId && Number(r.totalPoints) > 0 && (r.ilos || []).every((i) => Number(i.items) > 0));

        const ops = [];
        let saveItemsIdx = -1;
        if (canSaveOutcomes) {
          const outcomesPayload = latestRows.map((r) => ({
            id: r.dbId,
            co: r.co,
            description: r.description || '',
            totalItems: r.totalPoints || 0,
            ilos: (r.ilos || []).map((ilo) => ({
              iloDbId: ilo.iloDbId,
              description: ilo.description || '',
              hours: ilo.hours || 0,
              percentage: ilo.percentage || 0,
              items: ilo.items || 0,
            })),
          }));
          ops.push(saveOutcomes(pcOfferingId, outcomesPayload, fromExamType));
        }
        if (itemsLoadedRef.current) {
          saveItemsIdx = ops.length;
          ops.push(saveItems(pcOfferingId, fromExamType, latestQuestions));
        }
        ops.push(
          updateCourse(pcOfferingId, {
            ...(assessmentNameRef.current ? { assessmentName: assessmentNameRef.current } : {}),
            examPeriod: fromExamType,
            assessmentFormat: fromExamType === 'Finals' ? assessmentFormatRef.current : 'written',
            iloModes: fromExamType === 'Finals' ? iloModesRef.current : {},
            outputSpec: fromExamType === 'Finals' ? outputSpecRef.current : null,
          })
        );

        const results = await Promise.allSettled(ops);
        const failed = results.find((r) => r.status === 'rejected');
        if (failed) throw failed.reason || new Error('Failed to save draft changes');

        if (saveItemsIdx >= 0) {
          const savedData = results[saveItemsIdx]?.value;
          if (Array.isArray(savedData)) {
            const lookup = iloLookupRef.current;
            if (editSeqRef.current === saveStartSeq) {
              const nextQs = savedData.map((q, idx) => {
                const sent = latestQuestions[idx];
                const info = lookup[q.iloId] || {};
                const preservedPoints = sent && sent.points === '' && Number(q.points) === 0 ? '' : q.points;
                return {
                  ...q,
                  points: preservedPoints,
                  _clientKey: sent?._clientKey || String(sent?.id ?? q.id),
                  co: info.co || q.iloItem?.courseOutcome?.co || q.iloItem?.outcome?.co || sent?.co || '',
                  ilo: info.iloLabel || sent?.ilo || '',
                };
              });
              questionsRef.current = nextQs;
              setQuestions(nextQs);
            }
          }
        }
        if (editSeqRef.current === saveStartSeq) setIsDirty(false);
        return true;
      };

      const p = run();
      inFlightSaveRef.current = p;
      try {
        return await p;
      } finally {
        if (inFlightSaveRef.current === p) inFlightSaveRef.current = null;
      }
    },
    [pcOfferingId, isInstructorEditable, fromExamType]
  );

  useEffect(() => {
    if (!isInstructorEditable || !initialLoadSettledRef.current || autoSaveTick === 0) return;
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    draftTimerRef.current = setTimeout(async () => {
      draftTimerRef.current = null;
      if (mountedRef.current) setDraftSaveState('saving');
      try {
        await persistDraftToDb({ silent: true });
        if (mountedRef.current) setDraftSaveState('saved');
      } catch (err) {
        console.error('Auto-save failed:', err);
        if (mountedRef.current) setDraftSaveState('error');
      }
    }, 1500);
    return () => {
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    };
  }, [autoSaveTick, isInstructorEditable, persistDraftToDb]);

  /* ── Overview Mutators ── */
  const handleTotalPointsChange = (value) => {
    const cleaned = value.replace(/[^0-9]/g, '');
    const numCos = rows.length || 1;
    const maxAllowed = 300 * numCos;
    const coHoursList = rows.map((co) => co.totalHours || 0);
    let minTotal = 0;
    while (minTotal < maxAllowed) {
      const splits = distributeCoPointsByHours(minTotal, coHoursList);
      if (rows.every((co, idx) => (splits[idx] || 0) >= (co.ilos || []).length)) break;
      minTotal++;
    }

    if (value !== cleaned || (cleaned !== '' && Number(cleaned) <= 0)) {
      setTosTotalError('Must be a positive whole number');
    } else if (cleaned !== '' && Number(cleaned) > maxAllowed) {
      setTosTotalError(`Total points cannot exceed ${maxAllowed} (max 300 per CO)`);
    } else if (cleaned !== '' && Number(cleaned) < minTotal) {
      setTosTotalError(`Total points must be at least ${minTotal} to give each ILO at least 1 point`);
    } else {
      setTosTotalError('');
    }

    const totalTos = cleaned === '' ? 0 : Number(cleaned);
    setTosTotalPoints(cleaned === '' ? '' : totalTos);
    markDraftDirty();

    setRows((prev) => {
      const splits = distributeCoPointsByHours(totalTos, prev.map((co) => co.totalHours || 0));
      return prev.map((co, idx) => {
        const coTotal = splits[idx] || 0;
        return {
          ...co,
          totalPoints: coTotal,
          ilos: distributeIloPointsByHoursAndPct(co.ilos, coTotal),
        };
      });
    });
  };

  const handleFinalsFormatChange = (nextFormat) => {
    if (!isInstructorEditable || fromExamType !== 'Finals') return;
    setAssessmentFormat(nextFormat);
    if (nextFormat === 'mixed') {
      const allIlos = rows.flatMap((co) => co.ilos || []);
      const hasW = allIlos.some((i) => getIloEffectiveMode('mixed', iloModes, i) === 'written');
      const hasO = allIlos.some((i) => getIloEffectiveMode('mixed', iloModes, i) === 'output');
      if (!hasW || !hasO) setIloModes(buildPresetIloModes('preset2', rows));
    }
    markDraftDirty();
  };

  const handleApplyMixedPreset = (presetKey) => {
    if (!isInstructorEditable) return;
    setIloModes(buildPresetIloModes(presetKey, rows));
    markDraftDirty();
  };

  const handleToggleIloMode = (iloDbId) => {
    if (!isInstructorEditable || !iloDbId) return;
    const prev = iloModesRef.current || {};
    const allIlos = (rowsRef.current || []).flatMap((co) => co.ilos || []);
    const key = String(iloDbId);
    const nextVal = prev[key] === 'output' ? 'written' : 'output';
    const nextMap = { ...prev, [key]: nextVal };
    const wCount = allIlos.filter((i) => getIloEffectiveMode('mixed', nextMap, i) === 'written').length;
    const oCount = allIlos.filter((i) => getIloEffectiveMode('mixed', nextMap, i) === 'output').length;
    if (allIlos.length >= 2 && (wCount === 0 || oCount === 0)) {
      mobileToast.info('Mixed format requires at least 1 Written ILO and 1 Output ILO.');
      return;
    }
    setIloModes(nextMap);
    markDraftDirty();
  };

  /* ── Validation (exact desktop parity) ── */
  const validateTOS = () => {
    const ooSet = new Set();
    const mapSet = new Set();
    const attById = Object.fromEntries((attachments || []).map((a) => [Number(a.id), a]));

    if (tosTotalError) ooSet.add(tosTotalError);

    const counts = {};
    const iloMeta = {};
    const writtenIlos = [];
    const outputIlos = [];

    rows.forEach((co) => {
      counts[co.co] = {};
      (co.ilos || []).forEach((ilo) => {
        counts[co.co][ilo.id] = 0;
        iloMeta[`${co.co}|${ilo.id}`] = ilo;
        const m = getIloEffectiveMode(effectiveFormat, iloModes, ilo);
        if (m === 'output') outputIlos.push({ ...ilo, co: co.co, dbIloId: ilo.iloDbId });
        else writtenIlos.push({ ...ilo, co: co.co });

        if (Number(ilo.items) === 0) ooSet.add('Some ILOs have zero points');
        else if (Number(ilo.items) > 300) ooSet.add('Some ILOs exceed 300 points');
      });
    });

    if (effectiveFormat === 'mixed' && (writtenIlos.length === 0 || outputIlos.length === 0)) {
      ooSet.add('Mixed Finals format requires at least 1 Written ILO and 1 Output ILO');
    }

    activeQuestions.forEach((q) => {
      if (q.co && q.ilo && counts[q.co]?.[q.ilo] !== undefined) {
        counts[q.co][q.ilo] += Number(q.points) || 0;
      }
    });

    if (activeQuestions.length === 0) mapSet.add('No assessment items or points added');

    const writtenItems = activeQuestions.filter((q) => (q.modeBucket || 'written') !== 'output' && q.itemType !== 'output_criterion');
    writtenItems.forEach((q) => {
      const iloObj = iloMeta[`${q.co}|${q.ilo}`];
      const allowed = getAllowedCognitiveLevels(iloObj || q.ilo);
      if (!q.points || Number(q.points) <= 0) mapSet.add('Some items are missing points');
      if (!q.cognitiveLevel) mapSet.add("Some items have no Bloom's level selected");
      else if (allowed.length > 0 && !allowed.includes(q.cognitiveLevel)) {
        mapSet.add("Some items use an invalid Bloom's level for their ILO");
      }
      if (q.source === 'builder') {
        const siblings = writtenItems.filter((x) => x.source === 'builder' && x.co === q.co && x.ilo === q.ilo);
        const probs = validateBuilderItem(q, siblings, attById);
        if (probs.length > 0) mapSet.add(`Some in-app items are incomplete (${probs[0]})`);
      } else if (!String(q.instruction || q.question || '').trim()) {
        mapSet.add('Some uploaded file point rows are missing a section/items label');
      }
    });

    writtenIlos.forEach((ilo) => {
      const hasAtt = attachments.some(
        (a) => (a.modeBucket || 'written') !== 'output' && (!a.role || a.role === 'assessment') && Number(a.iloId) === Number(ilo.iloDbId || ilo.id)
      );
      const hasBuilder = writtenItems.some(
        (q) => q.source === 'builder' && ((q.co === ilo.co && q.ilo === ilo.id) || (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId)))
      );
      if (!hasAtt && !hasBuilder) {
        mapSet.add(`${ilo.co} · ${ilo.id} has no assessment items or uploaded file`);
      }
    });

    if (outputIlos.length > 0) {
      const outputCriteria = activeQuestions.filter((q) => q.modeBucket === 'output' || q.itemType === 'output_criterion');
      const outVal = validateOutputAssessment({
        outputSpec,
        criteria: outputCriteria,
        outputIlos,
        attachmentsById: attById,
      });
      outVal.errors.slice(0, 4).forEach((e) => mapSet.add(e));
    }

    rows.forEach((co) => {
      (co.ilos || []).forEach((ilo) => {
        const req = Number(ilo.items) || 0;
        const act = counts[co.co]?.[ilo.id] || 0;
        if (act !== req) {
          mapSet.add(`${co.co} · ${ilo.id} has ${act}/${req} pts allocated`);
        }
      });
    });

    const openCommentsCount = comments.filter((c) => !c.resolved).length;
    if (openCommentsCount > 0) {
      mapSet.add(`Resolve all review comments (${openCommentsCount} remaining)`);
    }

    return {
      outcomeOverview: [...ooSet],
      assessmentMapping: [...mapSet],
    };
  };

  /* ── Comment Handlers ── */
  const openCommentsCount = useMemo(() => comments.filter((c) => !c.resolved).length, [comments]);
  const hasCurrentRoundComments = useMemo(
    () => comments.some((c) => !c.resolved && (c.scope?.returnNumber || 0) === returnCount + 1),
    [comments, returnCount]
  );

  const openCommentsByIlo = useMemo(() => {
    const acc = {};
    comments.forEach((c) => {
      if (c.resolved) return;
      const outSec =
        c.scope?.outputSection ||
        (c.scope?.cognitiveLevel === 'Output Instructions'
          ? 'instructions'
          : c.scope?.cognitiveLevel === 'Scoring Rubric'
          ? 'rubric'
          : '');
      if (outSec === 'instructions') acc.__output_instructions = (acc.__output_instructions || 0) + 1;
      else if (outSec === 'rubric') acc.__output_rubric = (acc.__output_rubric || 0) + 1;
      else if (c.scope?.co && c.scope?.ilo && c.scope.ilo !== '—') {
        const k = `${c.scope.co}|${c.scope.ilo}`;
        acc[k] = (acc[k] || 0) + 1;
      }
    });
    return acc;
  }, [comments]);

  const handleAddComment = async ({ scope, body, alignmentTag = '' }) => {
    const cleanTag = normalizeAlignmentTag(alignmentTag);
    const encodedType = encodeCommentType('', cleanTag);
    const payload = {
      co: scope?.co === '—' ? '' : scope?.co || '',
      ilo: scope?.ilo === '—' ? '' : scope?.ilo || '',
      cognitiveLevel: scope?.cognitiveLevel === '—' ? '' : scope?.cognitiveLevel || '',
      itemNumber: scope?.itemNumber || '',
      body: body.trim(),
      courseOutcomeId: scope?.courseOutcomeId || null,
      assessmentItemId: scope?.assessmentItemId || null,
      returnNumber: isReviewer ? returnCount + 1 : returnCount,
    };
    if (encodedType) payload.type = encodedType;

    const saved = await createComment(pcOfferingId, fromExamType, payload);
    setComments((prev) => [
      ...prev,
      {
        id: saved.id,
        scope: { ...(scope || {}), alignmentTag: cleanTag, returnNumber: payload.returnNumber },
        type: '',
        body: body.trim(),
        resolved: false,
        authorName: authUser?.name || '',
        authorRole: authUser?.activeRole || authUser?.role || '',
        createdAt: new Date().toISOString(),
        timestamp: 'Just now',
      },
    ]);
    mobileToast.success('Review comment added');
  };

  const handleResolveToggle = async (id, nextResolved) => {
    await resolveComment(pcOfferingId, fromExamType, id, nextResolved);
    setComments((prev) => prev.map((c) => (c.id === id ? { ...c, resolved: nextResolved } : c)));
  };

  const handleDeleteComment = async (id) => {
    await deleteComment(pcOfferingId, fromExamType, id);
    setComments((prev) => prev.filter((c) => c.id !== id));
    mobileToast.info('Comment deleted');
  };

  /* ── Submit / Approve / Return / Export ── */
  const handleOpenPreviewSubmit = () => {
    const errs = validateTOS();
    if (errs.outcomeOverview.length > 0 || errs.assessmentMapping.length > 0) {
      setValidationErrors(errs);
      setShowValidationSheet(true);
      return;
    }
    setShowSubmitPreview(true);
  };

  const handleConfirmSubmit = async () => {
    await persistDraftToDb({ silent: false });
    await updateStatus(pcOfferingId, fromExamType, 'pending');
    mobileToast.success(effectiveStatus === 'returned' ? 'TOS resubmitted for review' : 'TOS submitted for review');
    setShowSubmitPreview(false);
    navigate(backRoute, {
      state: {
        tosStatusUpdate: { pcOfferingId, courseCode, examType: fromExamType, newStatus: 'pending' },
        initialStatus: 'pending',
        examType: fromExamType,
      },
    });
  };

  const handleApprove = async () => {
    if (!pcOfferingId || reviewActionBusy) return;
    setReviewActionBusy(true);
    try {
      await updateStatus(pcOfferingId, fromExamType, 'approved');
      setShowApproveConfirm(false);
      mobileToast.success('TOS approved and published to the Approved TOS Repository.');
      navigate(backRoute, {
        state: {
          tosStatusUpdate: { pcOfferingId, courseCode, examType: fromExamType, newStatus: 'approved' },
          initialStatus: 'approved',
          examType: fromExamType,
        },
      });
    } catch (err) {
      mobileToast.error(err?.message || 'Could not approve this TOS.');
    } finally {
      setReviewActionBusy(false);
    }
  };

  const handleReturn = async () => {
    if (!pcOfferingId || reviewActionBusy) return;
    setReviewActionBusy(true);
    try {
      await updateStatus(pcOfferingId, fromExamType, 'returned');
      setShowReturnConfirm(false);
      mobileToast.success('TOS returned to instructor for revision.');
      navigate(backRoute, {
        state: {
          tosStatusUpdate: { pcOfferingId, courseCode, examType: fromExamType, newStatus: 'returned' },
          initialStatus: 'returned',
          examType: fromExamType,
        },
      });
    } catch (err) {
      mobileToast.error(err?.message || 'Could not return this TOS.');
    } finally {
      setReviewActionBusy(false);
    }
  };

  const handleExportPdf = async () => {
    const build = ++buildRef.current;
    setPendingDoc({ title: `${courseCode || 'TOS'} (${fromExamType}) — ${courseName}` });
    try {
      const file = await buildTosExportFiles({
        pcOfferingId,
        courseCode: courseCode || 'TOS',
        courseName: courseName || 'Table of Specifications',
        period: fromExamType,
        semester,
        schoolYear,
        yearLevel: courseYearLevel,
        outcomes: rows,
        questions: activeQuestions,
        attachments,
        assessmentFormat: effectiveFormat,
        iloModes,
        outputSpec,
        instructorName: courseInstructor || (!isReviewer ? authUser?.name || '' : ''),
        approverName: reviewerDisplayName,
        submittedAt: statusTimestamps.submittedAt,
        approvedAt: statusTimestamps.approvedAt,
      });
      if (build === buildRef.current) setDocFile(file);
      else revokeExportFiles(file);
    } catch (err) {
      mobileToast.error(err?.message || 'Could not build TOS export PDF.');
    } finally {
      setPendingDoc(null);
    }
  };

  const handleNavigateBack = async () => {
    if (isInstructorEditable && (isDirty || inFlightSaveRef.current)) {
      try {
        await persistDraftToDb({ silent: false });
      } catch {
        // allow back navigation
      }
    }
    navigate(backRoute, {
      state: { initialStatus: effectiveStatus, examType: fromExamType },
    });
  };

  const isOverdue = !periodLock && effectiveStatus !== 'approved' && isTosOverdue(overdueAt, effectiveStatus);

  const tabs = isReviewLayout
    ? [
        { id: 'Table of Specifications Report', label: 'TOS Report' },
        { id: 'Assessments', label: 'Assessments' },
      ]
    : [
        { id: 'Outcome Overview', label: 'Overview' },
        { id: 'Assessments', label: 'Assessments' },
        { id: 'TOS Summary', label: 'Summary' },
      ];

  const handleImportAiWritten = (pickedItems) => {
    if (!aiSuggestCtx || !Array.isArray(pickedItems)) return;
    const mapped = pickedItems.map((it, idx) => ({
      id: nextUid(`ai${idx}`),
      _clientKey: nextUid('ck'),
      source: 'builder',
      modeBucket: 'written',
      co: aiSuggestCtx.co,
      ilo: aiSuggestCtx.ilo,
      iloId: aiSuggestCtx.iloId,
      itemType: it.itemType || 'multiple_choice',
      cognitiveLevel: it.cognitiveLevel || aiSuggestCtx.allowedLevels?.[0] || 'Remembering',
      points: Number(it.points) || 1,
      span: 1,
      instruction: it.instruction || '',
      details: it.details || {},
    }));
    markDraftDirty();
    setQuestions((prev) => [...prev, ...mapped]);
    mobileToast.success(`Added ${mapped.length} AI-suggested item${mapped.length === 1 ? '' : 's'}`);
  };

  const handleImportAiOutput = ({ applyGuide, title, instructions, criteria }) => {
    if (applyGuide) {
      setOutputSpec((prev) => ({
        ...(prev || {}),
        ...(title ? { title } : {}),
        ...(instructions ? { instructions } : {}),
      }));
    }
    if (Array.isArray(criteria) && criteria.length > 0) {
      const mapped = criteria.map((c, idx) => ({
        id: nextUid(`aio${idx}`),
        _clientKey: nextUid('ck'),
        source: 'builder',
        modeBucket: 'output',
        itemType: 'output_criterion',
        co: c.co,
        ilo: c.ilo,
        iloId: c.iloId || null,
        cognitiveLevel: c.cognitiveLevel || 'Creating',
        points: Number(c.points) || 5,
        span: 1,
        instruction: c.description || c.instruction || '',
        details: { criterionName: c.name || c.criterionName || `Criterion ${idx + 1}`, levels: c.levels || [] },
      }));
      setQuestions((prev) => [...prev, ...mapped]);
    }
    markDraftDirty();
    mobileToast.success('Applied AI Output Rubric suggestions');
  };

  return (
    <MobileShell
      title={courseCode ? `${courseCode} · ${fromExamType}` : `${fromExamType} TOS`}
      onBack={handleNavigateBack}
      hideBottomNav
    >
      <div className={styles.workspacePage}>
        {accessError ? (
          <MobileAlert tone="danger" title="Access restricted">
            {accessError.message}
          </MobileAlert>
        ) : loading ? (
          <MCardSkeleton count={3} lines={4} />
        ) : (
          <>
            {/* Course Header Summary Card */}
            <div className={styles.heroCard}>
              <div className={styles.heroTopRow}>
                <div className={styles.heroCodeRow}>
                  <span className={styles.courseCode}>{courseCode || 'TOS'}</span>
                  <span className={styles.pill}>{fromExamType}</span>
                  {fromExamType === 'Finals' && (
                    <span className={styles.pill}>
                      {effectiveFormat === 'output'
                        ? 'Output'
                        : effectiveFormat === 'mixed'
                        ? 'Mixed'
                        : 'Written'}
                    </span>
                  )}
                </div>
                <span
                  className={`${styles.pill} ${
                    effectiveStatus === 'approved'
                      ? styles.pillApproved
                      : effectiveStatus === 'returned'
                      ? styles.pillReturned
                      : effectiveStatus === 'pending'
                      ? styles.pillPending
                      : styles.pillDraft
                  }`}
                >
                  {TOS_STATUS_LABELS[effectiveStatus] || effectiveStatus}
                </span>
              </div>

              <h2 className={styles.heroTitle}>{courseName || 'Table of Specifications'}</h2>

              <div className={styles.heroMetaRow}>
                {courseInstructor && (
                  <span className={styles.heroMetaItem}>
                    Faculty: <strong>{formatPersonName(courseInstructor)}</strong>
                  </span>
                )}
                {deadline && effectiveStatus !== 'approved' && (
                  <span className={styles.heroMetaItem}>
                    <Clock size={13} /> Due {fmtTosDate(deadline)}
                  </span>
                )}
                {isInstructorEditable && (
                  <span
                    className={`${styles.saveBadge} ${
                      draftSaveState === 'saved'
                        ? styles.saveBadgeGood
                        : draftSaveState === 'error'
                        ? styles.saveBadgeError
                        : ''
                    }`}
                  >
                    {draftSaveState === 'saving'
                      ? 'Saving draft…'
                      : draftSaveState === 'saved'
                      ? 'Draft saved'
                      : draftSaveState === 'error'
                      ? 'Save failed — tap Save'
                      : isDirty
                      ? 'Unsaved edits'
                      : 'Up to date'}
                  </span>
                )}
              </div>

              {isOverdue && (
                <div className={styles.badgeRow}>
                  <span className={`${styles.pill} ${styles.pillDanger}`}>
                    <AlertTriangle size={12} /> Overdue
                  </span>
                </div>
              )}
            </div>

            {periodLock && (
              <MobileAlert tone="warning" title="TOS Locked">
                {periodLock.reason || 'This TOS period is locked until prerequisite approval is completed.'}
              </MobileAlert>
            )}

            {isPastTerm && (
              <MobileAlert tone="info" title="Past term archive">
                This Table of Specifications is read-only because it belongs to a previous academic term.
              </MobileAlert>
            )}

            {isWrongReviewerTier && (
              <MobileAlert tone="info" title="Escalated review">
                This TOS is assigned to the {reviewerRoleLabel} for approval and is shown in read-only mode.
              </MobileAlert>
            )}

            {/* Studio Section Tabs */}
            <div
              className={`${styles.segmentedBar} ${tabs.length === 3 ? styles.segmentedBar3 : ''}`}
              role="tablist"
              aria-label="TOS sections"
            >
              {tabs.map((tab) => {
                const active = selectedSection === tab.id;
                const locked = !isReviewLayout && !hasValidTotalPoints && tab.id !== 'Outcome Overview';
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`${styles.segBtn} ${active ? styles.segBtnActive : ''} ${locked ? styles.segBtnDisabled : ''}`}
                    onClick={() => handleSelectSection(tab.id)}
                  >
                    {locked && <Lock size={13} />}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Tab Body */}
            {isReviewLayout ? (
              <MobileTosReportTab
                section={selectedSection}
                rows={rows}
                activeQuestions={activeQuestions}
                attachments={attachments}
                examType={fromExamType}
                assessmentFormat={effectiveFormat}
                iloModes={iloModes}
                outputSpec={outputSpec}
                canComment={isReviewer && !isReviewerReadOnly && effectiveStatus === 'pending'}
                alignmentByIlo={alignmentByIlo}
                onStartCommentScope={(scope, extras = {}) => {
                  setDraftCommentSeed({ scope, ...extras });
                  setShowCommentsSheet(true);
                }}
                onPreviewAttachment={(att) => setPreviewAttachment(att)}
              />
            ) : selectedSection === 'Outcome Overview' ? (
              <MobileTosOverviewTab
                rows={rows}
                examType={fromExamType}
                tosTotalPoints={tosTotalPoints}
                tosTotalError={tosTotalError}
                assessmentName={assessmentName}
                assessmentFormat={effectiveFormat}
                iloModes={iloModes}
                readOnly={!isInstructorEditable}
                onTotalPointsChange={handleTotalPointsChange}
                onAssessmentNameChange={(val) => {
                  setAssessmentName(val);
                  markDraftDirty();
                }}
                onFinalsFormatChange={handleFinalsFormatChange}
                onApplyMixedPreset={handleApplyMixedPreset}
                onToggleIloMode={handleToggleIloMode}
              />
            ) : selectedSection === 'Assessments' ? (
              <MobileTosAssessmentsTab
                pcOfferingId={pcOfferingId}
                courseCode={courseCode}
                courseName={courseName}
                examType={fromExamType}
                rows={rows}
                questions={questions}
                activeQuestions={activeQuestions}
                attachments={attachments}
                assessmentFormat={effectiveFormat}
                iloModes={iloModes}
                outputSpec={outputSpec}
                openCommentsByIlo={openCommentsByIlo}
                readOnly={!isInstructorEditable}
                onSetQuestions={(updater) => {
                  markDraftDirty();
                  setQuestions(updater);
                }}
                onSetAttachments={setAttachments}
                onChangeOutputSpec={(nextSpec) => {
                  markDraftDirty();
                  setOutputSpec(nextSpec);
                }}
                onOpenAiSuggest={(ctx) => setAiSuggestCtx(ctx)}
                onOpenOutputAiSuggest={(ctx) => setOutputAiCtx(ctx)}
                onPreviewAttachment={(att) => setPreviewAttachment(att)}
              />
            ) : (
              <MobileTosSummaryTab rows={rows} activeQuestions={activeQuestions} />
            )}
          </>
        )}
      </div>

      {/* Sticky Bottom Action Dock */}
      {!loading && !accessError && (
        <div className={styles.stickyDock}>
          {isInstructorEditable ? (
            <>
              {(effectiveStatus === 'returned' || comments.length > 0) && (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnOutline}`}
                  onClick={() => {
                    setDraftCommentSeed(null);
                    setShowCommentsSheet(true);
                  }}
                >
                  <MessageSquare size={16} />
                  <span>{openCommentsCount > 0 ? `Comments (${openCommentsCount})` : 'Comments'}</span>
                </button>
              )}

              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
                onClick={handleOpenPreviewSubmit}
              >
                <Send size={16} />
                <span>{effectiveStatus === 'returned' ? 'Preview & Resubmit' : 'Preview & Submit'}</span>
              </button>

              <button
                type="button"
                className={styles.iconBtn}
                onClick={() => setShowMoreSheet(true)}
                aria-label="More TOS actions"
              >
                <MoreHorizontal size={19} />
              </button>
            </>
          ) : isReviewer && !isReviewerReadOnly && effectiveStatus === 'pending' ? (
            <>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnOutline}`}
                onClick={() => {
                  setDraftCommentSeed(null);
                  setShowCommentsSheet(true);
                }}
              >
                <MessageSquare size={16} />
                <span>Comments{openCommentsCount > 0 ? ` (${openCommentsCount})` : ''}</span>
              </button>

              <button
                type="button"
                className={`${styles.btn} ${styles.btnCrimson}`}
                disabled={!hasCurrentRoundComments}
                onClick={() => setShowReturnConfirm(true)}
                title={!hasCurrentRoundComments ? 'Add at least one review comment before returning' : 'Return TOS'}
              >
                <RotateCcw size={16} />
                <span>Return</span>
              </button>

              <button
                type="button"
                className={`${styles.btn} ${styles.btnGood} ${styles.btnFlex}`}
                onClick={() => setShowApproveConfirm(true)}
              >
                <Check size={16} />
                <span>Approve</span>
              </button>

              <button
                type="button"
                className={styles.iconBtn}
                onClick={() => setShowMoreSheet(true)}
                aria-label="More review actions"
              >
                <MoreHorizontal size={19} />
              </button>
            </>
          ) : (
            <>
              {comments.length > 0 && (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnOutline}`}
                  onClick={() => {
                    setDraftCommentSeed(null);
                    setShowCommentsSheet(true);
                  }}
                >
                  <MessageSquare size={16} />
                  <span>Comments ({comments.length})</span>
                </button>
              )}

              <button
                type="button"
                className={`${styles.btn} ${styles.btnOutline}`}
                onClick={() => setShowHistorySheet(true)}
              >
                <History size={16} />
                <span>History</span>
              </button>

              {effectiveStatus === 'approved' && (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
                  disabled={Boolean(pendingDoc)}
                  onClick={handleExportPdf}
                >
                  {pendingDoc ? <MShimmerBar width={42} label="Building PDF" /> : <Download size={16} />}
                  <span>Export PDF</span>
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* More Actions Sheet */}
      <BottomSheet
        open={showMoreSheet}
        onClose={() => setShowMoreSheet(false)}
        title="TOS Actions"
      >
        <div className={styles.sectionBlock}>
          {isInstructorEditable && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnOutline}`}
              onClick={async () => {
                setShowMoreSheet(false);
                try {
                  setDraftSaveState('saving');
                  await persistDraftToDb({ silent: false });
                  setDraftSaveState('saved');
                  mobileToast.success('Draft saved');
                } catch (err) {
                  setDraftSaveState('error');
                  mobileToast.error(err?.message || 'Save failed');
                }
              }}
            >
              <Save size={16} />
              <span>Save Draft Now</span>
            </button>
          )}
          <button
            type="button"
            className={`${styles.btn} ${styles.btnOutline}`}
            onClick={() => {
              setShowMoreSheet(false);
              setShowHistorySheet(true);
            }}
          >
            <History size={16} />
            <span>Revision History</span>
          </button>
          {effectiveStatus === 'approved' && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              onClick={() => {
                setShowMoreSheet(false);
                handleExportPdf();
              }}
            >
              <Download size={16} />
              <span>Export TOS PDF</span>
            </button>
          )}
        </div>
      </BottomSheet>

      {/* Review Comments Sheet */}
      <MobileTosCommentsSheet
        open={showCommentsSheet}
        onClose={() => {
          setShowCommentsSheet(false);
          setDraftCommentSeed(null);
        }}
        comments={comments}
        rows={rows}
        canAdd={isReviewer && !isReviewerReadOnly && effectiveStatus === 'pending'}
        canResolve={!isReviewer && effectiveStatus === 'returned' && !isPastTerm}
        canDeleteOwn={isReviewer && !isReviewerReadOnly && effectiveStatus === 'pending'}
        currentRound={returnCount + 1}
        seed={draftCommentSeed}
        onAddComment={handleAddComment}
        onResolveToggle={handleResolveToggle}
        onDeleteComment={handleDeleteComment}
      />

      {/* Pre-Submit Validation Issues Sheet */}
      <MobileTosValidationSheet
        open={showValidationSheet}
        onClose={() => setShowValidationSheet(false)}
        errors={validationErrors}
        onJumpToSection={(sec) => {
          setShowValidationSheet(false);
          handleSelectSection(sec);
        }}
      />

      {/* Pre-Submit Preview & AI Check Sheet */}
      <MobileTosSubmitPreviewSheet
        open={showSubmitPreview}
        onClose={() => setShowSubmitPreview(false)}
        pcOfferingId={pcOfferingId}
        courseCode={courseCode}
        courseName={courseName}
        examType={fromExamType}
        semester={semester}
        schoolYear={schoolYear}
        rows={rows}
        activeQuestions={activeQuestions}
        attachments={attachments}
        assessmentFormat={effectiveFormat}
        iloModes={iloModes}
        outputSpec={outputSpec}
        parkedItemsCount={parkedItemsCount}
        isResubmission={effectiveStatus === 'returned'}
        reviewerRoleLabel={reviewerRoleLabel}
        onConfirmSubmit={handleConfirmSubmit}
      />

      {/* Revision History Sheet */}
      <MobileTosHistorySheet
        open={showHistorySheet}
        onClose={() => setShowHistorySheet(false)}
        courseInstructor={courseInstructor || authUser?.name || 'Instructor'}
        isDeanReviewed={isDeanReviewed}
        reviewerDisplayName={reviewerDisplayName}
        reviewerRoleLabel={reviewerRoleLabel}
        courseDateAssigned={courseDateAssigned}
        statusTimestamps={statusTimestamps}
        returnCount={returnCount}
        returnDates={returnDates}
        comments={comments}
      />

      {/* AI Suggest Written Items Sheet */}
      <MobileTosAiSuggestSheet
        open={Boolean(aiSuggestCtx)}
        context={aiSuggestCtx}
        courseCode={courseCode}
        courseName={courseName}
        onClose={() => setAiSuggestCtx(null)}
        onImport={handleImportAiWritten}
      />

      {/* AI Suggest Output Rubric Sheet */}
      <MobileTosOutputAiSheet
        open={Boolean(outputAiCtx)}
        context={outputAiCtx}
        courseCode={courseCode}
        courseName={courseName}
        onClose={() => setOutputAiCtx(null)}
        onApply={handleImportAiOutput}
      />

      {/* Inline Attachment Preview Sheet */}
      <MobileTosAttachmentSheet
        open={Boolean(previewAttachment)}
        file={previewAttachment}
        allowDownload={effectiveStatus === 'approved' || isReviewer}
        onClose={() => setPreviewAttachment(null)}
      />

      {/* Reviewer Approve Confirm Sheet */}
      <MobileConfirmSheet
        open={showApproveConfirm}
        onClose={() => !reviewActionBusy && setShowApproveConfirm(false)}
        title={`Approve ${fromExamType} TOS?`}
        message={
          fromExamType === 'Midterm'
            ? `Approve ${courseCode} (${fromExamType})? It will be published to the Approved TOS Repository and Finals TOS will unlock.`
            : `Approve ${courseCode} (${fromExamType})? It will be published to the Approved TOS Repository.`
        }
        confirmLabel="Approve TOS"
        tone="primary"
        busy={reviewActionBusy}
        onConfirm={handleApprove}
      />

      {/* Reviewer Return Confirm Sheet */}
      <MobileConfirmSheet
        open={showReturnConfirm}
        onClose={() => !reviewActionBusy && setShowReturnConfirm(false)}
        title={`Return ${fromExamType} TOS for Revision?`}
        message={`Return ${courseCode} (${fromExamType}) to ${formatPersonName(courseInstructor, 'the instructor')} with your open review comments?`}
        confirmLabel="Return for Revision"
        tone="danger"
        busy={reviewActionBusy}
        onConfirm={handleReturn}
      />

      {/* Export Document Sheet */}
      <MobileExportDocumentSheet
        open={Boolean(docFile || pendingDoc)}
        file={docFile}
        kind={pendingDoc?.title || 'Table of Specifications'}
        loading={Boolean(pendingDoc && !docFile)}
        onClose={() => {
          buildRef.current += 1;
          setPendingDoc(null);
          setDocFile((prev) => {
            revokeExportFiles(prev);
            return null;
          });
        }}
      />
    </MobileShell>
  );
}
