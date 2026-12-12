/**
 * Term calendar calculations and helpers for the Instructor Current Term / School Calendar card.
 * Uses Asia/Manila date for timezone consistency.
 *
 * Includes computed instructor submission deadlines derived from VPAA school calendar dates:
 *   - Learning Plan Deadline: 1 week (7 days) before Start of classes (`classes_start`)
 *   - Midterm TOS Deadline:   1 week (7 days) before Midterm exam (`midterm_exam`)
 *   - Final TOS Deadline:     1 week (7 days) before Final exam (`final_exam`)
 */
import { CALENDAR_ORDER } from './schoolCalendar.js';
import {
    manilaToday as sharedManilaToday,
    deriveLearningPlanDeadline,
    deriveTosDeadline,
} from '../../../shared/deadlines.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Today in Manila as 'YYYY-MM-DD'. */
export const manilaToday = sharedManilaToday;

const dayOf = (v) => (v ? String(v).slice(0, 10) : '');
const toUtc = (day) => {
    const [y, m, d] = day.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
};

/** Whole days between two 'YYYY-MM-DD' dates. */
export const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / DAY_MS);

const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

/** "today", "tomorrow", "in 12 days", or "done" for a past day. */
export const relativeHint = (day, today) => {
    const n = daysBetween(today, day);
    if (n === 0) return 'today';
    if (n === 1) return 'tomorrow';
    if (n > 1) return 'in ' + n + ' days';
    return 'done';
};

/** Countdown/status hint specifically for pinned deadlines. */
export const deadlineHint = (day, today) => {
    if (!day) return 'Not set';
    const n = daysBetween(today, day);
    if (n === 0) return 'Due today';
    if (n === 1) return 'Tomorrow';
    if (n > 1) return `In ${n} days`;
    if (n === -1) return '1 day past';
    return `${-n} days past`;
};

/** The five VPAA milestone rows on the timeline. */
export const CALENDAR_ROWS = Object.freeze(
    CALENDAR_ORDER.filter((c) => c.key !== 'start_date' && c.key !== 'end_date')
);

/**
 * Computed instructor deadlines pinned in the School Calendar block.
 * Each item: { key, shortLabel, label, anchorKey, anchorNote, day, state, hint, isDeadline }
 * where state is 'unset' | 'past' | 'today' | 'soon' | 'upcoming'.
 */
export const termDeadlines = (term, today) => {
    const lpDay = deriveLearningPlanDeadline(term).deadlineDate || '';
    const midDay = deriveTosDeadline(term, 'Midterm').deadlineDate || '';
    const finDay = deriveTosDeadline(term, 'Finals').deadlineDate || '';

    const defs = [
        {
            key: 'lp_deadline',
            shortLabel: 'Learning Plan',
            label: 'Learning Plan Submission Deadline',
            anchorKey: 'classes_start',
            anchorNote: 'Submit 1 wk before classes',
            day: lpDay,
        },
        {
            key: 'midterm_tos_deadline',
            shortLabel: 'Midterm TOS',
            label: 'Midterm TOS Deadline',
            anchorKey: 'midterm_exam',
            anchorNote: '1 wk before Midterm',
            day: midDay,
        },
        {
            key: 'final_tos_deadline',
            shortLabel: 'Final TOS',
            label: 'Final TOS Deadline',
            anchorKey: 'final_exam',
            anchorNote: '1 wk before Finals',
            day: finDay,
        },
    ];

    return defs.map((def) => {
        if (!def.day) {
            return { ...def, state: 'unset', hint: 'Not set', isDeadline: true };
        }
        const diff = daysBetween(today, def.day);
        let state = 'upcoming';
        if (diff < 0) state = 'past';
        else if (diff === 0) state = 'today';
        else if (diff <= 7) state = 'soon';
        return {
            ...def,
            state,
            hint: deadlineHint(def.day, today),
            isDeadline: true,
        };
    });
};

/** Teaching weeks: from Start of classes (or start of semester) to End of semester. */
export const termWeeks = (term) => {
    const from = dayOf(term && (term.classes_start || term.start_date));
    const end = dayOf(term && term.end_date);
    if (!from || !end || end < from) return null;
    return Math.max(1, Math.ceil(daysBetween(from, end) / 7));
};

/**
 * Semester progress summary:
 *   { phase: 'before'|'preclass'|'running'|'ended', week, weeks, daysLeft, ratio }
 */
export const termProgress = (term, today) => {
    const start = dayOf(term && term.start_date);
    const end = dayOf(term && term.end_date);
    if (!start || !end || end < start) return null;
    const span = Math.max(1, daysBetween(start, end));
    const ratio = Math.min(1, Math.max(0, daysBetween(start, today) / span));
    if (today < start) return { phase: 'before', days: daysBetween(today, start), ratio: 0 };
    if (today > end) return { phase: 'ended', ratio: 1 };
    const daysLeft = daysBetween(today, end);
    const classes = dayOf(term.classes_start);
    if (classes && today < classes) {
        return { phase: 'preclass', days: daysBetween(today, classes), daysLeft, ratio };
    }
    const from = classes || start;
    const weeks = termWeeks(term);
    const week = Math.min(weeks, Math.floor(daysBetween(from, today) / 7) + 1);
    return { phase: 'running', week, weeks, daysLeft, ratio };
};

export const progressText = (p) => {
    if (!p) return null;
    if (p.phase === 'before') {
        return { strong: p.days === 1 ? 'Starts tomorrow' : 'Starts in ' + plural(p.days, 'day') };
    }
    if (p.phase === 'ended') return { strong: 'Ended', rest: 'closes automatically' };
    const left = p.daysLeft === 0 ? 'last day' : plural(p.daysLeft, 'day') + ' left';
    if (p.phase === 'preclass') {
        return {
            strong: p.days === 1 ? 'Classes start tomorrow' : 'Classes start in ' + plural(p.days, 'day'),
            rest: left,
        };
    }
    return { strong: 'Week ' + p.week + ' of ' + p.weeks, rest: left };
};

/**
 * The instructor timeline rows, interleaving computed deadlines right before their anchor dates.
 * Each has: { key, label, day, state, hint, isDeadline?, anchorNote? }
 * where state is 'unset' | 'done' | 'next' | 'upcoming'.
 */
export const calendarRows = (term, today) => {
    const deadlinesByAnchor = new Map();
    for (const dl of termDeadlines(term, today)) {
        if (dl.day) deadlinesByAnchor.set(dl.anchorKey, dl);
    }

    const rawEntries = [];
    for (const { key, label } of CALENDAR_ROWS) {
        const dl = deadlinesByAnchor.get(key);
        if (dl) {
            rawEntries.push({
                key: dl.key,
                label: dl.label,
                day: dl.day,
                isDeadline: true,
                anchorNote: dl.anchorNote,
            });
        }
        rawEntries.push({
            key,
            label,
            day: dayOf(term && term[key]),
            isDeadline: false,
        });
    }

    let nextTaken = false;
    return rawEntries.map((entry) => {
        if (!entry.day) {
            return { ...entry, state: 'unset', hint: '' };
        }
        let state = 'upcoming';
        if (entry.day < today) state = 'done';
        else if (!nextTaken) {
            state = 'next';
            nextTaken = true;
        }
        return {
            ...entry,
            state,
            hint: relativeHint(entry.day, today),
        };
    });
};

export const nextCalendarDate = (term, today) =>
    calendarRows(term, today).find((r) => r.state === 'next') || null;

const PLAIN_LABEL = {
    start_date: 'the start of the semester',
    end_date: 'the end of the semester',
};
const sentenceLabel = (c) => PLAIN_LABEL[c.key] || c.label;

export const calendarChecks = (term) => {
    const lines = [];
    const missing = CALENDAR_ROWS.filter(({ key }) => !dayOf(term && term[key])).map((c) => c.label);
    if (missing.length === 1) lines.push(missing[0] + " isn't set.");
    else if (missing.length > 1) lines.push('Not set: ' + missing.join(', ') + '.');

    let prev = null;
    for (const c of CALENDAR_ORDER) {
        const day = dayOf(term && term[c.key]);
        if (!day) continue;
        if (prev && day < prev.day) {
            const first = sentenceLabel(prev.c);
            lines.push(first.charAt(0).toUpperCase() + first.slice(1) + ' is after ' + sentenceLabel(c) + '.');
            break;
        }
        prev = { day, c };
    }
    return lines;
};
