import { api } from '../../../shared/api.js';
import {
  deriveLearningPlanDeadline,
  deriveTosDeadline,
  manilaToday,
  toManilaDay,
} from '../../../shared/deadlines.js';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function parseDateParts(raw) {
  const day = toManilaDay(raw);
  if (!day) return null;
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return null;
  return { y, m, d };
}

export function formatShortDate(raw) {
  const p = parseDateParts(raw);
  if (!p) return null;
  return `${MONTHS_SHORT[p.m - 1]} ${String(p.d).padStart(2, '0')}, ${p.y}`;
}

export function formatMonthDay(raw) {
  const p = parseDateParts(raw);
  if (!p) return null;
  return `${MONTHS_SHORT[p.m - 1]} ${p.d}`;
}

export function formatLongDate(raw) {
  const p = parseDateParts(raw);
  if (!p) return null;
  return `${MONTHS_LONG[p.m - 1]} ${p.d}, ${p.y}`;
}

export function formatSchoolYear(sy) {
  const s = String(sy || '').trim();
  if (!s) return '';
  return s.replace(/\s*[-–—]\s*/, '–');
}

export function formatSemester(sem) {
  const s = String(sem || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (low === '1' || low === '1st' || low.startsWith('first') || low.startsWith('1st')) return '1st Semester';
  if (low === '2' || low === '2nd' || low.startsWith('second') || low.startsWith('2nd')) return '2nd Semester';
  if (low === '3' || low.includes('summer') || low.includes('midyear')) return 'Summer';
  return s;
}

// Stale-while-revalidate module cache shared across all mobile auth routes
let cachedPeriod = undefined;
let inflightPromise = null;

export function getCachedTermPeriod() {
  return cachedPeriod;
}

export function fetchCurrentPeriodCached({ revalidate = false } = {}) {
  if (!revalidate && cachedPeriod !== undefined && !inflightPromise) {
    return Promise.resolve(cachedPeriod);
  }
  if (!inflightPromise) {
    inflightPromise = api
      .get('/api/academic-periods/current')
      .then((data) => {
        cachedPeriod = data || null;
        return cachedPeriod;
      })
      .catch(() => (cachedPeriod !== undefined ? cachedPeriod : null))
      .finally(() => {
        inflightPromise = null;
      });
  }
  return inflightPromise;
}

export function prefetchCurrentPeriod() {
  fetchCurrentPeriodCached({ revalidate: true });
}

function computeTermProgress(term) {
  const startStr = toManilaDay(term?.start_date) || toManilaDay(term?.classes_start);
  const endStr = toManilaDay(term?.end_date);
  if (!startStr || !endStr) return { percent: 12, label: '' };

  const startMs = Date.parse(`${startStr}T00:00:00Z`);
  const endMs = Date.parse(`${endStr}T00:00:00Z`);
  const todayMs = Date.parse(`${manilaToday()}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return { percent: 12, label: '' };
  }

  const totalDays = Math.max(1, Math.round((endMs - startMs) / 86400000));
  const elapsedDays = Math.max(0, Math.min(totalDays, Math.round((todayMs - startMs) / 86400000)));
  const totalWeeks = Math.max(1, Math.ceil(totalDays / 7));
  const currentWeek = Math.max(1, Math.min(totalWeeks, Math.floor(elapsedDays / 7) + 1));
  const percent = Math.max(10, Math.min(100, Math.round((elapsedDays / totalDays) * 100)));
  return { percent, label: `Week ${currentWeek} of ${totalWeeks}` };
}

function resolveDeliverables(term) {
  if (!term) return [];
  const items = Array.isArray(term.deadlines?.items) ? term.deadlines.items : [];
  const byKey = new Map(items.map((it) => [it.item, it]));

  const lpDue = byKey.get('learning_plan')?.due_date || deriveLearningPlanDeadline(term).deadlineDate;
  const midtermDue = byKey.get('tos_midterm')?.due_date || deriveTosDeadline(term, 'Midterm').deadlineDate;
  const finalDue = byKey.get('tos_final')?.due_date || deriveTosDeadline(term, 'Finals').deadlineDate;

  return [
    { key: 'learning_plan', name: 'Learning Plan', dueDate: lpDue, formattedDue: formatShortDate(lpDue) },
    { key: 'tos_midterm', name: 'Midterm TOS', dueDate: midtermDue, formattedDue: formatShortDate(midtermDue) },
    { key: 'tos_final', name: 'Final TOS', dueDate: finalDue, formattedDue: formatShortDate(finalDue) },
  ];
}

function resolveExams(term) {
  if (!term) return [];
  const today = manilaToday();
  const list = [
    { key: 'prelim', name: 'Prelim', date: term.prelim_exam },
    { key: 'midterm', name: 'Midterm', date: term.midterm_exam },
    { key: 'semifinal', name: 'Semi-Final', date: term.semifinal_exam },
    { key: 'final', name: 'Final', date: term.final_exam },
  ]
    .map((ex) => ({
      ...ex,
      day: toManilaDay(ex.date),
      shortDate: formatMonthDay(ex.date),
      fullDate: formatShortDate(ex.date),
    }))
    .filter((ex) => Boolean(ex.day && ex.shortDate));

  const nextIdx = list.findIndex((ex) => ex.day >= today);
  return list.map((ex, idx) => ({
    ...ex,
    state: idx === nextIdx ? 'next' : nextIdx === -1 || idx < nextIdx ? 'past' : 'upcoming',
  }));
}

export function buildTermViewModel(term) {
  if (!term) return null;
  const isActiveTerm = Boolean(term.is_active || term.status === 'Active');
  const schoolYear = formatSchoolYear(term.school_year) || term.label || 'Academic Term';
  const semester = formatSemester(term.semester);

  const rangeStart = formatLongDate(term.start_date) || formatLongDate(term.classes_start);
  const rangeEnd = formatLongDate(term.end_date);
  let termRangeText = '';
  if (rangeStart && rangeEnd) termRangeText = `${rangeStart} — ${rangeEnd}`;
  else if (rangeStart) termRangeText = `Starts ${rangeStart}`;
  else if (rangeEnd) termRangeText = `Ends ${rangeEnd}`;

  const progress = computeTermProgress(term);
  const deliverables = resolveDeliverables(term);
  const hasAnyDeliverableDate = deliverables.some((d) => Boolean(d.dueDate));
  const exams = resolveExams(term);

  return {
    isActiveTerm,
    schoolYear,
    semester,
    termRangeText,
    progress,
    deliverables,
    hasAnyDeliverableDate,
    exams,
  };
}
