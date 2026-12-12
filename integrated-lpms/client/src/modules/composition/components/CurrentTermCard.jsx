import React, { useState, useRef, useEffect } from 'react';
import { Calendar, RotateCw, CheckCircle, Clock, AlertTriangle, Bookmark } from 'react-feather';
import styles from '../styles/Dashboard.module.sass';
import { TermCardSkeleton } from './LoadingSkeleton.jsx';
import { fmtDate, formatSemester } from '../services/periodLabel.js';
import { shortDate } from '../../../shared/table/DataTable.jsx';
import {
    manilaToday,
    termWeeks,
    termProgress,
    progressText,
    calendarRows,
    nextCalendarDate,
    calendarChecks,
    termDeadlines,
} from '../services/termCalendar.js';

const PinnedDeadlinesList = ({ deadlines, compact = false }) => {
    return (
        <div className={compact ? styles.pinnedDeadlinesFront : styles.pinnedDeadlinesBack}>
            <div className={styles.pinnedDeadlinesHeader}>
                <div className={styles.pinnedDeadlinesTitle}>
                    <Bookmark size={12} className={styles.pinnedIcon} />
                    <span>Pinned Deadlines</span>
                </div>
            </div>

            <div className={styles.pinnedDeadlinesRows}>
                {deadlines.map((dl) => (
                    <div
                        key={dl.key}
                        className={styles.pinnedDeadlineRow}
                        title={dl.day ? `${dl.label} — ${fmtDate(dl.day)}` : `${dl.label} (not set yet)`}
                    >
                        <span className={styles.pinnedDeadlineLabel}>{dl.shortLabel}</span>
                        <span className={styles.pinnedDeadlineRight}>
                            {dl.day ? (
                                <>
                                    <span className={styles.pinnedDeadlineDate}>{shortDate(dl.day)}</span>
                                    <span className={styles.pinnedDeadlineHint}>({dl.hint.toLowerCase()})</span>
                                </>
                            ) : (
                                <span className={styles.unsetItalic}>Not set</span>
                            )}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
};

const CurrentTermCard = ({ term, loading }) => {
    const [isFlipped, setIsFlipped] = useState(false);
    const [settledBack, setSettledBack] = useState(false);
    const [restoringFlip, setRestoringFlip] = useState(false);
    const [animatedHeight, setAnimatedHeight] = useState(null);
    const frontRef = useRef(null);
    const frontHeightRef = useRef(null);
    const today = manilaToday();

    const isStackedViewport = () => typeof window !== 'undefined' && window.innerWidth <= 1024;
    const getStackedBackHeight = (frontH) => {
        const base = frontH || 460;
        const cap = typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.75) : 540;
        return Math.max(base, Math.min(540, cap));
    };

    const handleShowCalendar = () => {
        setRestoringFlip(false);
        setSettledBack(false);

        if (isStackedViewport()) {
            const startH = frontRef.current?.offsetHeight || frontHeightRef.current || 460;
            frontHeightRef.current = startH;
            const targetH = getStackedBackHeight(startH);
            setAnimatedHeight(startH);
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    setAnimatedHeight(targetH);
                    setIsFlipped(true);
                });
            });
            return;
        }

        setAnimatedHeight(null);
        setIsFlipped(true);
    };

    const handleBackToTerm = () => {
        const stacked = isStackedViewport();
        const targetFrontH = frontHeightRef.current || 460;

        if (settledBack) {
            // Instantly re-engage 3D rotateY(180deg) with transition disabled for 1 frame,
            // then animate both the 180deg -> 0deg flip and height shrink together smoothly.
            setRestoringFlip(true);
            setSettledBack(false);
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    setRestoringFlip(false);
                    setIsFlipped(false);
                    setAnimatedHeight(stacked ? targetFrontH : null);
                });
            });
        } else {
            setIsFlipped(false);
            setAnimatedHeight(stacked && animatedHeight !== null ? targetFrontH : null);
        }
    };

    useEffect(() => {
        if (!isFlipped) {
            setSettledBack(false);
            if (animatedHeight === null) return undefined;
            const releaseTimer = setTimeout(() => setAnimatedHeight(null), 620);
            return () => clearTimeout(releaseTimer);
        }
        const timer = setTimeout(() => setSettledBack(true), 620);
        return () => clearTimeout(timer);
    }, [isFlipped]);

    useEffect(() => {
        const onResize = () => {
            if (!isStackedViewport()) {
                setAnimatedHeight(null);
            } else if (isFlipped) {
                setAnimatedHeight(getStackedBackHeight(frontHeightRef.current));
            }
        };
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [isFlipped]);

    if (loading) {
        return (
            <div className={styles.flipCardContainer}>
                <TermCardSkeleton />
            </div>
        );
    }

    if (!term) {
        return (
            <div className={styles.termCardLoading}>
                <div className={styles.noTermTitle}>No active term</div>
                <div className={styles.noTermSub}>No current academic term set.</div>
            </div>
        );
    }

    const weeksCount = termWeeks(term);
    const progress = termProgress(term, today);
    const pText = progressText(progress);
    const pct = progress ? Math.round(progress.ratio * 100) : 0;
    const nextDate = nextCalendarDate(term, today);
    const rows = calendarRows(term, today);
    const checks = calendarChecks(term);
    const deadlines = termDeadlines(term, today);

    // Days left label for badge
    const daysLeftText = progress?.daysLeft != null
        ? (progress.daysLeft === 0 ? 'Last day' : `${progress.daysLeft} days left`)
        : (pText?.rest || null);

    return (
        <div className={styles.flipCardContainer}>
            <div
                className={`${styles.flipCardInner} ${isFlipped ? styles.isFlipped : ''} ${settledBack ? styles.settledBack : ''} ${restoringFlip ? styles.restoringFlip : ''} ${animatedHeight !== null ? styles.hasAnimatedHeight : ''}`}
                style={animatedHeight !== null ? { height: `${animatedHeight}px` } : undefined}
            >
                {/* ════════════ FRONT FACE: CURRENT TERM ════════════ */}
                <div ref={frontRef} className={`${styles.cardFace} ${styles.cardFront}`} aria-hidden={isFlipped}>
                    {/* Desk Calendar Binder Rings & Punch Holes */}
                    <div className={styles.binderRingLeft} />
                    <div className={styles.binderHoleLeft} />
                    <div className={styles.binderRingRight} />
                    <div className={styles.binderHoleRight} />

                    {/* Top Calendar Header Strip */}
                    <div className={styles.calendarHeaderStrip}>
                        <div className={styles.headerTitleGroup}>
                            <Calendar size={14} className={styles.headerCalendarIcon} />
                            <span className={styles.headerTitle}>Current Term</span>
                        </div>
                        {term.status === 'Active' && (
                            <div className={styles.activePill}>
                                <span className={styles.activeDot} />
                                <span>Active</span>
                            </div>
                        )}
                    </div>

                    {/* Front Face Body with Dot-Grid Texture */}
                    <div className={styles.frontBody}>
                        <div className={styles.centerpiece}>
                            <div className={styles.termYear}>{term.school_year}</div>
                            <div className={styles.semesterPill}>
                                {formatSemester(term.semester)}
                            </div>
                        </div>

                        <div className={styles.frontBottom}>
                            {/* Pinned Learning Plan & TOS Deadlines (grey & clean, matching Upcoming Milestone) */}
                            <PinnedDeadlinesList deadlines={deadlines} compact />

                            {nextDate && (
                                <div className={styles.nextMilestoneBox}>
                                    <div className={styles.nextMilestoneEyebrow}>
                                        <Clock size={12} />
                                        <span>{nextDate.isDeadline ? 'Upcoming Deadline' : 'Upcoming Milestone'}</span>
                                    </div>
                                    <div className={styles.nextMilestoneText}>
                                        Next: <strong>{nextDate.label}</strong> · {fmtDate(nextDate.day)}{' '}
                                        <span className={styles.nextHint}>({nextDate.hint})</span>
                                    </div>
                                </div>
                            )}

                            <button
                                type="button"
                                className={styles.flipBtnFront}
                                onClick={handleShowCalendar}
                                title="View School Calendar"
                                aria-label="View School Calendar"
                            >
                                <RotateCw size={14} className={styles.flipIcon} />
                                <span>View School Calendar</span>
                            </button>
                        </div>
                    </div>
                </div>

                {/* ════════════ BACK FACE: SCHOOL CALENDAR ════════════ */}
                <div className={`${styles.cardFace} ${styles.cardBack}`} aria-hidden={!isFlipped}>
                    {/* Desk Calendar Binder Rings & Punch Holes */}
                    <div className={styles.binderRingLeft} />
                    <div className={styles.binderHoleLeft} />
                    <div className={styles.binderRingRight} />
                    <div className={styles.binderHoleRight} />

                    {/* Top Header Strip */}
                    <div className={styles.calendarHeaderStrip}>
                        <div className={styles.headerTitleGroup}>
                            <Calendar size={14} className={styles.headerCalendarIcon} />
                            <span className={styles.headerTitle}>School Calendar</span>
                        </div>
                        <span className={styles.backTermBadge}>{term.school_year}</span>
                    </div>

                    {/* Pinned Deadlines Strip (stays pinned above scrollable area) */}
                    <div className={styles.pinnedDeadlinesSlot}>
                        <PinnedDeadlinesList deadlines={deadlines} />
                    </div>

                    {/* Back Face Scrollable Content */}
                    <div className={styles.calendarScrollArea}>
                        {/* Term Progress & Duration Summary Card */}
                        <div className={styles.progressSummaryCard}>
                            <div className={styles.progressHeaderRow}>
                                <span className={styles.progressWeekText}>
                                    {pText?.strong || (progress?.week ? `Week ${progress.week} of ${progress.weeks}` : 'Term Progress')}
                                </span>
                                {daysLeftText && (
                                    <span className={styles.daysLeftBadge}>
                                        {daysLeftText}
                                    </span>
                                )}
                            </div>

                            <div
                                className={styles.progressBarOuter}
                                role="progressbar"
                                aria-valuenow={pct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                            >
                                <div className={styles.progressBarInner} style={{ width: `${pct}%` }} />
                            </div>

                            <div className={styles.summaryHairline} />

                            <div className={styles.durationRow}>
                                <div className={styles.durationLabel}>
                                    <Calendar size={12} />
                                    <span>Semester Duration</span>
                                </div>
                                <div className={styles.durationValue}>
                                    {fmtDate(term.start_date)} &nbsp;—&nbsp; {fmtDate(term.end_date)}
                                    {weeksCount != null && (
                                        <span className={styles.durationWeeks}> · {weeksCount} weeks</span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Milestone Timeline (with clean inline deadline entries) */}
                        <div className={styles.timelineSection}>
                            <ol aria-label="School calendar milestones" className={styles.milestoneList}>
                                {rows.map((r, i) => {
                                    const isNext = r.state === 'next';
                                    const isDone = r.state === 'done';
                                    const isUnset = r.state === 'unset';
                                    const isUpcoming = r.state === 'upcoming';
                                    const isDeadline = Boolean(r.isDeadline);
                                    const isLast = i === rows.length - 1;

                                    if (isNext) {
                                        return (
                                            <li key={r.key} className={styles.milestoneItemStandout}>
                                                {!isLast && <span aria-hidden="true" className={styles.milestoneConnector} />}
                                                <div className={styles.milestoneMarkerCol}>
                                                    <span className={styles.nextDotPulse} />
                                                </div>
                                                <div className={styles.standoutCard}>
                                                    <div className={styles.standoutHeader}>
                                                        <span className={styles.standoutLabel}>
                                                            {isDeadline && <Bookmark size={12} className={styles.inlineDeadlineIcon} />}
                                                            {r.label}
                                                        </span>
                                                        <span className={styles.standoutNextBadge}>Next</span>
                                                    </div>
                                                    <div className={styles.standoutDateRow}>
                                                        <strong>{fmtDate(r.day)}</strong>
                                                        {r.hint && (
                                                            <span className={styles.standoutHint}> · {r.hint}</span>
                                                        )}
                                                    </div>
                                                </div>
                                            </li>
                                        );
                                    }

                                    if (isDeadline) {
                                        return (
                                            <li
                                                key={r.key}
                                                className={`${styles.milestoneItem} ${styles.milestoneItemDeadline} ${isDone ? styles.milestoneDone : ''}`}
                                            >
                                                {!isLast && <span aria-hidden="true" className={styles.milestoneConnector} />}
                                                <div className={styles.milestoneMarkerCol}>
                                                    {isDone ? (
                                                        <CheckCircle size={15} className={styles.doneCheckIcon} />
                                                    ) : (
                                                        <span className={styles.deadlineMarkerDot} />
                                                    )}
                                                </div>
                                                <div className={`${styles.deadlineTimelineCard} ${isDone ? styles.deadlineTimelineCardDone : ''}`}>
                                                    <div className={styles.deadlineTimelineHeader}>
                                                        <span className={styles.deadlineTimelineLabel}>
                                                            <Bookmark size={11} className={styles.inlineDeadlineIcon} />
                                                            {r.label}
                                                        </span>
                                                        <span className={`${styles.deadlineTag} ${isDone ? styles.deadlineTagDone : ''}`}>
                                                            {isDone ? 'Done' : 'Deadline'}
                                                        </span>
                                                    </div>
                                                    <div className={styles.deadlineTimelineDate}>
                                                        <strong>{fmtDate(r.day)}</strong>
                                                        {isUpcoming && r.hint && (
                                                            <span className={styles.timelineHint}> ({r.hint})</span>
                                                        )}
                                                    </div>
                                                </div>
                                            </li>
                                        );
                                    }

                                    return (
                                        <li
                                            key={r.key}
                                            className={`${styles.milestoneItem} ${isDone ? styles.milestoneDone : ''}`}
                                        >
                                            {!isLast && <span aria-hidden="true" className={styles.milestoneConnector} />}
                                            <div className={styles.milestoneMarkerCol}>
                                                {isDone ? (
                                                    <CheckCircle size={15} className={styles.doneCheckIcon} />
                                                ) : (
                                                    <span className={styles.milestoneDot} />
                                                )}
                                            </div>
                                            <div className={styles.milestoneBody}>
                                                <div className={styles.milestoneTextCol}>
                                                    <span className={styles.milestoneLabel}>{r.label}</span>
                                                    {isUnset ? (
                                                        <span className={styles.unsetItalic}>Not set</span>
                                                    ) : (
                                                        <span className={styles.milestoneDateText}>
                                                            {fmtDate(r.day)}
                                                            {isUpcoming && r.hint && (
                                                                <span className={styles.timelineHint}> ({r.hint})</span>
                                                            )}
                                                        </span>
                                                    )}
                                                </div>
                                                {isDone && <span className={styles.doneTag}>Done</span>}
                                            </div>
                                        </li>
                                    );
                                })}
                            </ol>
                        </div>

                        {/* Calendar warning checks if any */}
                        {checks.length > 0 && (
                            <div role="note" className={styles.calendarChecksNote}>
                                <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                                <div>
                                    {checks.map((l) => (
                                        <div key={l}>{l}</div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Fixed Bottom Footer — keeps Back to Term in exact same bottom position as View School Calendar */}
                    <div className={styles.backBottom}>
                        <button
                            type="button"
                            className={styles.flipBtnBack}
                            onClick={handleBackToTerm}
                            title="Back to Term"
                            aria-label="Back to Term"
                        >
                            <RotateCw size={14} className={styles.flipIcon} />
                            <span>Back to Term</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default CurrentTermCard;
