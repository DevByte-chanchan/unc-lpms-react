import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Award, Plus, PlusCircle, Search, Trash2, X } from 'lucide-react';
import { fetchJson } from '../../../../modules/composition/utils/api.js';
import { checkSpelling, subscribeWhitelist } from '../../../../modules/composition/utils/spellChecker.js';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import { MobileColumnValidationBar } from './MobileColumnValidationBar.jsx';
import { MobileSpellInput } from './MobileSpellInput.jsx';
import styles from '../styles/CompositionMobile.module.css';

const FLIPPED_PHASES = ['Pre-class', 'In-class', 'Post-class'];
const MODALITY_PHASES = ['Asynchronous', 'Synchronous'];
const ALL_CLASS_PHASES = [...FLIPPED_PHASES, ...MODALITY_PHASES];

const serializeTlas = (items) => {
  if (!Array.isArray(items)) return '[]';
  return JSON.stringify(
    items.map((t) => ({
      classPhase: t.classPhase || '',
      performedBy: t.performedBy || '',
      tlaName: (t.tlaName || '').trim(),
      tlaDescription: (t.tlaDescription || '').trim(),
      isLab: Boolean(t.isLab || t.laboratory),
      assessmentType: (t.assessmentType || '').trim(),
      assessmentDetail: (t.assessmentDetail || '').trim(),
    }))
  );
};

const serializeComments = (comments) => {
  if (!Array.isArray(comments)) return '[]';
  return JSON.stringify(
    comments.map((c) => ({ id: c.comment_id, resolved: Boolean(c.resolved_status) }))
  );
};

const formatPerformedByLabel = (val) => {
  if (!val) return 'Student';
  const v = String(val).trim().toLowerCase();
  if (v === 't' || v === 'instructor' || v === 'teacher') return 'Instructor';
  return 'Student';
};

const normalizeClassPhase = (val) => {
  if (!val) return '';
  const raw = String(val).trim();
  const compact = raw.toLowerCase().replace(/[\s_-]+/g, '');
  if (!compact) return '';
  if (compact.includes('async')) return 'Asynchronous';
  if (compact.includes('sync')) return 'Synchronous';
  if (compact.startsWith('pre')) return 'Pre-class';
  if (compact.startsWith('post')) return 'Post-class';
  if (compact === 'in' || compact === 'inclass' || compact.startsWith('inclass')) return 'In-class';
  return raw;
};

export const MobileTlasTab = forwardRef(function MobileTlasTab(
  {
    iloId,
    weekNumber = 1,
    isOrientation = false,
    status,
    setUnresolvedCount,
    onCommentsChange,
    onValidationStateChange,
    onFixSpellField,
    highlightedFieldId = null,
    onClearHighlight,
    courseHasLab = true,
    hasLoadedCourseMeta = false,
    onLoadingChange,
  },
  ref
) {
  const [isLoading, setIsLoading] = useState(Boolean(iloId));
  const [tlas, setTlas] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [whitelistVersion, setWhitelistVersion] = useState(0);
  const [reviewComments, setReviewComments] = useState([]);
  const [savedVersion, setSavedVersion] = useState(0);

  const initialTlasRef = useRef(null);
  const initialCommentsRef = useRef(null);
  const initialOpenCommentIdsRef = useRef(new Set());
  const contentEditedWhileOpenRef = useRef(false);

  const activePhaseGroup = useMemo(() => {
    const first = (tlas || []).find((t) => ALL_CLASS_PHASES.includes(t.classPhase));
    if (!first) return null;
    return MODALITY_PHASES.includes(first.classPhase) ? MODALITY_PHASES : FLIPPED_PHASES;
  }, [tlas]);

  useEffect(() => subscribeWhitelist(() => setWhitelistVersion((v) => v + 1)), []);

  useEffect(() => {
    if (!isLoading && hasLoadedCourseMeta && !courseHasLab) {
      setTlas((prev) =>
        prev.some((t) => Boolean(t.isLab || t.laboratory))
          ? prev.map((t) => ({ ...t, isLab: false, laboratory: false }))
          : prev
      );
    }
  }, [isLoading, hasLoadedCourseMeta, courseHasLab]);

  useEffect(() => {
    if (highlightedFieldId && String(highlightedFieldId).startsWith('tla-')) {
      setSearchQuery('');
    }
  }, [highlightedFieldId]);

  const mapDbToUi = useCallback((tla) => {
    const rawLab = Boolean(tla.isLab || tla.is_lab || tla.laboratory || false);
    return {
      ...tla,
      performedBy: formatPerformedByLabel(tla.performedBy),
      classPhase: normalizeClassPhase(tla.classPhase),
      isLab: rawLab,
      laboratory: rawLab,
    };
  }, []);

  const mapUiToDb = (tla) => {
    const resolvedLab = courseHasLab ? Boolean(tla.isLab) : false;
    return {
      ...tla,
      isLab: resolvedLab,
      laboratory: resolvedLab,
      performedBy:
        tla.performedBy === 'Instructor'
          ? 'T'
          : tla.performedBy === 'Student'
            ? 'S'
            : tla.performedBy,
    };
  };

  useEffect(() => {
    if (!iloId) {
      setIsLoading(false);
      onLoadingChange?.(false);
      return undefined;
    }
    let mounted = true;
    setIsLoading(true);
    onLoadingChange?.(true);
    setSearchQuery('');
    initialTlasRef.current = null;
    initialCommentsRef.current = null;
    initialOpenCommentIdsRef.current = new Set();
    contentEditedWhileOpenRef.current = false;

    const orientParam = isOrientation ? 'true' : 'false';
    Promise.all([
      fetchJson(`/api/tlas/ilo/${iloId}?isOrientation=${orientParam}`).catch(() => ({})),
      status === 'returned'
        ? fetchJson(
            `/api/comments/filter/${encodeURIComponent(iloId)}/tlas?isOrientation=${orientParam}`
          ).catch(() => [])
        : Promise.resolve([]),
    ])
      .then(([data, comments]) => {
        if (!mounted) return;
        const mappedComments = (Array.isArray(comments) ? comments : []).map((c) => ({
          ...c,
          resolved_status: c.resolved_status === 1 || c.resolved_status === true,
          return_number: Number(c.return_number) || 1,
          return_date: c.return_date || c.createdAt,
        }));
        setReviewComments(mappedComments);

        const existing = Array.isArray(data?.tlas) ? data.tlas.map(mapDbToUi) : [];
        setTlas(existing);
        initialTlasRef.current = serializeTlas(existing);
        initialCommentsRef.current = serializeComments(mappedComments);
        initialOpenCommentIdsRef.current = new Set(
          mappedComments.filter((c) => !c.resolved_status).map((c) => Number(c.comment_id))
        );
        contentEditedWhileOpenRef.current = false;
      })
      .finally(() => {
        if (mounted) {
          setIsLoading(false);
          onLoadingChange?.(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [iloId, isOrientation, status, mapDbToUi, onLoadingChange]);

  useEffect(() => {
    setUnresolvedCount?.(reviewComments.filter((c) => !c.resolved_status).length);
    onCommentsChange?.(reviewComments);
  }, [reviewComments, setUnresolvedCount, onCommentsChange]);

  const liveValidationState = useMemo(() => {
    void whitelistVersion;
    void savedVersion;
    const contentIssues = [];
    const spellItems = [];
    const coveredPhases = new Set();
    let validItemCount = 0;
    let assignedAssessmentCount = 0;

    if (!tlas || tlas.length === 0) {
      contentIssues.push(
        'Add at least 1 valid TLA for each phase in a set: Pre-class, In-class, and Post-class (3 total) OR Asynchronous and Synchronous (2 total).'
      );
    } else {
      tlas.forEach((tla, idx) => {
        const labelPrefix = `TLA #${idx + 1}${tla.tlaName?.trim() ? ` (${tla.tlaName.trim()})` : ''}`;
        const missing = [];

        if (!tla.performedBy) missing.push('Performed By');
        if (!tla.classPhase) missing.push('Class Phase');
        else if (!ALL_CLASS_PHASES.includes(tla.classPhase)) missing.push('Valid Class Phase');
        else if (activePhaseGroup && !activePhaseGroup.includes(tla.classPhase)) {
          missing.push(`Valid Class Phase (${activePhaseGroup.join(' / ')})`);
        }
        if (!tla.tlaName?.trim()) missing.push('TLA Name');
        if (!tla.tlaDescription?.trim()) missing.push('Description');

        const hasAssessmentName = Boolean(tla.assessmentType?.trim());
        const hasAssessmentDetail = Boolean(tla.assessmentDetail?.trim());
        if (hasAssessmentName) assignedAssessmentCount += 1;
        else if (hasAssessmentDetail) missing.push('Assessment Name (required when Detail is provided)');

        if (missing.length > 0) contentIssues.push(`${labelPrefix}: Missing ${missing.join(', ')}.`);
        else {
          validItemCount += 1;
          coveredPhases.add(tla.classPhase);
        }

        [
          ['tlaName', 'TLA Name'],
          ['tlaDescription', 'Description'],
          ['assessmentType', 'Assessment Name'],
          ['assessmentDetail', 'Assessment Detail'],
        ].forEach(([field, fieldLabel]) => {
          const words = checkSpelling(tla[field] || '');
          if (words.length > 0) {
            spellItems.push({
              fieldId: `tla-${tla.id}-${field}`,
              label: `${labelPrefix} — ${fieldLabel}`,
              words,
            });
          }
        });
      });

      if (activePhaseGroup) {
        const missingPhases = activePhaseGroup.filter((p) => !coveredPhases.has(p));
        if (missingPhases.length > 0) {
          contentIssues.push(
            `Missing valid TLA for ${missingPhases.length === 1 ? 'phase' : 'phases'}: ${missingPhases.join(', ')}.`
          );
        }
      } else {
        contentIssues.push(
          'Select a Class Phase set: cover Pre-class, In-class, and Post-class (3 total) OR Asynchronous and Synchronous (2 total).'
        );
      }
    }

    const assessmentInfo = {
      count: assignedAssessmentCount,
      isValid: assignedAssessmentCount >= 1,
      tooltip:
        assignedAssessmentCount >= 1
          ? `${assignedAssessmentCount} ${
              assignedAssessmentCount === 1 ? 'assessment' : 'assessments'
            } assigned across TLAs.`
          : 'Assign at least 1 assessment (Name required; Detail is optional) across your TLAs.',
    };

    const isContentDirty =
      initialTlasRef.current !== null && serializeTlas(tlas) !== initialTlasRef.current;
    const isCommentsDirty =
      initialCommentsRef.current !== null &&
      serializeComments(reviewComments) !== initialCommentsRef.current;

    return {
      contentIssues,
      validItemCount,
      validSummaryText: activePhaseGroup
        ? `${validItemCount} valid ${
            validItemCount === 1 ? 'TLA' : 'TLAs'
          } covering all ${activePhaseGroup.length} phases (${activePhaseGroup.join(', ')}).`
        : `${validItemCount} valid ${validItemCount === 1 ? 'TLA' : 'TLAs'}.`,
      assessmentInfo,
      spellItems,
      isValid: contentIssues.length === 0 && assessmentInfo.isValid && spellItems.length === 0,
      isDirty: isContentDirty || isCommentsDirty,
      isContentDirty,
      isCommentsDirty,
      hasNewlyResolvedComments:
        status === 'returned' &&
        reviewComments.some(
          (c) => Boolean(c.resolved_status) && initialOpenCommentIdsRef.current.has(Number(c.comment_id))
        ),
      hasOpenComments: status === 'returned' && reviewComments.some((c) => !c.resolved_status),
      hasContentEditedForComments: isContentDirty || contentEditedWhileOpenRef.current,
    };
  }, [tlas, reviewComments, whitelistVersion, savedVersion, activePhaseGroup, status]);

  useEffect(() => {
    if (!isLoading) onValidationStateChange?.(liveValidationState);
  }, [isLoading, liveValidationState, onValidationStateChange]);

  useImperativeHandle(ref, () => ({
    validate: () => {
      const errs = [...liveValidationState.contentIssues];
      if (!liveValidationState.assessmentInfo.isValid) errs.push(liveValidationState.assessmentInfo.tooltip);
      return errs.length > 0 ? errs : null;
    },
    getTlas: () => tlas,
    importPreviousTlas: (incomingList) => {
      if (!Array.isArray(incomingList) || incomingList.length === 0) return;
      const existingNames = new Set(
        tlas.map((t) => String(t.tlaName || '').trim().toLowerCase()).filter(Boolean)
      );
      const toAdd = incomingList
        .filter((opt) => {
          const name = String(opt.tlaName || '').trim().toLowerCase();
          return !name || !existingNames.has(name);
        })
        .map((opt, idx) => {
          const mapped = mapDbToUi(opt);
          return {
            ...mapped,
            id: Date.now() + idx + Math.random(),
            isLab: courseHasLab ? Boolean(mapped.isLab) : false,
            laboratory: courseHasLab ? Boolean(mapped.isLab) : false,
            assessmentType: opt.assessmentType || '',
            assessmentDetail: opt.assessmentDetail || '',
            assessmentIloId: opt.assessmentIloId ?? null,
            assessmentPeriod: opt.assessmentPeriod ?? null,
            assessmentWeight: opt.assessmentWeight ?? null,
          };
        });
      if (toAdd.length > 0) setTlas((prev) => [...prev, ...toAdd]);
    },
    hasChanges: () => {
      if (initialTlasRef.current === null) return false;
      return (
        serializeTlas(tlas) !== initialTlasRef.current ||
        serializeComments(reviewComments) !== initialCommentsRef.current
      );
    },
    resetInitialState: () => {
      const nextSer = serializeTlas(tlas);
      const hadChange = initialTlasRef.current !== null && nextSer !== initialTlasRef.current;
      const stillOpen = reviewComments.some((c) => !c.resolved_status);
      if (stillOpen) {
        if (hadChange) contentEditedWhileOpenRef.current = true;
      } else {
        contentEditedWhileOpenRef.current = false;
      }
      initialOpenCommentIdsRef.current = new Set(
        reviewComments.filter((c) => !c.resolved_status).map((c) => Number(c.comment_id))
      );
      initialTlasRef.current = nextSer;
      initialCommentsRef.current = serializeComments(reviewComments);
      setSavedVersion((v) => v + 1);
    },
    getSpellWarnings: () => liveValidationState.spellItems,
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
      await fetchJson(`/api/tlas/ilo/${iloId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          week_id: Number(iloId),
          is_orientation: Boolean(isOrientation),
          tlas: tlas.map(mapUiToDb),
        }),
      });
      const nextSer = serializeTlas(tlas);
      const hadChange = initialTlasRef.current !== null && nextSer !== initialTlasRef.current;
      const stillOpen = reviewComments.some((c) => !c.resolved_status);
      if (stillOpen) {
        if (hadChange) contentEditedWhileOpenRef.current = true;
      } else {
        contentEditedWhileOpenRef.current = false;
      }
      initialOpenCommentIdsRef.current = new Set(
        reviewComments.filter((c) => !c.resolved_status).map((c) => Number(c.comment_id))
      );
      initialTlasRef.current = nextSer;
      initialCommentsRef.current = serializeComments(reviewComments);
      setSavedVersion((v) => v + 1);
    },
    getCommentTargetLabel: (comment) => {
      if (comment.target_title) return comment.target_title;
      const match = tlas.find(
        (t) => Number(t.id) === Number(comment.target_id) || Number(t.tla_id) === Number(comment.target_id)
      );
      return match ? match.tlaName || match.tla_name : `TLA #${comment.target_id}`;
    },
    clearSearch: () => setSearchQuery(''),
  }));

  if (isLoading) return <MCardSkeleton count={2} />;

  const handleTlaAdd = () => {
    setSearchQuery('');
    setTlas((prev) => [
      ...prev,
      {
        id: Date.now() + Math.random(),
        classPhase: '',
        performedBy: '',
        tlaName: '',
        tlaDescription: '',
        laboratory: false,
        isLab: false,
        assessmentType: '',
        assessmentDetail: '',
      },
    ]);
  };

  const handleTlaChange = (id, field, value) => {
    setTlas((prev) => prev.map((item) => (item.id === id ? { ...item, [field]: value } : item)));
    if (highlightedFieldId === `tla-${id}-${field}`) onClearHighlight?.();
  };

  const q = searchQuery.trim().toLowerCase();
  const visibleTlas = q
    ? tlas.filter((item) =>
        [
          item.tlaName,
          item.tlaDescription,
          item.classPhase,
          item.performedBy,
          item.assessmentType,
          item.assessmentDetail,
        ].some((f) => String(f || '').toLowerCase().includes(q))
      )
    : tlas;

  return (
    <div className={styles.pageStack} data-plan-column="1">
      <section className={`${styles.card} ${styles.cardCompact}`}>
        <MobileColumnValidationBar
          columnName="TLAs"
          contentIssues={liveValidationState.contentIssues}
          validItemCount={liveValidationState.validItemCount}
          validSummaryText={liveValidationState.validSummaryText}
          assessmentInfo={liveValidationState.assessmentInfo}
          spellItems={liveValidationState.spellItems}
          onFixSpellField={onFixSpellField}
        />

        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
          onClick={handleTlaAdd}
        >
          <Plus size={16} aria-hidden="true" />
          <span>Add TLA</span>
        </button>

        <div className={styles.searchWrap}>
          <span className={styles.searchIcon} aria-hidden="true">
            <Search size={17} />
          </span>
          <input
            type="search"
            className={styles.searchInput}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search TLAs, phase, or assessment…"
          />
          {searchQuery && (
            <button
              type="button"
              className={styles.searchClearBtn}
              onClick={() => setSearchQuery('')}
              aria-label="Clear TLA search"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {tlas.length === 0 ? (
        <div className={styles.stateCard}>
          <div className={styles.stateIcon}>
            <PlusCircle size={24} aria-hidden="true" />
          </div>
          <h3 className={styles.stateTitle}>
            No activities for {isOrientation ? 'orientation' : `Week ${weekNumber}`} yet
          </h3>
          <p className={styles.stateText}>
            Tap <strong>Add TLA</strong> to create an activity, or import from a previous term.
          </p>
        </div>
      ) : visibleTlas.length === 0 ? (
        <div className={styles.stateCard}>
          <p className={styles.stateText}>No activities match &ldquo;{searchQuery.trim()}&rdquo;.</p>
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
          {visibleTlas.map((item, idx) => {
            const hasOtherPhased = tlas.some(
              (t) => t.id !== item.id && ALL_CLASS_PHASES.includes(t.classPhase)
            );
            const phaseOptions =
              hasOtherPhased && activePhaseGroup ? activePhaseGroup : ALL_CLASS_PHASES;
            const phaseVal = phaseOptions.includes(item.classPhase) ? item.classPhase : '';
            const hasAssessment = Boolean(item.assessmentType || item.assessmentDetail);

            return (
              <article
                key={item.id}
                data-plan-anchor={
                  [item.id, item.tla_id]
                    .filter((v) => v != null && v !== '')
                    .map((v) => `tla:${v}`)
                    .join(' ') || undefined
                }
                data-plan-title={String(item.tlaName || item.tla_name || '').trim().toLowerCase() || undefined}
                className={styles.card}
              >
                <div className={styles.panelHeader}>
                  <div className={styles.chipRow}>
                    <span className={styles.codeBadge}>TLA {idx + 1}</span>
                    {courseHasLab && item.isLab && (
                      <span className={`${styles.pill} ${styles.pillReturned}`}>Lab</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                    onClick={() => setTlas((prev) => prev.filter((x) => x.id !== item.id))}
                    aria-label={`Remove TLA ${idx + 1}`}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>

                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>TLA Name</span>
                  <MobileSpellInput
                    value={item.tlaName}
                    fieldId={`tla-${item.id}-tlaName`}
                    isHighlighted={highlightedFieldId === `tla-${item.id}-tlaName`}
                    placeholder="Enter TLA Name…"
                    onChange={(e) => handleTlaChange(item.id, 'tlaName', e.target.value)}
                  />
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: 10,
                  }}
                >
                  <div className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>Performed By</span>
                    <select
                      className={styles.select}
                      value={item.performedBy}
                      onChange={(e) => handleTlaChange(item.id, 'performedBy', e.target.value)}
                    >
                      <option value="">Select…</option>
                      <option value="Student">Student</option>
                      <option value="Instructor">Instructor</option>
                    </select>
                  </div>

                  <div className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>Class Phase</span>
                    <select
                      className={styles.select}
                      value={phaseVal}
                      onChange={(e) => handleTlaChange(item.id, 'classPhase', e.target.value)}
                    >
                      <option value="">Select…</option>
                      {phaseOptions.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {courseHasLab && (
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      minHeight: 44,
                      padding: '6px 12px',
                      borderRadius: 10,
                      border: `1px solid ${item.isLab ? '#F59E0B' : '#E5E7EB'}`,
                      background: item.isLab ? '#FFFBEB' : '#F8FAFC',
                      fontSize: 14.5,
                      fontWeight: 600,
                      color: '#0F172A',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(item.isLab)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setTlas((prev) =>
                          prev.map((x) =>
                            x.id === item.id ? { ...x, isLab: checked, laboratory: checked } : x
                          )
                        );
                      }}
                      style={{ width: 20, height: 20 }}
                    />
                    <span>Laboratory Activity</span>
                  </label>
                )}

                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>TLA Description</span>
                  <MobileSpellInput
                    multiline
                    rows={3}
                    value={item.tlaDescription}
                    fieldId={`tla-${item.id}-tlaDescription`}
                    isHighlighted={highlightedFieldId === `tla-${item.id}-tlaDescription`}
                    placeholder="Describe the activity…"
                    onChange={(e) => handleTlaChange(item.id, 'tlaDescription', e.target.value)}
                  />
                </div>

                {/* Boxed Assessment Sub-card */}
                <div
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: hasAssessment ? '#FFFBEB' : '#F8FAFC',
                    border: `1px solid ${hasAssessment ? '#FDE68A' : '#E5E7EB'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div className={styles.panelHeader}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 13.5,
                        fontWeight: 700,
                        color: hasAssessment ? '#92400E' : '#475569',
                      }}
                    >
                      <Award size={15} aria-hidden="true" />
                      <span>Assessment</span>
                    </span>
                    {hasAssessment && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnGhost}`}
                        style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                        onClick={() => {
                          handleTlaChange(item.id, 'assessmentType', '');
                          handleTlaChange(item.id, 'assessmentDetail', '');
                        }}
                      >
                        <X size={14} aria-hidden="true" />
                        <span>Clear</span>
                      </button>
                    )}
                  </div>

                  <div className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>Name</span>
                    <MobileSpellInput
                      value={item.assessmentType}
                      fieldId={`tla-${item.id}-assessmentType`}
                      isHighlighted={highlightedFieldId === `tla-${item.id}-assessmentType`}
                      placeholder="e.g. Case Study, Quiz"
                      onChange={(e) => handleTlaChange(item.id, 'assessmentType', e.target.value)}
                    />
                  </div>

                  <div className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>Detail (optional)</span>
                    <MobileSpellInput
                      value={item.assessmentDetail}
                      fieldId={`tla-${item.id}-assessmentDetail`}
                      isHighlighted={highlightedFieldId === `tla-${item.id}-assessmentDetail`}
                      placeholder="e.g. 10-item quiz or short reflection"
                      onChange={(e) => handleTlaChange(item.id, 'assessmentDetail', e.target.value)}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
});

export default MobileTlasTab;
