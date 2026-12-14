import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Eye,
  Globe,
  History,
  Inbox,
  MessageSquare,
  RotateCcw,
  Unlock,
} from 'lucide-react';
import { fetchJson } from '../../../../modules/submissions/utils/api.js';
import {
  canAcceptOnStage,
  consolidatedStatus,
  verifySignature,
} from '../../../../modules/submissions/utils/reviewGate.js';
import { isReferenceDeprecated } from '../../../../modules/submissions/utils/referenceDiscovery.js';
import { getCatalogSettings } from '../../../../modules/submissions/utils/referenceCatalog.js';
import { MBone, MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

const shortDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const normalizeKey = (k) => String(k || '').toLowerCase().replace(/[^a-z]/g, '');

/**
 * Compact, collapsible Approval Chain Status card for mobile/tablet.
 * Preserves live actionable approver chip behavior from ApprovalChainStatus.jsx.
 */
export function MobileApprovalChainCard({
  workflow,
  loading = false,
  activeRole = null,
  onActivate = null,
  signoffs = [],
}) {
  const [expanded, setExpanded] = useState(false);

  if (loading) {
    return (
      <div className={styles.chainCard} style={{ padding: 14 }}>
        <MBone w="58%" h={15} />
        <MBone w="82%" h={12} style={{ marginTop: 8 }} />
      </div>
    );
  }

  const status = consolidatedStatus(workflow || {});
  const returnedBy = status.steps
    .filter((step) => step.status === 'returned' && !step.readOnly)
    .map((step) => step.label);

  const summary = status.isFullyApproved
    ? `Approved${status.dateApproved ? ` on ${shortDate(status.dateApproved)}` : ''}`
    : status.stage === 'with_program_head'
      ? 'Returned by Dean — with Program Head'
      : status.stage === 'returned'
        ? `Returned${returnedBy.length ? ` by ${returnedBy.join(', ')}` : ''} — with Instructor`
        : status.stage === 'draft'
          ? 'Not submitted yet'
          : `${status.approvedCount}/${status.approvedCount + status.pendingCount} approved · with ${status.waitingNow.join(' & ')}`;

  return (
    <div className={styles.chainCard}>
      <button
        type="button"
        className={styles.chainSummaryBtn}
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <div className={styles.chainSummaryLeft}>
          <span className={styles.chainSummaryTitle}>{summary}</span>
          <span className={styles.chainSummarySub}>
            {workflow?.submittedBy && status.stage !== 'draft'
              ? `Submitted by ${workflow.submittedBy}${
                  workflow.submittedAt ? ` · ${shortDate(workflow.submittedAt)}` : ''
                }`
              : 'Tap to inspect approval chain'}
          </span>
          {(workflow?.late || workflow?.lateReason) && (
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-crimson)', marginTop: 2 }}>
              Overdue · {workflow.late || workflow.lateReason}
            </span>
          )}
        </div>
        {expanded ? (
          <ChevronUp size={18} color="var(--m-ink-muted)" aria-hidden="true" />
        ) : (
          <ChevronDown size={18} color="var(--m-ink-muted)" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className={styles.chainBody}>
          {status.steps.map((step) => {
            const signed = step.signature && verifySignature(step.signature);
            const signoff = step.role === 'industry-consultant' ? signoffs[0] : null;
            const mine = Boolean(activeRole && normalizeKey(step.role) === normalizeKey(activeRole));
            const actionable =
              mine &&
              !step.readOnly &&
              Boolean(onActivate) &&
              step.status !== 'approved' &&
              canAcceptOnStage(activeRole, workflow || {});

            const isApproved = Boolean(signoff) || step.status === 'approved';
            const dotClass = isApproved
              ? styles.chainDotApproved
              : step.status === 'returned'
                ? styles.chainDotReturned
                : styles.chainDotPending;

            const icon = signoff ? (
              <Check size={14} strokeWidth={2.4} />
            ) : step.readOnly ? (
              <Eye size={14} />
            ) : step.status === 'approved' ? (
              <Check size={14} strokeWidth={2.4} />
            ) : step.status === 'returned' ? (
              <RotateCcw size={14} />
            ) : (
              <Clock size={14} />
            );

            const sub = signoff
              ? `Signed by ${signoff.name} · ${shortDate(signoff.signedAt)}`
              : step.readOnly
                ? 'Read-only access on approved plans'
                : step.status === 'approved'
                  ? [
                      step.completedAt ? shortDate(step.completedAt) : 'Approved',
                      signed ? `Signed (${step.signature.signatureId})` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : step.status === 'returned'
                    ? 'Returned with comments'
                    : actionable
                      ? 'Your turn — tap to approve'
                      : 'Pending';

            const content = (
              <>
                <div className={styles.chainStepLeft}>
                  <span className={`${styles.chainDot} ${dotClass}`} aria-hidden="true">
                    {icon}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--m-ink)' }}>
                      {step.label}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--m-ink-muted)', overflowWrap: 'anywhere' }}>
                      {sub}
                    </div>
                  </div>
                </div>
                {actionable ? (
                  <span className={`${styles.pill} ${styles.pillNoWrap} ${styles.pillApproved}`}>Approve</span>
                ) : (
                  <span
                    className={`${styles.pill} ${styles.pillNoWrap} ${
                      isApproved
                        ? styles.pillApproved
                        : step.status === 'returned'
                          ? styles.pillReturned
                          : styles.pillNeutral
                    }`}
                  >
                    {signoff ? 'Signed' : step.readOnly ? 'View' : step.status}
                  </span>
                )}
              </>
            );

            return actionable ? (
              <button
                key={step.role}
                type="button"
                className={`${styles.chainStepRow} ${styles.chainStepActionable}`}
                onClick={() => onActivate(activeRole)}
              >
                {content}
              </button>
            ) : (
              <div key={step.role} className={styles.chainStepRow}>
                {content}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const whenDateTime = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const toneOf = (action = '') =>
  /approv|accept/i.test(action)
    ? styles.timelineDotGood
    : /return|sent back/i.test(action)
      ? styles.timelineDotWarn
      : /submit|forward/i.test(action)
        ? styles.timelineDotSubmit
        : '';

/**
 * Collapsible Version History accordion for plans with >= 2 versions.
 */
export function MobileVersionHistoryCard({ pcId }) {
  const [versions, setVersions] = useState(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!pcId) return undefined;
    let on = true;
    setVersions(null);
    fetchJson(`/api/assignments/offering/${pcId}/history`)
      .then((body) => {
        if (on) setVersions(Array.isArray(body?.versions) ? body.versions : null);
      })
      .catch(() => {
        if (on) setVersions(null);
      });
    return () => {
      on = false;
    };
  }, [pcId]);

  if (!versions || versions.length < 2) return null;

  return (
    <div className={styles.accordionCard}>
      <button
        type="button"
        className={styles.accordionTrigger}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className={styles.accordionTriggerLeft}>
          <History size={17} color="var(--m-ink-muted)" aria-hidden="true" />
          <span>Version history · {versions.length} versions</span>
        </span>
        {open ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
      </button>

      {open && (
        <div className={styles.accordionBody}>
          {versions.map((version) => (
            <div
              key={version.id}
              style={{
                padding: 12,
                borderRadius: 'var(--m-radius-md)',
                border: '1px solid var(--m-border)',
                background: 'var(--m-canvas)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div className={styles.pillRow}>
                <strong style={{ fontSize: 14, color: 'var(--m-ink)' }}>
                  {version.revision ? `Revision ${version.revision}` : 'Working version'}
                </strong>
                <span style={{ fontSize: 12.5, color: 'var(--m-ink-muted)' }}>
                  {version.schoolYear} · {version.semester} sem
                </span>
                {version.current && (
                  <span className={`${styles.pill} ${styles.pillPending}`}>This one</span>
                )}
                {version.approvedAt && (
                  <span className={`${styles.pill} ${styles.pillApproved}`}>
                    Approved {shortDate(version.approvedAt)}
                  </span>
                )}
                {version.carriedFrom && (
                  <span className={`${styles.pill} ${styles.pillNeutral}`}>Carried over</span>
                )}
              </div>

              {version.events?.length > 0 ? (
                <ol className={styles.timelineList}>
                  {version.events.map((ev, idx) => (
                    <li key={idx} className={styles.timelineItem}>
                      <span className={`${styles.timelineDot} ${toneOf(ev.action)}`} aria-hidden="true" />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 600, color: 'var(--m-ink)' }}>{ev.action}</div>
                        <div style={{ fontSize: 12.5, color: 'var(--m-ink-muted)' }}>
                          {ev.who || 'Someone'} ({ev.role}) · {whenDateTime(ev.at)}
                        </div>
                        {ev.note && (
                          <div style={{ fontSize: 13, color: 'var(--m-ink-soft)', marginTop: 3, fontStyle: 'italic' }}>
                            &ldquo;{ev.note}&rdquo;
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <span style={{ fontSize: 13, color: 'var(--m-ink-muted)' }}>No actions yet.</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Collapsible Earlier Consultant Suggestions accordion.
 */
export function MobileEarlierConsultantNotesCard({ pcId }) {
  const [versions, setVersions] = useState([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!pcId) return undefined;
    let on = true;
    setVersions([]);
    fetchJson(`/api/comments/earlier-consultant/${pcId}`)
      .then((body) => {
        if (on) setVersions(Array.isArray(body?.versions) ? body.versions : []);
      })
      .catch(() => {
        if (on) setVersions([]);
      });
    return () => {
      on = false;
    };
  }, [pcId]);

  if (versions.length === 0) return null;
  const total = versions.reduce((sum, v) => sum + (v.comments?.length || 0), 0);

  return (
    <div className={styles.accordionCard}>
      <button
        type="button"
        className={styles.accordionTrigger}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className={styles.accordionTriggerLeft}>
          <MessageSquare size={17} color="var(--m-ink-muted)" aria-hidden="true" />
          <span>Earlier consultant suggestions · {total}</span>
        </span>
        {open ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
      </button>

      {open && (
        <div className={styles.accordionBody}>
          <div style={{ fontSize: 13, color: 'var(--m-ink-muted)' }}>
            For reference only; not part of the approval.
          </div>
          {versions.map((version) => (
            <div key={version.offeringId} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--m-ink-soft)' }}>
                {version.schoolYear} · {version.semester} sem · rev {version.revision || 'in progress'}
              </div>
              {version.comments.map((c) => (
                <div key={c.id} className={styles.commentQuoteBox}>
                  {c.message}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const REF_CATEGORIES = [
  { key: 'Textbook', short: 'Textbooks', prefix: 'TB', Icon: BookOpen },
  { key: 'Open Educational Resources', short: 'OER', prefix: 'OE', Icon: Unlock },
  { key: 'Online Resources', short: 'Online', prefix: 'OR', Icon: Globe },
];

/**
 * Review Studio References Summary section with Outdated warnings (recency policy),
 * comment count pills, and flash highlight support for "Show in plan".
 */
export function MobileReviewReferencesSection({
  references = [],
  loading = false,
  comments = [],
  flashRefTitle = '',
}) {
  const [activeCat, setActiveCat] = useState('Textbook');

  const recencyYears = getCatalogSettings().recencyYears;
  const currentYear = new Date().getFullYear();

  const normalizeCat = (rawType) => {
    const t = String(rawType || '').trim().toLowerCase();
    if (!t || t.includes('textbook')) return 'Textbook';
    if (t.includes('oer') || t.includes('open')) return 'Open Educational Resources';
    if (t.includes('online')) return 'Online Resources';
    return 'Online Resources';
  };

  const grouped = REF_CATEGORIES.map((cat) => ({
    ...cat,
    items: references.filter((r) => normalizeCat(r.type) === cat.key),
  }));

  // Auto-switch if flashRefTitle belongs to another category
  useEffect(() => {
    if (!flashRefTitle) return;
    const target = references.find(
      (r) => String(r.title || '').trim().toLowerCase() === flashRefTitle.trim().toLowerCase()
    );
    if (target) setActiveCat(normalizeCat(target.type));
  }, [flashRefTitle, references]);

  const countOpenCommentsFor = (title) => {
    const needle = String(title || '').trim().toLowerCase();
    if (!needle) return 0;
    return comments.filter((c) => {
      if (c.resolved) return false;
      const details = Array.isArray(c.coverageDetail)
        ? c.coverageDetail
        : c.coverageDetail
          ? [c.coverageDetail]
          : [];
      return details.some((d) => String(d || '').toLowerCase().includes(needle));
    }).length;
  };

  if (loading) return <MCardSkeleton count={3} label="Loading references…" />;

  const activeGroup = grouped.find((g) => g.key === activeCat) || grouped[0];

  return (
    <div className={styles.pageStack}>
      <div className={styles.segmentedBar} role="tablist" aria-label="Reference category">
        {grouped.map((g) => (
          <button
            key={g.key}
            type="button"
            role="tab"
            aria-selected={activeCat === g.key}
            className={`${styles.segTab} ${activeCat === g.key ? styles.segTabActive : ''}`}
            onClick={() => setActiveCat(g.key)}
          >
            <span>{g.short}</span>
            <span className={styles.segBadge}>{g.items.length}</span>
          </button>
        ))}
      </div>

      {activeGroup.items.length === 0 ? (
        <div className={styles.emptyBox}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <Inbox size={22} />
          </span>
          <h3 className={styles.emptyTitle}>No {activeGroup.short.toLowerCase()} listed</h3>
          <p className={styles.emptyHint}>
            No references under {activeGroup.key} are attached to this learning plan.
          </p>
        </div>
      ) : (
        <div className={styles.cardGrid}>
          {activeGroup.items.map((ref, idx) => {
            const outdated = isReferenceDeprecated(ref, currentYear, recencyYears);
            const openComments = countOpenCommentsFor(ref.title);
            const isFlashed =
              Boolean(flashRefTitle) &&
              String(ref.title || '').trim().toLowerCase() === flashRefTitle.trim().toLowerCase();
            return (
              <article
                key={ref.id || `${activeGroup.prefix}-${idx}`}
                className={`${styles.card} ${isFlashed ? styles.flashCard : ''}`}
              >
                <div className={styles.pillRow}>
                  <span className={`${styles.pill} ${styles.pillNeutral}`}>
                    {activeGroup.prefix}
                    {idx + 1}
                  </span>
                  {ref.year && ref.year !== '-' && (
                    <span className={`${styles.pill} ${styles.pillNeutral}`}>{ref.year}</span>
                  )}
                  {outdated && (
                    <span className={`${styles.pill} ${styles.pillDanger}`}>
                      <AlertTriangle size={12} aria-hidden="true" />
                      Outdated
                    </span>
                  )}
                  {openComments > 0 && (
                    <span className={`${styles.pill} ${styles.pillReturned}`}>
                      {openComments} open comment{openComments === 1 ? '' : 's'}
                    </span>
                  )}
                </div>

                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--m-ink)', lineHeight: 1.4, overflowWrap: 'anywhere' }}>
                  {ref.title || 'Untitled reference'}
                </div>

                {(ref.authors || ref.publisher) && (
                  <div style={{ fontSize: 13.5, color: 'var(--m-ink-muted)', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
                    {[ref.authors && ref.authors !== 'N/A' ? ref.authors : null, ref.publisher]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}

                {ref.link && /^https?:\/\//i.test(ref.link) && (
                  <a
                    href={ref.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                    style={{ alignSelf: 'flex-start', textDecoration: 'none' }}
                  >
                    <ExternalLink size={14} aria-hidden="true" />
                    <span>Open link</span>
                  </a>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
