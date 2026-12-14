import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  MessageSquare,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  checkTosAlignment,
  suggestAssessmentItems,
  suggestOutputRubric,
} from '../../../../modules/tos-composition/services/api.js';
import {
  ALIGNMENT_TAG_OPTIONS,
  ALIGNMENT_TAG_LABELS,
} from '../../../../modules/tos-composition/utils/alignmentComment.js';
import {
  WRITTEN_ITEM_TYPES,
  isOpenEndedItemType,
  recommendTypesForIlo,
} from '../../../../modules/tos-composition/utils/assessmentTool.js';
import { BLOOM_ORDER } from '../../../../modules/tos-composition/utils/bloomUtils.js';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import MobileTosReportTab from './MobileTosReportTab.jsx';
import { MobileTosDocumentBody } from '../pages/MobileTosAttachmentViewerPage.jsx';
import { fmtTosDate, formatCommentScopeLabel, formatPersonName } from '../utils/tosMobileHelpers.js';
import styles from '../styles/TosMobile.module.css';

/* ============================================================================
   1. Review Comments Sheet (Instructor Resolve + Reviewer Composer)
   ============================================================================ */
export function MobileTosCommentsSheet({
  open,
  onClose,
  comments = [],
  rows = [],
  canAdd = false,
  canResolve = false,
  canDeleteOwn = false,
  currentRound = 1,
  seed = null,
  onAddComment,
  onResolveToggle,
  onDeleteComment,
}) {
  const [filterTab, setFilterTab] = useState('open');
  const [coVal, setCoVal] = useState('');
  const [iloVal, setIloVal] = useState('');
  const [targetVal, setTargetVal] = useState('');
  const [alignTag, setAlignTag] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setErr('');
    if (seed?.scope) {
      setCoVal(seed.scope.co && seed.scope.co !== '—' ? seed.scope.co : '');
      setIloVal(seed.scope.ilo && seed.scope.ilo !== '—' ? seed.scope.ilo : '');
      setTargetVal(seed.scope.cognitiveLevel || seed.scope.filename || '');
      setAlignTag(seed.alignmentTag || '');
      setBody(seed.draftBody || '');
    } else {
      setCoVal(rows[0]?.co || '');
      setIloVal(rows[0]?.ilos?.[0]?.id || '');
      setTargetVal('');
      setAlignTag('');
      setBody('');
    }
  }, [open, seed, rows]);

  const openList = useMemo(() => comments.filter((c) => !c.resolved), [comments]);
  const resolvedList = useMemo(() => comments.filter((c) => c.resolved), [comments]);
  const shown = filterTab === 'resolved' ? resolvedList : openList;

  const selectedCoObj = rows.find((r) => r.co === coVal) || null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!body.trim() || saving) return;
    setSaving(true);
    setErr('');
    try {
      const scope = seed?.scope
        ? {
            ...seed.scope,
            co: coVal || seed.scope.co || '—',
            ilo: iloVal || seed.scope.ilo || '—',
            cognitiveLevel: targetVal || seed.scope.cognitiveLevel || '',
          }
        : {
            co: coVal || '—',
            ilo: iloVal || '—',
            cognitiveLevel: targetVal || '',
            courseOutcomeId: selectedCoObj?.dbId || null,
            assessmentItemId: null,
          };
      await onAddComment?.({ scope, body, alignmentTag: alignTag });
      setBody('');
      setAlignTag('');
      setFilterTab('open');
    } catch (error) {
      setErr(error?.message || 'Could not post review comment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="Review Comments"
      subtitle={`${openList.length} open · ${resolvedList.length} resolved`}
    >
      <div className={styles.sectionBlock}>
        {canAdd && (
          <form onSubmit={handleSubmit} className={styles.card}>
            <strong style={{ fontSize: 15 }}>Add Review Comment</strong>
            {seed?.scope && (
              <span className={`${styles.pill} ${styles.pillPending}`}>
                Target: {formatCommentScopeLabel(seed.scope)}
              </span>
            )}

            <div className={styles.twoColFields}>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>CO</label>
                <select
                  className={styles.select}
                  value={coVal}
                  onChange={(e) => {
                    const nextCo = e.target.value;
                    setCoVal(nextCo);
                    const found = rows.find((r) => r.co === nextCo);
                    setIloVal(found?.ilos?.[0]?.id || '');
                  }}
                >
                  <option value="">General</option>
                  {rows.map((r) => (
                    <option key={r.co} value={r.co}>{r.co}</option>
                  ))}
                  <option value="Performance / Output">Performance / Output</option>
                </select>
              </div>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>ILO</label>
                <select
                  className={styles.select}
                  value={iloVal}
                  disabled={!selectedCoObj}
                  onChange={(e) => setIloVal(e.target.value)}
                >
                  <option value="">All ILOs</option>
                  {(selectedCoObj?.ilos || []).map((ilo) => (
                    <option key={ilo.id} value={ilo.id}>{ilo.id}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className={styles.twoColFields}>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Bloom / Section</label>
                <select
                  className={styles.select}
                  value={targetVal}
                  onChange={(e) => setTargetVal(e.target.value)}
                >
                  <option value="">Any / General</option>
                  <option value="Points">Points Distribution</option>
                  {BLOOM_ORDER.map((lvl) => (
                    <option key={lvl} value={lvl}>{lvl}</option>
                  ))}
                  <option value="Output Instructions">Output Instructions</option>
                  <option value="Scoring Rubric">Scoring Rubric</option>
                </select>
              </div>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Alignment Tag</label>
                <select
                  className={styles.select}
                  value={alignTag}
                  onChange={(e) => setAlignTag(e.target.value)}
                >
                  <option value="">None</option>
                  {ALIGNMENT_TAG_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>{opt.fullName}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel}>Comment</label>
              <textarea
                className={styles.textarea}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write specific revision guidance for the instructor…"
                required
              />
            </div>

            {err && <MobileAlert tone="danger">{err}</MobileAlert>}

            <button
              type="submit"
              className={`${styles.btn} ${styles.btnPrimary}`}
              disabled={saving || !body.trim()}
            >
              {saving ? <MShimmerBar width={42} label="Posting" /> : <Send size={15} />}
              <span>Post Comment</span>
            </button>
          </form>
        )}

        {/* Filter Tabs */}
        <div className={styles.segmentedBar} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={filterTab === 'open'}
            className={`${styles.segBtn} ${filterTab === 'open' ? styles.segBtnActive : ''}`}
            onClick={() => setFilterTab('open')}
          >
            Open ({openList.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filterTab === 'resolved'}
            className={`${styles.segBtn} ${filterTab === 'resolved' ? styles.segBtnActive : ''}`}
            onClick={() => setFilterTab('resolved')}
          >
            Resolved ({resolvedList.length})
          </button>
        </div>

        {shown.length === 0 ? (
          <div className={styles.emptyBox}>
            <MessageSquare size={24} />
            <h3 className={styles.emptyTitle}>
              {filterTab === 'open' ? 'No open comments' : 'No resolved comments'}
            </h3>
            <p className={styles.emptyHint}>
              {filterTab === 'open'
                ? 'All review feedback has been addressed or no comments have been posted yet.'
                : 'Resolved comments from previous rounds appear here.'}
            </p>
          </div>
        ) : (
          shown.map((c) => {
            const isCurrentRound = (c.scope?.returnNumber || 0) === currentRound;
            return (
              <div
                key={c.id}
                className={`${styles.commentCard} ${c.resolved ? styles.commentCardResolved : ''}`}
              >
                <div className={styles.itemCardHead}>
                  <span className={styles.pill}>{formatCommentScopeLabel(c.scope)}</span>
                  <div className={styles.badgeRow}>
                    {c.scope?.alignmentTag && (
                      <span className={`${styles.pill} ${styles.pillBloom}`}>
                        {ALIGNMENT_TAG_LABELS[c.scope.alignmentTag] || c.scope.alignmentTag}
                      </span>
                    )}
                    {c.resolved && (
                      <span className={`${styles.pill} ${styles.pillApproved}`}>Resolved</span>
                    )}
                  </div>
                </div>

                <p className={styles.commentBody}>{c.body}</p>

                <div className={styles.metaRow}>
                  <span className={styles.metaLabel}>
                    {c.authorName || c.authorRole || 'Reviewer'} {c.timestamp ? `· ${c.timestamp}` : ''}
                  </span>
                  <div className={styles.badgeRow}>
                    {canResolve && (
                      <button
                        type="button"
                        className={`${styles.btn} ${c.resolved ? styles.btnOutline : styles.btnGood}`}
                        style={{ minHeight: 38, padding: '6px 12px', fontSize: 13 }}
                        onClick={() => onResolveToggle?.(c.id, !c.resolved)}
                      >
                        <Check size={14} />
                        <span>{c.resolved ? 'Reopen' : 'Mark Resolved'}</span>
                      </button>
                    )}
                    {canDeleteOwn && !c.resolved && isCurrentRound && (
                      <button
                        type="button"
                        className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                        onClick={() => onDeleteComment?.(c.id)}
                        aria-label="Delete comment"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </FullScreenSheet>
  );
}

/* ============================================================================
   2. Pre-Submit Validation Issues Sheet
   ============================================================================ */
export function MobileTosValidationSheet({ open, onClose, errors, onJumpToSection }) {
  const oo = errors?.outcomeOverview || [];
  const am = errors?.assessmentMapping || [];

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Complete Required Items Before Submitting"
      footer={
        <div className={styles.sheetFooterRow}>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`} onClick={onClose}>
            Got it
          </button>
        </div>
      }
    >
      <div className={styles.sectionBlock}>
        {oo.length > 0 && (
          <div className={styles.card}>
            <div className={styles.itemCardHead}>
              <strong style={{ fontSize: 14.5 }}>Outcome Overview</strong>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnOutline}`}
                style={{ minHeight: 38, padding: '4px 10px', fontSize: 13 }}
                onClick={() => onJumpToSection?.('Outcome Overview')}
              >
                Go to Overview
              </button>
            </div>
            {oo.map((msg, i) => (
              <div key={i} className={styles.fieldError}>• {msg}</div>
            ))}
          </div>
        )}

        {am.length > 0 && (
          <div className={styles.card}>
            <div className={styles.itemCardHead}>
              <strong style={{ fontSize: 14.5 }}>Assessments &amp; Allocation</strong>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnOutline}`}
                style={{ minHeight: 38, padding: '4px 10px', fontSize: 13 }}
                onClick={() => onJumpToSection?.('Assessments')}
              >
                Go to Assessments
              </button>
            </div>
            {am.map((msg, i) => (
              <div key={i} className={styles.fieldError}>• {msg}</div>
            ))}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

/* ============================================================================
   3. Pre-Submit Preview & Advisory AI Alignment Check Sheet
   ============================================================================ */
export function MobileTosSubmitPreviewSheet({
  open,
  onClose,
  pcOfferingId,
  courseCode,
  courseName,
  examType,
  semester,
  schoolYear,
  rows = [],
  activeQuestions = [],
  attachments = [],
  assessmentFormat = 'written',
  iloModes = {},
  outputSpec = null,
  parkedItemsCount = 0,
  isResubmission = false,
  reviewerRoleLabel = 'Program Head',
  onConfirmSubmit,
}) {
  const [tab, setTab] = useState('Table of Specifications Report');
  const [preCheck, setPreCheck] = useState({ loading: false, data: null, error: '' });
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState('');

  const runPreCheck = async (force = false) => {
    if (!pcOfferingId) return;
    setPreCheck({ loading: true, data: null, error: '' });
    try {
      const data = await checkTosAlignment({
        pcOfferingId,
        period: examType,
        courseCode,
        courseName,
        outcomes: rows,
        items: activeQuestions,
        attachments,
        assessmentFormat,
        iloModes,
        outputSpec,
        force,
      });
      setPreCheck({ loading: false, data, error: '' });
    } catch (err) {
      setPreCheck({ loading: false, data: null, error: err?.message || 'Alignment check unavailable.' });
    }
  };

  useEffect(() => {
    if (!open) return;
    setTab('Table of Specifications Report');
    setSubmitErr('');
    setShowConfirm(false);
    runPreCheck(false);
  }, [open]);

  const flagged = (preCheck.data?.results || []).filter((r) => r.status !== 'aligned');

  const handleFinalSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setSubmitErr('');
    try {
      await onConfirmSubmit?.();
    } catch (err) {
      setSubmitErr(err?.message || 'Submission failed. Please try again.');
      setShowConfirm(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <FullScreenSheet
        open={open}
        onClose={() => !submitting && onClose?.()}
        title="TOS Preview & Submit"
        subtitle={`${courseCode} · ${examType} · ${semester} ${schoolYear}`}
        footer={
          <div className={styles.sheetFooterRow}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnOutline}`}
              disabled={submitting}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
              disabled={submitting}
              onClick={() => setShowConfirm(true)}
            >
              <Send size={15} />
              <span>{isResubmission ? 'Resubmit for Approval' : 'Submit for Approval'}</span>
            </button>
          </div>
        }
      >
        <div className={styles.sectionBlock}>
          {/* Advisory AI Pre-Submit Banner */}
          <div className={styles.card} style={{ background: 'var(--m-canvas)', gap: 8 }}>
            {preCheck.loading ? (
              <MShimmerBar label="Running advisory pre-submit alignment check…" />
            ) : preCheck.error ? (
              <div className={styles.metaRow}>
                <span className={styles.fieldHint}>Pre-submit alignment check unavailable — you may still submit.</span>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnOutline}`}
                  style={{ minHeight: 38, padding: '4px 10px' }}
                  onClick={() => runPreCheck(true)}
                >
                  <RefreshCw size={14} />
                  <span>Retry</span>
                </button>
              </div>
            ) : (
              <>
                <div className={styles.itemCardHead}>
                  <span className={`${styles.pill} ${flagged.length === 0 ? styles.pillApproved : styles.pillReturned}`}>
                    {flagged.length === 0 ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                    <span>
                      {flagged.length === 0
                        ? 'All outcomes aligned'
                        : `${flagged.length} ILO alignment note${flagged.length === 1 ? '' : 's'}`}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnOutline}`}
                    style={{ minHeight: 38, padding: '4px 10px', fontSize: 12.5 }}
                    onClick={() => runPreCheck(true)}
                  >
                    <RefreshCw size={13} />
                    <span>Re-check</span>
                  </button>
                </div>
                {flagged.slice(0, 4).map((r, i) => (
                  <div key={i} className={styles.fieldHint}>
                    <strong>{r.co} · {r.ilo}:</strong> {r.note}
                  </div>
                ))}
              </>
            )}
          </div>

          {submitErr && <MobileAlert tone="danger">{submitErr}</MobileAlert>}

          <div className={styles.segmentedBar} role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'Table of Specifications Report'}
              className={`${styles.segBtn} ${tab === 'Table of Specifications Report' ? styles.segBtnActive : ''}`}
              onClick={() => setTab('Table of Specifications Report')}
            >
              TOS Report
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'Assessments'}
              className={`${styles.segBtn} ${tab === 'Assessments' ? styles.segBtnActive : ''}`}
              onClick={() => setTab('Assessments')}
            >
              Assessments
            </button>
          </div>

          <MobileTosReportTab
            section={tab}
            rows={rows}
            activeQuestions={activeQuestions}
            attachments={attachments}
            examType={examType}
            assessmentFormat={assessmentFormat}
            iloModes={iloModes}
            outputSpec={outputSpec}
            canComment={false}
          />
        </div>
      </FullScreenSheet>

      <MobileConfirmSheet
        open={showConfirm}
        onClose={() => !submitting && setShowConfirm(false)}
        title={isResubmission ? 'Resubmit Table of Specifications?' : 'Submit Table of Specifications?'}
        message={
          (isResubmission
            ? `Resubmit this revised Table of Specifications for ${reviewerRoleLabel} review? It will be locked while under review.`
            : `Submit this Table of Specifications for ${reviewerRoleLabel} approval? It will be locked while under review.`) +
          (parkedItemsCount > 0 ? ` (${parkedItemsCount} draft item(s) in another Finals format will be cleared.)` : '')
        }
        confirmLabel={isResubmission ? 'Confirm Resubmit' : 'Confirm Submit'}
        tone="primary"
        busy={submitting}
        onConfirm={handleFinalSubmit}
      />
    </>
  );
}

/* ============================================================================
   4. Revision History Sheet
   ============================================================================ */
export function MobileTosHistorySheet({
  open,
  onClose,
  courseInstructor = 'Instructor',
  isDeanReviewed = false,
  reviewerDisplayName = 'Program Head',
  reviewerRoleLabel = 'Program Head',
  courseDateAssigned = null,
  statusTimestamps = {},
  returnCount = 0,
  returnDates = [],
  comments = [],
}) {
  const instructorName = formatPersonName(courseInstructor, 'Instructor');
  const instructorRole = isDeanReviewed ? 'Instructor (Program Head)' : 'Instructor';

  const versions = useMemo(() => {
    const resolved = (comments || []).filter((c) => c.resolved);
    const maxRound = resolved.reduce((m, c) => Math.max(m, Number(c.scope?.returnNumber) || 1), 0);
    const rounds = Math.max(returnCount || 0, maxRound);
    const list = [];

    if (rounds > 0) {
      for (let r = 1; r <= rounds; r++) {
        const retDt = returnDates[r - 1] || statusTimestamps.returnedAt;
        const roundComments = resolved.filter((c) => (Number(c.scope?.returnNumber) || 1) === r);
        const actions = [];
        if (r === 1 && courseDateAssigned) {
          actions.push({
            badge: 'ASSIGNED',
            actor: reviewerDisplayName,
            role: reviewerRoleLabel,
            desc: 'Assigned the course Table of Specifications for composition.',
            date: fmtTosDate(courseDateAssigned),
          });
        }
        actions.push({
          badge: r === 1 ? 'SUBMITTED' : 'RESUBMITTED',
          actor: instructorName,
          role: instructorRole,
          desc: r === 1
            ? 'Submitted the Table of Specifications for review.'
            : 'Resubmitted the revised Table of Specifications for review.',
          date: fmtTosDate(r === 1 ? statusTimestamps.createdAt || retDt : retDt),
        });
        actions.push({
          badge: 'RETURNED FOR REVISION',
          actor: reviewerDisplayName,
          role: reviewerRoleLabel,
          desc: 'Returned the Table of Specifications with review comments.',
          date: fmtTosDate(retDt),
          comments: roundComments,
        });
        list.push({ version: r, actions });
      }
      if (statusTimestamps.approvedAt || statusTimestamps.submittedAt) {
        const finalActions = [];
        if (statusTimestamps.submittedAt) {
          finalActions.push({
            badge: 'RESUBMITTED',
            actor: instructorName,
            role: instructorRole,
            desc: 'Resubmitted the revised Table of Specifications for review.',
            date: fmtTosDate(statusTimestamps.submittedAt),
          });
        }
        if (statusTimestamps.approvedAt) {
          finalActions.push({
            badge: 'APPROVED',
            actor: reviewerDisplayName,
            role: reviewerRoleLabel,
            desc: 'Approved the course Table of Specifications.',
            date: fmtTosDate(statusTimestamps.approvedAt),
          });
        }
        if (finalActions.length > 0) list.push({ version: rounds + 1, actions: finalActions });
      }
    } else {
      const actions = [];
      if (courseDateAssigned) {
        actions.push({
          badge: 'ASSIGNED',
          actor: reviewerDisplayName,
          role: reviewerRoleLabel,
          desc: 'Assigned the course Table of Specifications for composition.',
          date: fmtTosDate(courseDateAssigned),
        });
      }
      if (statusTimestamps.submittedAt) {
        actions.push({
          badge: 'SUBMITTED',
          actor: instructorName,
          role: instructorRole,
          desc: 'Submitted the Table of Specifications for review.',
          date: fmtTosDate(statusTimestamps.submittedAt),
        });
      }
      if (statusTimestamps.approvedAt) {
        actions.push({
          badge: 'APPROVED',
          actor: reviewerDisplayName,
          role: reviewerRoleLabel,
          desc: 'Approved the course Table of Specifications.',
          date: fmtTosDate(statusTimestamps.approvedAt),
        });
      }
      if (actions.length > 0) list.push({ version: 1, actions });
    }
    return [...list].reverse();
  }, [comments, returnCount, returnDates, courseDateAssigned, statusTimestamps, instructorName, instructorRole, reviewerDisplayName, reviewerRoleLabel]);

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="Revision History"
      subtitle={`${versions.length} version${versions.length === 1 ? '' : 's'} logged`}
    >
      <div className={styles.sectionBlock}>
        {versions.length === 0 ? (
          <div className={styles.emptyBox}>
            <h3 className={styles.emptyTitle}>No revision events yet</h3>
            <p className={styles.emptyHint}>Submission, return, and approval events will appear here.</p>
          </div>
        ) : (
          versions.map((v) => (
            <div key={v.version} className={styles.timelineCard}>
              <div className={styles.itemCardHead}>
                <strong style={{ fontSize: 15 }}>Version {v.version}</strong>
                <span className={styles.pill}>{v.actions.length} events</span>
              </div>
              {v.actions.map((a, ai) => (
                <div key={ai} className={styles.timelineStep}>
                  <div className={styles.itemCardHead}>
                    <span
                      className={`${styles.pill} ${
                        a.badge === 'APPROVED'
                          ? styles.pillApproved
                          : a.badge.includes('RETURNED')
                          ? styles.pillReturned
                          : styles.pillPending
                      }`}
                    >
                      {a.badge}
                    </span>
                    <span className={styles.fieldHint}>{a.date}</span>
                  </div>
                  <strong style={{ fontSize: 13.5 }}>{a.actor} · {a.role}</strong>
                  <span className={styles.fieldHint}>{a.desc}</span>
                  {Array.isArray(a.comments) && a.comments.length > 0 && (
                    <div className={styles.sectionBlock} style={{ marginTop: 6 }}>
                      {a.comments.map((c) => (
                        <div key={c.id} className={styles.commentCard} style={{ padding: '8px 10px' }}>
                          <span className={styles.pill}>{formatCommentScopeLabel(c.scope)}</span>
                          <p className={styles.commentBody} style={{ fontSize: 13 }}>{c.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </FullScreenSheet>
  );
}

/* ============================================================================
   5. AI Suggest Written Items Sheet
   ============================================================================ */
export function MobileTosAiSuggestSheet({ open, context, courseCode, courseName, onClose, onImport }) {
  const [selectedType, setSelectedType] = useState('multiple_choice');
  const [count, setCount] = useState(3);
  const [ptsEach, setPtsEach] = useState(1);
  const [focusNote, setFocusNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [items, setItems] = useState([]);
  const [picked, setPicked] = useState(() => new Set());

  useEffect(() => {
    if (!open || !context) return;
    const rec = recommendTypesForIlo(context.iloDescription, context.bloomLevel, context.ilo);
    const initType = rec?.defaultTypes?.[0] || 'multiple_choice';
    const rem = Math.max(1, Number(context.remainingPoints) || Number(context.targetPoints) || 3);
    setSelectedType(initType);
    setCount(isOpenEndedItemType(initType) ? 1 : Math.min(10, rem));
    setPtsEach(isOpenEndedItemType(initType) ? rem : 1);
    setFocusNote('');
    setItems([]);
    setPicked(new Set());
    setError('');
  }, [open, context]);

  const handleGenerate = async () => {
    if (!context || loading) return;
    setLoading(true);
    setError('');
    try {
      const isOpen = isOpenEndedItemType(selectedType);
      const res = await suggestAssessmentItems({
        courseCode,
        courseName,
        co: context.co,
        coDescription: context.coDescription,
        ilo: context.ilo,
        iloId: context.iloId,
        iloDescription: context.iloDescription,
        topics: context.topics || [],
        sectionMode: isOpen ? 'rubric' : 'objective',
        openEndedType: isOpen ? selectedType : 'non_objective_task',
        allowedCognitiveLevels: context.allowedLevels || [],
        bloomFocus: 'balanced',
        allowedTypes: [selectedType],
        remainingPoints: context.remainingPoints || 0,
        targetPoints: isOpen ? ptsEach : count * ptsEach,
        pointsPerItem: isOpen ? 0 : ptsEach,
        desiredCount: count,
        focusNote,
        existingItems: (context.existingItems || []).map((q) => q.instruction || '').filter(Boolean),
      });
      const list = Array.isArray(res?.items) ? res.items : [];
      setItems(list);
      setPicked(new Set(list.map((_, i) => i)));
    } catch (err) {
      setError(err?.message || 'Could not generate AI suggestions.');
    } finally {
      setLoading(false);
    }
  };

  const selectedItems = items.filter((_, i) => picked.has(i));

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="AI Assessment Suggestions"
      subtitle={context ? `${context.co} · ${context.ilo}` : ''}
      footer={
        <div className={styles.sheetFooterRow}>
          <button type="button" className={`${styles.btn} ${styles.btnOutline}`} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
            disabled={selectedItems.length === 0}
            onClick={() => {
              onImport?.(selectedItems);
              onClose?.();
            }}
          >
            Add {selectedItems.length} Item{selectedItems.length === 1 ? '' : 's'}
          </button>
        </div>
      }
    >
      <div className={styles.sectionBlock}>
        <div className={styles.card}>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Item Type</label>
            <select
              className={styles.select}
              disabled={loading}
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
            >
              {WRITTEN_ITEM_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
          <div className={styles.twoColFields}>
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel}>Items</label>
              <input
                type="number"
                min={1}
                max={15}
                className={styles.input}
                disabled={loading}
                value={count}
                onChange={(e) => setCount(Math.max(1, Math.min(15, Number(e.target.value) || 1)))}
              />
            </div>
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel}>Points Each</label>
              <input
                type="number"
                min={1}
                max={50}
                className={styles.input}
                disabled={loading}
                value={ptsEach}
                onChange={(e) => setPtsEach(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
              />
            </div>
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Optional Focus Note</label>
            <input
              type="text"
              className={styles.input}
              disabled={loading}
              value={focusNote}
              onChange={(e) => setFocusNote(e.target.value)}
              placeholder="e.g., Specific topic or scenario…"
            />
          </div>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            disabled={loading}
            onClick={handleGenerate}
          >
            {loading ? <MShimmerBar width={48} label="Generating" /> : <Sparkles size={15} />}
            <span>{items.length > 0 ? 'Regenerate Suggestions' : 'Generate Suggestions'}</span>
          </button>
        </div>

        {error && <MobileAlert tone="danger">{error}</MobileAlert>}
        {loading && <MCardSkeleton count={3} lines={3} />}

        {!loading &&
          items.map((it, idx) => {
            const checked = picked.has(idx);
            return (
              <div key={idx} className={styles.itemCard}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      setPicked((prev) => {
                        const next = new Set(prev);
                        if (next.has(idx)) next.delete(idx);
                        else next.add(idx);
                        return next;
                      });
                    }}
                  />
                  <span className={`${styles.pill} ${styles.pillBloom}`}>{it.cognitiveLevel}</span>
                  <span className={styles.statChip}>{it.points} pts</span>
                </label>
                <p className={styles.commentBody}>{it.instruction}</p>
              </div>
            );
          })}
      </div>
    </FullScreenSheet>
  );
}

/* ============================================================================
   6. AI Suggest Output Rubric Sheet (Finals Output / Mixed)
   ============================================================================ */
export function MobileTosOutputAiSheet({ open, context, courseCode, courseName, onClose, onApply }) {
  const [hint, setHint] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!open) return;
    setHint('');
    setError('');
    setResult(null);
  }, [open]);

  const handleGenerate = async () => {
    if (!context || loading) return;
    setLoading(true);
    setError('');
    try {
      const data = await suggestOutputRubric({
        courseCode,
        courseName,
        outputIlos: context.outputIlos || [],
        outputHint: hint,
        includeScale: false,
      });
      setResult(data || null);
    } catch (err) {
      setError(err?.message || 'Could not generate output rubric.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="AI Output Rubric Generator"
      subtitle="Generate a student brief and aligned rubric criteria"
      footer={
        <div className={styles.sheetFooterRow}>
          <button type="button" className={`${styles.btn} ${styles.btnOutline}`} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
            disabled={!result}
            onClick={() => {
              onApply?.({
                applyGuide: true,
                title: result?.title || '',
                instructions: result?.instructions || '',
                criteria: Array.isArray(result?.criteria) ? result.criteria : [],
              });
              onClose?.();
            }}
          >
            Apply Rubric
          </button>
        </div>
      }
    >
      <div className={styles.sectionBlock}>
        <div className={styles.card}>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Output Type / Deliverable Hint (Optional)</label>
            <input
              type="text"
              className={styles.input}
              disabled={loading}
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              placeholder="e.g., Web prototype, research paper, business plan…"
            />
          </div>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            disabled={loading}
            onClick={handleGenerate}
          >
            {loading ? <MShimmerBar width={48} label="Generating" /> : <Sparkles size={15} />}
            <span>{result ? 'Regenerate Rubric' : 'Generate Rubric'}</span>
          </button>
        </div>

        {error && <MobileAlert tone="danger">{error}</MobileAlert>}
        {loading && <MCardSkeleton count={3} lines={3} />}

        {result && !loading && (
          <div className={styles.card}>
            {result.title && <strong style={{ fontSize: 15.5 }}>{result.title}</strong>}
            {result.instructions && <p className={styles.commentBody}>{result.instructions}</p>}
            {(result.criteria || []).map((c, i) => (
              <div key={i} className={styles.commentCard}>
                <div className={styles.itemCardHead}>
                  <strong>{c.name || `Criterion ${i + 1}`}</strong>
                  <span className={styles.statChip}>{c.points} pts</span>
                </div>
                <span className={styles.fieldHint}>{c.co} · {c.ilo} · {c.cognitiveLevel}</span>
                {c.description && <p className={styles.commentBody} style={{ fontSize: 13.5 }}>{c.description}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </FullScreenSheet>
  );
}

/* ============================================================================
   7. Inline Attachment Preview FullScreenSheet
   ============================================================================ */
export function MobileTosAttachmentSheet({ open, file, allowDownload = true, onClose }) {
  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title={file?.filename || 'Attachment Preview'}
    >
      <MobileTosDocumentBody file={file} allowDownload={allowDownload} />
    </FullScreenSheet>
  );
}
