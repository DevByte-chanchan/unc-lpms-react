import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Clock,
  Copy,
  CornerDownRight,
  Lock,
  Plus,
  PlusCircle,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { fetchJson } from '../../../../modules/composition/utils/api.js';
import { checkSpelling, subscribeWhitelist } from '../../../../modules/composition/utils/spellChecker.js';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import { MobileColumnValidationBar } from './MobileColumnValidationBar.jsx';
import { MobileSpellInput } from './MobileSpellInput.jsx';
import styles from '../styles/CompositionMobile.module.css';

export const serializeTopics = (topics) => {
  if (!Array.isArray(topics)) return '[]';
  return JSON.stringify(
    topics.map((t) => ({
      title: (t.title || '').trim(),
      isContinuation: Boolean(t.isContinuation),
      subtopics: (t.subtopics || []).map((s) => ({
        title: (s.title || '').trim(),
        estimated_minutes:
          s.estimated_minutes === '' ||
          s.estimated_minutes === undefined ||
          s.estimated_minutes === null
            ? null
            : Number(s.estimated_minutes),
      })),
    }))
  );
};

const serializeComments = (comments) => {
  if (!Array.isArray(comments)) return '[]';
  return JSON.stringify(
    comments.map((c) => ({ id: c.comment_id, resolved: Boolean(c.resolved_status) }))
  );
};

const formatTopicDuration = (totalMinutes) => {
  const mins = Math.max(0, Math.round(Number(totalMinutes) || 0));
  if (mins === 0) return '0m';
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs === 0) return `${rem}m`;
  if (rem === 0) return `${hrs}h`;
  return `${hrs}h ${rem}m`;
};

const getTopicKey = (t) => t.topic_id || t._temp_id;
const getSubtopicKey = (s) => s.subtopic_id || s._temp_id;

export const MobileTopicsTab = forwardRef(function MobileTopicsTab(
  {
    iloId,
    previousWeekId,
    weekNumber = 1,
    weekIndexInCo = 0,
    weeklyHours = 5,
    isOrientation = false,
    status,
    setUnresolvedCount,
    onCommentsChange,
    onValidationStateChange,
    onFixSpellField,
    highlightedFieldId = null,
    onClearHighlight,
    cachedWeekTopics,
    initialTopicsSnapshot,
    previousWeekFrontendTopics,
    onTopicsChangeForWeek,
    onOpenAiSuggest,
    onLoadingChange,
  },
  ref
) {
  const [availableTopics, setAvailableTopics] = useState([]);
  const [selectedTopics, setSelectedTopics] = useState([]);
  const [previousWeekTopics, setPreviousWeekTopics] = useState([]);
  const [loading, setLoading] = useState(Boolean(iloId));
  const [reviewComments, setReviewComments] = useState([]);
  const [whitelistVersion, setWhitelistVersion] = useState(0);
  const [savedVersion, setSavedVersion] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [continueSheetOpen, setContinueSheetOpen] = useState(false);
  const [minutesCapNotice, setMinutesCapNotice] = useState(null);

  const initialTopicsStateRef = useRef(null);
  const initialCommentsStateRef = useRef(null);
  const initialOpenCommentIdsRef = useRef(new Set());
  const contentEditedWhileOpenRef = useRef(false);
  const capTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(capTimerRef.current), []);
  useEffect(() => subscribeWhitelist(() => setWhitelistVersion((v) => v + 1)), []);

  useEffect(() => {
    setSearchQuery('');
  }, [weekNumber, isOrientation]);

  useEffect(() => {
    if (
      highlightedFieldId &&
      (String(highlightedFieldId).startsWith('topic-') ||
        String(highlightedFieldId).startsWith('subtopic-'))
    ) {
      setSearchQuery('');
    }
  }, [highlightedFieldId]);

  const updateTopicsState = useCallback(
    (nextTopics) => {
      setSelectedTopics(nextTopics);
      if (onTopicsChangeForWeek && iloId) {
        onTopicsChangeForWeek(iloId, isOrientation, nextTopics);
      }
    },
    [onTopicsChangeForWeek, iloId, isOrientation]
  );

  useEffect(() => {
    if (!iloId) {
      setLoading(false);
      onLoadingChange?.(false);
      return undefined;
    }
    let mounted = true;
    setLoading(true);
    onLoadingChange?.(true);
    initialTopicsStateRef.current = null;
    initialCommentsStateRef.current = null;
    initialOpenCommentIdsRef.current = new Set();
    contentEditedWhileOpenRef.current = false;

    const orientParam = isOrientation ? 'true' : 'false';
    Promise.all([
      fetchJson(
        `/api/topics/available?iloId=${encodeURIComponent(iloId)}&isOrientation=${orientParam}`
      ).catch(() => []),
      fetchJson(
        `/api/topics/assigned/${encodeURIComponent(iloId)}?isOrientation=${orientParam}`
      ).catch(() => []),
      status === 'returned'
        ? fetchJson(
            `/api/comments/filter/${encodeURIComponent(iloId)}/topics?isOrientation=${orientParam}`
          ).catch(() => [])
        : Promise.resolve([]),
      previousWeekId && !isOrientation
        ? fetchJson(
            `/api/topics/assigned/${encodeURIComponent(previousWeekId)}?isOrientation=false`
          ).catch(() => [])
        : Promise.resolve([]),
    ])
      .then(([resAvail, resAssigned, resComments, resPrev]) => {
        if (!mounted) return;
        setAvailableTopics(Array.isArray(resAvail) ? resAvail : []);
        const dbAssigned = Array.isArray(resAssigned) ? resAssigned : [];
        const initialTopics = Array.isArray(cachedWeekTopics) ? cachedWeekTopics : dbAssigned;

        setSelectedTopics(initialTopics);
        initialTopicsStateRef.current =
          initialTopicsSnapshot !== undefined
            ? initialTopicsSnapshot
            : serializeTopics(dbAssigned);
        onTopicsChangeForWeek?.(iloId, isOrientation, initialTopics);

        setPreviousWeekTopics(
          Array.isArray(previousWeekFrontendTopics)
            ? previousWeekFrontendTopics
            : Array.isArray(resPrev)
              ? resPrev
              : []
        );

        if (status === 'returned' && Array.isArray(resComments)) {
          const mapped = resComments.map((c) => ({
            ...c,
            resolved_status: c.resolved_status === 1 || c.resolved_status === true,
            return_number: Number(c.return_number) || 1,
            return_date: c.return_date || c.createdAt,
          }));
          setReviewComments(mapped);
          initialCommentsStateRef.current = serializeComments(mapped);
          initialOpenCommentIdsRef.current = new Set(
            mapped.filter((c) => !c.resolved_status).map((c) => Number(c.comment_id))
          );
        } else {
          setReviewComments([]);
          initialCommentsStateRef.current = '[]';
          initialOpenCommentIdsRef.current = new Set();
        }
        contentEditedWhileOpenRef.current = false;
      })
      .finally(() => {
        if (mounted) {
          setLoading(false);
          onLoadingChange?.(false);
        }
      });

    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iloId, previousWeekId, isOrientation, status]);

  useEffect(() => {
    if (Array.isArray(previousWeekFrontendTopics)) {
      setPreviousWeekTopics(previousWeekFrontendTopics);
    }
  }, [previousWeekFrontendTopics]);

  useEffect(() => {
    setUnresolvedCount?.(reviewComments.filter((c) => !c.resolved_status).length);
    onCommentsChange?.(reviewComments);
  }, [reviewComments, setUnresolvedCount, onCommentsChange]);

  const resolveTopicGroupsForComment = useCallback(
    (comment) => {
      const allPools = [...selectedTopics, ...availableTopics];
      const targetIds =
        Array.isArray(comment.target_ids) && comment.target_ids.length > 0
          ? comment.target_ids
          : comment.target_id != null
            ? [comment.target_id]
            : [];
      const localGroups = [];
      const addSub = (topicId, topicTitle, subId, subTitle) => {
        const cleanTitle = topicTitle || 'Topic';
        let grp = localGroups.find(
          (g) => (topicId && Number(g.topic_id) === Number(topicId)) || g.topic_title === cleanTitle
        );
        if (!grp) {
          grp = { topic_id: topicId, topic_title: cleanTitle, subtopics: [] };
          localGroups.push(grp);
        }
        if (subTitle && !grp.subtopics.some((s) => s.title === subTitle)) {
          grp.subtopics.push({ subtopic_id: subId, title: subTitle });
        }
      };

      for (const tid of targetIds) {
        let matched = false;
        for (const topic of allPools) {
          const subMatch = (topic.subtopics || []).find(
            (s) => Number(s.subtopic_id) === Number(tid) || Number(s.id) === Number(tid)
          );
          if (subMatch) {
            addSub(
              topic.topic_id || topic.id,
              topic.title || topic.topic_name || topic.name,
              subMatch.subtopic_id || subMatch.id,
              subMatch.title
            );
            matched = true;
            break;
          }
        }
        if (!matched) {
          const direct = allPools.find(
            (t) => Number(t.topic_id) === Number(tid) || Number(t.id) === Number(tid)
          );
          if (direct) {
            addSub(
              direct.topic_id || direct.id,
              direct.title || direct.topic_name || direct.name,
              null,
              null
            );
          }
        }
      }

      if (localGroups.length > 0) return localGroups;
      if (Array.isArray(comment.topic_groups) && comment.topic_groups.length > 0) {
        return comment.topic_groups;
      }
      return [];
    },
    [selectedTopics, availableTopics]
  );

  const liveValidationState = useMemo(() => {
    void whitelistVersion;
    void savedVersion;
    const contentIssues = [];
    const spellItems = [];
    let usedMinutes = 0;
    let validItemCount = 0;

    if (!selectedTopics || selectedTopics.length === 0) {
      contentIssues.push('Add at least 1 topic with at least 1 subtopic.');
    } else {
      selectedTopics.forEach((topic, tIdx) => {
        const topicNum = tIdx + 1;
        const topicKey = getTopicKey(topic) ?? tIdx;
        const rawTitle = (topic.title || '').trim();
        const topicLabel = `Topic #${topicNum}${rawTitle ? ` (${rawTitle})` : ''}`;
        let topicHasError = false;

        if (!rawTitle) {
          contentIssues.push(`Topic #${topicNum}: Topic title cannot be empty.`);
          topicHasError = true;
        }
        if (!topic.isContinuation) {
          const titleWords = checkSpelling(topic.title || '');
          if (titleWords.length > 0) {
            spellItems.push({
              fieldId: `topic-${topicKey}-title`,
              label: `${topicLabel} — Topic Title`,
              words: titleWords,
            });
          }
        }

        const subtopics = Array.isArray(topic.subtopics) ? topic.subtopics : [];
        if (subtopics.length === 0) {
          contentIssues.push(`${topicLabel}: Add at least 1 subtopic.`);
          topicHasError = true;
        } else {
          let emptyTitleCount = 0;
          let missingMinsCount = 0;
          subtopics.forEach((sub, sIdx) => {
            const subKey = getSubtopicKey(sub) ?? sIdx;
            if (!(sub.title || '').trim()) emptyTitleCount += 1;
            const minsNum = Number(sub.estimated_minutes);
            if (Number.isFinite(minsNum) && minsNum > 0) usedMinutes += Math.round(minsNum);
            else missingMinsCount += 1;

            const subWords = checkSpelling(sub.title || '');
            if (subWords.length > 0) {
              spellItems.push({
                fieldId: `subtopic-${topicKey}-${subKey}-title`,
                label: `${topicLabel} — Subtopic #${sIdx + 1}`,
                words: subWords,
              });
            }
          });

          if (emptyTitleCount > 0) {
            contentIssues.push(
              `${topicLabel}: ${emptyTitleCount} empty subtopic ${
                emptyTitleCount === 1 ? 'title' : 'titles'
              }.`
            );
            topicHasError = true;
          }
          if (missingMinsCount > 0) {
            contentIssues.push(
              `${topicLabel}: Allocate minutes (> 0) for ${missingMinsCount} ${
                missingMinsCount === 1 ? 'subtopic' : 'subtopics'
              }.`
            );
            topicHasError = true;
          }
        }
        if (!topicHasError) validItemCount += 1;
      });
    }

    const budgetMinutes = Math.max(
      1,
      Math.round((Number(weeklyHours) || (isOrientation ? 1 : 3)) * 60)
    );
    const diff = usedMinutes - budgetMinutes;
    const isTimeValid = usedMinutes === budgetMinutes;
    let timeTooltip = `Matches weekly budget (${usedMinutes} / ${budgetMinutes} mins).`;
    if (usedMinutes <= 0) {
      timeTooltip = `Allocate instructional minutes to match weekly budget (0 / ${budgetMinutes} mins).`;
    } else if (diff < 0) {
      const rem = Math.abs(diff);
      timeTooltip = `Under weekly budget by ${rem} ${rem === 1 ? 'min' : 'mins'} (${usedMinutes} / ${budgetMinutes} mins). Total must equal the weekly budget.`;
    } else if (diff > 0) {
      timeTooltip = `Exceeds weekly budget by ${diff} ${diff === 1 ? 'min' : 'mins'} (${usedMinutes} / ${budgetMinutes} mins). Total must equal the weekly budget.`;
    }

    const timeInfo = { usedMinutes, budgetMinutes, isValid: isTimeValid, tooltip: timeTooltip };
    const isContentDirty =
      initialTopicsStateRef.current !== null &&
      serializeTopics(selectedTopics) !== initialTopicsStateRef.current;
    const isCommentsDirty =
      initialCommentsStateRef.current !== null &&
      serializeComments(reviewComments) !== initialCommentsStateRef.current;
    const hasNewlyResolvedComments =
      status === 'returned' &&
      reviewComments.some(
        (c) => Boolean(c.resolved_status) && initialOpenCommentIdsRef.current.has(Number(c.comment_id))
      );

    return {
      contentIssues,
      validItemCount,
      validSummaryText: `${validItemCount} valid ${validItemCount === 1 ? 'topic' : 'topics'} added.`,
      timeInfo,
      spellItems,
      isValid: contentIssues.length === 0 && timeInfo.isValid && spellItems.length === 0,
      isDirty: isContentDirty || isCommentsDirty,
      isContentDirty,
      isCommentsDirty,
      hasNewlyResolvedComments,
      hasOpenComments: status === 'returned' && reviewComments.some((c) => !c.resolved_status),
      hasContentEditedForComments: isContentDirty || contentEditedWhileOpenRef.current,
    };
  }, [selectedTopics, reviewComments, weeklyHours, isOrientation, whitelistVersion, savedVersion, status]);

  useEffect(() => {
    if (!loading) onValidationStateChange?.(liveValidationState);
  }, [loading, liveValidationState, onValidationStateChange]);

  useImperativeHandle(ref, () => ({
    validate: () => {
      const errs = [...liveValidationState.contentIssues];
      if (!liveValidationState.timeInfo.isValid) errs.push(liveValidationState.timeInfo.tooltip);
      return errs.length > 0 ? errs : null;
    },
    hasChanges: () => {
      if (initialTopicsStateRef.current === null) return false;
      return (
        serializeTopics(selectedTopics) !== initialTopicsStateRef.current ||
        serializeComments(reviewComments) !== initialCommentsStateRef.current
      );
    },
    resetInitialState: () => {
      const nextSer = serializeTopics(selectedTopics);
      const hadChange = initialTopicsStateRef.current !== null && nextSer !== initialTopicsStateRef.current;
      const stillOpen = reviewComments.some((c) => !c.resolved_status);
      if (stillOpen) {
        if (hadChange) contentEditedWhileOpenRef.current = true;
      } else {
        contentEditedWhileOpenRef.current = false;
      }
      initialOpenCommentIdsRef.current = new Set(
        reviewComments.filter((c) => !c.resolved_status).map((c) => Number(c.comment_id))
      );
      initialTopicsStateRef.current = nextSer;
      initialCommentsStateRef.current = serializeComments(reviewComments);
      setSavedVersion((v) => v + 1);
    },
    getSpellWarnings: () => liveValidationState.spellItems,
    getSelectedTopics: () => selectedTopics,
    importPreviousTopics: (incomingTopics) => {
      if (!Array.isArray(incomingTopics) || incomingTopics.length === 0) return;
      const existingTitles = new Set(
        selectedTopics.map((t) => String(t.title || '').trim().toLowerCase()).filter(Boolean)
      );
      const now = Date.now();
      const toAdd = incomingTopics
        .filter((t) => {
          const title = String(t?.title || '').trim().toLowerCase();
          return title && !existingTitles.has(title);
        })
        .map((topic, idx) => ({
          topic_id: topic.topic_id || null,
          _temp_id: topic.topic_id ? null : `temp-prev-topic-${now}-${idx}`,
          title: topic.title,
          isContinuation: false,
          subtopics: (topic.subtopics || []).map((s, sIdx) => ({
            subtopic_id: null,
            parent_subtopic_id: s.subtopic_id || null,
            _temp_id: `temp-prev-sub-${now}-${idx}-${sIdx}-${Math.random()}`,
            title: s.title || '',
            estimated_minutes:
              s.estimated_minutes != null && s.estimated_minutes !== ''
                ? Number(s.estimated_minutes)
                : 30,
            sequence_order: s.sequence_order ?? sIdx,
          })),
        }));
      if (toAdd.length > 0) updateTopicsState([...selectedTopics, ...toAdd]);
    },
    applyAiTopics: (newAiTopics) => {
      if (!Array.isArray(newAiTopics) || newAiTopics.length === 0) return;
      const existingTitles = new Set(
        selectedTopics.map((t) => String(t.title || '').trim().toLowerCase()).filter(Boolean)
      );
      const now = Date.now();
      const tagged = newAiTopics
        .filter((t) => {
          const title = String(t?.title || '').trim().toLowerCase();
          return title && !existingTitles.has(title);
        })
        .map((t, idx) => ({
          ...t,
          topic_id: t.topic_id || null,
          _temp_id: t._temp_id || `temp-topic-ai-${now}-${idx}`,
          isContinuation: false,
          isAiSuggested: true,
          subtopics: (Array.isArray(t.subtopics) ? t.subtopics : []).map((s, sIdx) => {
            const rawMins = s.duration_mins ?? s.estimated_minutes ?? s.minutes;
            const exactMins =
              Number.isFinite(Number(rawMins)) && Number(rawMins) > 0
                ? Math.max(1, Math.min(999, Math.round(Number(rawMins))))
                : 30;
            return {
              ...s,
              subtopic_id: s.subtopic_id || null,
              _temp_id: s._temp_id || `temp-sub-ai-${now}-${idx}-${sIdx}`,
              title: s.title || '',
              estimated_minutes: exactMins,
              sequence_order: s.sequence_order ?? sIdx,
            };
          }),
        }));
      if (tagged.length > 0) updateTopicsState([...selectedTopics, ...tagged]);
    },
    getComments: () => reviewComments,
    toggleComment: (commentId) => {
      setReviewComments((prev) =>
        prev.map((c) =>
          c.comment_id === commentId ? { ...c, resolved_status: !c.resolved_status } : c
        )
      );
    },
    save: async () => {
      if (status === 'returned' && reviewComments.length > 0) {
        await fetchJson('/api/comments/update-resolution', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            updates: reviewComments.map((c) => ({
              comment_id: c.comment_id,
              resolved_status: c.resolved_status ? 1 : 0,
            })),
          }),
        });
      }
      await fetchJson('/api/topics/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          week_id: Number(iloId),
          ilo_id: Number(iloId),
          is_orientation: Boolean(isOrientation),
          topics: selectedTopics,
        }),
      });
      const nextSer = serializeTopics(selectedTopics);
      const hadChange = initialTopicsStateRef.current !== null && nextSer !== initialTopicsStateRef.current;
      const stillOpen = reviewComments.some((c) => !c.resolved_status);
      if (stillOpen) {
        if (hadChange) contentEditedWhileOpenRef.current = true;
      } else {
        contentEditedWhileOpenRef.current = false;
      }
      initialOpenCommentIdsRef.current = new Set(
        reviewComments.filter((c) => !c.resolved_status).map((c) => Number(c.comment_id))
      );
      initialTopicsStateRef.current = nextSer;
      initialCommentsStateRef.current = serializeComments(reviewComments);
      setSavedVersion((v) => v + 1);
    },
    getCommentTargetDetails: resolveTopicGroupsForComment,
    getCommentTargetLabel: (comment) => {
      const groups = resolveTopicGroupsForComment(comment);
      if (groups.length > 0) {
        return groups
          .map((g) =>
            g.subtopics?.length > 0
              ? `${g.topic_title}: ${g.subtopics.map((s) => s.title).join('; ')}`
              : g.topic_title
          )
          .join(' | ');
      }
      return comment.target_title || 'Topic';
    },
    clearSearch: () => setSearchQuery(''),
  }));

  if (loading) return <MCardSkeleton count={2} />;

  const canContinueTopic = !isOrientation && Number(weekIndexInCo) >= 1;
  const prevWeekDisplay = Number(weekNumber) > 1 ? Number(weekNumber) - 1 : 1;
  const currentContinuedTopic = selectedTopics.find((t) => Boolean(t.isContinuation));
  const budgetMinutes = liveValidationState.timeInfo.budgetMinutes;

  const handleAddManualTopic = () => {
    const tempId = `temp-topic-${Date.now()}`;
    setSearchQuery('');
    updateTopicsState([
      ...selectedTopics,
      {
        topic_id: null,
        _temp_id: tempId,
        title: '',
        isContinuation: false,
        subtopics: [
          {
            subtopic_id: null,
            _temp_id: `temp-sub-${Date.now()}`,
            title: '',
            estimated_minutes: 30,
            sequence_order: 0,
          },
        ],
        isManual: true,
      },
    ]);
  };

  const handleSelectContinueTopic = (prevTopic) => {
    const already =
      currentContinuedTopic &&
      String(currentContinuedTopic.title).trim().toLowerCase() ===
        String(prevTopic.title).trim().toLowerCase();
    if (already) {
      updateTopicsState(selectedTopics.filter((t) => !t.isContinuation));
      setContinueSheetOpen(false);
      return;
    }
    const tempId = `temp-cont-topic-${Date.now()}`;
    const continued = {
      topic_id: prevTopic.topic_id || null,
      _temp_id: prevTopic.topic_id ? null : tempId,
      title: prevTopic.title,
      isContinuation: true,
      subtopics: [
        {
          subtopic_id: null,
          _temp_id: `temp-sub-${Date.now()}`,
          title: '',
          estimated_minutes: 30,
          sequence_order: 0,
        },
      ],
    };
    const remaining = selectedTopics.filter(
      (t) =>
        !t.isContinuation &&
        String(t.title).trim().toLowerCase() !== String(prevTopic.title).trim().toLowerCase()
    );
    setSearchQuery('');
    updateTopicsState([continued, ...remaining]);
    setContinueSheetOpen(false);
  };

  const updateSubtopic = (topicKey, subKey, newTitle) => {
    updateTopicsState(
      selectedTopics.map((t) =>
        getTopicKey(t) !== topicKey
          ? t
          : {
              ...t,
              subtopics: t.subtopics.map((s) =>
                getSubtopicKey(s) === subKey ? { ...s, title: newTitle } : s
              ),
            }
      )
    );
  };

  const updateSubtopicMinutes = (topicKey, subKey, rawVal) => {
    const digits = String(rawVal ?? '').replace(/\D/g, '').slice(0, 3);
    let parsed = digits === '' ? '' : Number(digits);
    if (budgetMinutes && parsed !== '' && parsed > budgetMinutes) {
      parsed = budgetMinutes;
      setMinutesCapNotice(subKey);
      clearTimeout(capTimerRef.current);
      capTimerRef.current = setTimeout(() => setMinutesCapNotice(null), 2600);
    }
    updateTopicsState(
      selectedTopics.map((t) =>
        getTopicKey(t) !== topicKey
          ? t
          : {
              ...t,
              subtopics: t.subtopics.map((s) =>
                getSubtopicKey(s) === subKey ? { ...s, estimated_minutes: parsed } : s
              ),
            }
      )
    );
  };

  const addBlankSubtopic = (topicKey) => {
    updateTopicsState(
      selectedTopics.map((t) =>
        getTopicKey(t) !== topicKey
          ? t
          : {
              ...t,
              subtopics: [
                ...(t.subtopics || []),
                {
                  subtopic_id: null,
                  _temp_id: `temp-sub-${Date.now()}-${Math.random()}`,
                  title: '',
                  estimated_minutes: 30,
                  sequence_order: (t.subtopics || []).length,
                },
              ],
            }
      )
    );
  };

  const duplicateSubtopic = (topicKey, subKey) => {
    updateTopicsState(
      selectedTopics.map((t) => {
        if (getTopicKey(t) !== topicKey) return t;
        const idx = t.subtopics.findIndex((s) => getSubtopicKey(s) === subKey);
        if (idx === -1) return t;
        const target = t.subtopics[idx];
        const rawTitle = String(target.title || '').trim();
        const meaningful = rawTitle.replace(/(\s*\(Copy\)\s*)+$/i, '').trim();
        const dupTitle = meaningful ? `${rawTitle} (Copy)` : '';
        const newNode = {
          subtopic_id: null,
          _temp_id: `temp-sub-${Date.now()}-${Math.random()}`,
          title: dupTitle,
          estimated_minutes:
            target.estimated_minutes !== '' && target.estimated_minutes != null
              ? target.estimated_minutes
              : 30,
          sequence_order: idx + 1,
        };
        const nextSubs = [...t.subtopics];
        nextSubs.splice(idx + 1, 0, newNode);
        return { ...t, subtopics: nextSubs.map((s, i) => ({ ...s, sequence_order: i })) };
      })
    );
  };

  const deleteSubtopic = (topicKey, subKey) => {
    updateTopicsState(
      selectedTopics.map((t) =>
        getTopicKey(t) !== topicKey
          ? t
          : { ...t, subtopics: t.subtopics.filter((s) => getSubtopicKey(s) !== subKey) }
      )
    );
  };

  const q = searchQuery.trim().toLowerCase();
  const visibleTopics = q
    ? selectedTopics.filter(
        (t) =>
          String(t.title || '').toLowerCase().includes(q) ||
          (t.subtopics || []).some((s) => String(s.title || '').toLowerCase().includes(q))
      )
    : selectedTopics;

  return (
    <div className={styles.pageStack} data-plan-column="0">
      <section className={`${styles.card} ${styles.cardCompact}`}>
        <MobileColumnValidationBar
          columnName="Topics"
          contentIssues={liveValidationState.contentIssues}
          validItemCount={liveValidationState.validItemCount}
          validSummaryText={liveValidationState.validSummaryText}
          timeInfo={liveValidationState.timeInfo}
          spellItems={liveValidationState.spellItems}
          onFixSpellField={onFixSpellField}
        />

        <div className={styles.pillRail}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            style={{ flex: '1 1 115px' }}
            onClick={handleAddManualTopic}
          >
            <Plus size={16} aria-hidden="true" />
            <span>Add Topic</span>
          </button>

          {onOpenAiSuggest && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnAi}`}
              style={{ flex: '1 1 120px' }}
              onClick={onOpenAiSuggest}
            >
              <Sparkles size={15} aria-hidden="true" />
              <span>AI Suggest</span>
            </button>
          )}

          {canContinueTopic && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              style={{ flex: '1 1 130px' }}
              onClick={() => setContinueSheetOpen(true)}
            >
              <CornerDownRight size={15} aria-hidden="true" />
              <span>{currentContinuedTopic ? 'Continued ✓' : 'Continue Prev'}</span>
            </button>
          )}
        </div>

        <div className={styles.searchWrap}>
          <span className={styles.searchIcon} aria-hidden="true">
            <Search size={17} />
          </span>
          <input
            type="search"
            className={styles.searchInput}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search topics or subtopics…"
          />
          {searchQuery && (
            <button
              type="button"
              className={styles.searchClearBtn}
              onClick={() => setSearchQuery('')}
              aria-label="Clear topics search"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {selectedTopics.length === 0 ? (
        <div className={styles.stateCard}>
          <div className={styles.stateIcon}>
            <PlusCircle size={24} aria-hidden="true" />
          </div>
          <h3 className={styles.stateTitle}>
            No topics for {isOrientation ? 'orientation' : `Week ${weekNumber}`} yet
          </h3>
          <p className={styles.stateText}>
            Tap <strong>Add Topic</strong>, use <strong>AI Suggest</strong>, or import from a
            previous term using the top bar.
          </p>
        </div>
      ) : visibleTopics.length === 0 ? (
        <div className={styles.stateCard}>
          <p className={styles.stateText}>No topics match &ldquo;{searchQuery.trim()}&rdquo;.</p>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary}`}
            onClick={() => setSearchQuery('')}
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className={styles.pageStack}>
          {visibleTopics.map((topic, tIdx) => {
            const topicKey = getTopicKey(topic);
            const isLocked = Boolean(topic.isContinuation);
            const topicFieldId = `topic-${topicKey}-title`;
            const topicMins = (topic.subtopics || []).reduce(
              (sum, s) => sum + (Number(s.estimated_minutes) > 0 ? Number(s.estimated_minutes) : 0),
              0
            );

            return (
              <article
                key={topicKey}
                data-plan-anchor={topic.topic_id ? `topic:${topic.topic_id}` : undefined}
                className={styles.card}
                style={
                  topic.isAiSuggested
                    ? { borderColor: '#C7D2FE' }
                    : isLocked
                      ? { borderColor: '#BFDBFE' }
                      : undefined
                }
              >
                <div className={styles.panelHeader}>
                  <div className={styles.chipRow}>
                    <span className={styles.codeBadge}>Topic {tIdx + 1}</span>
                    {isLocked && (
                      <span className={`${styles.pill} ${styles.pillPending}`}>
                        <Lock size={12} aria-hidden="true" />
                        <span>Continued</span>
                      </span>
                    )}
                    {topic.isAiSuggested && (
                      <span
                        className={styles.pill}
                        style={{ background: '#EEF2FF', color: '#4338CA', border: '1px solid #C7D2FE' }}
                      >
                        <Sparkles size={12} aria-hidden="true" />
                        <span>AI</span>
                      </span>
                    )}
                    <span
                      className={`${styles.pill} ${
                        topicMins > 0 ? styles.pillApproved : styles.pillDue
                      }`}
                    >
                      <Clock size={12} aria-hidden="true" />
                      <span>{formatTopicDuration(topicMins)}</span>
                    </span>
                  </div>

                  <button
                    type="button"
                    className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                    onClick={() =>
                      updateTopicsState(selectedTopics.filter((t) => getTopicKey(t) !== topicKey))
                    }
                    aria-label={`Remove topic ${tIdx + 1}`}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>

                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Topic Title</span>
                  <MobileSpellInput
                    value={topic.title}
                    readOnly={isLocked}
                    fieldId={topicFieldId}
                    isHighlighted={highlightedFieldId === topicFieldId}
                    placeholder="Enter Topic Title…"
                    onChange={(e) => {
                      if (isLocked) return;
                      if (highlightedFieldId === topicFieldId) onClearHighlight?.();
                      const val = e.target.value;
                      updateTopicsState(
                        selectedTopics.map((t) =>
                          getTopicKey(t) === topicKey ? { ...t, title: val } : t
                        )
                      );
                    }}
                  />
                </div>

                {/* Subtopics */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    paddingTop: 10,
                    borderTop: '1px solid #F1F5F9',
                  }}
                >
                  <div className={styles.panelHeader}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: '#475569' }}>
                      Subtopics ({(topic.subtopics || []).length})
                    </span>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSecondary}`}
                      style={{ minHeight: 40, padding: '6px 12px', fontSize: 13.5 }}
                      onClick={() => addBlankSubtopic(topicKey)}
                    >
                      <Plus size={14} aria-hidden="true" />
                      <span>Add Subtopic</span>
                    </button>
                  </div>

                  {(topic.subtopics || []).map((sub, sIdx) => {
                    const subKey = getSubtopicKey(sub);
                    const subFieldId = `subtopic-${topicKey}-${subKey}-title`;
                    const minsVal =
                      sub.estimated_minutes === null || sub.estimated_minutes === undefined
                        ? ''
                        : String(sub.estimated_minutes);

                    return (
                      <div
                        key={subKey}
                        data-plan-anchor={sub.subtopic_id ? `subtopic:${sub.subtopic_id}` : undefined}
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          background: '#F8FAFC',
                          border: '1px solid #E5E7EB',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <MobileSpellInput
                          value={sub.title}
                          fieldId={subFieldId}
                          isHighlighted={highlightedFieldId === subFieldId}
                          placeholder={`Subtopic #${sIdx + 1} detail…`}
                          ariaLabel={`Subtopic ${sIdx + 1}`}
                          onChange={(e) => {
                            if (highlightedFieldId === subFieldId) onClearHighlight?.();
                            updateSubtopic(topicKey, subKey, e.target.value);
                          }}
                        />

                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              maxLength={3}
                              className={styles.input}
                              style={{ width: 82, height: 42, textAlign: 'center', fontWeight: 600 }}
                              placeholder="0"
                              value={minsVal}
                              aria-label={`Subtopic ${sIdx + 1} minutes`}
                              onChange={(e) => updateSubtopicMinutes(topicKey, subKey, e.target.value)}
                            />
                            <span style={{ fontSize: 13.5, fontWeight: 600, color: '#475569' }}>
                              mins
                            </span>
                          </div>

                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <button
                              type="button"
                              className={styles.iconBtn}
                              onClick={() => duplicateSubtopic(topicKey, subKey)}
                              aria-label="Duplicate subtopic"
                              title="Duplicate"
                            >
                              <Copy size={15} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                              onClick={() => deleteSubtopic(topicKey, subKey)}
                              aria-label="Delete subtopic"
                              title="Delete"
                            >
                              <Trash2 size={15} aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {minutesCapNotice === subKey && (
                          <span style={{ fontSize: 12.5, color: '#B45309', fontWeight: 600 }}>
                            Capped at {budgetMinutes} mins (the week&apos;s total budget).
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Continue Previous Week Topic BottomSheet */}
      <BottomSheet
        open={continueSheetOpen}
        onClose={() => setContinueSheetOpen(false)}
        title={`Continue from Week ${prevWeekDisplay}`}
        subtitle="Select 1 topic to continue with new subtopics this week"
        zIndex={3450}
      >
        {previousWeekTopics.length === 0 ? (
          <div className={styles.stateCard}>
            <p className={styles.stateText}>No topics mapped in Week {prevWeekDisplay} yet.</p>
          </div>
        ) : (
          <div className={styles.menuList}>
            {previousWeekTopics.map((pt, i) => {
              const selected =
                currentContinuedTopic &&
                String(currentContinuedTopic.title).trim().toLowerCase() ===
                  String(pt.title).trim().toLowerCase();
              return (
                <button
                  key={pt.topic_id || pt._temp_id || i}
                  type="button"
                  className={styles.menuItemBtn}
                  style={
                    selected
                      ? { borderColor: '#14171F', background: '#F8FAFC' }
                      : undefined
                  }
                  onClick={() => handleSelectContinueTopic(pt)}
                >
                  <span className={styles.menuItemText}>
                    <span className={styles.menuItemTitle}>{pt.title}</span>
                    <span className={styles.menuItemSub}>
                      {(pt.subtopics || []).length} subtopics in Week {prevWeekDisplay}
                    </span>
                  </span>
                  {selected && (
                    <span className={`${styles.pill} ${styles.pillApproved}`}>Selected</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </BottomSheet>
    </div>
  );
});

export default MobileTopicsTab;
