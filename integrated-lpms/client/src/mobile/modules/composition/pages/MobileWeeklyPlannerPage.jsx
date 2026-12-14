import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  BookOpen,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  Layers,
  MessageSquare,
  RotateCcw,
} from 'lucide-react';
import { fetchJson } from '../../../../modules/composition/utils/api.js';
import { stripOutcomeBrackets } from '../../../../shared/outcomeText.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import { MobileTopicsTab, serializeTopics } from '../components/MobileTopicsTab.jsx';
import { MobileTlasTab } from '../components/MobileTlasTab.jsx';
import { MobileReferencesTab } from '../components/MobileReferencesTab.jsx';
import {
  MobileAiTopicSuggestSheet,
  MobileImportPreviousSheet,
  MobileReviewFeedbackSheet,
} from '../components/MobilePlannerModals.jsx';
import styles from '../styles/CompositionMobile.module.css';

const formatRoleLabel = (raw) => {
  const map = {
    INDUSTRY_CONSULTANT: 'Industry Consultant',
    PROGRAM_HEAD: 'Program Head',
    LIBRARY_DIRECTOR: 'Director of Libraries',
    DEAN: 'Dean',
    VPAA: 'VPAA',
    INSTRUCTOR: 'Instructor',
  };
  return (
    map[raw] ||
    String(raw || 'Approver')
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
};

const resolveStepFromParams = (params, fallbackStep = 0) => {
  const rawTab = String(params.get('tab') || '').trim().toLowerCase();
  if (rawTab === 'topics' || rawTab === 'topic') return 0;
  if (rawTab === 'tlas' || rawTab === 'tla') return 1;
  if (rawTab === 'references' || rawTab === 'reference') return 2;
  const rawStep = params.get('step');
  if (rawStep !== null && rawStep !== '') {
    const n = Number(rawStep);
    if (n === 0 || n === 1 || n === 2) return n;
  }
  return fallbackStep;
};

const formatCompactHrs = (mins) => {
  const hrs = (Number(mins) || 0) / 60;
  return Number.isInteger(hrs) ? String(hrs) : Number(hrs.toFixed(2)).toString();
};

export default function MobileWeeklyPlannerPage({ defaultTab = 'topics' }) {
  const navigate = useNavigate();
  const { courseCode, iloId, status } = useParams();
  const [searchParams] = useSearchParams();

  const fallbackStep = defaultTab === 'tlas' ? 1 : defaultTab === 'references' ? 2 : 0;
  const initialIsOrientation =
    searchParams.get('orientation') === 'true' || searchParams.get('orientation') === '1';

  const [isOrientation, setIsOrientation] = useState(initialIsOrientation);
  const [currentStep, setCurrentStep] = useState(() =>
    resolveStepFromParams(searchParams, fallbackStep)
  );
  const [activeWeekId, setActiveWeekId] = useState(iloId ? Number(iloId) : null);

  const [weekContext, setWeekContext] = useState({
    co_id: null,
    pc_offering_id: null,
    revision_number: 1,
    courseNo: '',
    courseTitle: '',
    courseDescription: '',
    courseCredit: '',
    courseContactHrs: '',
    courseHasLab: null,
    totalWeeklyHours: 5,
    orientationHours: 2,
    coNumber: null,
    coDescription: '',
    periodLabel: '',
    ilos: [],
    weeks: [],
    courseOutcomes: [],
    commentCountsByWeek: {},
  });

  const [contextLoading, setContextLoading] = useState(true);
  const [weekTopicsMap, setWeekTopicsMap] = useState({});
  const [weekAiCacheMap, setWeekAiCacheMap] = useState({});
  const initialWeekTopicsMapRef = useRef({});

  const topicRef = useRef(null);
  const tlaRef = useRef(null);
  const refRef = useRef(null);

  const [stepComments, setStepComments] = useState({ 0: [], 1: [], 2: [] });
  const [stepCommentCounts, setStepCommentCounts] = useState([0, 0, 0]);
  const [revisionReturnMeta, setRevisionReturnMeta] = useState({ byCommentId: {}, byRole: {} });

  const [columnValidations, setColumnValidations] = useState({
    topics: { isValid: false, isDirty: false, timeInfo: null },
    tlas: { isValid: false, isDirty: false },
    references: { isValid: false, isDirty: false },
  });
  const [savedTopicsVersion, setSavedTopicsVersion] = useState(0);
  const [highlightedFieldId, setHighlightedFieldId] = useState(null);

  const [coSheetOpen, setCoSheetOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const effectiveWeekId = activeWeekId || iloId;
  const getWeekCacheKey = useCallback(
    (wId, orientFlag) => `${orientFlag ? 'orient' : 'reg'}-${Number(wId)}`,
    []
  );

  useEffect(() => {
    setIsOrientation(initialIsOrientation);
  }, [iloId, initialIsOrientation]);

  useEffect(() => {
    if (!iloId) {
      setContextLoading(false);
      return undefined;
    }
    let mounted = true;
    setContextLoading(true);
    const orientParam = initialIsOrientation ? 'true' : 'false';

    fetchJson(`/api/topics/week-context/${encodeURIComponent(iloId)}?isOrientation=${orientParam}`)
      .then(async (ctx) => {
        if (!mounted || !ctx) return;
        let resolvedCos = Array.isArray(ctx.courseOutcomes) ? [...ctx.courseOutcomes] : [];
        const hasOrient = resolvedCos.some(
          (c) => Boolean(c.isOrientation) || Number(c.coNumber) === 0
        );

        if (!hasOrient && resolvedCos.length > 0) {
          const firstCo = resolvedCos[0];
          const firstWeekObj = firstCo.weeks?.[0] || null;
          const firstWeekId = firstCo.firstWeekId || firstWeekObj?.week_id || iloId;
          let orientIlos = initialIsOrientation && Array.isArray(ctx.ilos) ? ctx.ilos : [];
          let orientDesc =
            'Introduce students to the University and College Vision, Mission, and Objectives (VMO), course expectations, grading system, and ethical AI guidelines.';
          if (!initialIsOrientation && firstWeekId) {
            const orientCtx = await fetchJson(
              `/api/topics/week-context/${encodeURIComponent(firstWeekId)}?isOrientation=true`
            ).catch(() => null);
            if (!mounted) return;
            if (orientCtx?.ilos) orientIlos = orientCtx.ilos;
            if (orientCtx?.coDescription) orientDesc = orientCtx.coDescription;
          }
          const fallbackOrientHrs =
            Number(ctx.orientationHours) > 0
              ? Number(ctx.orientationHours)
              : ctx.courseHasLab === false
                ? 1
                : 2;
          resolvedCos = [
            {
              co_id: firstCo.co_id,
              coNumber: 0,
              isOrientation: true,
              periodShort: 'Orientation',
              periodLabel: 'Course Orientation',
              coDescription: orientDesc,
              ilos: orientIlos,
              weeks: firstWeekObj
                ? [{ ...firstWeekObj, hours: fallbackOrientHrs }]
                : (ctx.weeks || []).slice(0, 1),
              firstWeekId,
              unresolvedTotal: ctx.commentCountsByWeek?.[firstWeekId]?.orientation?.total || 0,
            },
            ...resolvedCos,
          ];
        }

        const resolvedHasLab = typeof ctx.courseHasLab === 'boolean' ? ctx.courseHasLab : null;
        setWeekContext({
          co_id: ctx.co_id || null,
          pc_offering_id: ctx.pc_offering_id || null,
          revision_number: ctx.revision_number || 1,
          courseNo: ctx.courseNo || courseCode || '',
          courseTitle: ctx.courseTitle || '',
          courseDescription: ctx.courseDescription || '',
          courseCredit: ctx.courseCredit || '',
          courseContactHrs: ctx.courseContactHrs || '',
          courseHasLab: resolvedHasLab,
          totalWeeklyHours: ctx.totalWeeklyHours || (resolvedHasLab === false ? 3 : 5),
          orientationHours: ctx.orientationHours || (resolvedHasLab === false ? 1 : 2),
          coNumber: initialIsOrientation ? 0 : ctx.coNumber ?? 1,
          coDescription: ctx.coDescription || '',
          periodLabel: initialIsOrientation ? 'Course Orientation' : ctx.periodLabel || '',
          ilos: Array.isArray(ctx.ilos) ? ctx.ilos : [],
          weeks: Array.isArray(ctx.weeks) ? ctx.weeks : [],
          courseOutcomes: resolvedCos,
          commentCountsByWeek: ctx.commentCountsByWeek || {},
        });
        if (ctx.activeWeekId) setActiveWeekId(Number(ctx.activeWeekId));
      })
      .catch(() => {
        if (mounted) setActiveWeekId(Number(iloId));
      })
      .finally(() => {
        if (mounted) setContextLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [iloId, initialIsOrientation, courseCode]);

  // Pre-populate other weeks' topics for AI Suggest & Continue Prev
  useEffect(() => {
    if (isOrientation || !Array.isArray(weekContext.weeks) || weekContext.weeks.length === 0) {
      return undefined;
    }
    let mounted = true;
    weekContext.weeks.forEach((w) => {
      const wid = Number(w.week_id);
      if (wid === Number(effectiveWeekId)) return;
      const key = getWeekCacheKey(wid, false);
      fetchJson(`/api/topics/assigned/${encodeURIComponent(wid)}?isOrientation=false`)
        .then((data) => {
          if (!mounted || !Array.isArray(data)) return;
          setWeekTopicsMap((prev) => (prev[key] !== undefined ? prev : { ...prev, [key]: data }));
          if (initialWeekTopicsMapRef.current[key] === undefined) {
            initialWeekTopicsMapRef.current[key] = serializeTopics(data);
          }
        })
        .catch(() => {});
    });
    return () => {
      mounted = false;
    };
  }, [weekContext.co_id, weekContext.weeks, isOrientation, effectiveWeekId, getWeekCacheKey]);

  // Revision return metadata for Returned comments
  useEffect(() => {
    if (status !== 'returned' || !weekContext.pc_offering_id) return undefined;
    let mounted = true;
    fetchJson(`/api/revisions/${encodeURIComponent(weekContext.pc_offering_id)}`)
      .then((data) => {
        if (!mounted || !Array.isArray(data?.revisions)) return;
        const rev =
          data.revisions.find((r) => Number(r.pcId) === Number(weekContext.pc_offering_id)) ||
          data.revisions[0];
        if (!rev?.timeline) return;
        const byCommentId = {};
        const byRole = {};
        let idx = 0;
        rev.timeline.forEach((ev) => {
          if (ev.type === 'RETURNED') {
            idx += 1;
            const entry = {
              returnNumber: idx,
              returnDate: ev.date,
              actorName: ev.actorName,
              actorRole: ev.actorRole,
            };
            (ev.comments || []).forEach((c) => {
              if (c?.id != null) byCommentId[Number(c.id)] = entry;
            });
          }
        });
        setRevisionReturnMeta({ byCommentId, byRole });
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [status, weekContext.pc_offering_id]);

  const handleTopicsChangeForWeek = useCallback(
    (wId, orientFlag, nextTopics) => {
      if (!wId) return;
      const key = getWeekCacheKey(wId, orientFlag);
      const norm = Array.isArray(nextTopics) ? nextTopics : [];
      if (initialWeekTopicsMapRef.current[key] === undefined) {
        initialWeekTopicsMapRef.current[key] = serializeTopics(norm);
      }
      setWeekTopicsMap((prev) => ({ ...prev, [key]: norm }));
    },
    [getWeekCacheKey]
  );

  const activeWeekIndex = weekContext.weeks.findIndex(
    (w) => Number(w.week_id) === Number(activeWeekId)
  );
  const activeWeekObj = activeWeekIndex >= 0 ? weekContext.weeks[activeWeekIndex] : null;
  const activeWeekNumber = activeWeekObj ? activeWeekObj.weekNumber || activeWeekIndex + 1 : 1;
  const activeWeekHours = activeWeekObj?.hours
    ? Number(activeWeekObj.hours)
    : isOrientation
      ? Number(weekContext.orientationHours) || (weekContext.courseHasLab === false ? 1 : 2)
      : Number(weekContext.totalWeeklyHours) || (weekContext.courseHasLab === false ? 3 : 5);
  const previousWeekId =
    !isOrientation && activeWeekIndex > 0 ? weekContext.weeks[activeWeekIndex - 1]?.week_id : null;

  const currentWeekCachedTopics = weekTopicsMap[getWeekCacheKey(effectiveWeekId, isOrientation)];
  const previousWeekCachedTopics = previousWeekId
    ? weekTopicsMap[getWeekCacheKey(previousWeekId, false)]
    : undefined;

  const previousWeeksTopicsForAi = useMemo(() => {
    if (isOrientation || activeWeekIndex <= 0) return [];
    const list = [];
    for (let i = 0; i < activeWeekIndex; i++) {
      const w = weekContext.weeks[i];
      if (!w) continue;
      const wTopics = weekTopicsMap[getWeekCacheKey(w.week_id, false)] || [];
      list.push({
        weekId: w.week_id,
        weekNumber: w.weekNumber || i + 1,
        topics: wTopics.map((t) => ({
          title: t.title,
          subtopics: (t.subtopics || [])
            .map((s) => (typeof s === 'string' ? s : s.title))
            .filter(Boolean),
        })),
      });
    }
    return list;
  }, [isOrientation, activeWeekIndex, weekContext.weeks, getWeekCacheKey, weekTopicsMap]);

  const courseHasLab = useMemo(() => {
    if (typeof weekContext.courseHasLab === 'boolean') return weekContext.courseHasLab;
    const combined = `${weekContext.courseCredit || ''} ${weekContext.courseContactHrs || ''}`;
    return /\blab\b/i.test(combined);
  }, [weekContext.courseHasLab, weekContext.courseCredit, weekContext.courseContactHrs]);

  const syncLiveTopics = useCallback(() => {
    if (topicRef.current?.getSelectedTopics && effectiveWeekId) {
      handleTopicsChangeForWeek(
        effectiveWeekId,
        isOrientation,
        topicRef.current.getSelectedTopics()
      );
    }
  }, [effectiveWeekId, isOrientation, handleTopicsChangeForWeek]);

  const handleSelectWeek = (nextWeekId) => {
    if (isOrientation || Number(nextWeekId) === Number(activeWeekId)) return;
    syncLiveTopics();
    setActiveWeekId(Number(nextWeekId));
  };

  const handleSelectCo = (targetCo) => {
    if (!targetCo) return;
    const targetOrient = Boolean(targetCo.isOrientation || Number(targetCo.coNumber) === 0);
    syncLiveTopics();
    const nextWeeks = Array.isArray(targetCo.weeks) ? targetCo.weeks : [];
    const nextWeekId = targetCo.firstWeekId || nextWeeks[0]?.week_id || null;
    setIsOrientation(targetOrient);
    setWeekContext((prev) => ({
      ...prev,
      co_id: targetCo.co_id,
      coNumber: targetCo.coNumber,
      coDescription: targetCo.coDescription || '',
      periodLabel: targetOrient ? 'Course Orientation' : targetCo.periodLabel || '',
      ilos: Array.isArray(targetCo.ilos) ? targetCo.ilos : [],
      weeks: nextWeeks,
    }));
    if (nextWeekId) setActiveWeekId(Number(nextWeekId));
    setCoSheetOpen(false);
  };

  const updateStepCount = useCallback((stepIdx, count) => {
    setStepCommentCounts((prev) => {
      if (prev[stepIdx] === count) return prev;
      const next = [...prev];
      next[stepIdx] = count;
      return next;
    });
  }, []);

  const handleTopicUnresolved = useCallback((c) => updateStepCount(0, c), [updateStepCount]);
  const handleTlaUnresolved = useCallback((c) => updateStepCount(1, c), [updateStepCount]);
  const handleRefUnresolved = useCallback((c) => updateStepCount(2, c), [updateStepCount]);

  const handleTopicComments = useCallback(
    (list) => setStepComments((p) => ({ ...p, 0: list || [] })),
    []
  );
  const handleTlaComments = useCallback(
    (list) => setStepComments((p) => ({ ...p, 1: list || [] })),
    []
  );
  const handleRefComments = useCallback(
    (list) => setStepComments((p) => ({ ...p, 2: list || [] })),
    []
  );

  const handleTopicVal = useCallback(
    (v) => setColumnValidations((p) => ({ ...p, topics: v })),
    []
  );
  const handleTlaVal = useCallback((v) => setColumnValidations((p) => ({ ...p, tlas: v })), []);
  const handleRefVal = useCallback(
    (v) => setColumnValidations((p) => ({ ...p, references: v })),
    []
  );

  const allColumnsValid = Boolean(
    columnValidations.topics?.isValid &&
      columnValidations.tlas?.isValid &&
      columnValidations.references?.isValid
  );

  const hasOtherWeekTopicChanges = useMemo(() => {
    void savedTopicsVersion;
    const activeKey = effectiveWeekId ? getWeekCacheKey(effectiveWeekId, isOrientation) : null;
    return Object.entries(weekTopicsMap).some(([k, arr]) => {
      if (k === activeKey || !Array.isArray(arr)) return false;
      const init = initialWeekTopicsMapRef.current[k];
      return init !== undefined && serializeTopics(arr) !== init;
    });
  }, [weekTopicsMap, effectiveWeekId, isOrientation, getWeekCacheKey, savedTopicsVersion]);

  const hasUnsavedChanges = Boolean(
    columnValidations.topics?.isDirty ||
      columnValidations.tlas?.isDirty ||
      columnValidations.references?.isDirty ||
      hasOtherWeekTopicChanges
  );

  const columnsMissingContentChanges = useMemo(() => {
    if (status !== 'returned') return [];
    const missing = [];
    if (
      columnValidations.topics?.hasNewlyResolvedComments &&
      !columnValidations.topics?.hasContentEditedForComments
    ) {
      missing.push('Topics');
    }
    if (
      columnValidations.tlas?.hasNewlyResolvedComments &&
      !columnValidations.tlas?.hasContentEditedForComments
    ) {
      missing.push('TLAs');
    }
    if (
      columnValidations.references?.hasNewlyResolvedComments &&
      !columnValidations.references?.hasContentEditedForComments
    ) {
      missing.push('References');
    }
    return missing;
  }, [status, columnValidations]);

  const isSaveDisabled =
    !allColumnsValid || !hasUnsavedChanges || columnsMissingContentChanges.length > 0 || isSaving;

  const saveStatusNote = useMemo(() => {
    if (isSaving) return 'Saving…';
    const pending = [];
    if (!columnValidations.topics?.isValid) pending.push('Topics');
    if (!columnValidations.tlas?.isValid) pending.push('TLAs');
    if (!columnValidations.references?.isValid) pending.push('References');
    if (pending.length > 0) return `Fix: ${pending.join(', ')}`;
    if (columnsMissingContentChanges.length > 0) {
      return `Edit ${columnsMissingContentChanges.join(', ')} first`;
    }
    if (!hasUnsavedChanges) return 'All saved';
    return 'Ready to save';
  }, [columnValidations, columnsMissingContentChanges, hasUnsavedChanges, isSaving]);

  const executeGlobalSave = async () => {
    setSaveConfirmOpen(false);
    setIsSaving(true);
    try {
      syncLiveTopics();
      const savedActiveKey = getWeekCacheKey(effectiveWeekId, isOrientation);
      const activeWidNum = Number(effectiveWeekId) || 0;

      const modifiedOthers = Object.entries(weekTopicsMap)
        .filter(([k, arr]) => {
          if (k === savedActiveKey || !Array.isArray(arr)) return false;
          const init = initialWeekTopicsMapRef.current[k];
          return init === undefined || serializeTopics(arr) !== init;
        })
        .map(([key, topicsArr]) => {
          const [prefix, rawWid] = key.split('-');
          return { key, wid: Number(rawWid), isOrient: prefix === 'orient', topicsArr };
        })
        .filter((x) => Boolean(x.wid))
        .sort((a, b) => a.wid - b.wid);

      const persistOther = async (item) => {
        await fetchJson('/api/topics/assign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            week_id: item.wid,
            ilo_id: item.wid,
            is_orientation: item.isOrient,
            topics: item.topicsArr,
          }),
        }).catch(() => {});
        initialWeekTopicsMapRef.current[item.key] = serializeTopics(item.topicsArr);
      };

      for (const item of modifiedOthers.filter((x) => x.wid <= activeWidNum)) {
        await persistOther(item);
      }
      if (topicRef.current) await topicRef.current.save();
      for (const item of modifiedOthers.filter((x) => x.wid > activeWidNum)) {
        await persistOther(item);
      }
      if (tlaRef.current) await tlaRef.current.save();
      if (refRef.current) await refRef.current.save();

      topicRef.current?.resetInitialState?.();
      tlaRef.current?.resetInitialState?.();
      refRef.current?.resetInitialState?.();
      if (effectiveWeekId) {
        const live = topicRef.current?.getSelectedTopics?.() || weekTopicsMap[savedActiveKey];
        initialWeekTopicsMapRef.current[savedActiveKey] = serializeTopics(live);
      }
      setSavedTopicsVersion((v) => v + 1);
      mobileToast('Weekly content saved successfully.', 'success');
    } catch (err) {
      mobileToast(err?.message || 'Failed to save weekly content.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleJumpSpellField = useCallback((stepIdx, fieldId) => {
    setCurrentStep(stepIdx);
    setHighlightedFieldId(fieldId);
    setTimeout(() => {
      const escaped = String(fieldId).replace(/"/g, '\\"');
      const el = document.querySelector(`[data-spell-field-id="${escaped}"]`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus?.({ preventScroll: true });
      }
    }, 100);
  }, []);

  const handleShowInPlan = (comment, stepIdx) => {
    setCurrentStep(stepIdx);
    if (stepIdx === 0) topicRef.current?.clearSearch?.();
    if (stepIdx === 1) tlaRef.current?.clearSearch?.();
    const revealedId = stepIdx === 2 ? refRef.current?.revealCommentTarget?.(comment) : null;

    setTimeout(() => {
      const ids = [
        ...(revealedId ? [revealedId] : []),
        ...(Array.isArray(comment.target_ids) ? comment.target_ids : [comment.target_id]),
      ]
        .filter((v) => v != null)
        .map(Number);

      let el = null;
      const prefix = stepIdx === 0 ? 'topic' : stepIdx === 1 ? 'tla' : 'ref';
      for (const id of ids) {
        el =
          document.querySelector(`[data-plan-anchor~="${prefix}:${id}"]`) ||
          (stepIdx === 0 ? document.querySelector(`[data-plan-anchor~="subtopic:${id}"]`) : null);
        if (el) break;
      }
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add(styles.planFlash);
        setTimeout(() => el.classList.remove(styles.planFlash), 3200);
      }
    }, 150);
  };

  const resolveCommentDetails = useCallback(
    (comment) => {
      const revMeta = revisionReturnMeta.byCommentId[Number(comment.comment_id)] || null;
      const roleLabel =
        comment.commenter_role_label || formatRoleLabel(comment.commenter_role || 'APPROVER');
      return {
        commenterName: comment.commenter_name || revMeta?.actorName || roleLabel,
        commenterRoleLabel: roleLabel,
        returnNumber:
          Number(comment.review_round) ||
          Number(comment.return_number) ||
          Number(revMeta?.returnNumber) ||
          1,
        returnDate: comment.return_date || revMeta?.returnDate || comment.createdAt,
      };
    },
    [revisionReturnMeta]
  );

  const totalUnresolved = stepCommentCounts.reduce((s, n) => s + (Number(n) || 0), 0);
  const topTitle = isOrientation
    ? 'Course Orientation'
    : `CO ${weekContext.coNumber || 1} · Week ${activeWeekNumber}`;

  const activeWeekKey = effectiveWeekId ? getWeekCacheKey(effectiveWeekId, isOrientation) : '';
  const activeWeekFingerprint = `${activeWeekKey}::${serializeTopics(currentWeekCachedTopics || [])}`;

  const validTabsCount =
    (columnValidations.topics?.isValid ? 1 : 0) +
    (columnValidations.tlas?.isValid ? 1 : 0) +
    (columnValidations.references?.isValid ? 1 : 0);

  return (
    <MobileShell
      bleed
      hideBottomNav
      topBarTitle={topTitle}
      onBack={() => navigate(-1)}
      backLabel="Back to Course Coverage"
      headerRight={
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            className={styles.iconBtn}
            style={{ border: 'none', background: 'transparent' }}
            onClick={() => {
              syncLiveTopics();
              setImportOpen(true);
            }}
            aria-label="Import previous term content"
            title="Import Previous"
          >
            <RotateCcw size={19} aria-hidden="true" />
          </button>

          {status === 'returned' && (
            <button
              type="button"
              className={styles.iconBtn}
              style={{ border: 'none', background: 'transparent' }}
              onClick={() => setFeedbackOpen(true)}
              aria-label={`Review feedback (${totalUnresolved} open)`}
              title="Review Feedback"
            >
              <MessageSquare size={19} aria-hidden="true" />
              {totalUnresolved > 0 && (
                <span
                  className={styles.commentDotBadge}
                  style={{ position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18 }}
                >
                  {totalUnresolved}
                </span>
              )}
            </button>
          )}
        </div>
      }
    >
      {/* Sticky CO/Week + 3-Tab Switcher */}
      <div className={styles.workspaceStickyTop}>
        <div className={styles.panelHeader}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary}`}
            style={{ minHeight: 40, padding: '6px 12px', fontSize: 13.5 }}
            onClick={() => setCoSheetOpen(true)}
          >
            <Layers size={15} aria-hidden="true" />
            <span>
              {isOrientation
                ? 'Course Orientation'
                : `CO ${weekContext.coNumber || 1}${
                    weekContext.periodLabel ? ` · ${weekContext.periodLabel}` : ''
                  }`}
            </span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>

          {!isOrientation && weekContext.weeks.length > 0 && (
            <div className={styles.scrollTabRail} aria-label="Select week">
              {weekContext.weeks.map((w, idx) => {
                const wNum = w.weekNumber || idx + 1;
                const active = Number(w.week_id) === Number(effectiveWeekId);
                return (
                  <button
                    key={w.week_id || idx}
                    type="button"
                    className={`${styles.filterPill} ${active ? styles.filterPillActive : ''}`}
                    style={{ minHeight: 40, padding: '0 12px' }}
                    onClick={() => handleSelectWeek(w.week_id)}
                  >
                    W{wNum}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 3-Tab Segmented Switcher (all 3 tabs stay mounted so refs & state persist!) */}
        <div className={styles.segmented3} role="tablist" aria-label="Weekly planner tabs">
          {[
            { idx: 0, label: 'Topics', Icon: BookOpen, valid: columnValidations.topics?.isValid },
            { idx: 1, label: 'TLAs', Icon: Activity, valid: columnValidations.tlas?.isValid },
            { idx: 2, label: 'Refs', Icon: Bookmark, valid: columnValidations.references?.isValid },
          ].map(({ idx, label, Icon, valid }) => {
            const active = currentStep === idx;
            const cCount = status === 'returned' ? stepCommentCounts[idx] || 0 : 0;
            return (
              <button
                key={idx}
                type="button"
                role="tab"
                aria-selected={active}
                className={`${styles.segBtn} ${active ? styles.segBtnActive : ''}`}
                onClick={() => setCurrentStep(idx)}
              >
                <Icon size={14} aria-hidden="true" />
                <span>{label}</span>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: valid ? '#059669' : '#DC2626',
                    flexShrink: 0,
                  }}
                  aria-hidden="true"
                />
                {cCount > 0 && <span className={styles.commentDotBadge}>{cCount}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content Area — Keep all 3 tabs mounted (display toggled) so global Save & refs stay live */}
      <div className={`${styles.workspaceBody} ${styles.workspaceBodyWithBar}`}>
        {contextLoading ? (
          <MCardSkeleton count={3} />
        ) : (
          <>
            <div style={{ display: currentStep === 0 ? 'block' : 'none' }}>
              <MobileTopicsTab
                ref={topicRef}
                iloId={effectiveWeekId}
                previousWeekId={previousWeekId}
                weekNumber={activeWeekNumber}
                weekIndexInCo={activeWeekIndex >= 0 ? activeWeekIndex : 0}
                weeklyHours={activeWeekHours}
                isOrientation={isOrientation}
                status={status}
                setUnresolvedCount={handleTopicUnresolved}
                onCommentsChange={handleTopicComments}
                onValidationStateChange={handleTopicVal}
                onFixSpellField={(fid) => handleJumpSpellField(0, fid)}
                highlightedFieldId={highlightedFieldId}
                onClearHighlight={() => setHighlightedFieldId(null)}
                cachedWeekTopics={currentWeekCachedTopics}
                initialTopicsSnapshot={
                  effectiveWeekId
                    ? initialWeekTopicsMapRef.current[getWeekCacheKey(effectiveWeekId, isOrientation)]
                    : undefined
                }
                previousWeekFrontendTopics={previousWeekCachedTopics}
                onTopicsChangeForWeek={handleTopicsChangeForWeek}
                onOpenAiSuggest={() => {
                  syncLiveTopics();
                  setAiOpen(true);
                }}
              />
            </div>

            <div style={{ display: currentStep === 1 ? 'block' : 'none' }}>
              <MobileTlasTab
                ref={tlaRef}
                iloId={effectiveWeekId}
                weekNumber={isOrientation ? 1 : activeWeekNumber}
                isOrientation={isOrientation}
                status={status}
                setUnresolvedCount={handleTlaUnresolved}
                onCommentsChange={handleTlaComments}
                onValidationStateChange={handleTlaVal}
                onFixSpellField={(fid) => handleJumpSpellField(1, fid)}
                highlightedFieldId={highlightedFieldId}
                onClearHighlight={() => setHighlightedFieldId(null)}
                courseHasLab={courseHasLab}
                hasLoadedCourseMeta={
                  typeof weekContext.courseHasLab === 'boolean' ||
                  Boolean(weekContext.courseCredit || weekContext.courseContactHrs)
                }
              />
            </div>

            <div style={{ display: currentStep === 2 ? 'block' : 'none' }}>
              <MobileReferencesTab
                ref={refRef}
                iloId={effectiveWeekId}
                isOrientation={isOrientation}
                status={status}
                setUnresolvedCount={handleRefUnresolved}
                courseCode={courseCode || weekContext.courseNo}
                pcOfferingId={weekContext.pc_offering_id}
                onCommentsChange={handleRefComments}
                onValidationStateChange={handleRefVal}
              />
            </div>
          </>
        )}
      </div>

      {/* Sticky Bottom Save Bar */}
      <div className={styles.stickyBottomBar}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: allColumnsValid ? '#047857' : '#B91C1C' }}>
            {validTabsCount}/3 tabs valid
          </span>
          <span
            style={{
              fontSize: 12.5,
              color: '#64748B',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {saveStatusNote}
          </span>
        </div>

        <button
          type="button"
          className={`${styles.btn} ${isSaveDisabled ? styles.btnSecondary : styles.btnPrimary}`}
          style={{ minWidth: 132 }}
          disabled={isSaveDisabled}
          onClick={() => {
            syncLiveTopics();
            setSaveConfirmOpen(true);
          }}
        >
          {isSaving ? (
            <MShimmerBar inline width={24} label="Saving…" />
          ) : (
            <CheckCircle2 size={16} aria-hidden="true" />
          )}
          <span>{isSaving ? 'Saving…' : 'Save Week'}</span>
        </button>
      </div>

      {/* CO Switcher & Target ILOs BottomSheet */}
      <BottomSheet
        open={coSheetOpen}
        onClose={() => setCoSheetOpen(false)}
        title={isOrientation ? 'Course Orientation' : `Course Outcome ${weekContext.coNumber || 1}`}
        subtitle={weekContext.courseNo ? `${weekContext.courseNo} — ${weekContext.courseTitle}` : undefined}
        footer={
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
            onClick={() => setCoSheetOpen(false)}
          >
            Close
          </button>
        }
      >
        <div className={styles.pageStack}>
          {weekContext.courseOutcomes.length > 1 && (
            <div className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Switch Course Outcome</span>
              <div className={styles.pillRail}>
                {weekContext.courseOutcomes.map((co) => {
                  const coOrient = Boolean(co.isOrientation || Number(co.coNumber) === 0);
                  const active = coOrient
                    ? isOrientation
                    : !isOrientation && Number(co.coNumber) === Number(weekContext.coNumber);
                  return (
                    <button
                      key={coOrient ? 'co-0' : co.co_id || co.coNumber}
                      type="button"
                      className={`${styles.filterPill} ${active ? styles.filterPillActive : ''}`}
                      onClick={() => handleSelectCo(co)}
                    >
                      {coOrient ? 'Orientation' : `CO ${co.coNumber}`}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {weekContext.coDescription && (
            <div
              style={{
                padding: 12,
                borderRadius: 10,
                background: '#F8FAFC',
                border: '1px solid #E5E7EB',
                fontSize: 14,
                lineHeight: 1.5,
                color: '#1E293B',
              }}
            >
              {stripOutcomeBrackets(weekContext.coDescription)}
            </div>
          )}

          <div className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Target ILOs ({weekContext.ilos.length})</span>
            {weekContext.ilos.length === 0 ? (
              <span className={styles.fieldHint}>No target ILOs listed for this outcome.</span>
            ) : (
              weekContext.ilos.map((ilo, idx) => (
                <div
                  key={ilo.ilo_id || idx}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#F8FAFC',
                    border: '1px solid #E5E7EB',
                    fontSize: 13.5,
                    lineHeight: 1.45,
                  }}
                >
                  <strong>{isOrientation ? 'ORIENTATION ILO' : `ILO ${idx + 1}`}: </strong>
                  {stripOutcomeBrackets(ilo.description)}
                </div>
              ))
            )}
          </div>
        </div>
      </BottomSheet>

      {/* Save Confirmation BottomSheet */}
      <BottomSheet
        open={saveConfirmOpen}
        onClose={() => !isSaving && setSaveConfirmOpen(false)}
        title="Confirm Save"
        subtitle={topTitle}
        footer={
          <div className={styles.sheetFooterRow}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
              disabled={isSaving}
              onClick={() => setSaveConfirmOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
              disabled={isSaving}
              onClick={executeGlobalSave}
            >
              {isSaving ? 'Saving…' : 'Confirm & Save'}
            </button>
          </div>
        }
      >
        <div className={styles.pageStack}>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
            All three tabs passed validation. Save your Topics, Teaching &amp; Learning Activities,
            and References for <strong>{topTitle}</strong>?
          </p>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 8,
              padding: 12,
              borderRadius: 12,
              background: '#F8FAFC',
              border: '1px solid #E5E7EB',
              textAlign: 'center',
            }}
          >
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748B' }}>TOPICS</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
                {(topicRef.current?.getSelectedTopics?.() || []).length} (
                {formatCompactHrs(columnValidations.topics?.timeInfo?.usedMinutes || 0)}/
                {formatCompactHrs(
                  columnValidations.topics?.timeInfo?.budgetMinutes || activeWeekHours * 60
                )}{' '}
                h)
              </div>
            </div>
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748B' }}>TLAs</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
                {(tlaRef.current?.getTlas?.() || []).length}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748B' }}>REFS</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
                {(refRef.current?.getSelectedRefs?.() || []).length}
              </div>
            </div>
          </div>
        </div>
      </BottomSheet>

      <MobileImportPreviousSheet
        open={importOpen}
        onClose={() => setImportOpen(false)}
        weekId={effectiveWeekId}
        weekNumber={isOrientation ? 1 : activeWeekNumber}
        isOrientation={isOrientation}
        courseHasLab={courseHasLab}
        existingTopics={currentWeekCachedTopics || topicRef.current?.getSelectedTopics?.() || []}
        existingTlas={tlaRef.current?.getTlas?.() || []}
        existingRefs={refRef.current?.getSelectedRefs?.() || []}
        onImportSelected={({ topics = [], tlas = [], references = [] }) => {
          if (topics.length > 0) topicRef.current?.importPreviousTopics?.(topics);
          if (tlas.length > 0) tlaRef.current?.importPreviousTlas?.(tlas);
          if (references.length > 0) refRef.current?.importPreviousReferences?.(references);
          mobileToast('Imported selected previous term items.', 'success');
        }}
      />

      <MobileAiTopicSuggestSheet
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        onApplyTopics={(newTopics, citedIds) => {
          topicRef.current?.applyAiTopics?.(newTopics);
          if (Array.isArray(citedIds) && citedIds.length > 0) {
            refRef.current?.attachReferencesByIds?.(citedIds);
          }
          mobileToast(`Added ${newTopics.length} AI-suggested topic(s).`, 'success');
        }}
        iloId={effectiveWeekId}
        pcOfferingId={weekContext.pc_offering_id}
        courseCode={weekContext.courseNo || courseCode}
        courseDescription={weekContext.courseDescription}
        coNumber={weekContext.coNumber}
        coDescription={weekContext.coDescription}
        ilos={weekContext.ilos}
        weekNumber={isOrientation ? 1 : activeWeekNumber}
        weeklyHours={activeWeekHours}
        isOrientation={isOrientation}
        previousWeeksTopics={previousWeeksTopicsForAi}
        currentTopics={currentWeekCachedTopics || []}
        weekTopicsFingerprint={activeWeekFingerprint}
        weekAiCache={weekAiCacheMap[activeWeekKey]}
        onUpdateWeekAiCache={(nextObj) =>
          setWeekAiCacheMap((prev) => {
            if (!nextObj) {
              const copy = { ...prev };
              delete copy[activeWeekKey];
              return copy;
            }
            return { ...prev, [activeWeekKey]: nextObj };
          })
        }
      />

      {status === 'returned' && (
        <MobileReviewFeedbackSheet
          open={feedbackOpen}
          onClose={() => setFeedbackOpen(false)}
          stepComments={stepComments}
          resolveCommentDetails={resolveCommentDetails}
          getCommentMeta={(comment, stepIdx) => {
            const r = stepIdx === 0 ? topicRef.current : stepIdx === 1 ? tlaRef.current : refRef.current;
            return r?.getCommentTargetLabel?.(comment) || comment.target_title || '';
          }}
          columnsMissingContentChanges={columnsMissingContentChanges}
          onToggleComment={(stepIdx, commentId) => {
            const r = stepIdx === 0 ? topicRef.current : stepIdx === 1 ? tlaRef.current : refRef.current;
            r?.toggleComment?.(commentId);
          }}
          onShowInPlan={handleShowInPlan}
        />
      )}
    </MobileShell>
  );
}
