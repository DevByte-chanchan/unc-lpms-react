import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  Globe,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { loadLibrary } from '../../../../modules/submissions/utils/referenceStore.js';
import {
  getReviewerByRole,
  getReviewerSeedData,
  normalizeRoleKey,
} from '../../../../modules/submissions/utils/approvalHelpers.js';
import { isReferenceDeprecated } from '../../../../modules/submissions/utils/referenceDiscovery.js';
import { getCatalogSettings } from '../../../../modules/submissions/utils/referenceCatalog.js';
import {
  COMMENT_TYPES,
  commentTypeMeta,
} from '../../../../modules/submissions/utils/reviewGate.js';
import {
  subtopicChoices,
  topicTargets,
} from '../../../../modules/submissions/utils/commentTargets.js';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

const isDeprecated = (ref) =>
  isReferenceDeprecated(ref, new Date().getFullYear(), getCatalogSettings().recencyYears);

const REF_CATEGORY_ORDER = ['Textbook', 'Open Educational Resources', 'Online Resources'];
const REF_CATEGORY_SHORT = {
  Textbook: 'Textbooks',
  'Open Educational Resources': 'OER',
  'Online Resources': 'Online',
};

const normalizeRefCategory = (rawType) => {
  const t = String(rawType || '').trim().toLowerCase();
  if (!t || t.includes('textbook')) return 'Textbook';
  if (t.includes('oer') || t.includes('open')) return 'Open Educational Resources';
  if (t.includes('online')) return 'Online Resources';
  return String(rawType).trim();
};

const groupReferencesByCategory = (refs = []) => {
  const buckets = new Map();
  for (const ref of refs) {
    const cat = normalizeRefCategory(ref.type);
    if (!buckets.has(cat)) buckets.set(cat, []);
    buckets.get(cat).push(ref);
  }
  const orderedKeys = Array.from(buckets.keys()).sort((a, b) => {
    const ia = REF_CATEGORY_ORDER.indexOf(a);
    const ib = REF_CATEGORY_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, undefined, { sensitivity: 'base' });
  });
  return orderedKeys.map((category) => ({
    category,
    shortLabel: REF_CATEGORY_SHORT[category] || category,
    items: [...buckets.get(category)].sort((a, b) =>
      String(a?.title || '').localeCompare(String(b?.title || ''), undefined, {
        sensitivity: 'base',
        numeric: true,
      })
    ),
  }));
};

const hasCoverageDetail = (c) =>
  Array.isArray(c.coverageDetail) ? c.coverageDetail.length > 0 : Boolean(c.coverageDetail);

const typesFor = (mode) =>
  mode === 'suggest' ? COMMENT_TYPES.filter((t) => t.key !== 'revision') : COMMENT_TYPES;

const defaultComment = (mode) => ({
  id:
    (typeof crypto !== 'undefined' && crypto.randomUUID?.()) ||
    `c-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
  components: { references: false, topics: false, tlas: false },
  text: '',
  comment: '',
  createdAt: new Date().toISOString(),
  reviewer: '',
  role: '',
  recipientRole: '',
  coverageType: '',
  courseOutcome: '',
  ilo: '',
  coverageDetail: [],
  subtopics: [],
  commentedRefId: '',
  commentType: typesFor(mode)[0].key,
});

/**
 * Full-screen mobile/tablet Return / Add Comment sheet (replaces ApprovalCommentBox).
 * Supports both Standard Reviewer mode (CO -> Week -> Coverage Type -> Targets -> Subtopics)
 * and Director of Libraries 2-tab mode (Comment on Plan References + Suggest from Library).
 */
export function MobileReviewCommentSheet({
  open = false,
  onClose,
  onSubmit,
  courseOutcomes = [],
  ilos = [],
  approverRole = null,
  syllabusTopics = [],
  syllabusReferences = [],
  coToIlosProp,
  iloLabels = {},
  coverageEntries = [],
  mode = 'return', // 'return' | 'comment' | 'suggest'
}) {
  const isDirector = Boolean(
    approverRole &&
      (String(approverRole).toLowerCase().includes('library') ||
        String(approverRole).toLowerCase().includes('libraries'))
  );

  const verb = mode === 'return' ? 'Save & Return' : mode === 'suggest' ? 'Post' : 'Add';
  const commentTypes = typesFor(mode);

  const [comments, setComments] = useState([defaultComment(mode)]);
  const [directorTab, setDirectorTab] = useState('comment');
  const [searchTerm, setSearchTerm] = useState('');
  const [refTypeFilter, setRefTypeFilter] = useState('');
  const [selectedRefs, setSelectedRefs] = useState([]);
  const [libraryRefs, setLibraryRefs] = useState([]);
  const [libraryLoaded, setLibraryLoaded] = useState(false);
  const [libraryError, setLibraryError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');

  // Nested bottom sheet pickers
  const [planRefPickerForId, setPlanRefPickerForId] = useState(null);
  const [planRefQuery, setPlanRefQuery] = useState('');
  const [confirmState, setConfirmState] = useState(null); // null | 'discard' | 'clearAll' | 'returnConfirm'
  const [pendingPayload, setPendingPayload] = useState(null);

  const coToIlos =
    coToIlosProp && Object.keys(coToIlosProp).length
      ? coToIlosProp
      : {
          CO1: ['ILO1', 'ILO2', 'ILO3'],
          CO2: ['ILO1', 'ILO2', 'ILO3'],
          CO3: ['ILO1', 'ILO2', 'ILO3'],
          CO4: ['ILO1', 'ILO2', 'ILO3', 'ILO4'],
        };

  const iloLabel = (id) => iloLabels[id] || id;
  const weekSubtopics = (c) => coverageEntries.find((e) => e.id === c.ilo)?.subtopics || {};
  const pickedTopics = (c) =>
    Array.isArray(c.coverageDetail)
      ? c.coverageDetail
      : c.coverageDetail
        ? [c.coverageDetail]
        : [];

  const targetOptions = (c) => {
    const entry = coverageEntries.find((e) => e.id === c.ilo);
    const iloTopics = entry?.topics?.length ? new Set(entry.topics) : null;
    const topics = iloTopics ? syllabusTopics.filter((t) => iloTopics.has(t.title)) : syllabusTopics;
    if (c.coverageType === 'Topic') return topics.map((t) => t.title);
    if (c.coverageType === 'TLA') {
      return entry?.tlas?.length
        ? [...new Set(entry.tlas)]
        : [...new Set(topics.flatMap((t) => (t.tlas || []).map((tla) => tla.tlaName)))];
    }
    if (c.coverageType === 'References') {
      const own = (entry?.references || []).map(
        (r) => String(r).split(' - ').slice(1).join(' - ') || String(r)
      );
      return own.length ? own : syllabusReferences.map((r) => r.title);
    }
    return [];
  };

  const courseOutcomeLabel = (co, idx) =>
    `CO${idx + 1} — ${String(co.description || '').replace(/^\s*CO\s*\d+\s*[:.\-–]\s*/i, '')}`;

  // Load library references for Director of Libraries
  useEffect(() => {
    if (!open || !isDirector) return undefined;
    let live = true;
    loadLibrary()
      .then((refs) => {
        if (live) {
          setLibraryRefs(refs.filter((ref) => !ref.archived));
          setLibraryError(false);
          setLibraryLoaded(true);
        }
      })
      .catch(() => {
        if (live) {
          setLibraryRefs([]);
          setLibraryError(true);
          setLibraryLoaded(true);
        }
      });
    return () => {
      live = false;
    };
  }, [open, isDirector]);

  // Restore draft on open
  useEffect(() => {
    if (!open) return;
    setErrorBanner('');
    setConfirmState(null);
    setPendingPayload(null);
    setSelectedRefs([]);
    if (isDirector) setComments([defaultComment(mode)]);
    try {
      const raw = localStorage.getItem('approval_comment_draft_v1');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.comments) && parsed.comments.length > 0) {
        const approver = approverRole ? getReviewerByRole(approverRole) : null;
        const roleKeyCheck = normalizeRoleKey(
          approverRole || JSON.parse(localStorage.getItem('user') || 'null')?.role
        );
        const normalized = parsed.comments.map((c, idx) => {
          const seedData = approver || getReviewerSeedData(idx);
          return {
            ...defaultComment(mode),
            ...c,
            ilo: c.courseOutcome ? c.ilo : '',
            comment: c.comment || c.text || '',
            reviewer: c.reviewer || seedData.name,
            role: c.role || seedData.role,
            recipientRole: roleKeyCheck === 'dean' ? 'program_head' : 'instructor',
          };
        });
        setComments(isDirector ? normalized.slice(0, 1) : normalized);
      }
      if (Array.isArray(parsed.selectedRefs)) setSelectedRefs(parsed.selectedRefs);
      if (parsed.searchTerm) setSearchTerm(parsed.searchTerm);
    } catch {
      /* ignore draft parse error */
    }
  }, [open, approverRole, mode, isDirector]);

  // Persist draft while open
  useEffect(() => {
    if (!open) return;
    try {
      const approver = approverRole ? getReviewerByRole(approverRole) : null;
      const normalized = comments.map((c, idx) => {
        const seedData = approver || getReviewerSeedData(idx);
        return {
          ...c,
          comment: c.comment || c.text || '',
          reviewer: c.reviewer || seedData.name,
          role: c.role || seedData.role,
        };
      });
      localStorage.setItem(
        'approval_comment_draft_v1',
        JSON.stringify({ comments: normalized, selectedRefs, searchTerm })
      );
    } catch {
      /* ignore */
    }
  }, [comments, selectedRefs, searchTerm, open, approverRole]);

  const clearDraft = () => {
    try {
      localStorage.removeItem('approval_comment_draft_v1');
    } catch {
      /* ignore */
    }
  };

  const updateComment = (id, patch) => {
    setComments((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const updateCourseOutcome = (id, courseOutcome) => {
    setComments((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const allowedIlos = coToIlos[courseOutcome] || ilos;
        const nextIlo = courseOutcome && allowedIlos.includes(c.ilo) ? c.ilo : '';
        return {
          ...c,
          courseOutcome,
          ilo: nextIlo,
          coverageType: '',
          coverageDetail: [],
          subtopics: [],
        };
      })
    );
  };

  const toggleTargetValue = (id, val) => {
    setComments((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const current = Array.isArray(c.coverageDetail) ? c.coverageDetail : [];
        const next = current.includes(val)
          ? current.filter((x) => x !== val)
          : [...current, val];
        const still = subtopicChoices(weekSubtopics(c), next);
        return {
          ...c,
          coverageDetail: next,
          subtopics: (c.subtopics || []).filter((sub) => still.includes(sub)),
        };
      })
    );
  };

  const toggleSubtopicValue = (id, sub) => {
    setComments((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const current = Array.isArray(c.subtopics) ? c.subtopics : [];
        const next = current.includes(sub) ? current.filter((x) => x !== sub) : [...current, sub];
        return { ...c, subtopics: next };
      })
    );
  };

  const addCommentCard = () => {
    const seedData = approverRole ? getReviewerByRole(approverRole) : getReviewerSeedData(comments.length);
    setComments((prev) => [
      ...prev,
      {
        ...defaultComment(mode),
        reviewer: seedData.name,
        role: seedData.role,
        recipientRole: normalizeRoleKey(approverRole) === 'dean' ? 'program_head' : 'instructor',
      },
    ]);
  };

  const clearOneComment = (id) => {
    setComments((prev) =>
      prev.map((c) =>
        c.id === id
          ? {
              ...defaultComment(mode),
              id: c.id,
              reviewer: c.reviewer,
              role: c.role,
              recipientRole: c.recipientRole,
            }
          : c
      )
    );
  };

  const removeCommentCard = (id) => {
    setComments((prev) => (prev.length <= 1 ? prev : prev.filter((c) => c.id !== id)));
  };

  const hasUnsavedChanges =
    selectedRefs.length > 0 ||
    comments.some(
      (c) =>
        c.text?.trim() ||
        c.courseOutcome ||
        c.ilo ||
        c.coverageType ||
        hasCoverageDetail(c) ||
        c.subtopics?.length ||
        c.commentedRefId
    );

  const requestClose = () => {
    if (submitting) return;
    if (hasUnsavedChanges) setConfirmState('discard');
    else onClose();
  };

  const executeClearAll = () => {
    setComments((prev) => [
      {
        ...defaultComment(mode),
        reviewer: prev[0]?.reviewer,
        role: prev[0]?.role,
        recipientRole: prev[0]?.recipientRole,
      },
    ]);
    setSelectedRefs([]);
    clearDraft();
    setConfirmState(null);
  };

  const executeSubmitPayload = async (payload) => {
    setConfirmState(null);
    setSubmitting(true);
    setErrorBanner('');
    try {
      const result = onSubmit ? await onSubmit(payload) : true;
      if (result !== true) {
        setErrorBanner(typeof result === 'string' ? result : 'The comments were not saved. Try again.');
        return;
      }
      clearDraft();
      mobileToast(
        mode === 'return'
          ? 'Comments saved and learning plan returned.'
          : mode === 'comment'
            ? 'Comment added.'
            : 'Suggestions submitted.'
      );
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrimaryPress = () => {
    if (submitting) return;
    let payload = null;
    if (isDirector) {
      const filled = comments.filter((c) => c.text?.trim() && c.commentedRefId);
      if (filled.length === 0 && selectedRefs.length === 0) return;
      payload = {
        comments: filled.map((c) => ({ ...c, components: {} })),
        commentedReferences: filled.map((c) => c.commentedRefId),
        suggestedReferences: selectedRefs,
        createdAt: new Date().toISOString(),
      };
    } else {
      const filled = comments.filter(
        (c) => c.text?.trim() && c.courseOutcome && c.ilo && c.coverageType && hasCoverageDetail(c)
      );
      if (filled.length === 0) return;
      payload = {
        courseOutcome: filled.find((c) => c.courseOutcome)?.courseOutcome || null,
        ilo: filled.find((c) => c.ilo)?.ilo || null,
        comments: filled.map((c) =>
          c.coverageType === 'Topic' && c.subtopics?.length
            ? { ...c, coverageDetail: topicTargets(pickedTopics(c), c.subtopics, weekSubtopics(c)) }
            : c
        ),
        commentedReferences: [],
        suggestedReferences: selectedRefs,
        createdAt: new Date().toISOString(),
      };
    }

    if (mode === 'return') {
      setPendingPayload(payload);
      setConfirmState('returnConfirm');
    } else {
      executeSubmitPayload(payload);
    }
  };

  const directorFilled = comments.filter((c) => c.text?.trim() && c.commentedRefId).length;
  const directorSuggested = selectedRefs.length;
  const normalFilled = comments.filter(
    (c) => c.text?.trim() && c.courseOutcome && c.ilo && c.coverageType && hasCoverageDetail(c)
  ).length;
  const blocked = isDirector ? directorFilled === 0 && directorSuggested === 0 : normalFilled === 0;

  const libraryTypes = useMemo(
    () => groupReferencesByCategory(libraryRefs).map((g) => g.category),
    [libraryRefs]
  );

  const filteredLibraryGroups = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const matching = libraryRefs.filter((ref) => {
      const cat = normalizeRefCategory(ref.type);
      if (refTypeFilter && cat !== refTypeFilter) return false;
      if (!q) return true;
      return (
        String(ref.title || '').toLowerCase().includes(q) ||
        String(ref.authors || '').toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        String(ref.year || '').toLowerCase().includes(q)
      );
    });
    return groupReferencesByCategory(matching);
  }, [libraryRefs, refTypeFilter, searchTerm]);

  const planRefGroups = useMemo(() => {
    const q = planRefQuery.trim().toLowerCase();
    const matching = syllabusReferences.filter((ref) => {
      if (!q) return true;
      return (
        String(ref.title || '').toLowerCase().includes(q) ||
        String(ref.authors || '').toLowerCase().includes(q) ||
        String(ref.year || '').toLowerCase().includes(q)
      );
    });
    return groupReferencesByCategory(matching);
  }, [syllabusReferences, planRefQuery]);

  const toggleLibraryRef = (ref) => {
    setSelectedRefs((prev) =>
      prev.some((r) => r.id === ref.id) ? prev.filter((r) => r.id !== ref.id) : [...prev, ref]
    );
  };

  const dialogTitle =
    mode === 'suggest'
      ? 'Add suggestion'
      : mode === 'return'
        ? `Return with comments${isDirector ? ' & refs' : ''}`
        : `Add comments${isDirector ? ' & refs' : ''}`;

  const isDean = normalizeRoleKey(approverRole) === 'dean';

  return (
    <>
      <FullScreenSheet
        open={open}
        onClose={requestClose}
        title={dialogTitle}
        subtitle={
          isDirector
            ? 'Comment on plan references or suggest replacements from the library'
            : 'Target specific outcomes, weeks, topics, TLAs, or references'
        }
        preventDismiss={submitting}
        footer={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {blocked && (
              <div style={{ fontSize: 12.5, color: 'var(--m-ink-muted)', textAlign: 'center' }}>
                {isDirector
                  ? 'Add a reference comment or pick a library suggestion to continue.'
                  : 'Complete Course Outcome, Week, Coverage Type, Target, and Comment.'}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              {hasUnsavedChanges && (
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => setConfirmState('clearAll')}
                  disabled={submitting}
                  aria-label="Clear all fields"
                  title="Clear all"
                >
                  <RotateCcw size={17} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                style={{ flex: 1 }}
                onClick={requestClose}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`${styles.btn} ${
                  mode === 'return' ? styles.btnCrimson : styles.btnPrimary
                }`}
                style={{ flex: 1.4 }}
                disabled={blocked || submitting}
                onClick={handlePrimaryPress}
              >
                {submitting ? <MShimmerBar inline width={26} label="Saving…" /> : null}
                <span>{submitting ? 'Saving…' : verb}</span>
              </button>
            </div>
          </div>
        }
      >
        <div className={styles.pageStack}>
          {errorBanner && <MobileAlert tone="error">{errorBanner}</MobileAlert>}

          {isDirector ? (
            <>
              <div className={styles.segmentedBar} role="tablist" aria-label="Library review action">
                <button
                  type="button"
                  role="tab"
                  aria-selected={directorTab === 'comment'}
                  className={`${styles.segTab} ${
                    directorTab === 'comment' ? styles.segTabActive : ''
                  }`}
                  onClick={() => setDirectorTab('comment')}
                >
                  <MessageSquare size={15} aria-hidden="true" />
                  <span>Plan Refs</span>
                  {directorFilled > 0 && <span className={styles.segBadge}>{directorFilled}</span>}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={directorTab === 'suggest'}
                  className={`${styles.segTab} ${
                    directorTab === 'suggest' ? styles.segTabActive : ''
                  }`}
                  onClick={() => setDirectorTab('suggest')}
                >
                  <Plus size={15} aria-hidden="true" />
                  <span>Suggest Library</span>
                  {directorSuggested > 0 && (
                    <span className={styles.segBadge}>{directorSuggested}</span>
                  )}
                </button>
              </div>

              {directorTab === 'comment' ? (
                syllabusReferences.length === 0 ? (
                  <div className={styles.emptyBox}>
                    <h3 className={styles.emptyTitle}>This plan has no references yet</h3>
                    <p className={styles.emptyHint}>
                      Switch to Suggest Library to propose references for the instructor.
                    </p>
                  </div>
                ) : (
                  <>
                    {comments.map((c, idx) => {
                      const pickedRef = syllabusReferences.find(
                        (r) => String(r.id) === String(c.commentedRefId)
                      );
                      return (
                        <article key={c.id} className={styles.card}>
                          <div className={styles.cardTopRow}>
                            <strong style={{ fontSize: 15, color: 'var(--m-ink)' }}>
                              Comment {idx + 1}
                            </strong>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button
                                type="button"
                                className={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                                onClick={() => clearOneComment(c.id)}
                              >
                                Clear
                              </button>
                              {comments.length > 1 && (
                                <button
                                  type="button"
                                  className={styles.iconBtn}
                                  onClick={() => removeCommentCard(c.id)}
                                  aria-label={`Remove comment ${idx + 1}`}
                                >
                                  <Trash2 size={16} color="var(--m-crimson)" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </div>

                          <div className={styles.fieldGroup}>
                            <span className={styles.fieldLabel}>Reference in plan</span>
                            <button
                              type="button"
                              className={styles.pickerTrigger}
                              onClick={() => {
                                setPlanRefQuery('');
                                setPlanRefPickerForId(c.id);
                              }}
                            >
                              <span className={styles.pickerTriggerText}>
                                <span className={styles.pickerValue}>
                                  {pickedRef
                                    ? pickedRef.title
                                    : 'Tap to select a reference in this plan'}
                                </span>
                                {pickedRef && (
                                  <span style={{ fontSize: 12.5, color: 'var(--m-ink-muted)' }}>
                                    {[pickedRef.authors, pickedRef.year].filter(Boolean).join(' · ')}
                                  </span>
                                )}
                              </span>
                              <ChevronDown size={18} color="var(--m-ink-muted)" aria-hidden="true" />
                            </button>
                          </div>

                          <div className={styles.fieldGroup}>
                            <label htmlFor={`dir-comment-${c.id}`} className={styles.fieldLabel}>
                              Comment
                            </label>
                            <textarea
                              id={`dir-comment-${c.id}`}
                              className={styles.textArea}
                              rows={4}
                              maxLength={2000}
                              value={c.text || ''}
                              onChange={(e) =>
                                updateComment(c.id, { text: e.target.value, comment: e.target.value })
                              }
                              placeholder="What should change, and why?"
                            />
                          </div>
                        </article>
                      );
                    })}

                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSecondary} ${styles.btnBlock}`}
                      onClick={addCommentCard}
                    >
                      <Plus size={16} aria-hidden="true" />
                      <span>Add another comment</span>
                    </button>
                  </>
                )
              ) : (
                <div className={styles.pageStack}>
                  <div className={styles.toolbarStack}>
                    <select
                      className={styles.selectInput}
                      value={refTypeFilter}
                      onChange={(e) => setRefTypeFilter(e.target.value)}
                      aria-label="Filter library reference type"
                    >
                      <option value="">All reference types</option>
                      {libraryTypes.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>

                    <div className={styles.searchWrap}>
                      <span className={styles.searchIcon} aria-hidden="true">
                        <Search size={17} />
                      </span>
                      <input
                        type="search"
                        className={styles.searchInput}
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Search library title, author, or year…"
                        aria-label="Search library references"
                      />
                      {searchTerm && (
                        <button
                          type="button"
                          className={styles.searchClearBtn}
                          onClick={() => setSearchTerm('')}
                          aria-label="Clear search"
                        >
                          <X size={17} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {!libraryLoaded ? (
                    <MCardSkeleton count={3} label="Loading reference library…" />
                  ) : libraryError ? (
                    <MobileAlert tone="error">Could not load the reference library.</MobileAlert>
                  ) : filteredLibraryGroups.length === 0 ? (
                    <div className={styles.emptyBox}>
                      <h3 className={styles.emptyTitle}>No matching library references</h3>
                      <p className={styles.emptyHint}>Try another search term or reference type.</p>
                    </div>
                  ) : (
                    filteredLibraryGroups.map((group) => (
                      <div key={group.category} className={styles.sectionBlock}>
                        <div className={styles.refCategoryHead}>
                          <span>{group.category}</span>
                          <span>{group.items.length}</span>
                        </div>
                        {group.items.map((ref) => {
                          const selected = selectedRefs.some((r) => r.id === ref.id);
                          const outdated = isDeprecated(ref);
                          return (
                            <label
                              key={ref.id}
                              className={`${styles.checkOption} ${
                                selected ? styles.checkOptionSelected : ''
                              }`}
                            >
                              <input
                                type="checkbox"
                                className={styles.checkInput}
                                checked={selected}
                                onChange={() => toggleLibraryRef(ref)}
                              />
                              <span style={{ flex: 1, minWidth: 0 }}>
                                <span
                                  style={{
                                    display: 'block',
                                    fontSize: 14.5,
                                    fontWeight: 700,
                                    color: 'var(--m-ink)',
                                    overflowWrap: 'anywhere',
                                  }}
                                >
                                  {ref.title}
                                </span>
                                <span
                                  style={{
                                    display: 'block',
                                    fontSize: 13,
                                    color: 'var(--m-ink-muted)',
                                    marginTop: 2,
                                  }}
                                >
                                  {[ref.authors, ref.year].filter(Boolean).join(' · ') ||
                                    'No author or year'}
                                </span>
                                {outdated && (
                                  <span
                                    className={`${styles.pill} ${styles.pillDanger}`}
                                    style={{ marginTop: 4 }}
                                  >
                                    Outdated
                                  </span>
                                )}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          ) : (
            /* Standard Reviewer Mode (Program Head / Dean) */
            <>
              {comments.map((c, idx) => {
                const targets = targetOptions(c);
                const selectedTargets = Array.isArray(c.coverageDetail) ? c.coverageDetail : [];
                const availableSubtopics =
                  c.coverageType === 'Topic'
                    ? subtopicChoices(weekSubtopics(c), pickedTopics(c))
                    : [];

                return (
                  <article key={c.id} className={styles.card}>
                    <div className={styles.cardTopRow}>
                      <strong style={{ fontSize: 15, color: 'var(--m-ink)' }}>
                        Comment {idx + 1}
                      </strong>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                          onClick={() => clearOneComment(c.id)}
                        >
                          Clear
                        </button>
                        {comments.length > 1 && (
                          <button
                            type="button"
                            className={styles.iconBtn}
                            onClick={() => removeCommentCard(c.id)}
                            aria-label={`Remove comment ${idx + 1}`}
                          >
                            <Trash2 size={16} color="var(--m-crimson)" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className={styles.fieldGroup}>
                      <label htmlFor={`co-${c.id}`} className={styles.fieldLabel}>
                        Course Outcome
                      </label>
                      <select
                        id={`co-${c.id}`}
                        className={styles.selectInput}
                        value={c.courseOutcome}
                        onChange={(e) => updateCourseOutcome(c.id, e.target.value)}
                      >
                        <option value="">Select a course outcome</option>
                        {courseOutcomes.map((co, coIdx) => (
                          <option key={co.id || co} value={co.id ? `CO${coIdx + 1}` : co}>
                            {co.id ? courseOutcomeLabel(co, coIdx) : co}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className={styles.fieldGroup}>
                      <label htmlFor={`wk-${c.id}`} className={styles.fieldLabel}>
                        Week
                      </label>
                      <select
                        id={`wk-${c.id}`}
                        className={styles.selectInput}
                        value={c.ilo}
                        disabled={!c.courseOutcome}
                        onChange={(e) =>
                          updateComment(c.id, {
                            ilo: e.target.value,
                            coverageType: '',
                            coverageDetail: [],
                            subtopics: [],
                          })
                        }
                      >
                        <option value="">Select a week</option>
                        {((c.courseOutcome && coToIlos[c.courseOutcome]) || ilos).map((i) => (
                          <option key={i} value={i}>
                            {iloLabel(i)}
                          </option>
                        ))}
                      </select>
                      {!c.courseOutcome && (
                        <span className={styles.fieldHint}>Pick a course outcome first.</span>
                      )}
                    </div>

                    <div className={styles.fieldGroup}>
                      <label htmlFor={`ct-${c.id}`} className={styles.fieldLabel}>
                        Coverage Type
                      </label>
                      <select
                        id={`ct-${c.id}`}
                        className={styles.selectInput}
                        value={c.coverageType}
                        disabled={!c.ilo}
                        onChange={(e) =>
                          updateComment(c.id, {
                            coverageType: e.target.value,
                            coverageDetail: [],
                            subtopics: [],
                          })
                        }
                      >
                        <option value="">Select a type</option>
                        <option value="Topic">Topic</option>
                        <option value="References">References</option>
                        <option value="TLA">Teaching-Learning Activity (TLA)</option>
                      </select>
                    </div>

                    {c.coverageType && (
                      <div className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>
                          Target ({selectedTargets.length} selected)
                        </span>
                        {targets.length === 0 ? (
                          <span className={styles.fieldHint}>
                            No {c.coverageType.toLowerCase()} items found for this week.
                          </span>
                        ) : (
                          <div className={styles.checkList}>
                            {targets.map((opt) => {
                              const checked = selectedTargets.includes(opt);
                              return (
                                <label
                                  key={opt}
                                  className={`${styles.checkOption} ${
                                    checked ? styles.checkOptionSelected : ''
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    className={styles.checkInput}
                                    checked={checked}
                                    onChange={() => toggleTargetValue(c.id, opt)}
                                  />
                                  <span style={{ fontSize: 14, color: 'var(--m-ink)', overflowWrap: 'anywhere' }}>
                                    {opt}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {availableSubtopics.length > 0 && (
                      <div className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Subtopics (optional)</span>
                        <div className={styles.checkList}>
                          {availableSubtopics.map((sub) => {
                            const checked = (c.subtopics || []).includes(sub);
                            return (
                              <label
                                key={sub}
                                className={`${styles.checkOption} ${
                                  checked ? styles.checkOptionSelected : ''
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  className={styles.checkInput}
                                  checked={checked}
                                  onChange={() => toggleSubtopicValue(c.id, sub)}
                                />
                                <span style={{ fontSize: 14, color: 'var(--m-ink)', overflowWrap: 'anywhere' }}>
                                  {sub}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className={styles.fieldGroup}>
                      <label htmlFor={`ctype-${c.id}`} className={styles.fieldLabel}>
                        Comment Type
                      </label>
                      <select
                        id={`ctype-${c.id}`}
                        className={styles.selectInput}
                        value={c.commentType || commentTypes[0].key}
                        onChange={(e) => updateComment(c.id, { commentType: e.target.value })}
                      >
                        {commentTypes.map((t) => (
                          <option key={t.key} value={t.key}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                      <span className={styles.fieldHint}>
                        {commentTypeMeta(c.commentType).hint}
                      </span>
                    </div>

                    <div className={styles.fieldGroup}>
                      <label htmlFor={`txt-${c.id}`} className={styles.fieldLabel}>
                        <span>Comment</span>
                        <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--m-ink-muted)' }}>
                          {(c.text || '').trim().length} / 2000
                        </span>
                      </label>
                      <textarea
                        id={`txt-${c.id}`}
                        className={styles.textArea}
                        rows={4}
                        maxLength={2000}
                        value={c.text || ''}
                        onChange={(e) =>
                          updateComment(c.id, { text: e.target.value, comment: e.target.value })
                        }
                        placeholder="Describe the issue or suggestion clearly…"
                      />
                    </div>
                  </article>
                );
              })}

              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnBlock}`}
                onClick={addCommentCard}
              >
                <Plus size={16} aria-hidden="true" />
                <span>Add another comment</span>
              </button>
            </>
          )}
        </div>
      </FullScreenSheet>

      {/* Plan Reference Picker BottomSheet (for Director of Libraries) */}
      <BottomSheet
        open={Boolean(planRefPickerForId)}
        onClose={() => setPlanRefPickerForId(null)}
        title="Select Plan Reference"
        zIndex={3550}
      >
        <div className={styles.pageStack}>
          <div className={styles.searchWrap}>
            <span className={styles.searchIcon} aria-hidden="true">
              <Search size={17} />
            </span>
            <input
              type="search"
              className={styles.searchInput}
              value={planRefQuery}
              onChange={(e) => setPlanRefQuery(e.target.value)}
              placeholder="Search plan references…"
              aria-label="Search plan references"
            />
            {planRefQuery && (
              <button
                type="button"
                className={styles.searchClearBtn}
                onClick={() => setPlanRefQuery('')}
                aria-label="Clear search"
              >
                <X size={17} aria-hidden="true" />
              </button>
            )}
          </div>

          {planRefGroups.length === 0 ? (
            <div className={styles.fieldHint}>No matching references in this plan.</div>
          ) : (
            planRefGroups.map((group) => (
              <div key={group.category} className={styles.sectionBlock}>
                <div className={styles.refCategoryHead}>
                  <span>{group.category}</span>
                  <span>{group.items.length}</span>
                </div>
                {group.items.map((ref) => {
                  const activeComment = comments.find((c) => c.id === planRefPickerForId);
                  const isSelected = String(activeComment?.commentedRefId) === String(ref.id);
                  const outdated = isDeprecated(ref);
                  return (
                    <button
                      key={ref.id}
                      type="button"
                      className={styles.sheetActionItem}
                      onClick={() => {
                        updateComment(planRefPickerForId, { commentedRefId: String(ref.id) });
                        setPlanRefPickerForId(null);
                      }}
                    >
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', overflowWrap: 'anywhere' }}>
                          {ref.title}
                        </span>
                        <span className={styles.sheetActionDesc}>
                          {[ref.authors, ref.year].filter(Boolean).join(' · ')}
                          {outdated ? ' · Outdated' : ''}
                        </span>
                      </span>
                      {isSelected && <Check size={18} color="var(--m-crimson)" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </BottomSheet>

      <MobileConfirmSheet
        open={confirmState === 'discard'}
        title="Discard this comment?"
        message="What you picked and wrote in this window will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="danger"
        zIndex={3600}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          clearDraft();
          setConfirmState(null);
          onClose();
        }}
      />

      <MobileConfirmSheet
        open={confirmState === 'clearAll'}
        title="Clear everything?"
        message="Every comment and suggestion in this window will be emptied."
        confirmLabel="Clear all"
        cancelLabel="Keep"
        tone="danger"
        zIndex={3600}
        onCancel={() => setConfirmState(null)}
        onConfirm={executeClearAll}
      />

      <MobileConfirmSheet
        open={confirmState === 'returnConfirm'}
        title="Return learning plan with comments?"
        message={
          isDean
            ? 'Your comments will be saved and this learning plan will be returned to the Program Head immediately. You will not be able to add more comments until it is sent back.'
            : 'Your comments will be saved and this learning plan will be returned to its instructor immediately. You will not be able to add more comments until the instructor resubmits it.'
        }
        confirmLabel="Yes, Return Plan"
        cancelLabel="Keep reviewing"
        tone="danger"
        zIndex={3600}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => executeSubmitPayload(pendingPayload)}
      />
    </>
  );
}

export default MobileReviewCommentSheet;
