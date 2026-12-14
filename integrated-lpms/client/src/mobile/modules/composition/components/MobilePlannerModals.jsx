import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Award,
  BookOpen,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
} from 'lucide-react';
import { fetchJson } from '../../../../modules/composition/utils/api.js';
import {
  computeCurrentWeekTopicsFingerprint,
  computePrevWeeksSignature,
  formatMinutesToDuration,
} from '../../../../modules/composition/components/AiTopicSuggestModal.jsx';
import { resolveCommentType } from '../../../../shared/comments/commentTypes.js';
import { CommentText, PinnedTags, pinnedHostClass } from '../../../../shared/comments/CommentTags.jsx';
import { initialsOf } from '../../../../shared/initials.js';
import { stripOutcomeBrackets } from '../../../../shared/outcomeText.js';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/CompositionMobile.module.css';

/* =============================================================================
   1. MOBILE IMPORT PREVIOUS TERM CONTENT SHEET
   ========================================================================== */
const getTopicKey = (t, idx) => String(t?.topic_id ?? t?.title ?? idx);
const getTlaKey = (t, idx) => String(t?.sourceTlaId ?? t?.tlaName ?? idx);
const getRefKey = (r, idx) => String(r?.reference_id ?? r?.title ?? idx);

export function MobileImportPreviousSheet({
  open,
  onClose,
  weekId,
  weekNumber = 1,
  isOrientation = false,
  courseHasLab = true,
  existingTopics = [],
  existingTlas = [],
  existingRefs = [],
  onImportSelected,
}) {
  const [activeTab, setActiveTab] = useState('topics');
  const [loading, setLoading] = useState(false);
  const [prevTopics, setPrevTopics] = useState([]);
  const [prevTlas, setPrevTlas] = useState([]);
  const [prevRefs, setPrevRefs] = useState([]);
  const [sourceMeta, setSourceMeta] = useState(null);
  const [selTopics, setSelTopics] = useState({});
  const [selTlas, setSelTlas] = useState({});
  const [selRefs, setSelRefs] = useState({});

  const existingTopicSet = useMemo(
    () => new Set((existingTopics || []).map((t) => String(t?.title || '').trim().toLowerCase()).filter(Boolean)),
    [existingTopics]
  );
  const existingTlaSet = useMemo(
    () => new Set((existingTlas || []).map((t) => String(t?.tlaName || '').trim().toLowerCase()).filter(Boolean)),
    [existingTlas]
  );
  const existingRefIdSet = useMemo(
    () => new Set((existingRefs || []).map((r) => Number(r?.reference_id)).filter(Boolean)),
    [existingRefs]
  );
  const existingRefTitleSet = useMemo(
    () => new Set((existingRefs || []).map((r) => String(r?.title || '').trim().toLowerCase()).filter(Boolean)),
    [existingRefs]
  );

  const isTopicAdded = (t) => existingTopicSet.has(String(t?.title || '').trim().toLowerCase());
  const isTlaAdded = (t) => existingTlaSet.has(String(t?.tlaName || '').trim().toLowerCase());
  const isRefAdded = (r) =>
    (r?.reference_id != null && existingRefIdSet.has(Number(r.reference_id))) ||
    existingRefTitleSet.has(String(r?.title || '').trim().toLowerCase());

  useEffect(() => {
    if (!open || !weekId) return undefined;
    let mounted = true;
    setLoading(true);
    setActiveTab('topics');
    const orientParam = isOrientation ? 'true' : 'false';

    Promise.all([
      fetchJson(`/api/topics/previous/${encodeURIComponent(weekId)}?isOrientation=${orientParam}`).catch(() => ({})),
      fetchJson(`/api/tlas/previous/${encodeURIComponent(weekId)}?isOrientation=${orientParam}`).catch(() => ({})),
      fetchJson(`/api/ilo-references/previous/${encodeURIComponent(weekId)}?isOrientation=${orientParam}`).catch(() => ({})),
    ])
      .then(([tRes, tlaRes, rRes]) => {
        if (!mounted) return;
        const tList = Array.isArray(tRes?.matchingWeekTopics) ? tRes.matchingWeekTopics : [];
        const tlaList = Array.isArray(tlaRes?.tlas) ? tlaRes.tlas : [];
        const rList = Array.isArray(rRes?.matchingWeekReferences) ? rRes.matchingWeekReferences : [];

        setPrevTopics(tList);
        setPrevTlas(tlaList);
        setPrevRefs(rList);
        setSourceMeta(tRes?.selectedRevision || tlaRes?.selectedRevision || rRes?.sourceOffering || null);

        const initT = {};
        tList.forEach((t, i) => { initT[getTopicKey(t, i)] = !isTopicAdded(t); });
        setSelTopics(initT);
        const initA = {};
        tlaList.forEach((t, i) => { initA[getTlaKey(t, i)] = !isTlaAdded(t); });
        setSelTlas(initA);
        const initR = {};
        rList.forEach((r, i) => { initR[getRefKey(r, i)] = !isRefAdded(r); });
        setSelRefs(initR);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, weekId, isOrientation]);

  const chosenTopics = prevTopics.filter((t, i) => !isTopicAdded(t) && Boolean(selTopics[getTopicKey(t, i)]));
  const chosenTlas = prevTlas.filter((t, i) => !isTlaAdded(t) && Boolean(selTlas[getTlaKey(t, i)]));
  const chosenRefs = prevRefs.filter((r, i) => !isRefAdded(r) && Boolean(selRefs[getRefKey(r, i)]));
  const totalSelected = chosenTopics.length + chosenTlas.length + chosenRefs.length;

  const weekLabel = isOrientation ? 'Course Orientation' : `Week ${weekNumber}`;
  const subtitle = sourceMeta
    ? `${weekLabel} · Rev ${sourceMeta.revision_number ?? 1}${sourceMeta.termLabel ? ` (${sourceMeta.termLabel})` : ''}`
    : weekLabel;

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="Import Previous Term"
      subtitle={subtitle}
      zIndex={3450}
      footer={
        <div className={styles.sheetFooterRow}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
            disabled={totalSelected === 0}
            onClick={() => {
              onImportSelected?.({ topics: chosenTopics, tlas: chosenTlas, references: chosenRefs });
              onClose();
            }}
          >
            <Check size={15} aria-hidden="true" />
            <span>Import ({totalSelected})</span>
          </button>
        </div>
      }
    >
      <div className={styles.pageStack}>
        <div className={styles.segmented3} role="tablist">
          {[
            { key: 'topics', label: 'Topics', count: prevTopics.length },
            { key: 'tlas', label: 'TLAs', count: prevTlas.length },
            { key: 'refs', label: 'Refs', count: prevRefs.length },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={activeTab === t.key}
              className={`${styles.segBtn} ${activeTab === t.key ? styles.segBtnActive : ''}`}
              onClick={() => setActiveTab(t.key)}
            >
              <span>{t.label}</span>
              <span className={styles.pillCount}>{t.count}</span>
            </button>
          ))}
        </div>

        {loading ? (
          <MCardSkeleton count={3} />
        ) : activeTab === 'topics' ? (
          prevTopics.length === 0 ? (
            <div className={styles.stateCard}>
              <BookOpen size={22} color="#94A3B8" aria-hidden="true" />
              <p className={styles.stateText}>No previous topics found for this week.</p>
            </div>
          ) : (
            <div className={styles.pageStack}>
              {prevTopics.map((topic, i) => {
                const key = getTopicKey(topic, i);
                const already = isTopicAdded(topic);
                const checked = !already && Boolean(selTopics[key]);
                return (
                  <label
                    key={key}
                    className={`${styles.card} ${styles.cardCompact}`}
                    style={{
                      opacity: already ? 0.6 : 1,
                      borderColor: checked ? '#14171F' : undefined,
                      cursor: already ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={already}
                        onChange={() =>
                          !already && setSelTopics((p) => ({ ...p, [key]: !p[key] }))
                        }
                        style={{ width: 20, height: 20, marginTop: 2 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className={styles.panelHeader}>
                          <strong style={{ fontSize: 15, color: '#0F172A' }}>{topic.title}</strong>
                          {already && <span className={`${styles.pill} ${styles.pillDue}`}>Added</span>}
                        </div>
                        {(topic.subtopics || []).length > 0 && (
                          <ul style={{ margin: '6px 0 0', paddingLeft: 16, fontSize: 13.5, color: '#475569' }}>
                            {topic.subtopics.map((s, si) => (
                              <li key={s.subtopic_id || si}>
                                {s.title}
                                {Number(s.estimated_minutes) > 0 ? ` (${s.estimated_minutes}m)` : ''}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )
        ) : activeTab === 'tlas' ? (
          prevTlas.length === 0 ? (
            <div className={styles.stateCard}>
              <Activity size={22} color="#94A3B8" aria-hidden="true" />
              <p className={styles.stateText}>No previous TLAs found for this week.</p>
            </div>
          ) : (
            <div className={styles.pageStack}>
              {prevTlas.map((tla, i) => {
                const key = getTlaKey(tla, i);
                const already = isTlaAdded(tla);
                const checked = !already && Boolean(selTlas[key]);
                return (
                  <label
                    key={key}
                    className={`${styles.card} ${styles.cardCompact}`}
                    style={{
                      opacity: already ? 0.6 : 1,
                      borderColor: checked ? '#14171F' : undefined,
                      cursor: already ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={already}
                        onChange={() => !already && setSelTlas((p) => ({ ...p, [key]: !p[key] }))}
                        style={{ width: 20, height: 20, marginTop: 2 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className={styles.panelHeader}>
                          <strong style={{ fontSize: 15, color: '#0F172A' }}>
                            {tla.tlaName || 'Untitled TLA'}
                          </strong>
                          {already && <span className={`${styles.pill} ${styles.pillDue}`}>Added</span>}
                        </div>
                        <div className={styles.chipRow} style={{ marginTop: 6 }}>
                          {tla.classPhase && <span className={`${styles.pill} ${styles.pillDue}`}>{tla.classPhase}</span>}
                          {tla.performedBy && <span className={`${styles.pill} ${styles.pillDue}`}>{tla.performedBy}</span>}
                          {courseHasLab && tla.isLab && <span className={`${styles.pill} ${styles.pillReturned}`}>Lab</span>}
                          {(tla.assessmentType || tla.assessmentDetail) && (
                            <span className={`${styles.pill} ${styles.pillApproved}`}>
                              <Award size={12} aria-hidden="true" />
                              <span>{tla.assessmentType || 'Assessment'}</span>
                            </span>
                          )}
                        </div>
                        {tla.tlaDescription && (
                          <div style={{ fontSize: 13.5, color: '#475569', marginTop: 6 }}>
                            {tla.tlaDescription}
                          </div>
                        )}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )
        ) : prevRefs.length === 0 ? (
          <div className={styles.stateCard}>
            <Bookmark size={22} color="#94A3B8" aria-hidden="true" />
            <p className={styles.stateText}>No previous references found for this week.</p>
          </div>
        ) : (
          <div className={styles.pageStack}>
            {prevRefs.map((refItem, i) => {
              const key = getRefKey(refItem, i);
              const already = isRefAdded(refItem);
              const checked = !already && Boolean(selRefs[key]);
              return (
                <label
                  key={key}
                  className={`${styles.card} ${styles.cardCompact}`}
                  style={{
                    opacity: already ? 0.6 : 1,
                    borderColor: checked ? '#14171F' : undefined,
                    cursor: already ? 'not-allowed' : 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={already}
                      onChange={() => !already && setSelRefs((p) => ({ ...p, [key]: !p[key] }))}
                      style={{ width: 20, height: 20, marginTop: 2 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className={styles.panelHeader}>
                        <strong style={{ fontSize: 15, color: '#0F172A' }}>{refItem.title}</strong>
                        {already && <span className={`${styles.pill} ${styles.pillDue}`}>Selected</span>}
                      </div>
                      <div style={{ fontSize: 13.5, color: '#64748B', marginTop: 4 }}>
                        {refItem.type} · {refItem.author || 'N/A'}
                      </div>
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>
    </FullScreenSheet>
  );
}

/* =============================================================================
   2. MOBILE AI TOPIC SUGGEST SHEET (4-Phase Textbook-Grounded Wizard)
   ========================================================================== */
function getShortSupportingTypeLabel(type) {
  const lower = String(type || '').toLowerCase();
  if (lower.includes('open educational') || lower.includes('oer')) return 'OER';
  if (lower.includes('online')) return 'Online Resource';
  return type || 'Supporting Ref';
}

function formatSourceHost(url) {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function MobileAiTopicSuggestSheet({
  open,
  onClose,
  onApplyTopics,
  iloId,
  pcOfferingId = null,
  courseCode,
  courseDescription = '',
  coNumber = 1,
  coDescription = '',
  ilos = [],
  weekNumber = 1,
  weeklyHours = 3,
  isOrientation = false,
  previousWeeksTopics = [],
  currentTopics = [],
  weekTopicsFingerprint = '',
  weekAiCache,
  onUpdateWeekAiCache,
}) {
  const [phase, setPhase] = useState('ilo-select'); // ilo-select | loading | results | prev-week-changed-confirm
  const [selectedIloIds, setSelectedIloIds] = useState([]);
  const [topics, setTopics] = useState([]);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [generationError, setGenerationError] = useState('');
  const [attachCitedRefs, setAttachCitedRefs] = useState(true);
  const [tocState, setTocState] = useState({
    loading: false,
    error: '',
    textbooks: [],
    supportingReferences: [],
  });
  const [recheckingRefIds, setRecheckingRefIds] = useState(() => new Set());
  const [expandedTocIds, setExpandedTocIds] = useState(() => new Set());
  const [showAllSupporting, setShowAllSupporting] = useState(false);

  const effectiveHours = Number(weeklyHours) > 0 ? Number(weeklyHours) : isOrientation ? 1 : 3;
  const weeklyBudgetMins = Math.round(effectiveHours * 60);

  const existingWeekTopics = useMemo(
    () =>
      (Array.isArray(currentTopics) ? currentTopics : [])
        .map((t) => {
          const subs = (Array.isArray(t?.subtopics) ? t.subtopics : []).map((s) => {
            const raw = s?.estimated_minutes ?? s?.duration_mins ?? s?.minutes;
            const mins = Number.isFinite(Number(raw)) && Number(raw) > 0 ? Math.round(Number(raw)) : 0;
            return { title: String(typeof s === 'string' ? s : s?.title || '').trim(), estimated_minutes: mins };
          });
          return {
            title: String(typeof t === 'string' ? t : t?.title || '').trim(),
            totalMinutes: subs.reduce((sum, s) => sum + s.estimated_minutes, 0),
            subtopics: subs,
          };
        })
        .filter((t) => Boolean(t.title) || t.totalMinutes > 0),
    [currentTopics]
  );

  const alreadyAllocatedMins = useMemo(
    () => existingWeekTopics.reduce((sum, t) => sum + t.totalMinutes, 0),
    [existingWeekTopics]
  );
  const remainingBudgetMins = Math.max(0, weeklyBudgetMins - alreadyAllocatedMins);
  const isOverBudget = alreadyAllocatedMins > weeklyBudgetMins;
  const isBudgetFull = !isOverBudget && remainingBudgetMins === 0;

  const effectiveFingerprint = useMemo(
    () => weekTopicsFingerprint || computeCurrentWeekTopicsFingerprint(iloId, isOrientation, currentTopics),
    [weekTopicsFingerprint, iloId, isOrientation, currentTopics]
  );
  const currentPrevSig = useMemo(
    () => computePrevWeeksSignature(previousWeeksTopics),
    [previousWeeksTopics]
  );

  const loadTocs = useCallback(
    async ({ forceRefresh = false, referenceIds = null } = {}) => {
      if (!iloId && !pcOfferingId && !courseCode) return;
      const isTargeted = Array.isArray(referenceIds) && referenceIds.length > 0;
      if (isTargeted) {
        setRecheckingRefIds((prev) => {
          const next = new Set(prev);
          referenceIds.forEach((id) => next.add(Number(id)));
          return next;
        });
      } else {
        setTocState((p) => ({ ...p, loading: true, error: '' }));
      }
      try {
        const data = await fetchJson('/api/references/resolve-tocs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            weekId: iloId || null,
            pcOfferingId: pcOfferingId || null,
            courseNo: courseCode || null,
            ...(isTargeted ? { referenceIds } : {}),
            forceRefresh: Boolean(forceRefresh),
          }),
        });
        setTocState({
          loading: false,
          error: '',
          textbooks: Array.isArray(data?.textbooks) ? data.textbooks : [],
          supportingReferences: Array.isArray(data?.supportingReferences)
            ? data.supportingReferences
            : [],
        });
      } catch (err) {
        if (!isTargeted) {
          setTocState((p) => ({
            ...p,
            loading: false,
            error: err?.message || 'Unable to verify course reference Tables of Contents.',
          }));
        }
      } finally {
        if (isTargeted) {
          setRecheckingRefIds((prev) => {
            const next = new Set(prev);
            referenceIds.forEach((id) => next.delete(Number(id)));
            return next;
          });
        }
      }
    },
    [iloId, pcOfferingId, courseCode]
  );

  useEffect(() => {
    if (!open) return;
    loadTocs({ forceRefresh: false });
    const allIds = (ilos || []).map((ilo, idx) => ilo.ilo_id ?? `ilo-${idx}`);
    setGenerationError('');
    setAttachCitedRefs(true);
    setShowAllSupporting(false);
    const cacheFresh =
      weekAiCache &&
      Array.isArray(weekAiCache.topics) &&
      weekAiCache.topics.length > 0 &&
      weekAiCache.weekTopicsFingerprint === effectiveFingerprint;
    if (cacheFresh && !isOverBudget && !isBudgetFull) {
      setSelectedIloIds(weekAiCache.selectedIloIds?.length ? weekAiCache.selectedIloIds : allIds);
      setTopics(weekAiCache.topics);
      const prevChanged =
        Number(weekNumber) > 1 &&
        !isOrientation &&
        weekAiCache.prevWeeksSignature !== undefined &&
        weekAiCache.prevWeeksSignature !== currentPrevSig;
      setPhase(prevChanged ? 'prev-week-changed-confirm' : 'results');
    } else {
      setSelectedIloIds(allIds);
      setTopics([]);
      setPhase('ilo-select');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, iloId, weekNumber, isOrientation]);

  const verifiedTextbooks = useMemo(
    () => tocState.textbooks.filter((r) => Boolean(r.is_verified)),
    [tocState.textbooks]
  );
  const unverifiedTextbooks = useMemo(
    () => tocState.textbooks.filter((r) => !r.is_verified),
    [tocState.textbooks]
  );
  const verifiedSupporting = useMemo(
    () => tocState.supportingReferences.filter((r) => Boolean(r.is_verified)),
    [tocState.supportingReferences]
  );
  const unverifiedSupporting = useMemo(
    () => tocState.supportingReferences.filter((r) => !r.is_verified),
    [tocState.supportingReferences]
  );
  const hasVerifiedTextbook = verifiedTextbooks.length > 0;
  const visibleSupportingRefs = showAllSupporting
    ? tocState.supportingReferences
    : tocState.supportingReferences.slice(0, 4);

  const isGenerateBlocked =
    tocState.loading ||
    !hasVerifiedTextbook ||
    isOverBudget ||
    isBudgetFull ||
    (ilos.length > 0 && selectedIloIds.length === 0);

  const togglePreviewToc = (refId) => {
    const idNum = Number(refId);
    setExpandedTocIds((prev) => {
      const next = new Set(prev);
      if (next.has(idNum)) next.delete(idNum);
      else next.add(idNum);
      return next;
    });
  };

  const renderReferenceRow = (refItem, isTextbookGroup) => {
    const refId = Number(refItem.reference_id);
    const isVerified = Boolean(refItem.is_verified);
    const isRechecking = recheckingRefIds.has(refId);
    const isExpanded = expandedTocIds.has(refId);
    const entries = Array.isArray(refItem.toc_entries) ? refItem.toc_entries : [];
    const unitLabel = isTextbookGroup
      ? entries.length === 1
        ? 'chapter'
        : 'chapters'
      : entries.length === 1
        ? 'section'
        : 'sections';

    return (
      <div
        key={refId}
        className={`${styles.aiRefRow} ${
          isVerified ? styles.aiRefRowVerified : styles.aiRefRowUnverified
        }`}
      >
        <div className={styles.aiRefRowTop}>
          <div className={styles.aiRefRowTitleLine}>
            <span className={styles.aiRefRowTitle}>{refItem.title}</span>
            {!isTextbookGroup && (
              <span className={styles.aiRefTypeTag}>
                {getShortSupportingTypeLabel(refItem.type)}
              </span>
            )}
          </div>
          {(refItem.author || refItem.publication_year || refItem.isbn) && (
            <div className={styles.aiRefSubmeta}>
              {refItem.author && <span>{refItem.author}</span>}
              {refItem.publication_year && <span>• {refItem.publication_year}</span>}
              {refItem.isbn && <span>• ISBN {refItem.isbn}</span>}
            </div>
          )}
        </div>

        <div className={styles.aiRefRowActions}>
          {isVerified ? (
            <span className={`${styles.aiRefStatusPill} ${styles.aiRefStatusVerified}`}>
              <CheckCircle2 size={13} aria-hidden="true" />
              <span>
                TOC Verified ({entries.length} {unitLabel})
              </span>
            </span>
          ) : (
            <span className={`${styles.aiRefStatusPill} ${styles.aiRefStatusExcluded}`}>
              <AlertTriangle size={13} aria-hidden="true" />
              <span>TOC Not Found — Excluded</span>
            </span>
          )}

          <div className={styles.aiRefActionGroup}>
            {isVerified && entries.length > 0 && (
              <button
                type="button"
                className={styles.aiRefMiniBtn}
                onClick={() => togglePreviewToc(refId)}
                aria-expanded={isExpanded}
              >
                <span>{isExpanded ? 'Hide TOC' : 'Preview TOC'}</span>
                {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            )}
            <button
              type="button"
              className={styles.aiRefIconBtn}
              disabled={isRechecking || tocState.loading}
              onClick={() => loadTocs({ referenceIds: [refId], forceRefresh: true })}
              aria-label={`Re-check TOC for ${refItem.title}`}
              title="Re-check Table of Contents online"
            >
              <RefreshCw
                size={14}
                className={isRechecking ? styles.aiSpin : undefined}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {isVerified && isExpanded && entries.length > 0 && (
          <div className={styles.aiRefTocDrawer}>
            <div className={styles.aiRefTocHeader}>
              <span>
                Verified Published Outline ({entries.length} {unitLabel})
              </span>
              {refItem.source_url && (
                <a
                  href={refItem.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.aiRefSourceLink}
                >
                  <span>Source: {formatSourceHost(refItem.source_url) || 'Verified URL'}</span>
                  <ExternalLink size={11} aria-hidden="true" />
                </a>
              )}
            </div>
            <ol className={styles.aiRefTocList}>
              {entries.map((entry, idx) => (
                <li key={idx} className={styles.aiRefTocItem}>
                  <div>
                    {typeof entry !== 'string' && entry?.chapter && (
                      <span className={styles.aiRefChapterTag}>{entry.chapter}</span>
                    )}
                    <span>
                      {typeof entry === 'string' ? entry : entry?.title || entry?.label}
                    </span>
                  </div>
                  {typeof entry !== 'string' &&
                    Array.isArray(entry?.sections) &&
                    entry.sections.length > 0 && (
                      <div className={styles.aiRefSectionsLine}>
                        {entry.sections.slice(0, 6).join(' • ')}
                        {entry.sections.length > 6
                          ? ` (+${entry.sections.length - 6} more)`
                          : ''}
                      </div>
                    )}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    );
  };

  const runGeneration = async (isLoadMore = false) => {
    if (!isLoadMore && isGenerateBlocked) return;
    setGenerationError('');
    const chosenIlos = (ilos || []).filter((ilo, idx) =>
      selectedIloIds.includes(ilo.ilo_id ?? `ilo-${idx}`)
    );
    if (isLoadMore) setIsLoadingMore(true);
    else setPhase('loading');

    try {
      const res = await fetchJson('/api/topics/ai-suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          iloId,
          weekId: iloId,
          pcOfferingId,
          courseCode,
          courseDescription,
          coNumber,
          coDescription,
          weekNumber,
          weeklyHours: effectiveHours,
          weeklyBudgetMins,
          alreadyAllocatedMins,
          remainingBudgetMins,
          isOrientation,
          selectedIlos: chosenIlos.map((i) => ({ ilo_id: i.ilo_id, description: i.description })),
          previousWeeksTopics,
          existingWeekTopics,
          alreadySuggested: isLoadMore ? topics.map((t) => t.title) : [],
          isLoadMore,
        }),
      });

      const mapItem = (t, idx, forceAlt) => {
        const isAlt = forceAlt || Boolean(t.isAlternative);
        return {
          id: t.id || `ai-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          title: t.title,
          isAlternative: isAlt,
          checked: !isAlt,
          primary_textbook: t.primary_textbook || null,
          supporting_references: Array.isArray(t.supporting_references) ? t.supporting_references : [],
          subtopics: (Array.isArray(t.subtopics) ? t.subtopics : []).map((s, si) => {
            const raw = s?.duration_mins ?? s?.minutes ?? s?.estimated_minutes;
            const mins = Number.isFinite(Number(raw)) && Number(raw) > 0 ? Math.round(Number(raw)) : 30;
            return {
              id: s.id || `aisub-${Date.now()}-${idx}-${si}`,
              title: typeof s === 'string' ? s : s.title,
              duration_mins: mins,
              checked: !isAlt,
            };
          }),
        };
      };

      const rec = (Array.isArray(res?.recommendedTopics) ? res.recommendedTopics : []).map((t, i) =>
        mapItem(t, i, false)
      );
      const alt = (Array.isArray(res?.alternativeTopics) ? res.alternativeTopics : []).map((t, i) =>
        mapItem(t, i, true)
      );
      const nextAll = isLoadMore
        ? [...topics, ...rec.map((t) => ({ ...t, isAlternative: true, checked: false })), ...alt]
        : [...rec, ...alt];
      setTopics(nextAll);
      onUpdateWeekAiCache?.({
        topics: nextAll,
        selectedIloIds,
        prevWeeksSignature: currentPrevSig,
        weekTopicsFingerprint: effectiveFingerprint,
      });
      setPhase('results');
    } catch (err) {
      setGenerationError(err?.message || 'Unable to generate topic suggestions.');
      if (!isLoadMore) setPhase('ilo-select');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const selectedTopicsList = topics.filter((t) => t.checked && t.subtopics.some((s) => s.checked));
  const aiSelectedMins = topics.reduce(
    (sum, t) => sum + t.subtopics.reduce((sSum, s) => sSum + (s.checked ? s.duration_mins : 0), 0),
    0
  );
  const newTotalMins = alreadyAllocatedMins + aiSelectedMins;

  const citedRefIds = useMemo(() => {
    const set = new Set();
    selectedTopicsList.forEach((t) => {
      if (t.primary_textbook?.reference_id) set.add(Number(t.primary_textbook.reference_id));
      (t.supporting_references || []).forEach((sr) => {
        if (sr?.reference_id) set.add(Number(sr.reference_id));
      });
    });
    return [...set].filter((id) => Number.isInteger(id) && id > 0);
  }, [selectedTopicsList]);

  const handleResetToRecommended = () => {
    setTopics((prev) =>
      prev.map((t) => {
        const shouldCheck = !t.isAlternative;
        return {
          ...t,
          checked: shouldCheck,
          subtopics: t.subtopics.map((s) => ({ ...s, checked: shouldCheck })),
        };
      })
    );
  };

  const handleApply = () => {
    if (selectedTopicsList.length === 0) return;
    const now = Date.now();
    const formatted = selectedTopicsList.map((t, idx) => ({
      topic_id: null,
      _temp_id: `temp-topic-ai-${now}-${idx}`,
      title: t.title,
      isContinuation: false,
      isAiSuggested: true,
      primary_textbook: t.primary_textbook || null,
      supporting_references: Array.isArray(t.supporting_references) ? t.supporting_references : [],
      subtopics: t.subtopics
        .filter((s) => s.checked)
        .map((s, si) => ({
          subtopic_id: null,
          _temp_id: `temp-sub-ai-${now}-${idx}-${si}`,
          title: s.title,
          estimated_minutes: Math.max(1, Math.min(999, Math.round(Number(s.duration_mins) || 30))),
          sequence_order: si,
        })),
    }));
    onUpdateWeekAiCache?.(null);
    onApplyTopics?.(formatted, attachCitedRefs ? citedRefIds : []);
    onClose();
  };

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="AI Topic Suggestions"
      subtitle={isOrientation ? 'Course Orientation' : `CO ${coNumber} · Week ${weekNumber}`}
      zIndex={3450}
      footer={
        phase === 'ilo-select' ? (
          <div className={styles.sheetFooterRow}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnAi} ${styles.btnFlex}`}
              disabled={isGenerateBlocked}
              onClick={() => runGeneration(false)}
            >
              <Sparkles size={15} aria-hidden="true" />
              <span>Generate Topics</span>
            </button>
          </div>
        ) : phase === 'results' ? (
          <div className={styles.sheetFooterRow}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={() => setPhase('ilo-select')}
            >
              Back
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
              disabled={selectedTopicsList.length === 0}
              onClick={handleApply}
            >
              <Check size={15} aria-hidden="true" />
              <span>Add Selected ({selectedTopicsList.length})</span>
            </button>
          </div>
        ) : null
      }
    >
      <div className={styles.pageStack}>
        {generationError && <MobileAlert tone="error">{generationError}</MobileAlert>}

        {phase === 'loading' && (
          <div className={styles.card}>
            <MShimmerBar
              label="Generating textbook-grounded topics…"
              sublabel={`Calibrating to remaining ${formatMinutesToDuration(remainingBudgetMins)}`}
            />
            <MCardSkeleton count={2} />
          </div>
        )}

        {phase === 'prev-week-changed-confirm' && (
          <div className={styles.card}>
            <MobileAlert tone="warning" title="Previous week topics changed">
              Earlier week topics were edited since these suggestions were generated. Would you
              like to regenerate aligned suggestions or keep the existing list?
            </MobileAlert>
            <div className={styles.sheetFooterRow}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
                onClick={() => setPhase('results')}
              >
                Keep Existing
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
                onClick={() => setPhase('ilo-select')}
              >
                Regenerate
              </button>
            </div>
          </div>
        )}

        {phase === 'ilo-select' && (
          <>
            {/* Time Budget Status */}
            <div className={styles.card}>
              <div className={styles.panelHeader}>
                <strong style={{ fontSize: 14.5 }}>Weekly Time Budget</strong>
                <span
                  className={`${styles.pill} ${
                    isOverBudget || isBudgetFull ? styles.pillOverdue : styles.pillApproved
                  }`}
                >
                  {formatMinutesToDuration(remainingBudgetMins)} remaining
                </span>
              </div>
              <div style={{ fontSize: 13.5, color: '#475569' }}>
                Allocated: {formatMinutesToDuration(alreadyAllocatedMins)} of{' '}
                {formatMinutesToDuration(weeklyBudgetMins)}.
              </div>
              {isBudgetFull && (
                <MobileAlert tone="info">
                  This week&apos;s full budget is already allocated. Adjust existing subtopic
                  minutes to make room for new AI suggestions.
                </MobileAlert>
              )}
              {isOverBudget && (
                <MobileAlert tone="error">
                  This week exceeds its time budget. Reduce existing subtopic durations first.
                </MobileAlert>
              )}
            </div>

            {/* Course References Grounding (Primary Textbooks + Supporting References) */}
            <div className={styles.card}>
              <div className={styles.aiRefHeaderRow}>
                <div className={styles.aiRefTitleGroup}>
                  <Shield size={17} color="#047857" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <div style={{ minWidth: 0 }}>
                    <h4 className={styles.aiRefTitle}>Course References Grounding</h4>
                    <p className={styles.aiRefSubtitle}>
                      Topics are grounded in verified published Textbook chapters. OER &amp; Online
                      Resources serve as optional supporting citations.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSecondary}`}
                  style={{ minHeight: 38, padding: '4px 10px', fontSize: 12.5, flexShrink: 0 }}
                  disabled={tocState.loading}
                  onClick={() => loadTocs({ forceRefresh: true })}
                >
                  <RefreshCw
                    size={13}
                    className={tocState.loading ? styles.aiSpin : undefined}
                    aria-hidden="true"
                  />
                  <span>{tocState.loading ? 'Verifying…' : 'Re-check All'}</span>
                </button>
              </div>

              {tocState.loading ? (
                <div className={styles.pageStack}>
                  <MShimmerBar label="Verifying course references & TOCs…" />
                  <MCardSkeleton count={2} />
                </div>
              ) : tocState.error ? (
                <MobileAlert tone="error">{tocState.error}</MobileAlert>
              ) : (
                <>
                  {!hasVerifiedTextbook && (
                    <MobileAlert
                      tone="error"
                      title="Cannot Generate Yet — No Verified Textbook TOC Found"
                    >
                      {tocState.textbooks.length === 0
                        ? 'This course has no Textbooks registered in the References repository yet. Add a course Textbook with a valid ISBN first.'
                        : "None of this course's Textbooks currently have a verified Table of Contents online. Tap Re-check on a Textbook or verify its ISBN in References Management (OER and Online Resources are supporting references only)."}
                    </MobileAlert>
                  )}

                  {(unverifiedTextbooks.length > 0 || unverifiedSupporting.length > 0) &&
                    hasVerifiedTextbook && (
                      <MobileAlert tone="warning" title="Anti-Hallucination Notice">
                        {unverifiedTextbooks.length > 0 && (
                          <>
                            {unverifiedTextbooks.length} Textbook
                            {unverifiedTextbooks.length === 1 ? '' : 's'} (
                            {unverifiedTextbooks.map((b) => `"${b.title}"`).join(', ')})
                          </>
                        )}
                        {unverifiedTextbooks.length > 0 && unverifiedSupporting.length > 0 && ' and '}
                        {unverifiedSupporting.length > 0 && (
                          <>
                            {unverifiedSupporting.length} supporting resource
                            {unverifiedSupporting.length === 1 ? '' : 's'}
                          </>
                        )}{' '}
                        could not be verified online and{' '}
                        {unverifiedTextbooks.length + unverifiedSupporting.length === 1
                          ? 'is'
                          : 'are'}{' '}
                        excluded from AI generation so chapters are never fabricated.
                      </MobileAlert>
                    )}

                  {/* Group 1: Primary Textbooks (Required Basis) */}
                  <div className={styles.aiRefGroup}>
                    <div className={styles.aiRefGroupHeader}>
                      <span className={styles.aiRefGroupLabel}>
                        <span>Primary Textbooks</span>
                        <span className={styles.aiRefRequiredTag}>Required Basis</span>
                      </span>
                      <span className={styles.aiRefGroupCount}>
                        {verifiedTextbooks.length} / {tocState.textbooks.length} Verified
                      </span>
                    </div>
                    {tocState.textbooks.length > 0 ? (
                      <div className={styles.pageStack}>
                        {tocState.textbooks.map((tb) => renderReferenceRow(tb, true))}
                      </div>
                    ) : (
                      <div style={{ fontSize: 13.5, color: '#64748B' }}>
                        No Textbooks found for this course in the References repository.
                      </div>
                    )}
                  </div>

                  {/* Group 2: Supporting References (OER / Online Resources — Optional) */}
                  {tocState.supportingReferences.length > 0 && (
                    <div className={styles.aiRefGroup}>
                      <div className={styles.aiRefGroupHeader}>
                        <span className={styles.aiRefGroupLabel}>
                          <span>Supporting References</span>
                          <span className={styles.aiRefOptionalTag}>OER / Online — Optional</span>
                        </span>
                        <span className={styles.aiRefGroupCount}>
                          {verifiedSupporting.length} / {tocState.supportingReferences.length} Verified
                        </span>
                      </div>
                      <div className={styles.pageStack}>
                        {visibleSupportingRefs.map((sr) => renderReferenceRow(sr, false))}
                      </div>
                      {tocState.supportingReferences.length > 4 && (
                        <button
                          type="button"
                          className={styles.aiRefShowMoreBtn}
                          onClick={() => setShowAllSupporting((prev) => !prev)}
                        >
                          {showAllSupporting
                            ? 'Show fewer supporting references'
                            : `Show all ${tocState.supportingReferences.length} supporting references (${tocState.supportingReferences.length - 4} more)`}
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Target ILOs Selection */}
            {ilos.length > 0 && (
              <div className={styles.card}>
                <div className={styles.panelHeader}>
                  <strong style={{ fontSize: 14.5 }}>
                    Target ILOs ({selectedIloIds.length}/{ilos.length})
                  </strong>
                  {ilos.length > 1 && (
                    <button
                      type="button"
                      className={styles.linkBtn}
                      style={{ minHeight: 36, padding: '0 6px' }}
                      onClick={() => {
                        const allIds = ilos.map((ilo, idx) => ilo.ilo_id ?? `ilo-${idx}`);
                        setSelectedIloIds(selectedIloIds.length === allIds.length ? [] : allIds);
                      }}
                    >
                      {selectedIloIds.length === ilos.length ? 'Deselect All' : 'Select All'}
                    </button>
                  )}
                </div>
                {ilos.map((ilo, idx) => {
                  const id = ilo.ilo_id ?? `ilo-${idx}`;
                  const checked = selectedIloIds.includes(id);
                  return (
                    <label
                      key={id}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 10,
                        padding: 10,
                        borderRadius: 10,
                        background: checked ? '#FEF2F2' : '#FFFFFF',
                        border: `1px solid ${checked ? '#FECACA' : '#E5E7EB'}`,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedIloIds((prev) =>
                            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                          )
                        }
                        style={{ width: 20, height: 20, marginTop: 2, accentColor: '#B91C1C' }}
                      />
                      <span style={{ fontSize: 14, lineHeight: 1.45, color: '#1E293B' }}>
                        <strong>ILO {idx + 1}:</strong> {stripOutcomeBrackets(ilo.description)}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </>
        )}

        {phase === 'results' && (
          <>
            {/* Time alignment bar */}
            <div className={`${styles.card} ${styles.cardCompact}`}>
              <div className={styles.panelHeader}>
                <strong style={{ fontSize: 14 }}>Projected Week Total</strong>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span
                    className={`${styles.pill} ${
                      newTotalMins === weeklyBudgetMins ? styles.pillApproved : styles.pillReturned
                    }`}
                  >
                    {formatMinutesToDuration(newTotalMins)} / {formatMinutesToDuration(weeklyBudgetMins)}
                  </span>
                  {newTotalMins !== weeklyBudgetMins && (
                    <button
                      type="button"
                      className={styles.aiRefMiniBtn}
                      onClick={handleResetToRecommended}
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              {citedRefIds.length > 0 && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 13.5,
                    color: '#334155',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={attachCitedRefs}
                    onChange={(e) => setAttachCitedRefs(e.target.checked)}
                    style={{ width: 18, height: 18, accentColor: '#B91C1C' }}
                  />
                  <span>Auto-attach {citedRefIds.length} cited course reference(s)</span>
                </label>
              )}
            </div>

            {topics.map((topic) => {
              const primaryChapter =
                topic.primary_textbook?.chapter_or_section || topic.primary_textbook?.chapter;
              const supportingCitations = Array.isArray(topic.supporting_references)
                ? topic.supporting_references
                : [];
              return (
                <div
                  key={topic.id}
                  className={styles.card}
                  style={{ borderColor: topic.checked ? '#FECACA' : undefined }}
                >
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(topic.checked)}
                      onChange={() =>
                        setTopics((prev) =>
                          prev.map((t) =>
                            t.id !== topic.id
                              ? t
                              : {
                                  ...t,
                                  checked: !t.checked,
                                  subtopics: t.subtopics.map((s) => ({ ...s, checked: !t.checked })),
                                }
                          )
                        )
                      }
                      style={{ width: 20, height: 20, marginTop: 2, accentColor: '#B91C1C' }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className={styles.chipRow}>
                        <strong style={{ fontSize: 15, color: '#0F172A' }}>{topic.title}</strong>
                        <span
                          className={`${styles.pill} ${
                            topic.isAlternative ? styles.pillDue : styles.pillApproved
                          }`}
                        >
                          {topic.isAlternative ? 'Alternative' : 'Recommended'}
                        </span>
                      </div>
                      {(topic.primary_textbook?.title || supportingCitations.length > 0) && (
                        <div className={styles.aiCitationsStrip}>
                          {topic.primary_textbook?.title && (
                            <div className={styles.aiCitationPrimary}>
                              <BookOpen size={13} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                              <span>
                                <strong>Textbook:</strong> {topic.primary_textbook.title}
                                {primaryChapter ? ` — ${primaryChapter}` : ''}
                              </span>
                            </div>
                          )}
                          {supportingCitations.map((sr, srIdx) => (
                            <div
                              key={sr.reference_id || srIdx}
                              className={styles.aiCitationSupporting}
                            >
                              <Bookmark size={13} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                              <span>
                                <strong>{getShortSupportingTypeLabel(sr.type)}:</strong> {sr.title}
                                {sr.section ? ` — ${sr.section}` : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </label>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 28 }}>
                    {topic.subtopics.map((sub) => (
                      <label
                        key={sub.id}
                        style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 14, cursor: 'pointer' }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(sub.checked)}
                          onChange={() =>
                            setTopics((prev) =>
                              prev.map((t) => {
                                if (t.id !== topic.id) return t;
                                const nextSubs = t.subtopics.map((s) =>
                                  s.id === sub.id ? { ...s, checked: !s.checked } : s
                                );
                                return {
                                  ...t,
                                  checked: nextSubs.some((s) => s.checked),
                                  subtopics: nextSubs,
                                };
                              })
                            )
                          }
                          style={{ width: 18, height: 18, marginTop: 2, accentColor: '#B91C1C' }}
                        />
                        <span style={{ flex: 1, color: '#334155' }}>
                          {sub.title}{' '}
                          <strong style={{ color: '#64748B' }}>({sub.duration_mins}m)</strong>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
              disabled={isLoadingMore}
              onClick={() => runGeneration(true)}
            >
              {isLoadingMore ? (
                <MShimmerBar inline width={26} label="Loading…" />
              ) : (
                <RefreshCw size={15} aria-hidden="true" />
              )}
              <span>{isLoadingMore ? 'Generating alternatives…' : 'Load More Alternatives'}</span>
            </button>
          </>
        )}
      </div>
    </FullScreenSheet>
  );
}

/* =============================================================================
   3. MOBILE REVIEW FEEDBACK SHEET (Returned Plans)
   ========================================================================== */
export function MobileReviewFeedbackSheet({
  open,
  onClose,
  stepComments,
  resolveCommentDetails,
  getCommentMeta,
  columnsMissingContentChanges = [],
  onToggleComment,
  onShowInPlan,
}) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [selectedReturn, setSelectedReturn] = useState(null);

  const allComments = useMemo(() => {
    const out = [];
    [0, 1, 2].forEach((stepIdx) => {
      (stepComments[stepIdx] || []).forEach((c) => {
        out.push({ comment: c, stepIdx, details: resolveCommentDetails(c) });
      });
    });
    return out;
  }, [stepComments, resolveCommentDetails]);

  const returnsMap = useMemo(() => {
    const m = new Map();
    allComments.forEach(({ details }) => {
      const n = details.returnNumber;
      if (!m.has(n) || (!m.get(n) && details.returnDate)) m.set(n, details.returnDate || null);
    });
    return m;
  }, [allComments]);

  const returnNumbers = Array.from(returnsMap.keys()).sort((a, b) => b - a);
  const activeReturn = returnNumbers.includes(selectedReturn)
    ? selectedReturn
    : returnNumbers[0] ?? null;

  const inReturn = allComments.filter((x) => x.details.returnNumber === activeReturn);
  const inRole =
    roleFilter === 'ALL'
      ? inReturn
      : inReturn.filter((x) => x.comment.commenter_role === roleFilter);
  const listed =
    statusFilter === 'open'
      ? inRole.filter((x) => !x.comment.resolved_status)
      : statusFilter === 'resolved'
        ? inRole.filter((x) => x.comment.resolved_status)
        : inRole;

  const rolesPresent = Array.from(
    new Set(inReturn.map((x) => x.comment.commenter_role).filter(Boolean))
  );

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="Review Feedback"
      subtitle={`${allComments.filter((x) => !x.comment.resolved_status).length} open comments this week`}
      zIndex={3450}
      footer={
        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
          onClick={onClose}
        >
          Done
        </button>
      }
    >
      <div className={styles.pageStack}>
        <div className={styles.segmented3} role="group" aria-label="Comment status">
          {[
            ['all', `All (${inRole.length})`],
            ['open', `Open (${inRole.filter((x) => !x.comment.resolved_status).length})`],
            ['resolved', `Done (${inRole.filter((x) => x.comment.resolved_status).length})`],
          ].map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              aria-pressed={statusFilter === k}
              className={`${styles.segBtn} ${statusFilter === k ? styles.segBtnActive : ''}`}
              onClick={() => setStatusFilter(k)}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: returnNumbers.length > 1 ? '1fr 1fr' : '1fr',
            gap: 8,
          }}
        >
          <select
            className={styles.select}
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            aria-label="Filter by approver role"
          >
            <option value="ALL">All Approver Roles</option>
            {rolesPresent.map((r) => (
              <option key={r} value={r}>
                {r.replace(/_/g, ' ')}
              </option>
            ))}
          </select>

          {returnNumbers.length > 1 && (
            <select
              className={styles.select}
              value={activeReturn ?? ''}
              onChange={(e) => setSelectedReturn(Number(e.target.value))}
              aria-label="Filter by return round"
            >
              {returnNumbers.map((n) => (
                <option key={n} value={n}>
                  Return {n}
                </option>
              ))}
            </select>
          )}
        </div>

        {columnsMissingContentChanges.length > 0 && (
          <MobileAlert tone="warning" icon={AlertCircle}>
            Update <strong>{columnsMissingContentChanges.join(', ')}</strong> before saving
            resolved comment(s).
          </MobileAlert>
        )}

        {listed.length === 0 ? (
          <div className={styles.stateCard}>
            <CheckCircle2 size={24} color="#059669" aria-hidden="true" />
            <p className={styles.stateText}>No matching comments in this filter.</p>
          </div>
        ) : (
          <div className={styles.pageStack}>
            {listed.map(({ comment, stepIdx, details }) => {
              const { type, text } = resolveCommentType(comment);
              const contentLabel = ['Topic', 'TLA', 'Reference'][stepIdx];
              const meta = getCommentMeta(comment, stepIdx);
              const resolved = Boolean(comment.resolved_status);

              return (
                <article
                  key={`${stepIdx}-${comment.comment_id}`}
                  className={`${pinnedHostClass} ${styles.card}`}
                  style={{ opacity: resolved ? 0.78 : 1 }}
                >
                  <PinnedTags type={type} contentLabel={contentLabel} variant="dot" />

                  <div className={styles.panelHeader}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: '50%',
                          background: '#14171F',
                          color: '#FFFFFF',
                          fontSize: 12.5,
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {initialsOf(details.commenterName)}
                      </span>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
                          {details.commenterName}
                        </div>
                        <div style={{ fontSize: 12.5, color: '#64748B' }}>
                          {details.commenterRoleLabel}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`${styles.pill} ${
                        resolved ? styles.pillApproved : styles.pillReturned
                      }`}
                    >
                      {resolved ? 'Resolved' : 'Open'}
                    </span>
                  </div>

                  {meta && (
                    <div
                      style={{
                        fontSize: 13,
                        color: '#475569',
                        padding: '6px 10px',
                        borderRadius: 8,
                        background: '#F8FAFC',
                        border: '1px solid #E5E7EB',
                      }}
                    >
                      <strong>Target:</strong> {meta}
                    </div>
                  )}

                  <CommentText text={text} style={{ fontSize: 14.5, lineHeight: 1.5, color: '#1E293B' }} />

                  <div className={styles.courseCardFooter}>
                    <button
                      type="button"
                      className={`${styles.btn} ${
                        resolved ? styles.btnSecondary : styles.btnPrimary
                      } ${styles.btnFlex}`}
                      onClick={() => onToggleComment(stepIdx, comment.comment_id)}
                    >
                      {resolved ? <RotateCcw size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                      <span>{resolved ? 'Reopen' : 'Resolve'}</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
                      onClick={() => {
                        onClose();
                        onShowInPlan(comment, stepIdx);
                      }}
                    >
                      <Crosshair size={14} aria-hidden="true" />
                      <span>Show in plan</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </FullScreenSheet>
  );
}
