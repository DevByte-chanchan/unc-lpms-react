/**
 * Layout of the "Revisions Tracking" / "History Log" large modal (Option 4 design), shared by the
 * Learning Plan Revisions (instructor and approver) and the TOS History Log. Presentation only:
 * each caller keeps its own data loading, state and left-pane content, and passes them in.
 */
import React, { useState } from 'react';
import { ChevronDown } from 'react-feather';
import s from './RevisionsModal.module.sass';

/** Event kind → colour of its dot and badge. */
export const KINDS = ['assigned', 'submitted', 'returned', 'endorsed', 'approved', 'suggestion'];

const FILTERS = [
    { value: 'all', label: 'All' },
    { value: 'reviews', label: 'Reviews & Comments' },
    { value: 'endorsements', label: 'Endorsements & Approval' },
];

const matchesFilter = (item, filter) => {
    if (filter === 'reviews') return item.kind === 'returned' || item.kind === 'suggestion' || (item.comments || []).length > 0;
    if (filter === 'endorsements') return item.kind === 'endorsed' || item.kind === 'approved';
    return true;
};

/**
 * The whole modal.
 *   title, activeLabel (pill beside the title), sectionSelector (node), children (left content),
 *   logsTitle, logsCount, onClose, logs (node: the accordions), rootClassName (extra class on the backdrop)
 */
export function RevisionsModalShell({
    title,
    titleId,
    activeLabel,
    sectionSelector,
    children,
    logsTitle = 'Revision Logs',
    logsCount,
    onClose,
    logs,
    rootClassName = '',
    dialogRef,
}) {
    return (
        <div className={`${s.backdrop} ${rootClassName}`.trim()} onClick={onClose}>
            <div
                className={s.dialog}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                ref={dialogRef}
                onClick={(e) => e.stopPropagation()}
            >
                <div className={s.left}>
                    <div className={s.leftStickyTop}>
                        <div className={s.leftHeader}>
                            <div className={s.titleGroup}>
                                <h2 id={titleId} className={s.title}>{title}</h2>
                                {activeLabel ? <span className={s.activePill}>{activeLabel}</span> : null}
                            </div>
                        </div>
                        {sectionSelector ? <div className={s.sectionSelector}>{sectionSelector}</div> : null}
                    </div>
                    <div className={s.contentMount}>{children}</div>
                </div>

                <div className={s.right}>
                    <div className={s.rightHeader}>
                        <div className={s.rightTitleWrap}>
                            <h3 className={s.rightTitle}>{logsTitle}</h3>
                            {logsCount != null ? <span className={s.countBadge}>{logsCount}</span> : null}
                        </div>
                        <button type="button" className={s.closeBtn} onClick={onClose} aria-label={`Close ${title}`}>
                            &times;
                        </button>
                    </div>
                    {logs}
                </div>
            </div>
        </div>
    );
}

export const PaneNote = ({ children }) => <div className={s.paneNote}>{children}</div>;

/** One revision / version: a card whose header toggles its timeline. */
export function RevisionAccordion({ title, meta, status, expanded, onToggle, children }) {
    const statusKey = String(status || '').toLowerCase();
    return (
        <div className={`${s.accordion} ${expanded ? s.accordionExpanded : ''}`}>
            <button type="button" className={s.trigger} onClick={onToggle} aria-expanded={expanded}>
                <span className={s.triggerTitle}>
                    <span>{title}</span>
                    {meta ? <span className={s.triggerMeta}>{meta}</span> : null}
                    {status ? <span className={`${s.statusTag} ${s[`statusTag_${statusKey}`] || ''}`}>{status}</span> : null}
                </span>
                <ChevronDown size={16} className={s.chevron} aria-hidden="true" />
            </button>
            {expanded ? <div className={s.accordionBody}>{children}</div> : null}
        </div>
    );
}

/**
 * The filter pills and the timeline of one revision.
 *   items: [{ key, kind, actor, role, badge, desc, date, comments: [{ key, title, tag, text, header, suggestion }] }]
 * A comment may pass `header` (a node) instead of title + tag.
 */
export function RevisionTimeline({ items = [] }) {
    const [filter, setFilter] = useState('all');
    const shown = items.filter((item) => matchesFilter(item, filter));
    return (
        <>
            <div className={s.filterBar} role="group" aria-label="Filter activity">
                {FILTERS.map((f) => (
                    <button
                        key={f.value}
                        type="button"
                        className={`${s.filterPill} ${filter === f.value ? s.filterPillActive : ''}`}
                        aria-pressed={filter === f.value}
                        onClick={() => setFilter(f.value)}
                    >
                        {f.label}
                    </button>
                ))}
            </div>
            {shown.length === 0 ? (
                <PaneNote>No activity of this kind in this revision.</PaneNote>
            ) : (
                <div className={s.timeline}>
                    {shown.map((item) => (
                        <div key={item.key} className={s.logItem}>
                            <span className={`${s.dot} ${s[`dot_${item.kind}`] || ''}`} aria-hidden="true" />
                            <div className={s.logCard}>
                                <div className={s.logTop}>
                                    <div style={{ minWidth: 0 }}>
                                        <div className={s.actor}>{item.actor}</div>
                                        {item.role ? <div className={s.role}>{item.role}</div> : null}
                                    </div>
                                    {item.badge ? <span className={`${s.badge} ${s[`badge_${item.kind}`] || ''}`}>{item.badge}</span> : null}
                                </div>
                                {item.desc ? <p className={s.desc}>{item.desc}</p> : null}
                                {item.date ? <div className={s.date}>{item.date}</div> : null}
                                {(item.comments || []).length > 0 && (
                                    <div className={s.commentsDrawer}>
                                        {item.comments.map((c) => (
                                            <div key={c.key} className={`${s.commentCard} ${c.suggestion ? s.commentCardSuggestion : ''}`}>
                                                {c.header ? c.header : (
                                                    <div className={s.commentHeader}>
                                                        <span className={s.commentTitle}>{c.title}</span>
                                                        {c.tag ? <span className={`${s.commentTag} ${c.suggestion ? s.commentTagSuggestion : ''}`}>{c.tag}</span> : null}
                                                    </div>
                                                )}
                                                <blockquote className={s.commentQuote}>&ldquo;{c.text}&rdquo;</blockquote>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </>
    );
}
