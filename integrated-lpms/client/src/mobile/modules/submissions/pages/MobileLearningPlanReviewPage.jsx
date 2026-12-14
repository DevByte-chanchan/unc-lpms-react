import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileDiff,
  FileText,
  MessageSquare,
  MoreVertical,
  PenTool,
  RotateCcw,
  Send,
  UserPlus,
} from 'lucide-react';
import unclogo from '../../../../assets/unclogo.png';
import { useAuth } from '../../../../shared/AuthContext.jsx';
import { fetchJson, apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import { offeringKey } from '../../../../modules/submissions/utils/offeringKey.js';
import { useServerWorkflow } from '../../../../modules/submissions/utils/useServerWorkflow.js';
import { sectionsForRole, canSeeWholePlan } from '../../../../modules/submissions/utils/sectionAccess.js';
import {
  canAcceptOnStage,
  canActOnStage,
  exportEligibility,
  validateReturn,
} from '../../../../modules/submissions/utils/reviewGate.js';
import { canReviewLoadedCourse } from '../../../../modules/submissions/utils/reviewAssignments.js';
import {
  isDuplicateComment,
  LEGACY_STORAGE_KEY,
  toPanelComments,
} from '../../../../modules/submissions/utils/serverComments.js';
import {
  parseCommentPlace,
  withWeekRows,
} from '../../../../modules/submissions/utils/weeklyCoverage.js';
import {
  buildReviewRecordFile,
  buildSyllabusExportFile,
} from '../../../../modules/submissions/utils/exportSyllabus.js';
import { loadLibrary, serverId } from '../../../../modules/submissions/utils/referenceStore.js';
import {
  acceptSuggestion,
  addSuggestion,
  getSuggestions,
  rejectSuggestion,
} from '../../../../modules/submissions/utils/suggestions.js';
import { getSession } from '../../../../modules/submissions/utils/session.js';
import { sectionOfComment } from '../../../../modules/submissions/utils/useCommentFocus.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MobileExportDocumentSheet } from '../../../components/MobileExportDocumentSheet.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import { MobileCourseDetailsSection } from '../../composition/components/MobileCourseDetailsSection.jsx';
import { MobileOutcomeAlignmentSection } from '../../composition/components/MobileOutcomeAlignmentSection.jsx';
import { MobileCourseCoverageReadOnly } from '../../composition/components/MobileCourseCoverageReadOnly.jsx';
import { MobileCriteriaForGradingSection } from '../../composition/components/MobileCriteriaForGradingSection.jsx';
import { MobileRevisionsSheet } from '../../composition/components/MobileSyllabusModals.jsx';
import {
  MobileApprovalChainCard,
  MobileEarlierConsultantNotesCard,
  MobileReviewReferencesSection,
  MobileVersionHistoryCard,
} from '../components/MobileReviewExtras.jsx';
import {
  MobileCommentsDrawerSheet,
  MobileConsultantDialogSheet,
  MobileConsultantReviewSheet,
  MobileFutureSuggestionsSheet,
  MobilePlanChangesSheet,
  MobileSendBackSheet,
} from '../components/MobileReviewModals.jsx';
import { MobileReviewCommentSheet } from '../components/MobileReviewCommentSheet.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

const ALL_SECTIONS = [
  { key: 'Course Details', short: 'Details' },
  { key: 'Course and Program Outcome Alignment', short: 'CO–PO' },
  { key: 'Course Coverage', short: 'Coverage' },
  { key: 'References Summary', short: 'References' },
  { key: 'Criteria for Grading', short: 'Grading' },
];

const DEFAULT_SECTION_KEYS = ALL_SECTIONS.map((s) => s.key);

const ACTOR_ROLE_MAP = {
  instructor: 'INSTRUCTOR',
  'director-of-libraries': 'LIBRARY_DIRECTOR',
  'program-head': 'PROGRAM_HEAD',
  dean: 'DEAN',
};

const COMMENT_ROLE_MAP = {
  ...ACTOR_ROLE_MAP,
  'industry-consultant': 'INDUSTRY_CONSULTANT',
};

function resolveRoleKey(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('program')) return 'program-head';
  if (s.includes('dean')) return 'dean';
  if (s.includes('industry') || s.includes('consultant')) return 'industry-consultant';
  if (s.includes('librar')) return 'director-of-libraries';
  if (s.includes('instructor')) return 'instructor';
  if (s.includes('vpaa') || s.includes('oic')) return 'vpaa';
  return 'program-head';
}

/**
 * Dedicated Mobile & Tablet Learning Plan Review Studio.
 * Handles both /submissions/review/:pcId and /role/:approver/courses/:code.
 */
export function MobileLearningPlanReviewPage() {
  const params = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { activeRole } = useAuth();

  const roleKey = resolveRoleKey(params.approver || activeRole);
  const rawPcId = params.pcId || searchParams.get('pcId') || '';
  const validPcId =
    rawPcId && !Number.isNaN(Number(rawPcId)) && String(Number(rawPcId)) === String(rawPcId)
      ? rawPcId
      : null;

  const queryCode = params.code ? decodeURIComponent(params.code) : searchParams.get('code') || '';
  const queryRev = searchParams.get('revNum') || '';
  const statusFromUrl = (searchParams.get('status') || '').toLowerCase();

  // Resolve courseCode & revNum when opened via /submissions/review/:pcId without code query
  const [resolvedMeta, setResolvedMeta] = useState({
    loading: Boolean(validPcId && !queryCode),
    code: queryCode,
    revNum: queryRev,
  });

  useEffect(() => {
    if (queryCode) {
      setResolvedMeta({ loading: false, code: queryCode, revNum: queryRev });
      return undefined;
    }
    if (!validPcId) {
      setResolvedMeta({ loading: false, code: '', revNum: '' });
      return undefined;
    }
    let alive = true;
    setResolvedMeta((prev) => ({ ...prev, loading: true }));
    fetchJson(`/api/assignments/offering/${encodeURIComponent(validPcId)}`)
      .then((res) => {
        if (!alive) return;
        setResolvedMeta({
          loading: false,
          code:
            res?.plan?.code ||
            res?.offering?.course?.course_no ||
            res?.assignment?.course_code ||
            '',
          revNum: String(res?.plan?.revision || res?.offering?.revision_number || queryRev || 1),
        });
      })
      .catch(() => {
        if (alive) setResolvedMeta((prev) => ({ ...prev, loading: false }));
      });
    return () => {
      alive = false;
    };
  }, [validPcId, queryCode, queryRev]);

  const codeToUse = resolvedMeta.code;
  const revNumStr = resolvedMeta.revNum || queryRev || '1';
  const validRevNum =
    revNumStr && !Number.isNaN(Number(revNumStr)) ? revNumStr : null;

  // Section visibility by role (Director of Libraries -> References only; Consultant -> 3 sections)
  const visibleSections = useMemo(
    () => sectionsForRole(roleKey, DEFAULT_SECTION_KEYS),
    [roleKey]
  );
  const wholePlanAccess = canSeeWholePlan(roleKey);

  const [selectedSection, setSelectedSection] = useState(visibleSections[0]);
  useEffect(() => {
    if (!visibleSections.includes(selectedSection)) {
      setSelectedSection(visibleSections[0]);
    }
  }, [visibleSections, selectedSection]);

  // Workflow state from server
  const {
    workflow: workflowState,
    plan: workflowPlan,
    loaded: workflowLoaded,
    error: workflowError,
    reload: reloadWorkflow,
  } = useServerWorkflow(validPcId, codeToUse);

  const exportInfo = exportEligibility(workflowState);
  const settledStage = ['approved', 'returned'].includes(workflowState.currentStage)
    ? workflowState.currentStage
    : '';
  const effectiveStatus =
    settledStage ||
    statusFromUrl ||
    (workflowState.currentStage === 'draft' ? '' : workflowState.currentStage) ||
    'submitted';

  const [refreshKey, setRefreshKey] = useState(0);
  const [courseDetails, setCourseDetails] = useState(null);
  const [courseDetailsLoading, setCourseDetailsLoading] = useState(true);
  const [courseDetailsError, setCourseDetailsError] = useState('');
  const [cpaData, setCpaData] = useState({ courseOutcomes: [], programOutcomes: [] });
  const [coverageData, setCoverageData] = useState(null);
  const [refData, setRefData] = useState(null);
  const [refLoading, setRefLoading] = useState(true);
  const [libraryRefs, setLibraryRefs] = useState([]);

  const [globalComments, setGlobalComments] = useState([]);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [commentsError, setCommentsError] = useState('');
  const [planChanges, setPlanChanges] = useState(null);
  const [signoffs, setSignoffs] = useState([]);
  const [suggestions, setSuggestions] = useState([]);

  // Flash highlight when jumping from comment
  const [flashRefTitle, setFlashRefTitle] = useState('');

  // Sheets & modals state
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentBoxOpen, setCommentBoxOpen] = useState(false);
  const [sendBackOpen, setSendBackOpen] = useState(false);
  const [planChangesOpen, setPlanChangesOpen] = useState(false);
  const [consultantDialogOpen, setConsultantDialogOpen] = useState(false);
  const [consultantReviewOpen, setConsultantReviewOpen] = useState(false);
  const [futureSuggestionsOpen, setFutureSuggestionsOpen] = useState(false);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);

  // Confirm & export sheets
  const [confirmAction, setConfirmAction] = useState(null); // null | 'approve' | 'forward' | 'submit'
  const [actionBusy, setActionBusy] = useState(false);
  const [exportSheet, setExportSheet] = useState({
    open: false,
    loading: false,
    file: null,
    kind: 'Learning Plan',
  });

  // Back destination matching desktop defaultBack
  const backPath = useMemo(() => {
    if (location.state?.from && location.state.from !== '/') return location.state.from;
    if (roleKey === 'vpaa') {
      const dept = searchParams.get('dept');
      return dept ? `/vpaa/approved-plans?dept=${encodeURIComponent(dept)}` : '/vpaa/approved-plans';
    }
    if (roleKey === 'dean') return '/dean/learning-plans';
    if (roleKey === 'program-head') return '/program-head/learning-plans';
    if (roleKey === 'director-of-libraries') return '/library/learning-plans';
    if (roleKey === 'industry-consultant') return '/consultant/learning-plans';
    if (roleKey === 'instructor') return '/instructor/assigned-courses';
    return '/';
  }, [location.state?.from, roleKey, searchParams]);

  // Clear legacy localStorage comment cache
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  // Load course details (when role has access)
  useEffect(() => {
    if (!validPcId || !visibleSections.includes('Course Details')) {
      setCourseDetailsLoading(false);
      return undefined;
    }
    let mounted = true;
    setCourseDetailsLoading(true);
    setCourseDetailsError('');
    fetchJson(`/api/course-details/${offeringKey(validPcId, validRevNum)}`)
      .then((res) => {
        if (mounted) setCourseDetails(res || null);
      })
      .catch((err) => {
        if (mounted) {
          setCourseDetails(null);
          setCourseDetailsError(apiErrorMessage(err, 'Could not load course details.'));
        }
      })
      .finally(() => {
        if (mounted) setCourseDetailsLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [validPcId, validRevNum, visibleSections, refreshKey]);

  // Load CO-PO + Coverage for comment box options
  useEffect(() => {
    if (!validPcId) return undefined;
    let mounted = true;
    if (visibleSections.includes('Course and Program Outcome Alignment')) {
      fetchJson(`/api/course-outcome-alignment/${offeringKey(validPcId, validRevNum)}`)
        .then((res) => {
          if (mounted && res) {
            setCpaData({
              courseOutcomes: res.courseOutcomes || [],
              programOutcomes: res.programOutcomes || [],
            });
          }
        })
        .catch(() => {});
    }
    if (visibleSections.includes('Course Coverage')) {
      fetchJson(`/api/course-coverage/${offeringKey(validPcId, validRevNum)}`)
        .then((res) => {
          if (mounted) setCoverageData(res || null);
        })
        .catch(() => {});
    }
    return () => {
      mounted = false;
    };
  }, [validPcId, validRevNum, visibleSections, refreshKey]);

  // Load References Summary
  useEffect(() => {
    if (!validPcId || !visibleSections.includes('References Summary')) {
      setRefLoading(false);
      return undefined;
    }
    let mounted = true;
    setRefLoading(true);
    fetchJson(`/api/courses/${offeringKey(validPcId, validRevNum)}/references`)
      .then((res) => {
        if (mounted) setRefData(res || null);
      })
      .catch(() => {
        if (mounted) setRefData(null);
      })
      .finally(() => {
        if (mounted) setRefLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [validPcId, validRevNum, visibleSections, refreshKey]);

  // Load reference library (for Director of Libraries title lookup)
  useEffect(() => {
    if (roleKey !== 'director-of-libraries') return undefined;
    let live = true;
    loadLibrary()
      .then((refs) => {
        if (live) setLibraryRefs(refs);
      })
      .catch(() => {
        if (live) setLibraryRefs([]);
      });
    return () => {
      live = false;
    };
  }, [roleKey]);

  // Load comments
  useEffect(() => {
    if (!codeToUse) {
      setGlobalComments([]);
      setCommentsLoaded(true);
      return undefined;
    }
    let mounted = true;
    const qs = validPcId ? `?pcId=${validPcId}` : '';
    fetchJson(`/api/comments/by-course/${encodeURIComponent(codeToUse)}${qs}`)
      .then((rows) => {
        if (mounted) {
          setGlobalComments(toPanelComments(rows, codeToUse));
          setCommentsError('');
          setCommentsLoaded(true);
        }
      })
      .catch(() => {
        if (mounted) {
          setGlobalComments([]);
          setCommentsError('Comments could not be loaded.');
          setCommentsLoaded(true);
        }
      });
    return () => {
      mounted = false;
    };
  }, [validPcId, codeToUse, refreshKey]);

  // Open comments sheet if deep-linked with ?comment=...
  useEffect(() => {
    if (searchParams.get('comment') && commentsLoaded && globalComments.length > 0) {
      setCommentsOpen(true);
    }
  }, [searchParams, commentsLoaded, globalComments.length]);

  // Load plan changes (when resubmitted)
  useEffect(() => {
    setPlanChanges(null);
    if (!validPcId || ['draft', 'returned', 'approved', ''].includes(workflowState.currentStage || '')) {
      return undefined;
    }
    let live = true;
    fetchJson(`/api/plan-changes/${validPcId}`)
      .then((data) => {
        if (live && data?.since) setPlanChanges(data);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [validPcId, workflowState.currentStage]);

  // Load consultant signoffs (on approved plans)
  const planClosed = workflowState.currentStage === 'approved';
  useEffect(() => {
    if (!validPcId || !planClosed) {
      setSignoffs([]);
      return undefined;
    }
    let live = true;
    fetchJson(`/api/course-consultants/signoffs/${validPcId}`)
      .then((rows) => {
        if (live) setSignoffs(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [validPcId, planClosed]);

  // Instructor local suggestions
  useEffect(() => {
    setSuggestions(getSuggestions(codeToUse));
  }, [codeToUse, refreshKey]);

  const coverage = useMemo(
    () => withWeekRows(coverageData) || { ilos: [], topics: [], assessments: [] },
    [coverageData]
  );

  const allReferences = useMemo(() => {
    if (!refData) return [];
    if (Array.isArray(refData)) return refData;
    if (refData.data) {
      if (Array.isArray(refData.data)) return refData.data;
      const merged = [
        ...(refData.data.Textbook || []),
        ...(refData.data['Open Educational Resources'] || []),
        ...(refData.data['Online Resources'] || []),
      ];
      if (merged.length) return merged;
      return refData.data.references || [];
    }
    if (
      refData.Textbook ||
      refData['Open Educational Resources'] ||
      refData['Online Resources']
    ) {
      return [
        ...(refData.Textbook || []),
        ...(refData['Open Educational Resources'] || []),
        ...(refData['Online Resources'] || []),
      ];
    }
    return refData.references || [];
  }, [refData]);

  const realILOs = useMemo(
    () => (coverage?.ilos || []).map((ilo) => ilo.id).filter(Boolean),
    [coverage]
  );

  const realCoToIlos = useMemo(() => {
    const map = {};
    if (!coverage?.ilos || !cpaData.courseOutcomes.length) return map;
    cpaData.courseOutcomes.forEach((co, idx) => {
      const coLabel = `CO${idx + 1}`;
      const matches = coverage.ilos
        .map((ilo) => ilo.id)
        .filter((id) => id && id.split('-')[0] === coLabel);
      if (matches.length) map[coLabel] = matches;
    });
    return map;
  }, [coverage, cpaData.courseOutcomes]);

  const iloLabels = useMemo(() => {
    const labels = {};
    const seen = {};
    for (const ilo of coverage?.ilos || []) {
      if (!ilo?.id) continue;
      if (ilo.label) {
        labels[ilo.id] = ilo.label;
        continue;
      }
      const co = String(ilo.id).split('-')[0];
      if (ilo.isOrientation) {
        labels[ilo.id] = `${co} · Orientation`;
        continue;
      }
      seen[co] = (seen[co] || 0) + 1;
      labels[ilo.id] = `${co}-ILO${seen[co]}`;
    }
    return labels;
  }, [coverage]);

  const visibleComments = useMemo(() => {
    if (roleKey === 'instructor') {
      return globalComments.filter((c) => !(c.recipientRole === 'program_head' && !c.resolved));
    }
    return globalComments;
  }, [globalComments, roleKey]);

  const openCommentCount = visibleComments.filter(
    (c) => !c.resolved && c.role !== 'Industry Consultant'
  ).length;

  const reviewRecordAvailable = canReviewLoadedCourse({
    pcId: validPcId,
    revNum: validRevNum,
    code: codeToUse,
    details: visibleSections.includes('Course Details') ? courseDetails : workflowPlan,
    error: visibleSections.includes('Course Details') ? courseDetailsError : workflowError,
  });

  // Role & Stage Permission Gates
  const isApprover = ['director-of-libraries', 'program-head', 'dean'].includes(roleKey);
  const deanReturnWithMe =
    roleKey === 'program-head' && workflowState.currentStage === 'with_program_head';

  const hasRoleApproved = () => {
    if (roleKey === 'director-of-libraries') {
      return workflowState.parallelReview?.library_director?.status === 'done';
    }
    if (roleKey === 'program-head') {
      return (
        workflowState.programHead?.status === 'done' ||
        workflowState.parallelReview?.program_head?.status === 'done'
      );
    }
    if (roleKey === 'dean') return workflowState.dean?.status === 'done';
    return false;
  };

  const canReturnNow = (() => {
    if (planClosed) return false;
    const stage = workflowState.currentStage || 'submitted';
    if (['draft', 'returned', 'approved', 'with_program_head'].includes(stage)) return false;
    if (roleKey === 'director-of-libraries' || roleKey === 'program-head') {
      return stage === 'submitted' || stage === 'parallel_review';
    }
    if (roleKey === 'dean') return stage === 'dean' || stage === 'dean_review';
    return false;
  })();

  const canAcceptNow =
    reviewRecordAvailable && !hasRoleApproved() && canAcceptOnStage(roleKey, workflowState);

  const commentMode =
    roleKey === 'industry-consultant' ? 'suggest' : deanReturnWithMe ? 'comment' : 'return';

  const waitingNotice =
    isApprover &&
    effectiveStatus !== 'approved' &&
    reviewRecordAvailable &&
    (!canActOnStage(roleKey, workflowState) || workflowState.currentStage === 'returned') &&
    !hasRoleApproved()
      ? roleKey === 'dean' &&
        !['returned', 'draft', 'with_program_head'].includes(workflowState.currentStage)
        ? 'Your review opens once the Director of Libraries and the Program Head have both approved this plan.'
        : workflowState.currentStage === 'returned'
          ? 'Returned to the instructor. Your review reopens once they resubmit.'
          : 'Waiting on another stage in the approval chain.'
      : null;

  // Workflow Action Helper
  const recordWorkflowAction = useCallback(
    (actionType, note) => {
      const actor = ACTOR_ROLE_MAP[roleKey];
      if (!actor || !codeToUse) {
        return Promise.reject(new Error('This role cannot record a workflow action.'));
      }
      return fetchJson('/api/assignments/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actor_role: actor,
          action_type: actionType,
          pcId: validPcId,
          code: codeToUse,
          ...(note ? { note } : {}),
        }),
      });
    },
    [codeToUse, roleKey, validPcId]
  );

  // Submit Comments & (optionally) Return Plan
  const handleSubmitComment = async (payload) => {
    const gate = validateReturn(payload);
    if (!gate.ok) return gate.error;
    if (!codeToUse) return 'This course could not be identified.';

    const written = (payload.comments || []).filter((c) => c.text?.trim());
    const incoming = written.filter((inc) => !isDuplicateComment(globalComments, inc));
    if (written.length > 0 && incoming.length === 0) {
      return 'Duplicate comment: identical content already exists for this target.';
    }

    const forMap = { Topic: 'topics', References: 'references', TLA: 'tlas' };
    const commenterRole = COMMENT_ROLE_MAP[roleKey] || roleKey.toUpperCase();
    const bodies = [];

    if (roleKey === 'director-of-libraries') {
      const suggested = payload.suggestedReferences || [];
      const suggestionLine =
        suggested.length > 0
          ? `Suggested reference${suggested.length > 1 ? 's' : ''}: ` +
            suggested.map((r) => `${r.title}${r.authors ? ` — ${r.authors}` : ''}`).join('; ')
          : '';
      incoming.forEach((c, idx) => {
        const refMatch =
          allReferences.find((r) => String(r.id) === String(c.commentedRefId)) ||
          libraryRefs.find((r) => serverId(r.id) === serverId(c.commentedRefId));
        const text = c.text.trim();
        bodies.push({
          message: idx === 0 && suggestionLine ? `${text}\n\n${suggestionLine}` : text,
          comment_for: 'references',
          comment_type: 'reference-issue',
          target_titles: refMatch?.title ? [refMatch.title] : [],
        });
      });
      if (incoming.length === 0 && suggestionLine) {
        bodies.push({
          message: suggestionLine,
          comment_for: 'references',
          comment_type: 'suggestion',
          target_titles: [],
        });
      }
    } else {
      for (const c of incoming) {
        const coIndex = c.courseOutcome
          ? parseInt(String(c.courseOutcome).replace(/\D/g, ''), 10)
          : null;
        const place = parseCommentPlace(c.ilo);
        if (!coIndex || !place || place.coIndex !== coIndex) {
          return 'Pick a course outcome and a week for every comment.';
        }
        bodies.push({
          message: String(c.text || '').trim(),
          comment_type: c.commentType || null,
          co_index: coIndex,
          ...(place.weekIndex ? { week_index: place.weekIndex } : { ilo_index: place.iloIndex }),
          comment_for: forMap[c.coverageType] || null,
          target_titles: Array.isArray(c.coverageDetail)
            ? c.coverageDetail
            : c.coverageDetail
              ? [c.coverageDetail]
              : [],
        });
      }
    }

    let saved = 0;
    try {
      for (const body of bodies) {
        await fetchJson('/api/comments/by-course', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: codeToUse,
            pcId: validPcId,
            commenter_role: commenterRole,
            ...body,
          }),
        });
        saved += 1;
      }
    } catch (err) {
      setRefreshKey((k) => k + 1);
      const reason = apiErrorMessage(err, 'The comment could not be saved.');
      return saved > 0
        ? `${saved} of ${bodies.length} comments were saved; the rest failed: ${reason}`
        : `${reason}${commentMode === 'return' ? ' The plan was not returned.' : ''}`;
    }

    if (payload.suggestedReferences?.length > 0) {
      const reviewer = getSession()?.name || 'Reviewer';
      payload.suggestedReferences.forEach((ref) => addSuggestion(codeToUse, ref, reviewer));
    }

    setRefreshKey((k) => k + 1);

    if (commentMode === 'return') {
      try {
        await recordWorkflowAction('RETURNED');
        reloadWorkflow();
      } catch (err) {
        return apiErrorMessage(
          err,
          'Your comments were saved, but the plan could not be returned.'
        );
      }
    }
    return true;
  };

  // Resolve Comment
  const handleResolveComment = (commentId) => {
    setGlobalComments((prev) =>
      prev.map((c) =>
        c.id === commentId
          ? { ...c, resolved: true, status: 'resolved', resolvedAt: new Date().toISOString() }
          : c
      )
    );
    const idStr = String(commentId);
    if (idStr.startsWith('server-')) {
      const numId = Number(idStr.replace('server-', ''));
      if (!Number.isNaN(numId)) {
        fetchJson('/api/comments/update-resolution', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ updates: [{ comment_id: numId, resolved_status: true }] }),
        }).catch(() => {});
      }
    }
  };

  // Show Comment in Plan
  const handleShowInPlan = (comment) => {
    const targetSection = sectionOfComment(comment);
    if (targetSection && visibleSections.includes(targetSection)) {
      setSelectedSection(targetSection);
    }
    if (targetSection === 'References Summary') {
      const details = Array.isArray(comment.coverageDetail)
        ? comment.coverageDetail
        : comment.coverageDetail
          ? [comment.coverageDetail]
          : [];
      if (details[0]) {
        setFlashRefTitle(details[0]);
        setTimeout(() => setFlashRefTitle(''), 3000);
      }
    }
  };

  // Approve / Forward / Submit Confirm Executor
  const executeConfirmedAction = async () => {
    const action = confirmAction;
    if (!action) return;
    setActionBusy(true);
    try {
      if (action === 'approve') {
        await recordWorkflowAction('ACCEPTED');
        reloadWorkflow();
        setRefreshKey((k) => k + 1);
        mobileToast(
          roleKey === 'dean'
            ? 'Learning Plan approved!'
            : 'Approved. The plan moves on to the next stage.'
        );
      } else if (action === 'forward') {
        await recordWorkflowAction('FORWARDED');
        reloadWorkflow();
        setRefreshKey((k) => k + 1);
        mobileToast("Forwarded to the instructor with the Dean's comments.");
      } else if (action === 'submit') {
        await recordWorkflowAction('SUBMITTED');
        reloadWorkflow();
        setRefreshKey((k) => k + 1);
        mobileToast('Learning plan submitted for review.');
        navigate(backPath);
      }
      setConfirmAction(null);
    } catch (err) {
      mobileToast(apiErrorMessage(err, 'Action could not be completed.'), 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const sendBackToDean = (note) =>
    recordWorkflowAction('COUNTERED', note)
      .then(() => {
        reloadWorkflow();
        setRefreshKey((k) => k + 1);
        mobileToast('Sent back to the Dean.');
        return true;
      })
      .catch((err) => apiErrorMessage(err, 'The plan could not be sent back.'));

  // Export Syllabus or Review Record
  const runExportSyllabus = async () => {
    setMoreSheetOpen(false);
    setExportSheet({ open: true, loading: true, file: null, kind: 'Learning Plan' });
    try {
      const logoUrl = new URL(unclogo, window.location.origin).href;
      const file = await buildSyllabusExportFile({
        pcId: validPcId,
        revNum: validRevNum,
        code: codeToUse,
        workflow: workflowState,
        logoUrl,
      });
      setExportSheet({ open: true, loading: false, file, kind: 'Learning Plan' });
    } catch (err) {
      setExportSheet({ open: false, loading: false, file: null, kind: 'Learning Plan' });
      mobileToast(apiErrorMessage(err, 'Could not generate learning plan export.'), 'error');
    }
  };

  const runExportReviewRecord = async () => {
    setMoreSheetOpen(false);
    setExportSheet({ open: true, loading: true, file: null, kind: 'Review Record' });
    try {
      const file = await buildReviewRecordFile({ pcId: validPcId, code: codeToUse });
      setExportSheet({ open: true, loading: false, file, kind: 'Review Record' });
    } catch (err) {
      setExportSheet({ open: false, loading: false, file: null, kind: 'Review Record' });
      mobileToast(apiErrorMessage(err, 'Could not build review record.'), 'error');
    }
  };

  const closeExportSheet = () => {
    if (exportSheet.file?.file_url?.startsWith('blob:')) {
      URL.revokeObjectURL(exportSheet.file.file_url);
    }
    setExportSheet({ open: false, loading: false, file: null, kind: 'Learning Plan' });
  };

  const mySignoff = signoffs.find((s) => s.mine);
  const yourChanged = planChanges ? (planChanges.changes || []).filter((c) => c.yours).length : 0;

  // Fatal workflow access / unavailable screen
  if (workflowError) {
    const noAccess = /do not have access/i.test(workflowError);
    return (
      <MobileShell
        title="Review Unavailable"
        onBack={() => navigate(backPath)}
        backLabel="Back to learning plans"
        hideBottomNav
      >
        <div className={styles.pageStack}>
          <MobileAlert tone="error">
            <strong>{noAccess ? 'No access to this learning plan' : 'Learning plan unavailable'}</strong>
            <div style={{ marginTop: 4 }}>{workflowError}</div>
          </MobileAlert>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnBlock}`}
            onClick={() => navigate(backPath)}
          >
            Back to course list
          </button>
        </div>
      </MobileShell>
    );
  }

  const sectionIdx = visibleSections.indexOf(selectedSection);
  const prevSec = sectionIdx > 0 ? visibleSections[sectionIdx - 1] : null;
  const nextSec =
    sectionIdx >= 0 && sectionIdx < visibleSections.length - 1
      ? visibleSections[sectionIdx + 1]
      : null;

  const displayTitle =
    courseDetails?.name || workflowPlan?.title || workflowPlan?.name || '';
  const approved = effectiveStatus === 'approved' || planClosed;

  const showCommentsBtn = roleKey !== 'vpaa' && roleKey !== 'industry-consultant';
  const showMoreMenu =
    (approved && wholePlanAccess) ||
    roleKey === 'program-head' ||
    ((approved || exportInfo.allowed) && wholePlanAccess) ||
    Boolean(validPcId);

  return (
    <MobileShell
      topBarTitle={codeToUse || 'Learning Plan Review'}
      onBack={() => navigate(backPath)}
      backLabel="Back to learning plans"
      hideBottomNav
    >
      <div className={styles.pageStack}>
        {/* Course Summary Header Card */}
        {resolvedMeta.loading ? (
          <MCardSkeleton count={1} label="Loading learning plan…" />
        ) : (
          <div className={styles.reviewHeaderCard}>
            <div className={styles.cardTopRow}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className={styles.courseCode}>{codeToUse || 'Learning Plan'}</div>
                {displayTitle && <div className={styles.courseTitle}>{displayTitle}</div>}
              </div>
              <span
                className={`${styles.pill} ${styles.pillNoWrap} ${
                  approved
                    ? styles.pillApproved
                    : effectiveStatus === 'returned'
                      ? styles.pillReturned
                      : styles.pillPending
                }`}
              >
                {approved ? 'Approved' : effectiveStatus === 'returned' ? 'Returned' : 'In Review'}
              </span>
            </div>

            <div className={styles.pillRow}>
              {validRevNum && (
                <span className={`${styles.pill} ${styles.pillNeutral}`}>
                  Revision {validRevNum}
                </span>
              )}
              {planChanges && (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                  onClick={() => setPlanChangesOpen(true)}
                >
                  <FileDiff size={15} aria-hidden="true" />
                  <span>
                    {planChanges.changes.length} change{planChanges.changes.length === 1 ? '' : 's'}
                    {yourChanged > 0 ? ` (${yourChanged} yours)` : ''}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Approval Chain + Context Banners */}
        <MobileApprovalChainCard
          workflow={workflowState}
          loading={!workflowLoaded}
          activeRole={roleKey}
          onActivate={() => setConfirmAction('approve')}
          signoffs={signoffs}
        />

        {signoffs.length > 0 && (
          <MobileAlert tone="success">
            Industry Consultant signed by{' '}
            {signoffs
              .map(
                (s) =>
                  `${s.name} (${new Date(s.signedAt).toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })})`
              )
              .join(', ')}
          </MobileAlert>
        )}

        {waitingNotice && <MobileAlert tone="info">{waitingNotice}</MobileAlert>}

        {deanReturnWithMe && (
          <MobileAlert tone="warning">
            Returned by the Dean. You may add comments, forward this plan to the instructor, or send
            it back to the Dean with an explanation.
          </MobileAlert>
        )}

        {/* Collapsible Version History & Earlier Consultant Notes */}
        {validPcId && <MobileVersionHistoryCard pcId={validPcId} />}
        {validPcId && <MobileEarlierConsultantNotesCard pcId={validPcId} />}

        {/* Instructor Library Reference Suggestions Card */}
        {roleKey === 'instructor' && suggestions.length > 0 && (
          <div className={styles.card}>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--m-ink)' }}>
              Library Reference Suggestions ({suggestions.length})
            </div>
            {suggestions.map((sug) => (
              <div
                key={sug.id}
                style={{
                  padding: 10,
                  borderRadius: 'var(--m-radius-sm)',
                  border: '1px solid var(--m-border)',
                  background: 'var(--m-canvas)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--m-ink)' }}>
                  {sug.reference?.title || 'Suggested reference'}
                </div>
                {sug.reference?.authors && (
                  <div style={{ fontSize: 13, color: 'var(--m-ink-muted)' }}>
                    {sug.reference.authors}
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      acceptSuggestion(sug.id);
                      setRefreshKey((k) => k + 1);
                      mobileToast('Reference added to the learning plan.');
                    }}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      rejectSuggestion(sug.id);
                      setRefreshKey((k) => k + 1);
                      mobileToast('Suggestion rejected.', 'info');
                    }}
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Sticky Section Tab Rail */}
        {visibleSections.length > 1 && (
          <div className={styles.sectionRailSticky}>
            <div className={styles.chipRail} role="tablist" aria-label="Learning plan sections">
              {ALL_SECTIONS.filter((s) => visibleSections.includes(s.key)).map((sec) => {
                const active = selectedSection === sec.key;
                return (
                  <button
                    key={sec.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`${styles.sectionTabBtn} ${active ? styles.sectionTabActive : ''}`}
                    onClick={() => setSelectedSection(sec.key)}
                  >
                    {sec.short}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Plan Section Body */}
        {validPcId && (
          <div className={styles.sectionBlock}>
            {selectedSection === 'Course Details' && (
              <MobileCourseDetailsSection
                offeringID={validPcId}
                revisionNum={validRevNum || 1}
                fetchJson={fetchJson}
                isReadOnly
              />
            )}

            {selectedSection === 'Course and Program Outcome Alignment' && (
              <MobileOutcomeAlignmentSection
                offeringID={validPcId}
                revisionNum={validRevNum || 1}
                fetchJson={fetchJson}
                isReadOnly
              />
            )}

            {selectedSection === 'Course Coverage' && (
              <MobileCourseCoverageReadOnly
                offeringID={validPcId}
                revisionNum={validRevNum || 1}
                status={effectiveStatus}
                fetchJson={fetchJson}
              />
            )}

            {selectedSection === 'References Summary' && (
              <MobileReviewReferencesSection
                references={allReferences}
                loading={refLoading}
                comments={visibleComments}
                flashRefTitle={flashRefTitle}
              />
            )}

            {selectedSection === 'Criteria for Grading' && (
              <MobileCriteriaForGradingSection
                offeringID={validPcId}
                revisionNum={validRevNum || 1}
                fetchJson={fetchJson}
                isReadOnly
              />
            )}
          </div>
        )}

        {/* Section Prev / Next Navigation */}
        {visibleSections.length > 1 && (
          <div className={styles.sectionNavFooter}>
            {prevSec ? (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                onClick={() => setSelectedSection(prevSec)}
              >
                <ChevronLeft size={16} aria-hidden="true" />
                <span>{ALL_SECTIONS.find((s) => s.key === prevSec)?.short || 'Previous'}</span>
              </button>
            ) : (
              <span />
            )}

            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--m-ink-muted)' }}>
              {sectionIdx + 1} / {visibleSections.length}
            </span>

            {nextSec ? (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                onClick={() => setSelectedSection(nextSec)}
              >
                <span>{ALL_SECTIONS.find((s) => s.key === nextSec)?.short || 'Next'}</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            ) : (
              <span />
            )}
          </div>
        )}

        <div className={styles.reviewDockSpacer} />
      </div>

      {/* Sticky Bottom Review Action Dock */}
      <div className={styles.reviewActionDock} role="toolbar" aria-label="Review actions">
        {showCommentsBtn && (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary}`}
            onClick={() => setCommentsOpen(true)}
            aria-label={`Comments (${visibleComments.length})`}
          >
            <MessageSquare size={17} aria-hidden="true" />
            <span>{openCommentCount > 0 ? `${openCommentCount}` : visibleComments.length}</span>
          </button>
        )}

        {/* Program Head triaging Dean return */}
        {deanReturnWithMe && (
          <>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.dockActionFlex}`}
              onClick={() => setSendBackOpen(true)}
            >
              <RotateCcw size={16} aria-hidden="true" />
              <span>Send back</span>
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.dockActionFlex}`}
              onClick={() => setConfirmAction('forward')}
            >
              <Send size={16} aria-hidden="true" />
              <span>Forward</span>
            </button>
          </>
        )}

        {/* Active Approvers (Director of Libraries, Program Head, Dean) */}
        {!deanReturnWithMe && isApprover && (canReturnNow || canAcceptNow) && (
          <>
            {canReturnNow && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnDangerOutline} ${styles.dockActionFlex}`}
                onClick={() => setCommentBoxOpen(true)}
              >
                <RotateCcw size={16} aria-hidden="true" />
                <span>Return</span>
              </button>
            )}
            {canAcceptNow && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSuccess} ${styles.dockActionFlex}`}
                onClick={() => setConfirmAction('approve')}
              >
                <Check size={17} aria-hidden="true" />
                <span>Approve</span>
              </button>
            )}
          </>
        )}

        {/* Industry Consultant on Approved Plan */}
        {roleKey === 'industry-consultant' && planClosed && (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.dockActionFlex}`}
            onClick={() => setConsultantReviewOpen(true)}
          >
            <PenTool size={16} aria-hidden="true" />
            <span>{mySignoff ? 'View my review' : 'Suggest & Sign'}</span>
          </button>
        )}

        {/* VPAA on Approved Plan */}
        {roleKey === 'vpaa' && (approved || exportInfo.allowed) && (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.dockActionFlex}`}
            onClick={runExportSyllabus}
          >
            <Download size={17} aria-hidden="true" />
            <span>Export PDF</span>
          </button>
        )}

        {/* Instructor Submit */}
        {roleKey === 'instructor' &&
          ['draft', 'returned'].includes(workflowState.currentStage || '') && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.dockActionFlex}`}
              onClick={() => setConfirmAction('submit')}
            >
              <Send size={16} aria-hidden="true" />
              <span>
                {workflowState.currentStage === 'returned' ? 'Submit Revision' : 'Submit'}
              </span>
            </button>
          )}

        {/* Fallback spacer so More button aligns cleanly */}
        {!deanReturnWithMe &&
          !(isApprover && (canReturnNow || canAcceptNow)) &&
          !(roleKey === 'industry-consultant' && planClosed) &&
          !(roleKey === 'vpaa' && (approved || exportInfo.allowed)) &&
          !(
            roleKey === 'instructor' &&
            ['draft', 'returned'].includes(workflowState.currentStage || '')
          ) && <div style={{ flex: 1 }} />}

        {showMoreMenu && (
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => setMoreSheetOpen(true)}
            aria-label="More actions"
            aria-haspopup="dialog"
          >
            <MoreVertical size={20} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* More Actions BottomSheet */}
      <BottomSheet
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        title="More Actions"
        subtitle={codeToUse || 'Learning Plan'}
      >
        <div className={styles.sheetActionList}>
          {deanReturnWithMe && (
            <button
              type="button"
              className={styles.sheetActionItem}
              onClick={() => {
                setMoreSheetOpen(false);
                setCommentBoxOpen(true);
              }}
            >
              <MessageSquare size={18} aria-hidden="true" />
              <span>
                Add comment
                <span className={styles.sheetActionDesc}>
                  Attach additional Program Head remarks before forwarding
                </span>
              </span>
            </button>
          )}

          {approved && wholePlanAccess && (
            <button
              type="button"
              className={styles.sheetActionItem}
              onClick={() => {
                setMoreSheetOpen(false);
                setRevisionsOpen(true);
              }}
            >
              <Clock size={18} aria-hidden="true" />
              <span>
                Revisions
                <span className={styles.sheetActionDesc}>
                  Inspect past revisions and snapshot history
                </span>
              </span>
            </button>
          )}

          {roleKey === 'program-head' && approved && (
            <button
              type="button"
              className={styles.sheetActionItem}
              onClick={() => {
                setMoreSheetOpen(false);
                setFutureSuggestionsOpen(true);
              }}
            >
              <MessageSquare size={18} aria-hidden="true" />
              <span>
                Consultant suggestions
                <span className={styles.sheetActionDesc}>
                  Read industry consultant notes for the next revision
                </span>
              </span>
            </button>
          )}

          {roleKey === 'program-head' && (
            <button
              type="button"
              className={styles.sheetActionItem}
              onClick={() => {
                setMoreSheetOpen(false);
                setConsultantDialogOpen(true);
              }}
            >
              <UserPlus size={18} aria-hidden="true" />
              <span>
                Industry consultant
                <span className={styles.sheetActionDesc}>
                  Assign or remove this course&apos;s industry consultant
                </span>
              </span>
            </button>
          )}

          {validPcId && (
            <button
              type="button"
              className={styles.sheetActionItem}
              onClick={runExportReviewRecord}
            >
              <FileText size={18} aria-hidden="true" />
              <span>
                Review record
                <span className={styles.sheetActionDesc}>
                  Accreditation log of all comments and approvals
                </span>
              </span>
            </button>
          )}

          {(approved || exportInfo.allowed) && wholePlanAccess && (
            <button
              type="button"
              className={styles.sheetActionItem}
              onClick={runExportSyllabus}
            >
              <Download size={18} aria-hidden="true" />
              <span>
                {exportInfo.pendingDean ? 'Export (pending Dean approval)' : 'Export Learning Plan'}
                <span className={styles.sheetActionDesc}>
                  Preview and download official UNC PDF layout
                </span>
              </span>
            </button>
          )}
        </div>
      </BottomSheet>

      {/* Review Studio Sheets & Modals */}
      <MobileCommentsDrawerSheet
        open={commentsOpen}
        onClose={() => setCommentsOpen(false)}
        comments={visibleComments}
        loading={!commentsLoaded}
        error={commentsError}
        iloLabels={iloLabels}
        emptyHint={
          roleKey === 'director-of-libraries'
            ? 'Use Return to comment on a reference or suggest one from the library.'
            : 'Reviewer comments for this learning plan will appear here.'
        }
        canResolve={(comment) =>
          ({ instructor: 'instructor', 'program-head': 'program_head' }[roleKey]) ===
          comment.recipientRole
        }
        onResolve={handleResolveComment}
        canShowInPlan={(comment) =>
          Boolean(sectionOfComment(comment) && visibleSections.includes(sectionOfComment(comment)))
        }
        onShowInPlan={handleShowInPlan}
      />

      <MobileReviewCommentSheet
        open={commentBoxOpen}
        onClose={() => setCommentBoxOpen(false)}
        onSubmit={handleSubmitComment}
        courseOutcomes={cpaData.courseOutcomes}
        ilos={realILOs}
        approverRole={roleKey}
        coverageEntries={coverage?.ilos || []}
        syllabusTopics={coverage?.topics || []}
        syllabusReferences={allReferences}
        coToIlosProp={Object.keys(realCoToIlos).length ? realCoToIlos : undefined}
        iloLabels={iloLabels}
        mode={commentMode}
      />

      <MobileSendBackSheet
        open={sendBackOpen}
        onClose={() => setSendBackOpen(false)}
        onSend={sendBackToDean}
        courseCode={codeToUse}
      />

      <MobilePlanChangesSheet
        open={planChangesOpen}
        onClose={() => setPlanChangesOpen(false)}
        data={planChanges}
        courseCode={codeToUse}
      />

      <MobileConsultantDialogSheet
        open={consultantDialogOpen}
        onClose={() => setConsultantDialogOpen(false)}
        courseCode={codeToUse}
        pcId={validPcId}
        approved={approved}
      />

      <MobileConsultantReviewSheet
        open={consultantReviewOpen}
        pcId={validPcId}
        signedAt={mySignoff?.signedAt || null}
        onSigned={(row) =>
          setSignoffs((prev) => [
            ...prev.filter((s) => !s.mine),
            { ...row, mine: true },
          ])
        }
        onClose={() => setConsultantReviewOpen(false)}
      />

      <MobileFutureSuggestionsSheet
        open={futureSuggestionsOpen}
        pcId={validPcId}
        onClose={() => setFutureSuggestionsOpen(false)}
      />

      <MobileRevisionsSheet
        open={revisionsOpen}
        onClose={() => setRevisionsOpen(false)}
        pcId={validPcId}
        revNum={validRevNum || 1}
        status={effectiveStatus}
      />

      <MobileExportDocumentSheet
        open={exportSheet.open}
        file={exportSheet.file}
        kind={exportSheet.kind}
        loading={exportSheet.loading}
        onClose={closeExportSheet}
      />

      <MobileConfirmSheet
        open={confirmAction === 'approve'}
        title={roleKey === 'dean' ? 'Give final approval?' : 'Approve this learning plan?'}
        message={
          roleKey === 'dean'
            ? `This gives ${codeToUse} its final approval. The plan is locked for editing and goes to the VPAA and the course's industry consultant.`
            : `Your approval of ${codeToUse} is recorded with your name. Once the Director of Libraries and the Program Head have both approved, it moves to the Dean.`
        }
        confirmLabel={roleKey === 'dean' ? 'Give final approval' : 'Approve'}
        busyLabel="Recording approval…"
        busy={actionBusy}
        onCancel={() => setConfirmAction(null)}
        onConfirm={executeConfirmedAction}
      />

      <MobileConfirmSheet
        open={confirmAction === 'forward'}
        title="Forward to instructor?"
        message={`This forwards ${codeToUse} along with the Dean's comments back to the instructor for revision.`}
        confirmLabel="Forward"
        busyLabel="Forwarding…"
        busy={actionBusy}
        onCancel={() => setConfirmAction(null)}
        onConfirm={executeConfirmedAction}
      />

      <MobileConfirmSheet
        open={confirmAction === 'submit'}
        title={
          workflowState.currentStage === 'returned'
            ? 'Submit revision?'
            : 'Submit for review?'
        }
        message={`${codeToUse} will be sent to the Director of Libraries and Program Head for parallel review.`}
        confirmLabel={
          workflowState.currentStage === 'returned' ? 'Submit revision' : 'Submit'
        }
        busyLabel="Submitting…"
        busy={actionBusy}
        onCancel={() => setConfirmAction(null)}
        onConfirm={executeConfirmedAction}
      />

      {actionBusy && !confirmAction && <MShimmerBar label="Processing action…" />}
    </MobileShell>
  );
}

export default MobileLearningPlanReviewPage;
