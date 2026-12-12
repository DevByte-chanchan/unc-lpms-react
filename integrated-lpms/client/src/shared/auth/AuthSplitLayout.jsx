import React from 'react';
import { api } from '../api.js';
import { deriveLearningPlanDeadline, deriveTosDeadline, manilaToday, toManilaDay } from '../deadlines.js';
import styles from './Login.module.sass';

const cx = (...c) => c.filter(Boolean).join(' ');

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

function formatShortDate(raw) {
  const p = parseDateParts(raw);
  if (!p) return null;
  return `${MONTHS_SHORT[p.m - 1]} ${String(p.d).padStart(2, '0')}, ${p.y}`;
}

function formatMonthDay(raw) {
  const p = parseDateParts(raw);
  if (!p) return null;
  return `${MONTHS_SHORT[p.m - 1]} ${p.d}`;
}

function formatLongDate(raw) {
  const p = parseDateParts(raw);
  if (!p) return null;
  return `${MONTHS_LONG[p.m - 1]} ${p.d}, ${p.y}`;
}

function formatSchoolYear(sy) {
  const s = String(sy || '').trim();
  if (!s) return '';
  return s.replace(/\s*[-–—]\s*/, '–');
}

function formatSemester(sem) {
  const s = String(sem || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (low === '1' || low === '1st' || low.startsWith('first') || low.startsWith('1st')) return '1st Semester';
  if (low === '2' || low === '2nd' || low.startsWith('second') || low.startsWith('2nd')) return '2nd Semester';
  if (low === '3' || low.includes('summer') || low.includes('midyear')) return 'Summer';
  return s;
}

// Lightweight module cache so switching between /login, /forgot-password, /reset-password, etc.
// keeps the left VPAA schedule pane stable without flickering.
const CACHE_TTL_MS = 60 * 1000;
let cachedPeriod = undefined;
let cachedAt = 0;
let inflightPromise = null;

function fetchCurrentPeriodCached() {
  const now = Date.now();
  if (cachedPeriod !== undefined && now - cachedAt < CACHE_TTL_MS) {
    return Promise.resolve(cachedPeriod);
  }
  if (!inflightPromise) {
    inflightPromise = api
      .get('/api/academic-periods/current')
      .then((data) => {
        cachedPeriod = data || null;
        cachedAt = Date.now();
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
  fetchCurrentPeriodCached();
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
    {
      key: 'learning_plan',
      name: 'Learning Plan',
      dueDate: lpDue,
    },
    {
      key: 'tos_midterm',
      name: 'Midterm TOS',
      dueDate: midtermDue,
    },
    {
      key: 'tos_final',
      name: 'Final TOS',
      dueDate: finalDue,
    },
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
    state: idx === nextIdx ? 'next' : (nextIdx === -1 || idx < nextIdx ? 'past' : 'upcoming'),
  }));
}

const AuthSplitLayout = ({
  children,
  scopeClass = '',
  rightAriaLabel = 'Authentication Form',
  animateReveal = false,
}) => {
  const [term, setTerm] = React.useState(() => (cachedPeriod !== undefined ? cachedPeriod : null));
  const [loadingTerm, setLoadingTerm] = React.useState(() => cachedPeriod === undefined);

  React.useEffect(() => {
    let cancelled = false;
    fetchCurrentPeriodCached().then((data) => {
      if (!cancelled) {
        setTerm(data || null);
        setLoadingTerm(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const isActiveTerm = Boolean(term && (term.is_active || term.status === 'Active'));
  const schoolYear = formatSchoolYear(term?.school_year);
  const semester = formatSemester(term?.semester);

  const rangeStart = formatLongDate(term?.start_date) || formatLongDate(term?.classes_start);
  const rangeEnd = formatLongDate(term?.end_date);
  let termRangeText = '';
  if (rangeStart && rangeEnd) {
    termRangeText = `${rangeStart} — ${rangeEnd}`;
  } else if (rangeStart) {
    termRangeText = `Starts ${rangeStart}`;
  } else if (rangeEnd) {
    termRangeText = `Ends ${rangeEnd}`;
  }

  const termProgress = computeTermProgress(term);
  const deliverables = resolveDeliverables(term);
  const hasAnyDeliverableDate = deliverables.some((d) => Boolean(d.dueDate));
  const exams = resolveExams(term);

  return (
    <div className={cx(scopeClass, styles.screen)}>
      <main className={cx(styles.plannerShell, animateReveal && styles.plannerShellReveal)}>
        {/* LEFT: CURRENT TERM & VPAA DEADLINES (UNIVERSAL CALENDAR DATA ONLY) */}
        <section className={styles.plannerLeft} aria-label="Current Academic Term Schedule">
          <div>
            <div className={styles.termTopRow}>
              <span className={styles.eyebrow}>Academic Term Schedule</span>
              {!loadingTerm && term && (
                <span className={cx(styles.termPill, !isActiveTerm && styles.termPillMuted)}>
                  {isActiveTerm && <span className={styles.termDot} aria-hidden="true" />}
                  {isActiveTerm ? 'Active Term' : 'Latest Term'}
                </span>
              )}
            </div>

            {loadingTerm ? (
              <div className={styles.termSkeleton} aria-hidden="true">
                <div className={cx(styles.skelBar, styles.skelYear)} />
                <div className={cx(styles.skelBar, styles.skelRange)} />
                <div className={styles.skelLedger}>
                  <div className={cx(styles.skelBar, styles.skelHead)} />
                  <div className={cx(styles.skelBar, styles.skelRow)} />
                  <div className={cx(styles.skelBar, styles.skelRow)} />
                  <div className={cx(styles.skelBar, styles.skelRow)} />
                </div>
              </div>
            ) : term ? (
              <>
                <div className={styles.termHeader}>
                  <div className={styles.termYearRow}>
                    <h2 className={styles.termYear}>{schoolYear || term.label || 'Academic Term'}</h2>
                    {semester && <span className={styles.termSemester}>{semester}</span>}
                  </div>
                  {termRangeText && <p className={styles.termRange}>{termRangeText}</p>}
                  <div
                    className={styles.termProgressTrack}
                    role="progressbar"
                    aria-label={termProgress.label ? `Term progress: ${termProgress.label}` : 'Term progress'}
                    aria-valuenow={termProgress.percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    title={termProgress.label || undefined}
                  >
                    <div
                      className={styles.termProgressFill}
                      style={{ width: `${termProgress.percent}%` }}
                    />
                  </div>
                </div>

                <div className={styles.ledgerWrap}>
                  <table className={styles.ledgerTable}>
                    <thead>
                      <tr>
                        <th>VPAA Submission Deadline</th>
                        <th>Due Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deliverables.map((item) => {
                        const formattedDue = formatShortDate(item.dueDate);
                        return (
                          <tr key={item.key}>
                            <td>
                              <span className={styles.deliverableName}>{item.name}</span>
                            </td>
                            <td className={cx(styles.dueDate, !formattedDue && styles.dueDateMuted)}>
                              {formattedDue || 'TBA'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!hasAnyDeliverableDate && (
                    <p className={styles.calendarFootnote}>
                      Submission dates will populate automatically once the OVPAA sets the term calendar dates.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <div className={styles.termEmptyState}>
                <h2 className={styles.termYear}>Academic Calendar</h2>
                <p className={styles.termRange}>
                  No active academic term is currently published. Submission deadlines and examination dates will
                  appear here once configured by the OVPAA.
                </p>
              </div>
            )}
          </div>

          {loadingTerm ? (
            <div className={styles.examSection} aria-hidden="true">
              <div className={cx(styles.skelBar, styles.skelExamLabel)} />
              <div className={styles.skelExamGrid}>
                <div className={cx(styles.skelBar, styles.skelExamItem)} />
                <div className={cx(styles.skelBar, styles.skelExamItem)} />
                <div className={cx(styles.skelBar, styles.skelExamItem)} />
                <div className={cx(styles.skelBar, styles.skelExamItem)} />
              </div>
            </div>
          ) : exams.length > 0 ? (
            <div className={styles.examSection}>
              <div className={styles.examLabel}>Examination Timeline</div>
              <div
                className={cx(styles.examTimeline, exams.length <= 1 && styles.examTimelineSingle)}
                style={{ '--exam-cols': exams.length }}
              >
                {exams.map((ex) => (
                  <div key={ex.key} className={styles.examNode} title={`${ex.name}: ${ex.fullDate}`}>
                    <div
                      className={cx(
                        styles.examDot,
                        ex.state === 'next' && styles.examDotNext,
                        ex.state === 'past' && styles.examDotPast
                      )}
                      aria-hidden="true"
                    />
                    <div className={styles.examDate}>{ex.shortDate}</div>
                    <div className={styles.examName}>{ex.name}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>

        {/* RIGHT: AUTHENTICATION FORM SLOT */}
        <section className={styles.plannerRight} aria-label={rightAriaLabel}>
          <div className={styles.loginInner}>{children}</div>
        </section>
      </main>
    </div>
  );
};

export default AuthSplitLayout;
