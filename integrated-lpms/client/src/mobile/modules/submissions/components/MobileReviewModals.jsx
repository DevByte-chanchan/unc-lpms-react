import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Edit2,
  MessageSquare,
  PenTool,
  Trash2,
} from 'lucide-react';
import { fetchJson, apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import {
  compactCommentIlo,
  parseApprovalCommentDisplay,
  reviewerRoleLabel,
} from '../../../../modules/submissions/utils/reviewGate.js';
import {
  commentTypeMeta,
  contentTypeLabel,
} from '../../../../shared/comments/commentTypes.js';
import { initialsOf } from '../../../../shared/initials.js';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

const groupTopicTargets = (details) => {
  const groups = [];
  for (const detail of details) {
    const at = detail.indexOf(': ');
    const [head, sub] = at > 0 ? [detail.slice(0, at), detail.slice(at + 2)] : [detail, null];
    const group = groups.find((g) => g.head === head);
    if (group) {
      if (sub) group.subs.push(sub);
    } else {
      groups.push({ head, subs: sub ? [sub] : [] });
    }
  }
  return groups;
};

/**
 * Full-screen mobile Comments Drawer Sheet (replaces desktop CommentsSidebar).
 */
export function MobileCommentsDrawerSheet({
  open,
  onClose,
  comments = [],
  iloLabels = {},
  emptyHint = '',
  canResolve = () => false,
  onResolve = () => {},
  canShowInPlan = () => false,
  onShowInPlan = () => {},
  noun = 'comment',
  loading = false,
  error = '',
}) {
  const nouns = `${noun}s`;
  const Nouns = nouns.charAt(0).toUpperCase() + nouns.slice(1);
  const [commentFilter, setCommentFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [expandedIds, setExpandedIds] = useState(() => new Set());

  const toggleExpanded = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const isSuggestion = (c) => c.role === 'Industry Consultant';
  const resolvedCount = comments.filter((c) => c.resolved && !isSuggestion(c)).length;

  const roles = [...new Set(comments.map((c) => c.role).filter(Boolean))].map((role) => ({
    role,
    total: comments.filter((c) => c.role === role).length,
    open: comments.filter((c) => c.role === role && !c.resolved && !isSuggestion(c)).length,
  }));

  const fromRole = roles.some((r) => r.role === roleFilter) ? roleFilter : 'all';

  const listedComments = comments
    .filter(
      (c) =>
        commentFilter === 'all' ||
        (!isSuggestion(c) && (commentFilter === 'open' ? !c.resolved : c.resolved))
    )
    .filter((c) => fromRole === 'all' || c.role === fromRole)
    .slice()
    .sort(
      (a, b) =>
        Number(Boolean(a.resolved)) - Number(Boolean(b.resolved)) ||
        new Date(b.createdAt || b.submittedAt || 0) - new Date(a.createdAt || a.submittedAt || 0)
    );

  const roundOf = (c) => c.round || 1;
  const groups = [...new Set(listedComments.map(roundOf))]
    .sort((a, b) => b - a)
    .map((round) => ({
      round,
      returned: listedComments.some((c) => roundOf(c) === round && c.roundReturned),
      items: listedComments.filter((c) => roundOf(c) === round),
    }));
  const showRounds = new Set(comments.map(roundOf)).size > 1;

  const subtitle = loading
    ? `Loading ${nouns}…`
    : error
      ? 'Could not load'
      : `${comments.length} ${comments.length === 1 ? noun : nouns}${
          resolvedCount > 0 ? ` · ${resolvedCount} resolved` : ''
        }`;

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title={Nouns}
      subtitle={subtitle}
      footer={
        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary} ${styles.btnBlock}`}
          onClick={onClose}
        >
          Close
        </button>
      }
    >
      <div className={styles.pageStack}>
        {!loading && !error && comments.length > 0 && (
          <div className={styles.toolbarStack}>
            <div className={styles.segmentedBar} role="group" aria-label="Filter comments">
              {[
                ['all', 'All'],
                ['open', 'Open'],
                ['resolved', 'Resolved'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={commentFilter === key}
                  className={`${styles.segTab} ${commentFilter === key ? styles.segTabActive : ''}`}
                  onClick={() => setCommentFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {roles.length > 1 && (
              <select
                className={styles.selectInput}
                value={fromRole}
                onChange={(e) => setRoleFilter(e.target.value)}
                aria-label="Filter comments by reviewer role"
              >
                <option value="all">Everyone ({comments.length})</option>
                {roles.map((r) => (
                  <option key={r.role} value={r.role}>
                    {reviewerRoleLabel(r.role)} ({r.total}
                    {r.open ? `, ${r.open} open` : ''})
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {loading ? (
          <MCardSkeleton count={3} label={`Loading ${nouns}…`} />
        ) : error ? (
          <MobileAlert tone="error">{error}</MobileAlert>
        ) : comments.length === 0 ? (
          <div className={styles.emptyBox}>
            <span className={styles.emptyIcon} aria-hidden="true">
              <MessageSquare size={22} />
            </span>
            <h3 className={styles.emptyTitle}>No {nouns} yet</h3>
            <p className={styles.emptyHint}>{emptyHint || 'Reviewer comments will appear here.'}</p>
          </div>
        ) : listedComments.length === 0 ? (
          <div className={styles.emptyBox}>
            <span className={styles.emptyIcon} aria-hidden="true">
              <Check size={22} />
            </span>
            <h3 className={styles.emptyTitle}>
              {commentFilter === 'open' ? `No open ${nouns}` : `No resolved ${nouns}`}
            </h3>
            <p className={styles.emptyHint}>Switch the filter above to view other {nouns}.</p>
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.round} className={styles.sectionBlock}>
              {showRounds && (
                <div className={styles.roundDivider}>
                  <span>
                    {group.returned
                      ? `Review ${group.round} · sent back`
                      : `Review ${group.round} · current`}
                  </span>
                  <span>
                    {group.items.length} comment{group.items.length === 1 ? '' : 's'}
                  </span>
                </div>
              )}

              {group.items.map((comment) => {
                const coverageType = comment.coverageType || '';
                const details = Array.isArray(comment.coverageDetail)
                  ? comment.coverageDetail.filter(Boolean)
                  : comment.coverageDetail
                    ? [comment.coverageDetail]
                    : [];
                const display = parseApprovalCommentDisplay(
                  comment.comment,
                  comment.suggestedRefs
                );
                const compactIlo = compactCommentIlo(
                  iloLabels[comment.ilo] || comment.iloLabel || comment.ilo,
                  comment.courseOutcome
                );
                const where = [comment.courseOutcome, compactIlo].filter(Boolean).join(' · ');
                const type = commentTypeMeta(comment.commentType);
                const aboutLabel = contentTypeLabel(coverageType);
                const contentLabel =
                  aboutLabel &&
                  !(type && type.label.toLowerCase().includes(aboutLabel.toLowerCase()))
                    ? aboutLabel
                    : null;
                const roleLabel = reviewerRoleLabel(comment.role);
                const submittedAt = comment.createdAt || comment.submittedAt;
                const text = display.body || 'No written comment provided.';
                const isLong = text.length > 180 || text.split('\n').length > 4;
                const isExpanded = expandedIds.has(comment.id);

                return (
                  <article
                    key={comment.id}
                    className={`${styles.commentCard} ${
                      comment.resolved ? styles.commentCardResolved : ''
                    }`}
                  >
                    <div className={styles.commentHead}>
                      <span className={styles.commentAvatar} aria-hidden="true">
                        {initialsOf(comment.reviewer || roleLabel)}
                      </span>
                      <div className={styles.commentAuthor}>
                        <span className={styles.commentAuthorName}>
                          {comment.reviewer || 'Reviewer'}
                        </span>
                        <span className={styles.commentAuthorMeta}>
                          {roleLabel}
                          {submittedAt
                            ? ` · ${new Date(submittedAt).toLocaleDateString(undefined, {
                                month: 'short',
                                day: 'numeric',
                              })}`
                            : ''}
                        </span>
                      </div>
                      {isSuggestion(comment) ? (
                        <span className={`${styles.pill} ${styles.pillNeutral}`}>Suggestion</span>
                      ) : (
                        <span
                          className={`${styles.pill} ${
                            comment.resolved ? styles.pillApproved : styles.pillReturned
                          }`}
                        >
                          {comment.resolved ? 'Resolved' : 'Open'}
                        </span>
                      )}
                    </div>

                    {(type || contentLabel || where) && (
                      <div className={styles.pillRow}>
                        {type && (
                          <span className={`${styles.pill} ${styles.pillDanger}`}>{type.label}</span>
                        )}
                        {contentLabel && (
                          <span className={`${styles.pill} ${styles.pillPending}`}>
                            {contentLabel}
                          </span>
                        )}
                        {where && (
                          <span className={`${styles.pill} ${styles.pillNeutral}`}>{where}</span>
                        )}
                      </div>
                    )}

                    {details.length > 0 && (
                      <ul className={styles.commentTargetList}>
                        {coverageType === 'Topic'
                          ? groupTopicTargets(details).map((g) => (
                              <li key={g.head}>
                                <strong>{g.head}</strong>
                                {g.subs.length > 0 && (
                                  <ul style={{ margin: '2px 0 0', paddingLeft: 16 }}>
                                    {g.subs.map((sub) => (
                                      <li key={sub}>{sub}</li>
                                    ))}
                                  </ul>
                                )}
                              </li>
                            ))
                          : details.map((d, idx) => <li key={`${d}-${idx}`}>{d}</li>)}
                      </ul>
                    )}

                    <div className={styles.commentBodyText}>
                      {isLong && !isExpanded ? `${text.slice(0, 180)}…` : text}
                    </div>
                    {isLong && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                        style={{ alignSelf: 'flex-start', paddingLeft: 0 }}
                        onClick={() => toggleExpanded(comment.id)}
                      >
                        {isExpanded ? (
                          <>
                            <span>Show less</span>
                            <ChevronUp size={15} aria-hidden="true" />
                          </>
                        ) : (
                          <>
                            <span>Show more</span>
                            <ChevronDown size={15} aria-hidden="true" />
                          </>
                        )}
                      </button>
                    )}

                    {display.suggestions.length > 0 && (
                      <div
                        style={{
                          padding: 10,
                          borderRadius: 'var(--m-radius-sm)',
                          background: 'var(--m-canvas)',
                          border: '1px solid var(--m-border)',
                        }}
                      >
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-ink-muted)', marginBottom: 4 }}>
                          Suggested references
                        </div>
                        <ul className={styles.commentTargetList}>
                          {display.suggestions.map((ref, idx) => (
                            <li key={`${ref.title}-${idx}`}>
                              {ref.title}
                              {ref.authors ? ` — ${ref.authors}` : ''}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {(comment.resolvedAt ||
                      (canResolve(comment) && !isSuggestion(comment)) ||
                      canShowInPlan(comment)) && (
                      <div className={styles.commentFooter}>
                        {comment.resolvedAt && (
                          <span style={{ fontSize: 12.5, color: 'var(--m-good)', fontWeight: 600 }}>
                            Resolved{' '}
                            {new Date(comment.resolvedAt).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </span>
                        )}
                        {!comment.resolved && canResolve(comment) && !isSuggestion(comment) && (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                            onClick={() => onResolve(comment.id)}
                          >
                            <Check size={14} aria-hidden="true" />
                            <span>Mark resolved</span>
                          </button>
                        )}
                        {canShowInPlan(comment) && (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                            onClick={() => {
                              onShowInPlan(comment);
                              onClose();
                            }}
                          >
                            <Crosshair size={14} aria-hidden="true" />
                            <span>Show in plan</span>
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ))
        )}
      </div>
    </FullScreenSheet>
  );
}

/**
 * Program Head "Send back to the Dean" BottomSheet (replaces SendBackDialog).
 */
export function MobileSendBackSheet({ open, onClose, onSend, courseCode }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  useEffect(() => {
    if (open) {
      setNote('');
      setError('');
      setConfirmDiscardOpen(false);
    }
  }, [open]);

  const requestClose = () => {
    if (busy) return;
    if (note.trim()) {
      setConfirmDiscardOpen(true);
    } else {
      onClose();
    }
  };

  const send = async () => {
    if (note.trim().length < 5) {
      setError('Say why the plan goes back to the Dean (at least 5 characters).');
      return;
    }
    setBusy(true);
    setError('');
    const result = await onSend(note.trim());
    setBusy(false);
    if (result === true) {
      onClose();
    } else {
      setError(typeof result === 'string' ? result : 'The plan was not sent back. Try again.');
    }
  };

  return (
    <>
      <BottomSheet
        open={open}
        onClose={requestClose}
        title="Send back to the Dean"
        subtitle={`${courseCode}: sends back to Dean instead of instructor`}
        preventDismiss={busy}
        footer={
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              style={{ flex: 1 }}
              onClick={requestClose}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              style={{ flex: 1 }}
              onClick={send}
              disabled={busy}
            >
              {busy ? <MShimmerBar inline width={26} label="Sending…" /> : null}
              <span>{busy ? 'Sending…' : 'Send back'}</span>
            </button>
          </div>
        }
      >
        <div className={styles.pageStack}>
          <div className={styles.fieldGroup}>
            <label htmlFor="m-send-back-note" className={styles.fieldLabel}>
              Why it goes back (the Dean reads this)
            </label>
            <textarea
              id="m-send-back-note"
              className={styles.textArea}
              rows={4}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                if (error) setError('');
              }}
              placeholder="e.g., CO2's ILOs already cover this; the assessment matches the outcome."
            />
          </div>
          {error && <MobileAlert tone="error">{error}</MobileAlert>}
        </div>
      </BottomSheet>

      <MobileConfirmSheet
        open={confirmDiscardOpen}
        title="Discard your reason?"
        message="The reason you wrote will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="danger"
        zIndex={3600}
        onCancel={() => setConfirmDiscardOpen(false)}
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          onClose();
        }}
      />
    </>
  );
}

const CHANGE_STATUS = { added: 'Added', removed: 'Removed', changed: 'Changed' };

/**
 * Plan Changes Diff Sheet (replaces PlanChangesDialog).
 */
export function MobilePlanChangesSheet({ open, onClose, data, courseCode }) {
  if (!data) return null;
  const changes = [...(data.changes || [])].sort((a, b) => Number(b.yours) - Number(a.yours));
  const since = data.since ? new Date(data.since).toLocaleString() : '';

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="Changes Since Return"
      subtitle={`${courseCode} · ${changes.length} change${changes.length === 1 ? '' : 's'}${
        since ? ` since ${since}` : ''
      }`}
      footer={
        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary} ${styles.btnBlock}`}
          onClick={onClose}
        >
          Close
        </button>
      }
    >
      <div className={styles.pageStack}>
        {changes.length === 0 ? (
          <div className={styles.emptyBox}>
            <h3 className={styles.emptyTitle}>No changes recorded</h3>
            <p className={styles.emptyHint}>Nothing in the plan changed since it was returned.</p>
          </div>
        ) : (
          changes.map((c) => (
            <article key={c.key} className={styles.card}>
              <div className={styles.pillRow}>
                <span
                  className={`${styles.pill} ${
                    c.status === 'added'
                      ? styles.pillApproved
                      : c.status === 'removed'
                        ? styles.pillDanger
                        : styles.pillReturned
                  }`}
                >
                  {CHANGE_STATUS[c.status] || c.status}
                </span>
                {c.yours && <span className={`${styles.pill} ${styles.pillPending}`}>Your comment</span>}
              </div>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--m-ink)' }}>
                {c.kind} · {c.label}
              </div>
              {c.before !== null && c.status !== 'added' && (
                <div className={styles.diffBefore}>{c.before || '(empty)'}</div>
              )}
              {c.after !== null && <div className={styles.diffAfter}>{c.after || '(empty)'}</div>}
            </article>
          ))
        )}
      </div>
    </FullScreenSheet>
  );
}

/**
 * Program Head Industry Consultant assignment sheet (replaces ConsultantDialog).
 */
export function MobileConsultantDialogSheet({
  open,
  onClose,
  courseCode,
  pcId,
  approved = false,
}) {
  const [course, setCourse] = useState(null);
  const [consultants, setConsultants] = useState([]);
  const [assigned, setAssigned] = useState([]);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const candidates = await fetchJson('/api/course-consultants/candidates');
      const found = (candidates.courses || []).find((c) => c.course_no === courseCode) || null;
      setCourse(found);
      setConsultants(candidates.consultants || []);
      setAssigned(
        found
          ? (await fetchJson(`/api/course-consultants/course/${found.course_id}`)).filter(
              (row) => row.is_active
            )
          : []
      );
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load consultants.'));
    }
  }, [courseCode]);

  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setPick('');
    setOpening(true);
    load().finally(() => {
      if (live) setOpening(false);
    });
    return () => {
      live = false;
    };
  }, [open, load]);

  const act = async (request, doneMsg) => {
    setBusy(true);
    setError('');
    try {
      await request();
      setPick('');
      await load();
      mobileToast(doneMsg);
    } catch (err) {
      setError(apiErrorMessage(err, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const assign = () =>
    act(
      () =>
        fetchJson('/api/course-consultants', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            course_id: course.course_id,
            consultant_user_id: Number(pick),
            pc_offering_id: Number(pcId),
          }),
        }),
      'Consultant added.'
    );

  const remove = (row) =>
    act(
      () =>
        fetchJson(`/api/course-consultants/${row.course_consultant_id}/deactivate`, {
          method: 'PUT',
        }),
      'Consultant removed.'
    );

  const assignedIds = new Set(assigned.map((row) => row.consultant_user_id));
  const available = consultants.filter((c) => !assignedIds.has(c.user_id));

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Industry Consultant"
      subtitle={`Course: ${courseCode}`}
      preventDismiss={busy}
    >
      <div className={styles.pageStack}>
        {opening ? (
          <MCardSkeleton count={2} label="Loading consultants…" />
        ) : !course && !error ? (
          <MobileAlert tone="info">
            Only this course&apos;s Program Head can assign its industry consultant.
          </MobileAlert>
        ) : course ? (
          <>
            <div className={styles.fieldGroup}>
              <div className={styles.fieldLabel}>Assigned</div>
              {assigned.length === 0 ? (
                <div className={styles.fieldHint}>No consultant assigned yet.</div>
              ) : (
                assigned.map((row) => (
                  <div key={row.course_consultant_id} className={styles.chainStepRow}>
                    <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--m-ink)' }}>
                      {row.consultant_name || 'Consultant'}
                    </span>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnDangerOutline} ${styles.btnSm}`}
                      disabled={busy}
                      onClick={() => remove(row)}
                    >
                      Remove
                    </button>
                  </div>
                ))
              )}
            </div>

            {!approved && (
              <MobileAlert tone="info">
                An industry consultant can be assigned once the Dean has approved this learning
                plan.
              </MobileAlert>
            )}

            <div className={styles.fieldGroup}>
              <label htmlFor="m-consultant-pick" className={styles.fieldLabel}>
                Add a consultant
              </label>
              <select
                id="m-consultant-pick"
                className={styles.selectInput}
                value={pick}
                onChange={(e) => setPick(e.target.value)}
                disabled={!approved || busy || available.length === 0}
              >
                <option value="">
                  {available.length === 0 ? 'No other consultant accounts' : 'Select a consultant'}
                </option>
                {available.map((c) => (
                  <option key={c.user_id} value={c.user_id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary} ${styles.btnBlock}`}
                disabled={!approved || busy || !pick}
                onClick={assign}
              >
                Assign Consultant
              </button>
            </div>
          </>
        ) : null}

        {busy && <MShimmerBar label="Saving consultant changes…" />}
        {error && <MobileAlert tone="error">{error}</MobileAlert>}
      </div>
    </BottomSheet>
  );
}

const fmtDate = (iso) =>
  new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/**
 * Industry Consultant "Suggest & Sign" FullScreenSheet (replaces ConsultantReview).
 */
export function MobileConsultantReviewSheet({ open, pcId, signedAt, onSigned, onClose }) {
  const [items, setItems] = useState(null);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(null); // { id, text }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [confirmState, setConfirmState] = useState(null); // { type: 'discard' | 'remove' | 'sign', id? }

  const load = useCallback(async () => {
    if (!pcId) return;
    try {
      const res = await fetchJson(`/api/comments/suggestions/${pcId}`);
      setItems((res?.suggestions || []).filter((s) => s.thisPlan));
      setLoadFailed(false);
    } catch (err) {
      setItems([]);
      setLoadFailed(true);
      setError(apiErrorMessage(err, 'Your suggestions could not be loaded.'));
    }
  }, [pcId]);

  useEffect(() => {
    if (!open) return;
    setDraft('');
    setEditing(null);
    setError('');
    setConfirmState(null);
    load();
  }, [open, load]);

  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await load();
      return true;
    } catch (err) {
      setError(apiErrorMessage(err, 'That did not work. Try again.'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const jsonReq = (method, body) => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const add = () =>
    run(async () => {
      await fetchJson(`/api/comments/suggestions/${pcId}`, jsonReq('POST', { message: draft }));
      setDraft('');
      mobileToast('Suggestion added.');
    });

  const saveEdit = () =>
    run(async () => {
      await fetchJson(
        `/api/comments/suggestions/item/${editing.id}`,
        jsonReq('PUT', { message: editing.text })
      );
      setEditing(null);
      mobileToast('Suggestion updated.');
    });

  const executeRemove = async (id) => {
    setConfirmState(null);
    await run(() => fetchJson(`/api/comments/suggestions/item/${id}`, { method: 'DELETE' }));
    mobileToast('Suggestion removed.');
  };

  const executeSign = async () => {
    setConfirmState(null);
    const ok = await run(async () => {
      if (draft.trim()) {
        await fetchJson(`/api/comments/suggestions/${pcId}`, jsonReq('POST', { message: draft }));
        setDraft('');
      }
      const row = await fetchJson(`/api/course-consultants/signoffs/${pcId}`, { method: 'POST' });
      onSigned?.(row);
      mobileToast('Learning plan signed as reviewed.');
    });
    if (ok) onClose();
  };

  const requestClose = () => {
    if (busy) return;
    if (draft.trim() || editing) {
      setConfirmState({ type: 'discard' });
    } else {
      onClose();
    }
  };

  return (
    <>
      <FullScreenSheet
        open={open}
        onClose={requestClose}
        title="Suggest & Sign"
        subtitle={
          signedAt
            ? `Signed as reviewed on ${fmtDate(signedAt)}`
            : 'Leave suggestions for the next revision and sign as reviewed'
        }
        preventDismiss={busy}
        footer={
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              style={{ flex: 1 }}
              disabled={busy || !draft.trim()}
              onClick={add}
            >
              Add suggestion
            </button>
            {!signedAt && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                style={{ flex: 1 }}
                disabled={busy}
                onClick={() => setConfirmState({ type: 'sign' })}
              >
                <PenTool size={16} aria-hidden="true" />
                <span>Sign as reviewed</span>
              </button>
            )}
          </div>
        }
      >
        <div className={styles.pageStack}>
          {items === null && <MCardSkeleton count={2} label="Loading your suggestions…" />}
          {items?.length === 0 && !loadFailed && (
            <div className={styles.fieldHint}>No suggestions recorded yet.</div>
          )}

          {(items || []).map((s) => (
            <article key={s.id} className={styles.card}>
              <div className={styles.cardTopRow}>
                <span style={{ fontSize: 13, color: 'var(--m-ink-muted)', fontWeight: 600 }}>
                  {fmtDate(s.at)}
                </span>
                {editing?.id !== s.id && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                      disabled={busy}
                      onClick={() => setEditing({ id: s.id, text: s.message })}
                    >
                      <Edit2 size={14} aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      disabled={busy}
                      onClick={() => setConfirmState({ type: 'remove', id: s.id })}
                      aria-label="Remove suggestion"
                    >
                      <Trash2 size={16} color="var(--m-crimson)" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>

              {editing?.id === s.id ? (
                <div className={styles.pageStack}>
                  <textarea
                    className={styles.textArea}
                    rows={4}
                    maxLength={2000}
                    value={editing.text}
                    onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                    aria-label="Edit suggestion"
                  />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                      style={{ flex: 1 }}
                      disabled={busy}
                      onClick={() => setEditing(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`}
                      style={{ flex: 1 }}
                      disabled={busy || !editing.text.trim()}
                      onClick={saveEdit}
                    >
                      Save
                    </button>
                  </div>
                </div>
              ) : (
                <div className={styles.commentQuoteBox}>{s.message}</div>
              )}
            </article>
          ))}

          <div className={styles.fieldGroup}>
            <label htmlFor="m-consultant-draft" className={styles.fieldLabel}>
              New suggestion
            </label>
            <textarea
              id="m-consultant-draft"
              className={styles.textArea}
              rows={4}
              maxLength={2000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="What should the next revision add or change, from industry practice?"
            />
          </div>

          {error && <MobileAlert tone="error">{error}</MobileAlert>}
          {busy && <MShimmerBar label="Saving…" />}
        </div>
      </FullScreenSheet>

      <MobileConfirmSheet
        open={confirmState?.type === 'discard'}
        title="Discard changes?"
        message="The suggestion you wrote will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="danger"
        zIndex={3600}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          setConfirmState(null);
          onClose();
        }}
      />

      <MobileConfirmSheet
        open={confirmState?.type === 'remove'}
        title="Remove suggestion?"
        message="This suggestion cannot be recovered once removed."
        confirmLabel="Remove"
        cancelLabel="Cancel"
        tone="danger"
        zIndex={3600}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => executeRemove(confirmState.id)}
      />

      <MobileConfirmSheet
        open={confirmState?.type === 'sign'}
        title="Sign as reviewed?"
        message='Your name and signature will appear in the "Reviewed by" box of the exported learning plan. The approval status does not change.'
        confirmLabel="Sign"
        cancelLabel="Cancel"
        zIndex={3600}
        onCancel={() => setConfirmState(null)}
        onConfirm={executeSign}
      />
    </>
  );
}

const ABOUT = { topics: 'Topics', tlas: 'Activities', references: 'References' };
const planLabel = (s) =>
  [s.schoolYear, s.semester && `${s.semester} sem`, s.revision ? `Rev ${s.revision}` : null]
    .filter(Boolean)
    .join(' · ');

/**
 * Future Suggestions Sheet for Program Head (replaces FutureSuggestions).
 */
export function MobileFutureSuggestionsSheet({ open, pcId, onClose }) {
  const [items, setItems] = useState(null);
  const [signoffs, setSignoffs] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !pcId) return undefined;
    let live = true;
    setItems(null);
    setError('');
    fetchJson(`/api/comments/suggestions/${pcId}`)
      .then((res) => {
        if (live) setItems(res?.suggestions || []);
      })
      .catch((err) => {
        if (live) {
          setItems([]);
          setError(apiErrorMessage(err, 'The suggestions could not be loaded.'));
        }
      });
    fetchJson(`/api/course-consultants/signoffs/${pcId}`)
      .then((rows) => {
        if (live) setSignoffs(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open, pcId]);

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="Future Suggestions"
      subtitle="Industry consultant recommendations for the next revision"
      footer={
        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary} ${styles.btnBlock}`}
          onClick={onClose}
        >
          Close
        </button>
      }
    >
      <div className={styles.pageStack}>
        {signoffs.length > 0 && (
          <MobileAlert tone="success">
            Reviewed and signed by{' '}
            {signoffs.map((s) => `${s.name} (${fmtDate(s.signedAt)})`).join(', ')}.
          </MobileAlert>
        )}

        {items === null && <MCardSkeleton count={2} label="Loading suggestions…" />}
        {error && <MobileAlert tone="error">{error}</MobileAlert>}

        {items?.length === 0 && !error && (
          <div className={styles.emptyBox}>
            <span className={styles.emptyIcon} aria-hidden="true">
              <MessageSquare size={22} />
            </span>
            <h3 className={styles.emptyTitle}>No suggestions yet</h3>
            <p className={styles.emptyHint}>
              Industry consultant suggestions for this plan will appear here.
            </p>
          </div>
        )}

        {(items || []).map((s) => (
          <article key={s.id} className={styles.card}>
            <div className={styles.cardTopRow}>
              <div style={{ minWidth: 0 }}>
                <strong style={{ fontSize: 14.5, color: 'var(--m-ink)' }}>{s.name}</strong>
                {!s.thisPlan && (
                  <div style={{ fontSize: 12.5, color: 'var(--m-ink-muted)' }}>{planLabel(s)}</div>
                )}
              </div>
              <span style={{ fontSize: 12.5, color: 'var(--m-ink-muted)', flexShrink: 0 }}>
                {fmtDate(s.at)}
              </span>
            </div>
            {(s.target || ABOUT[s.about]) && (
              <div style={{ fontSize: 13, color: 'var(--m-ink-soft)' }}>
                <strong>{ABOUT[s.about] || 'About'}:</strong> {s.target || 'the whole section'}
              </div>
            )}
            <div className={styles.commentQuoteBox}>{s.message}</div>
          </article>
        ))}
      </div>
    </FullScreenSheet>
  );
}
