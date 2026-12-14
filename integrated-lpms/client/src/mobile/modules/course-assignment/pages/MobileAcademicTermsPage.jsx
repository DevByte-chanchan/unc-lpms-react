import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Edit2,
  Info,
  Lock,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {
  ScopedPeriodProvider,
  currentTermOf,
  isEarlyNextPeriod,
  sameTermIdentity,
  usePeriod,
} from '../../../../modules/course-assignment/services/period.jsx';
import { PeriodsAPI, TermDashboardAPI } from '../../../../modules/course-assignment/services/api.js';
import {
  formatPeriodLabel,
  formatSemester,
  prettifyLabel,
  termDatesPending,
} from '../../../../modules/course-assignment/services/periodLabel.js';
import {
  BLANK_TERM_DATES,
  calendarOrderIssue,
  termDatesOf,
  termDatesPayload,
} from '../../../../modules/course-assignment/services/schoolCalendar.js';
import {
  calendarChecks,
  calendarRows,
  manilaToday,
  nextCalendarDate,
  progressText,
  termProgress,
  termWeeks,
} from '../../../../modules/course-assignment/services/termCalendar.js';
import { deptColor, tint } from '../../../../shared/deptColors.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MBone, MLoading, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import {
  MobileSchoolCalendarFill,
  MobileSchoolCalendarLink,
} from '../components/MobileSchoolCalendarSheet.jsx';
import ca from '../styles/CourseAssignmentMobile.module.css';
import at from '../styles/MobileAcademicTerms.module.css';

const thisYear = new Date().getFullYear();
const YEARS = Array.from({ length: 16 }, (_, i) => thisYear - 5 + i);

const SEMESTER_CHOICES = [
  { value: '1', label: '1st Semester' },
  { value: '2', label: '2nd Semester' },
];

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const semRank = (s) => {
  const v = String(s || '').trim().toLowerCase();
  if (v === 'summer' || v === 'midyear' || v === '3' || /^(summer|mid-?year)\b/.test(v)) return 3;
  const m = v.match(/^(\d)/);
  return m ? Number(m[1]) : 0;
};
const startYear = (sy) => {
  const m = String(sy || '').match(/(\d{4})/);
  return m ? Number(m[1]) : 0;
};
const rank = (p) => startYear(p.school_year) * 1000 + semRank(p.semester);

const semNumOf = (s) => (/(^|\b)(2|2nd|second)/i.test(String(s || '')) ? '2' : '1');
const semInFormatOf = (n, like) => {
  const l = String(like || '');
  if (/semester/i.test(l)) return n === '2' ? '2nd Semester' : '1st Semester';
  if (/^\d(st|nd)$/i.test(l)) return n === '2' ? '2nd' : '1st';
  return n;
};

function nextTermAfter(p) {
  const y = startYear(p && p.school_year);
  if (!y) return null;
  const i = SEMESTER_CHOICES.findIndex((c) => semRank(c.value) === semRank(p.semester));
  if (i >= 0 && i < SEMESTER_CHOICES.length - 1) {
    return { year_from: y, year_to: y + 1, semester: SEMESTER_CHOICES[i + 1].value };
  }
  return { year_from: y + 1, year_to: y + 2, semester: SEMESTER_CHOICES[0].value };
}

const currentSchoolYearStart = () => {
  const d = new Date();
  return d.getMonth() >= 5 ? d.getFullYear() : d.getFullYear() - 1;
};

const fmtDate = (d) => {
  if (!d) return '—';
  const s = String(d).slice(0, 10);
  const [y, m, day] = s.split('-').map(Number);
  if (!y || !m || !day || m < 1 || m > 12) return String(d);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
};

const fmtShortDate = (d) => {
  const [, m, day] = String(d || '').slice(0, 10).split('-').map(Number);
  return m >= 1 && m <= 12 && day ? `${MONTHS[m - 1].slice(0, 3)} ${day}` : '—';
};

function fieldChecks(buf) {
  const s = buf.start_date || '';
  const e = buf.end_date || '';
  const endBadOrder = Boolean(s && e && e < s);
  const orderIssue = calendarOrderIssue(buf);
  return { endBadOrder, orderIssue };
}

const endOrderHint = (c) => (c.orderIssue && c.orderIssue.key === 'end_date' ? c.orderIssue.message : undefined);

function MobilePlannedTermBanner() {
  const [planned, setPlanned] = useState(null);
  useEffect(() => {
    let live = true;
    PeriodsAPI.planned()
      .then((p) => {
        if (live) setPlanned(p || null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!planned?.programs?.length) return null;
  const who =
    planned.programs.length === 1
      ? planned.programs[0]
      : `${planned.programs.slice(0, -1).join(', ')} and ${planned.programs[planned.programs.length - 1]}`;
  const cleanLabel = String(planned.label || '')
    .replace(/\bSY\s+/i, '')
    .replace(/(\d{4})-(\d{4})/, '$1–$2');

  return (
    <MobileAlert tone="info">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
        <span>
          <strong>{who}</strong> {planned.programs.length === 1 ? 'has' : 'have'} prepared{' '}
          <strong>{cleanLabel}</strong>. Creating this term keeps what they prepared.
        </span>
      </div>
    </MobileAlert>
  );
}

function MobileCalendarTimeline({ term, today, past = false }) {
  const rows = calendarRows(term, today).filter((r) => past || r.state !== 'unset');
  if (rows.length === 0) return null;

  return (
    <ol className={at.timeline} aria-label="School calendar milestones">
      {rows.map((r, i) => {
        const isLast = i === rows.length - 1;
        const isNext = !past && r.state === 'next';
        const isDone = !past && r.state === 'done';
        const isMuted = past || isDone || r.state === 'unset';

        return (
          <li key={r.key} className={at.timelineRow}>
            {!isLast && <span className={at.timelineLine} aria-hidden="true" />}
            <div className={at.timelineDotCol}>
              {isNext ? (
                <span className={at.dotNext} aria-hidden="true" />
              ) : isDone ? (
                <CheckCircle2 size={15} color="#64748B" aria-hidden="true" />
              ) : (
                <span className={isMuted ? at.dotMuted : at.dotUpcoming} aria-hidden="true" />
              )}
            </div>

            {isNext ? (
              <div className={at.timelineNextCard}>
                <div className={at.timelineLabelRow}>
                  <span className={at.timelineLabel}>{r.label}</span>
                  <span className={at.timelineNextPill}>Next</span>
                </div>
                <div className={at.timelineDate}>
                  <strong>{fmtDate(r.day)}</strong>
                  {r.hint && <span> · {r.hint}</span>}
                </div>
              </div>
            ) : (
              <div className={at.timelineMain}>
                <div className={at.timelineLabelRow}>
                  <span className={`${at.timelineLabel} ${isMuted ? at.timelineLabelMuted : ''}`}>
                    {r.label}
                  </span>
                  {isDone && (
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>Done</span>
                  )}
                </div>
                <div className={at.timelineDate}>
                  {r.state === 'unset' ? (
                    <span style={{ fontStyle: 'italic', color: '#94A3B8' }}>Not set</span>
                  ) : (
                    <>
                      {fmtDate(r.day)}
                      {!past && !isDone && r.hint && (
                        <span style={{ color: '#6B7280' }}> ({r.hint})</span>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function MobileDateInput({ label, value, min, max, invalid, hint, fromCalendar, disabled, onChange }) {
  return (
    <div className={ca.fieldGroup}>
      <label className={ca.fieldLabel}>
        <span>{label}</span>
      </label>
      <input
        type="date"
        className={`${ca.input} ${invalid ? ca.inputInvalid : ''}`}
        value={value || ''}
        min={min || undefined}
        max={max || undefined}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      {invalid && hint && (
        <span className={ca.fieldError} role="alert">
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>{hint}</span>
        </span>
      )}
      {fromCalendar && (
        <span className={at.fromCalTag}>
          <Check size={12} aria-hidden="true" /> from calendar
        </span>
      )}
    </div>
  );
}

function MobileCalendarFieldSet({ buf, setBuf, checks, min, max, disabled, fromCalendar, onManual }) {
  const issue = checks.orderIssue;
  const orderHint = (key) => (issue && issue.key === key ? issue.message : undefined);
  const set = (key) => (v) => {
    setBuf((b) => ({ ...b, [key]: v }));
    if (onManual) onManual(key);
  };

  const fields = [
    ['classes_start', 'Start of classes'],
    ['prelim_exam', 'Prelim exam'],
    ['midterm_exam', 'Midterm exam'],
    ['semifinal_exam', 'Semi-final exam'],
    ['final_exam', 'Final exam'],
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#6B7280' }}>
        School Calendar Dates
      </div>
      <div className={at.dateGrid}>
        {fields.map(([key, label]) => (
          <MobileDateInput
            key={key}
            label={label}
            value={buf[key]}
            min={buf.start_date || min}
            max={buf.end_date || max}
            invalid={Boolean(orderHint(key))}
            hint={orderHint(key)}
            fromCalendar={Boolean(fromCalendar && fromCalendar.has(key))}
            disabled={disabled}
            onChange={set(key)}
          />
        ))}
      </div>
    </div>
  );
}

function MobileDeptBarChart({ title, subtitle, data, loading, error, emptyText, noun }) {
  const rows = useMemo(
    () => [...data].sort((a, b) => b.count - a.count || String(a.dept).localeCompare(String(b.dept))),
    [data]
  );
  const total = rows.reduce((sum, d) => sum + d.count, 0);
  const percentOf = (d) => (d.assigned > 0 ? Math.round((d.count / d.assigned) * 100) : 0);
  const barPct = (d) => (d.assigned > 0 ? Math.min(100, (d.count / d.assigned) * 100) : 0);
  const nouns = (n) => noun + (n === 1 || /S$/.test(noun) ? '' : 's');

  return (
    <section className={at.chartCard} aria-label={title}>
      <div className={at.chartHeader}>
        <div style={{ minWidth: 0 }}>
          <h2 className={at.chartTitle}>{title}</h2>
          <p className={at.chartSub}>
            Submitted out of assigned courses{subtitle ? ` · ${subtitle}` : ''}
          </p>
        </div>
        {!loading && !error && total > 0 && (
          <span className={at.chartTotal}>
            <strong>{total}</strong> total
          </span>
        )}
      </div>

      {loading ? (
        <MLoading label={`Loading ${title.toLowerCase()}…`}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} aria-hidden="true">
            {[78, 60, 44, 30].map((w, i) => (
              <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <MBone w={90} h={13} />
                  <MBone w={72} h={13} />
                </div>
                <MBone w={`${w}%`} h={10} radius={999} />
              </div>
            ))}
          </div>
        </MLoading>
      ) : error ? (
        <MobileAlert tone="error">
          Couldn&apos;t load these counts. Pull to refresh or reload the page to try again.
        </MobileAlert>
      ) : total === 0 ? (
        <div
          role="status"
          style={{
            padding: '20px 12px',
            textAlign: 'center',
            background: '#F8FAFC',
            borderRadius: 10,
            border: '1px solid #EEF0F3',
          }}
        >
          <div style={{ fontSize: 14.5, fontWeight: 600, color: '#374151' }}>{emptyText}</div>
          {rows.length > 0 && (
            <div style={{ fontSize: 13, color: '#6B7280', marginTop: 4 }}>
              {rows.length} departments · 0 {nouns(0)}
            </div>
          )}
        </div>
      ) : (
        <div className={at.barList}>
          {rows.map((d) => {
            const hasAssigned = d.assigned > 0;
            const share = percentOf(d);
            const width = barPct(d);
            const color = deptColor(d.dept);

            return (
              <div key={d.dept} className={at.barRow}>
                <div className={at.barMeta}>
                  <span className={at.barDept} title={d.name || d.dept}>
                    {d.dept}
                    {d.name && d.name !== d.dept && (
                      <span style={{ fontWeight: 400, color: '#6B7280' }}> · {d.name}</span>
                    )}
                  </span>
                  <span className={at.barStats}>
                    {hasAssigned ? `${d.count} / ${d.assigned} · ${share}%` : 'No courses'}
                  </span>
                </div>
                <div className={at.barTrack}>
                  {hasAssigned && d.count > 0 && (
                    <div
                      className={at.barFill}
                      style={{
                        width: `${Math.max(4, width)}%`,
                        background: `linear-gradient(90deg, ${tint(color, 0.55)} 0%, ${color} 100%)`,
                      }}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function MobileAcademicTermsContent() {
  const { periods, refreshPeriods, setCurrentPeriodId, apiReachable, periodsLoaded } = usePeriod();

  const [today, setToday] = useState(() => manilaToday());
  useEffect(() => {
    const id = setInterval(() => setToday(manilaToday()), 60000);
    return () => clearInterval(id);
  }, []);

  const [timelineExpanded, setTimelineExpanded] = useState(false);

  // Active sheet states
  const [showEditCurrent, setShowEditCurrent] = useState(false);
  const [showUpdateTerm, setShowUpdateTerm] = useState(false);
  const [viewingPast, setViewingPast] = useState(null);
  const [editingPast, setEditingPast] = useState(null);
  const [confirmPastSave, setConfirmPastSave] = useState(null);

  // Form buffers
  const [editBuf, setEditBuf] = useState({ semester: '1', ...BLANK_TERM_DATES });
  const [updateBuf, setUpdateBuf] = useState({
    mode: 'term',
    year_from: thisYear,
    year_to: thisYear + 1,
    semester: '1',
    ...BLANK_TERM_DATES,
  });
  const [pastEditBuf, setPastEditBuf] = useState({ semester: '1', ...BLANK_TERM_DATES });
  const [editFromCal, setEditFromCal] = useState(() => new Set());
  const [updateFromCal, setUpdateFromCal] = useState(() => new Set());
  const [updateAutoScan, setUpdateAutoScan] = useState(null);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const dropTag = (setTags) => (key) =>
    setTags((s) => {
      if (!s.has(key)) return s;
      const next = new Set(s);
      next.delete(key);
      return next;
    });

  const applyCalendar = (setBuf, setTags) => (values) => {
    setBuf((b) => ({ ...b, ...values }));
    setTags(new Set(Object.keys(values)));
    setFormError('');
  };

  const periodsPending = !periodsLoaded;
  const currentTerm = useMemo(() => currentTermOf(periods), [periods]);
  const earlyNextTerm = useMemo(
    () => (Array.isArray(periods) ? periods.find((p) => isEarlyNextPeriod(p, currentTerm)) || null : null),
    [periods, currentTerm]
  );

  // Real submission counts for KPI tiles and charts
  const [termCounts, setTermCounts] = useState(null);
  const [countsLoading, setCountsLoading] = useState(true);
  const [countsError, setCountsError] = useState(false);
  const currentTermId = currentTerm ? currentTerm.id : null;

  useEffect(() => {
    if (!currentTermId) {
      setTermCounts(null);
      setCountsError(false);
      setCountsLoading(false);
      return undefined;
    }
    let live = true;
    setCountsLoading(true);
    TermDashboardAPI.counts(currentTermId)
      .then((r) => {
        if (live) {
          setTermCounts(r);
          setCountsError(false);
        }
      })
      .catch(() => {
        if (live) {
          setTermCounts(null);
          setCountsError(true);
        }
      })
      .finally(() => {
        if (live) setCountsLoading(false);
      });
    return () => {
      live = false;
    };
  }, [currentTermId]);

  const chartTermLabel = currentTerm ? prettifyLabel(currentTerm.label) : 'this term';
  const lpData = termCounts
    ? termCounts.learning_plans.by_department.map((d) => ({
        dept: d.code,
        name: d.name,
        count: d.count,
        assigned: d.assigned || 0,
      }))
    : [];
  const tosData = termCounts
    ? termCounts.tos.by_department.map((d) => ({
        dept: d.code,
        name: d.name,
        count: d.count,
        assigned: d.assigned || 0,
      }))
    : [];

  const pastTerms = useMemo(
    () =>
      periods
        .filter(
          (p) =>
            (!currentTerm || p.id !== currentTerm.id) &&
            (p.status === 'Upcoming' || !isEarlyNextPeriod(p, currentTerm))
        )
        .sort((a, b) => rank(b) - rank(a)),
    [periods, currentTerm]
  );

  const upcomingTerm = useMemo(
    () => periods.find((p) => p.status === 'Upcoming') || null,
    [periods]
  );
  const mostRecentPast = pastTerms.find((p) => p.status !== 'Upcoming');
  const mostRecentPastId = mostRecentPast?.id;

  const isWithinTerm = useMemo(() => {
    if (!currentTerm?.end_date) return false;
    return today <= String(currentTerm.end_date).slice(0, 10);
  }, [currentTerm, today]);

  const nextAction = useMemo(() => {
    if (!currentTerm || !isWithinTerm) return 'term';
    return String(currentTerm.semester) === '1' ? 'sem' : 'term';
  }, [currentTerm, isWithinTerm]);

  const editChecks = fieldChecks(editBuf);
  const updateChecks = fieldChecks(updateBuf);
  const pastChecks = fieldChecks(pastEditBuf);
  const editValid = !editChecks.endBadOrder && !editChecks.orderIssue;
  const updateValid = !updateChecks.endBadOrder && !updateChecks.orderIssue;
  const pastValid = !pastChecks.endBadOrder && !pastChecks.orderIssue;

  const editYearBounds = useMemo(() => {
    const m = String(currentTerm?.school_year || '').match(/(\d{4})\s*-\s*(\d{4})/);
    return m ? { min: `${m[1]}-01-01`, max: `${m[2]}-12-31` } : { min: undefined, max: undefined };
  }, [currentTerm]);

  const updateYearBounds = useMemo(
    () => ({
      min: updateBuf.year_from ? `${updateBuf.year_from}-01-01` : undefined,
      max: updateBuf.year_to ? `${updateBuf.year_to}-12-31` : undefined,
    }),
    [updateBuf.year_from, updateBuf.year_to]
  );

  // Open Edit Current Term sheet
  const openEditCurrent = () => {
    if (!currentTerm) return;
    setEditBuf({ semester: currentTerm.semester || '1', ...termDatesOf(currentTerm) });
    setEditFromCal(new Set());
    setFormError('');
    setShowEditCurrent(true);
  };

  const saveEditCurrent = async () => {
    if (!currentTerm || saving) return;
    if (editChecks.endBadOrder) {
      setFormError('End date must be on or after start date.');
      return;
    }
    if (editChecks.orderIssue) {
      setFormError(editChecks.orderIssue.message);
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      await PeriodsAPI.update(currentTerm.id, termDatesPayload(editBuf));
      await refreshPeriods();
      setShowEditCurrent(false);
      mobileToast('Current academic term updated.', 'success');
    } catch (err) {
      setFormError(err?.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  // Open Update Term / New Term sheet
  const openUpdateTerm = (mode = 'term') => {
    const officialPeriods = periods.filter((p) => !isEarlyNextPeriod(p, currentTerm));
    const latest = officialPeriods.length
      ? officialPeriods.reduce((best, p) => (rank(p) > rank(best) ? p : best), officialPeriods[0])
      : null;
    const base = currentTerm || latest;
    const first =
      (base && nextTermAfter(base)) || {
        year_from: currentSchoolYearStart(),
        year_to: currentSchoolYearStart() + 1,
        semester: SEMESTER_CHOICES[0].value,
      };
    const exists = (t) =>
      officialPeriods.some(
        (p) => startYear(p.school_year) === t.year_from && semRank(p.semester) === semRank(t.semester)
      );
    let pick = first;
    let taken = exists(first);
    if (taken && mode === 'term') {
      for (
        let t = nextTermAfter({ school_year: `${first.year_from}-${first.year_to}`, semester: first.semester });
        t && YEARS.includes(t.year_to);
        t = nextTermAfter({ school_year: `${t.year_from}-${t.year_to}`, semester: t.semester })
      ) {
        if (!exists(t)) {
          pick = t;
          taken = false;
          break;
        }
      }
    }
    setUpdateBuf({ mode, ...pick, ...BLANK_TERM_DATES });
    setUpdateFromCal(new Set());
    setFormError(
      taken
        ? `${formatPeriodLabel({ school_year: `${pick.year_from}-${pick.year_to}`, semester: pick.semester })} already exists.`
        : ''
    );
    setUpdateAutoScan(taken ? null : Date.now());
    setShowUpdateTerm(true);
  };

  const saveUpdateTerm = async () => {
    if (saving) return;
    const { year_from, year_to, semester, start_date, end_date } = updateBuf;
    if (!year_from || !year_to || year_to <= year_from) {
      setFormError('End year must be after start year.');
      return;
    }
    if (!start_date) {
      setFormError('Pick a Start of Semester date.');
      return;
    }
    if (!end_date) {
      setFormError('Pick an End of Semester date.');
      return;
    }
    if (end_date < start_date) {
      setFormError('End date must be on or after start date.');
      return;
    }
    if (!semester) {
      setFormError('Pick a Semester.');
      return;
    }
    if (updateChecks.orderIssue) {
      setFormError(updateChecks.orderIssue.message);
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const school_year = `${year_from}-${year_to}`;
      const label = formatPeriodLabel({ school_year, semester });
      const created = await PeriodsAPI.create({
        label,
        school_year,
        semester,
        sort_order: 50,
        ...termDatesPayload(updateBuf),
      });
      if (currentTerm && currentTerm.id !== created.id && created.status !== 'Upcoming') {
        try {
          await PeriodsAPI.close(currentTerm.id);
        } catch (e) {
          console.warn('[period] could not auto-close prior term:', e && e.message);
        }
      }
      await refreshPeriods();
      if (created.status !== 'Upcoming') setCurrentPeriodId(created.id);
      setShowUpdateTerm(false);
      mobileToast(
        created.status === 'Upcoming' ? `${label} opened as Upcoming.` : `${label} is now active.`,
        'success'
      );
    } catch (err) {
      setFormError(err?.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  // Past / Upcoming term editing
  const willReopenPastTerm = (p, buf) => {
    if (!p || p.status !== 'Closed' || p.is_active) return false;
    const end = buf.end_date ? String(buf.end_date).slice(0, 10) : '';
    const start = buf.start_date ? String(buf.start_date).slice(0, 10) : '';
    if (!end || today > end) return false;
    if (start && today < start) return false;
    return true;
  };

  const openEditPast = (p) => {
    setViewingPast(null);
    setPastEditBuf({ semester: p.semester || '1', ...termDatesOf(p) });
    setConfirmPastSave(null);
    setFormError('');
    setEditingPast(p);
  };

  const requestPastSave = () => {
    if (!editingPast) return;
    if (pastChecks.endBadOrder) {
      setFormError('End date must be on or after start date.');
      return;
    }
    if (pastChecks.orderIssue) {
      setFormError(pastChecks.orderIssue.message);
      return;
    }
    if (editingPast.status !== 'Upcoming') {
      setConfirmPastSave(editingPast);
      return;
    }
    savePastEdit(editingPast);
  };

  const savePastEdit = async (p) => {
    if (saving) return;
    setSaving(true);
    setFormError('');
    try {
      const newSem = pastEditBuf.semester || p.semester;
      const newLabel = formatPeriodLabel({ school_year: p.school_year, semester: newSem });
      const updated = await PeriodsAPI.update(p.id, {
        semester: newSem,
        label: newLabel,
        ...termDatesPayload(pastEditBuf),
      });
      await refreshPeriods();
      if (updated && (updated.is_active || updated.reopened)) {
        setCurrentPeriodId(p.id);
      }
      setConfirmPastSave(null);
      setEditingPast(null);
      mobileToast(`${newLabel} updated.`, 'success');
    } catch (err) {
      setConfirmPastSave(null);
      setFormError(err?.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  // Derived KPI metrics
  const lpTotal = termCounts ? termCounts.learning_plans.total : null;
  const lpAssigned = termCounts ? termCounts.learning_plans.total_assigned || 0 : 0;
  const deptCount = lpData.length;
  const deptsWithPlans = lpData.filter((d) => d.count > 0);
  const tosTotal = termCounts ? termCounts.tos.total : null;
  const tosTracked = !termCounts || termCounts.tos.tracked !== false;
  const kpiNext = currentTerm ? nextCalendarDate(currentTerm, today) : null;
  const kpiLoading = (countsLoading && !termCounts) || periodsPending;

  const progress = currentTerm ? termProgress(currentTerm, today) : null;
  const pText = progressText(progress);
  const pct = progress ? Math.round(progress.ratio * 100) : 0;
  const daysBadge =
    progress?.daysLeft != null
      ? progress.daysLeft === 0
        ? 'Last day'
        : `${progress.daysLeft} days left`
      : pText?.rest || null;
  const checks = currentTerm ? calendarChecks(currentTerm) : [];
  const weeks = currentTerm ? termWeeks(currentTerm) : null;
  const isSemMode = updateBuf.mode === 'sem';

  return (
    <MobileShell
      title="Academic Terms"
      topBarTitle="Dashboard"
      subtitle="Manage the current academic term, school calendar, and university submission progress."
    >
      <div className={ca.pageStack}>
        <MobilePlannedTermBanner />

        {!apiReachable && (
          <MobileAlert tone="error">
            Cannot reach the server API. Please check your connection or restart the backend service.
          </MobileAlert>
        )}

        {/* Current Term Card */}
        <section className={at.heroCard} aria-label="Current Academic Term">
          <div className={at.heroTop}>
            <span className={at.heroEyebrow}>
              <Calendar size={15} color="#DC2626" aria-hidden="true" />
              <span>Current Term</span>
            </span>
            {currentTerm?.status === 'Active' && (
              <span className={at.activePill}>
                <span className={at.activeDot} aria-hidden="true" />
                <span>Active</span>
              </span>
            )}
          </div>

          {periodsPending && !currentTerm ? (
            <div className={at.heroBody}>
              <MLoading label="Loading current term…">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-hidden="true">
                  <MBone w={180} h={42} style={{ margin: '0 auto' }} />
                  <MBone w={120} h={26} radius={999} style={{ margin: '0 auto' }} />
                  <MBone h={64} radius={12} />
                </div>
              </MLoading>
            </div>
          ) : !currentTerm && apiReachable ? (
            <div className={at.heroBody} style={{ alignItems: 'center', textAlign: 'center', padding: '26px 16px' }}>
              <h2 className={ca.stateTitle}>No active term yet</h2>
              <p className={ca.stateText}>Tap Update Term to set up the first academic period.</p>
              <button
                type="button"
                className={`${ca.btn} ${ca.btnPrimary}`}
                onClick={() => openUpdateTerm('term')}
              >
                <Plus size={16} aria-hidden="true" />
                <span>Update Term</span>
              </button>
            </div>
          ) : currentTerm ? (
            <>
              <div className={at.heroBody}>
                <div className={at.heroCenter}>
                  <div className={at.heroYear}>
                    {String(currentTerm.school_year || '').replace('-', '–')}
                  </div>
                  <div className={at.heroSemPill}>{formatSemester(currentTerm.semester)}</div>

                  {termDatesPending(currentTerm) && (
                    <button
                      type="button"
                      className={`${ca.btn}`}
                      style={{
                        background: '#FFFBEB',
                        borderColor: '#FCD34D',
                        color: '#92400E',
                        minHeight: 40,
                        fontSize: 13.5,
                      }}
                      onClick={openEditCurrent}
                    >
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span>Dates not set · Set dates</span>
                    </button>
                  )}
                </div>

                {/* Progress + Duration */}
                <div className={at.progressBox}>
                  <div className={at.progressHeader}>
                    <span className={at.progressWeek}>
                      {pText?.strong ||
                        (progress?.week ? `Week ${progress.week} of ${progress.weeks}` : 'Semester Schedule')}
                    </span>
                    {daysBadge && <span className={at.daysLeftPill}>{daysBadge}</span>}
                  </div>
                  {progress && (
                    <div
                      className={at.progressTrack}
                      role="progressbar"
                      aria-label="Semester progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                    >
                      <div className={at.progressFill} style={{ width: `${pct}%` }} />
                    </div>
                  )}
                  <div className={at.durationText}>
                    {termDatesPending(currentTerm) ? (
                      <span style={{ color: '#92400E', fontWeight: 500 }}>
                        Dates not set yet. Set Start and End of Semester below.
                      </span>
                    ) : (
                      <>
                        {fmtDate(currentTerm.start_date)} — {fmtDate(currentTerm.end_date)}
                        {weeks != null && <span> · {weeks} weeks</span>}
                      </>
                    )}
                  </div>
                </div>

                {/* Expandable School Calendar Milestones */}
                <button
                  type="button"
                  className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFull}`}
                  aria-expanded={timelineExpanded}
                  onClick={() => setTimelineExpanded((v) => !v)}
                >
                  {timelineExpanded ? (
                    <>
                      <ChevronUp size={17} aria-hidden="true" />
                      <span>Hide School Calendar</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown size={17} aria-hidden="true" />
                      <span>Show School Calendar</span>
                    </>
                  )}
                </button>

                {timelineExpanded && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <MobileCalendarTimeline term={currentTerm} today={today} />
                    {checks.length > 0 && (
                      <MobileAlert tone="warning">
                        {checks.map((line) => (
                          <div key={line}>{line}</div>
                        ))}
                      </MobileAlert>
                    )}
                    <MobileSchoolCalendarLink schoolYear={currentTerm.school_year} />
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className={at.heroActions}>
                {upcomingTerm && (
                  <div style={{ fontSize: 13, color: '#1D4ED8', fontWeight: 600 }}>
                    Upcoming next term: {formatPeriodLabel(upcomingTerm)}
                  </div>
                )}
                <div className={at.heroBtnRow}>
                  {termDatesPending(currentTerm) ? (
                    <button
                      type="button"
                      className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFull}`}
                      onClick={openEditCurrent}
                    >
                      <Calendar size={16} aria-hidden="true" />
                      <span>Set Dates</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={`${ca.btn} ${ca.btnSecondary}`}
                        onClick={openEditCurrent}
                      >
                        <Edit2 size={15} aria-hidden="true" />
                        <span>Edit Dates</span>
                      </button>
                      <button
                        type="button"
                        className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFlex}`}
                        onClick={() => openUpdateTerm(nextAction)}
                      >
                        <RefreshCw size={15} aria-hidden="true" />
                        <span>
                          {upcomingTerm
                            ? 'Update Term'
                            : isWithinTerm
                              ? 'Open Next Term Early'
                              : nextAction === 'sem'
                                ? 'Update Sem'
                                : 'Update Term'}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </section>

        {/* 4 KPI Summary Tiles */}
        <section className={at.kpiGrid} aria-label="Term metrics">
          <div className={at.kpiCard}>
            <div className={at.kpiLabel}>Learning Plans</div>
            <div className={at.kpiValue}>
              {kpiLoading ? (
                <MBone w={72} h={24} />
              ) : lpTotal == null ? (
                '—'
              ) : lpAssigned > 0 ? (
                `${lpTotal}/${lpAssigned}`
              ) : (
                lpTotal
              )}
            </div>
            <div className={at.kpiSub}>{currentTerm ? chartTermLabel : '—'}</div>
          </div>

          <div className={at.kpiCard}>
            <div className={at.kpiLabel}>Active Depts</div>
            <div className={at.kpiValue}>
              {kpiLoading ? (
                <MBone w={64} h={24} />
              ) : termCounts ? (
                `${deptsWithPlans.length} / ${deptCount}`
              ) : (
                '—'
              )}
            </div>
            <div className={at.kpiSub}>
              {termCounts
                ? deptsWithPlans.length
                  ? deptsWithPlans.map((d) => d.dept).join(', ')
                  : 'None yet'
                : '—'}
            </div>
          </div>

          <div className={at.kpiCard}>
            <div className={at.kpiLabel}>TOS Submitted</div>
            <div className={at.kpiValue}>
              {kpiLoading ? <MBone w={52} h={24} /> : (tosTotal ?? '—')}
            </div>
            <div className={at.kpiSub}>
              {termCounts ? (tosTracked ? chartTermLabel : 'Not tracked yet') : '—'}
            </div>
          </div>

          <div className={at.kpiCard}>
            <div className={at.kpiLabel}>Next Milestone</div>
            <div className={at.kpiValue}>
              {periodsPending ? <MBone w={76} h={24} /> : kpiNext ? fmtShortDate(kpiNext.day) : '—'}
            </div>
            <div className={at.kpiSub}>
              {periodsPending
                ? 'Loading…'
                : kpiNext
                  ? [kpiNext.label, kpiNext.hint].filter(Boolean).join(' · ')
                  : currentTerm
                    ? 'No upcoming date'
                    : '—'}
            </div>
          </div>
        </section>

        {/* Department Submission Charts */}
        <div className={at.chartsGrid}>
          <MobileDeptBarChart
            title="Learning Plans by Department"
            subtitle={currentTerm ? chartTermLabel : null}
            data={lpData}
            loading={kpiLoading}
            error={countsError}
            noun="learning plan"
            emptyText={currentTerm ? 'No learning plans submitted yet this term' : 'No current term'}
          />

          <MobileDeptBarChart
            title="TOS Submitted by Department"
            subtitle={currentTerm ? chartTermLabel : null}
            data={tosData}
            loading={kpiLoading}
            error={countsError}
            noun="TOS"
            emptyText={currentTerm ? 'No TOS submitted yet this term' : 'No current term'}
          />
        </div>

        {/* Upcoming & Past Academic Terms */}
        <section className={at.pastCard} aria-label="Upcoming and past academic terms">
          <div>
            <h2 className={at.chartTitle}>
              {upcomingTerm ? 'Upcoming & Past Academic Terms' : 'Past Academic Terms'}
            </h2>
            <p className={at.chartSub}>
              {periodsPending
                ? 'Loading history…'
                : `History · ${pastTerms.length} ${pastTerms.length === 1 ? 'term' : 'terms'}`}
            </p>
          </div>

          {periodsPending && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <MBone h={58} radius={12} />
              <MBone h={58} radius={12} />
            </div>
          )}

          {!periodsPending && pastTerms.length === 0 && apiReachable && (
            <p style={{ margin: 0, fontSize: 14, color: '#6B7280', lineHeight: 1.5 }}>
              No past terms yet. Once the current term&apos;s end date passes, it will appear here.
            </p>
          )}

          {!periodsPending && pastTerms.length > 0 && (
            <div className={at.pastList}>
              {pastTerms.map((p) => {
                const isMostRecent = p.id === mostRecentPastId;
                const isUpcoming = p.status === 'Upcoming';
                const isLocked = p.status === 'Closed' && !isMostRecent;

                return (
                  <button
                    key={p.id}
                    type="button"
                    className={at.pastRowBtn}
                    onClick={() => setViewingPast(p)}
                  >
                    <div>
                      <div className={at.pastYear}>{p.school_year}</div>
                      <div className={at.pastSem}>{formatSemester(p.semester)}</div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {isUpcoming && (
                        <span
                          className={ca.statusPill}
                          style={{ background: '#EFF6FF', color: '#1D4ED8' }}
                        >
                          Upcoming
                        </span>
                      )}
                      {isLocked && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 12.5,
                            color: '#94A3B8',
                            fontWeight: 500,
                          }}
                        >
                          <Lock size={13} aria-hidden="true" />
                          <span>Locked</span>
                        </span>
                      )}
                      <ChevronRight size={18} color="#6B7280" aria-hidden="true" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 1. Edit Current Term Full-Screen Sheet */}
      <FullScreenSheet
        open={showEditCurrent && Boolean(currentTerm)}
        onClose={() => !saving && setShowEditCurrent(false)}
        title={currentTerm && termDatesPending(currentTerm) ? 'Set Term Dates' : 'Edit Current Semester'}
        subtitle={
          currentTerm ? `${currentTerm.school_year} · ${formatSemester(currentTerm.semester)}` : undefined
        }
        surface="white"
        preventDismiss={saving}
        footer={
          <div className={ca.sheetFooterRow}>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFlex}`}
              disabled={saving}
              onClick={() => setShowEditCurrent(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFlex}`}
              disabled={saving || !editValid}
              onClick={saveEditCurrent}
            >
              {saving ? (
                <>
                  <MShimmerBar inline width={26} label="Saving…" />
                  <span>Saving…</span>
                </>
              ) : (
                'Save Dates'
              )}
            </button>
          </div>
        }
      >
        {currentTerm && (
          <div className={ca.formStack}>
            <MobileSchoolCalendarFill
              schoolYear={currentTerm.school_year}
              semester={currentTerm.semester}
              purpose="edit"
              disabled={saving}
              onApply={applyCalendar(setEditBuf, setEditFromCal)}
            />

            <div className={at.dateGrid}>
              <MobileDateInput
                label="Start of Semester"
                value={editBuf.start_date}
                min={editYearBounds.min}
                max={editBuf.end_date || editYearBounds.max}
                fromCalendar={editFromCal.has('start_date')}
                disabled={saving}
                onChange={(v) => {
                  setEditBuf((b) => ({ ...b, start_date: v }));
                  dropTag(setEditFromCal)('start_date');
                }}
              />
              <MobileDateInput
                label="End of Semester"
                value={editBuf.end_date}
                min={editBuf.start_date || editYearBounds.min}
                max={editYearBounds.max}
                invalid={editChecks.endBadOrder || endOrderHint(editChecks) != null}
                hint={
                  editChecks.endBadOrder
                    ? 'End date must be on or after start date.'
                    : endOrderHint(editChecks)
                }
                fromCalendar={editFromCal.has('end_date')}
                disabled={saving}
                onChange={(v) => {
                  setEditBuf((b) => ({ ...b, end_date: v }));
                  dropTag(setEditFromCal)('end_date');
                }}
              />
            </div>

            <MobileCalendarFieldSet
              buf={editBuf}
              setBuf={setEditBuf}
              checks={editChecks}
              min={editYearBounds.min}
              max={editYearBounds.max}
              disabled={saving}
              fromCalendar={editFromCal}
              onManual={dropTag(setEditFromCal)}
            />

            {formError && <MobileAlert tone="error">{formError}</MobileAlert>}
          </div>
        )}
      </FullScreenSheet>

      {/* 2. Update Sem / Start New Term Full-Screen Sheet */}
      <FullScreenSheet
        open={showUpdateTerm}
        onClose={() => !saving && setShowUpdateTerm(false)}
        title={isSemMode ? 'Update Semester' : 'Start a New Term'}
        subtitle={
          isSemMode
            ? `Next semester · ${updateBuf.year_from}-${updateBuf.year_to}`
            : 'Choose school year, semester, and schedule'
        }
        surface="white"
        preventDismiss={saving}
        footer={
          <div className={ca.sheetFooterRow}>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFlex}`}
              disabled={saving}
              onClick={() => setShowUpdateTerm(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFlex}`}
              disabled={saving || !updateValid}
              onClick={saveUpdateTerm}
            >
              {saving ? (
                <>
                  <MShimmerBar inline width={26} label="Saving…" />
                  <span>Saving…</span>
                </>
              ) : isSemMode ? (
                'Save Semester'
              ) : (
                'Save Term'
              )}
            </button>
          </div>
        }
      >
        <div className={ca.formStack}>
          {isWithinTerm && currentTerm && (
            <MobileAlert tone="info">
              Opens as <strong>Upcoming</strong>: {formatPeriodLabel(currentTerm)} stays current until{' '}
              {fmtDate(currentTerm.end_date)}. Program Heads can prepare courses and assignments now.
            </MobileAlert>
          )}

          {earlyNextTerm &&
            sameTermIdentity(earlyNextTerm, {
              school_year: `${updateBuf.year_from}-${updateBuf.year_to}`,
              semester: updateBuf.semester,
            }) && (
              <MobileAlert tone="info">
                <strong>Already opened early:</strong> {prettifyLabel(earlyNextTerm.label)} is open for
                course assignment. Saving updates that term and keeps existing assignments.
              </MobileAlert>
            )}

          {!isSemMode && (
            <div className={at.dateGrid}>
              <div className={ca.fieldGroup}>
                <label htmlFor="m-term-yfrom" className={ca.fieldLabel}>
                  School Year Start
                </label>
                <select
                  id="m-term-yfrom"
                  className={ca.select}
                  value={updateBuf.year_from}
                  disabled={saving}
                  onChange={(e) => {
                    const y = Number(e.target.value);
                    setUpdateBuf((b) => ({ ...b, year_from: y, year_to: y + 1, ...BLANK_TERM_DATES }));
                    setUpdateFromCal(new Set());
                    setUpdateAutoScan(null);
                  }}
                >
                  {YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <div className={ca.fieldGroup}>
                <label htmlFor="m-term-yto" className={ca.fieldLabel}>
                  School Year End
                </label>
                <select
                  id="m-term-yto"
                  className={ca.select}
                  value={updateBuf.year_to}
                  disabled={saving}
                  onChange={(e) => {
                    setUpdateBuf((b) => ({ ...b, year_to: Number(e.target.value), ...BLANK_TERM_DATES }));
                    setUpdateFromCal(new Set());
                    setUpdateAutoScan(null);
                  }}
                >
                  {YEARS.filter((y) => y > updateBuf.year_from).map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className={ca.fieldGroup}>
            <label htmlFor="m-term-sem" className={ca.fieldLabel}>
              Semester
            </label>
            <select
              id="m-term-sem"
              className={ca.select}
              value={updateBuf.semester}
              disabled={saving}
              onChange={(e) => {
                const v = e.target.value;
                if (v !== updateBuf.semester) {
                  setUpdateFromCal(new Set());
                  setUpdateAutoScan(null);
                }
                setUpdateBuf((b) =>
                  v === b.semester ? b : { ...b, semester: v, ...BLANK_TERM_DATES }
                );
              }}
            >
              {SEMESTER_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <MobileSchoolCalendarFill
            schoolYear={`${updateBuf.year_from}-${updateBuf.year_to}`}
            semester={updateBuf.semester}
            purpose="create"
            disabled={saving}
            autoScanKey={updateAutoScan}
            onApply={applyCalendar(setUpdateBuf, setUpdateFromCal)}
          />

          <div className={at.dateGrid}>
            <MobileDateInput
              label="Start of Semester"
              value={updateBuf.start_date}
              min={updateYearBounds.min}
              max={updateBuf.end_date || updateYearBounds.max}
              fromCalendar={updateFromCal.has('start_date')}
              disabled={saving}
              onChange={(v) => {
                setUpdateBuf((b) => ({ ...b, start_date: v }));
                dropTag(setUpdateFromCal)('start_date');
              }}
            />
            <MobileDateInput
              label="End of Semester"
              value={updateBuf.end_date}
              min={updateBuf.start_date || updateYearBounds.min}
              max={updateYearBounds.max}
              invalid={updateChecks.endBadOrder || endOrderHint(updateChecks) != null}
              hint={
                updateChecks.endBadOrder
                  ? 'End date must be on or after start date.'
                  : endOrderHint(updateChecks)
              }
              fromCalendar={updateFromCal.has('end_date')}
              disabled={saving}
              onChange={(v) => {
                setUpdateBuf((b) => ({ ...b, end_date: v }));
                dropTag(setUpdateFromCal)('end_date');
              }}
            />
          </div>

          <MobileCalendarFieldSet
            buf={updateBuf}
            setBuf={setUpdateBuf}
            checks={updateChecks}
            min={updateYearBounds.min}
            max={updateYearBounds.max}
            disabled={saving}
            fromCalendar={updateFromCal}
            onManual={dropTag(setUpdateFromCal)}
          />

          {formError && <MobileAlert tone="error">{formError}</MobileAlert>}
        </div>
      </FullScreenSheet>

      {/* 3. Past / Upcoming Term Details BottomSheet */}
      <BottomSheet
        open={Boolean(viewingPast)}
        onClose={() => setViewingPast(null)}
        title={viewingPast ? `${viewingPast.school_year}` : 'Term Details'}
        subtitle={viewingPast ? formatSemester(viewingPast.semester) : undefined}
        footer={
          viewingPast && (
            <div className={ca.sheetFooterRow}>
              <button
                type="button"
                className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFlex}`}
                onClick={() => setViewingPast(null)}
              >
                Close
              </button>
              {(viewingPast.id === mostRecentPastId || viewingPast.status === 'Upcoming') && (
                <button
                  type="button"
                  className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFlex}`}
                  onClick={() => openEditPast(viewingPast)}
                >
                  <Edit2 size={15} aria-hidden="true" />
                  <span>Edit Term</span>
                </button>
              )}
            </div>
          )
        }
      >
        {viewingPast && (
          <div className={ca.pageStack}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <span
                className={ca.statusPill}
                style={
                  viewingPast.status === 'Upcoming'
                    ? { background: '#EFF6FF', color: '#1D4ED8' }
                    : { background: '#F1F5F9', color: '#475569' }
                }
              >
                {viewingPast.status || 'Closed'}
              </span>
              {termWeeks(viewingPast) != null && (
                <span style={{ fontSize: 13.5, color: '#6B7280', fontWeight: 500 }}>
                  {termWeeks(viewingPast)} weeks
                </span>
              )}
            </div>

            <div className={at.progressBox}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: '#6B7280' }}>Semester Duration</div>
              <div style={{ fontSize: 15, fontWeight: 600, color: '#111827' }}>
                {fmtDate(viewingPast.start_date)} → {fmtDate(viewingPast.end_date)}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#6B7280', marginBottom: 6 }}>
                SCHOOL CALENDAR
              </div>
              <MobileCalendarTimeline term={viewingPast} today={today} past />
            </div>
          </div>
        )}
      </BottomSheet>

      {/* 4. Edit Past / Upcoming Term Full-Screen Sheet */}
      <FullScreenSheet
        open={Boolean(editingPast)}
        onClose={() => !saving && setEditingPast(null)}
        title={editingPast?.status === 'Upcoming' ? 'Edit Upcoming Term' : 'Edit Past Term'}
        subtitle={editingPast ? editingPast.school_year : undefined}
        surface="white"
        preventDismiss={saving}
        footer={
          <div className={ca.sheetFooterRow}>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFlex}`}
              disabled={saving}
              onClick={() => setEditingPast(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFlex}`}
              disabled={saving || !pastValid}
              onClick={requestPastSave}
            >
              {saving ? (
                <>
                  <MShimmerBar inline width={26} label="Saving…" />
                  <span>Saving…</span>
                </>
              ) : (
                'Save Changes'
              )}
            </button>
          </div>
        }
      >
        {editingPast && (
          <div className={ca.formStack}>
            <div className={ca.fieldGroup}>
              <label htmlFor="m-past-sem" className={ca.fieldLabel}>
                Semester
              </label>
              <select
                id="m-past-sem"
                className={ca.select}
                value={semNumOf(pastEditBuf.semester)}
                disabled={saving}
                onChange={(e) => {
                  const v = e.target.value;
                  setPastEditBuf((b) =>
                    v === semNumOf(b.semester)
                      ? b
                      : { ...b, semester: semInFormatOf(v, editingPast.semester), ...BLANK_TERM_DATES }
                  );
                }}
              >
                <option value="1">1st Semester</option>
                <option value="2">2nd Semester</option>
              </select>
            </div>

            <div className={at.dateGrid}>
              <MobileDateInput
                label="Start of Semester"
                value={pastEditBuf.start_date}
                max={pastEditBuf.end_date || undefined}
                disabled={saving}
                onChange={(v) => setPastEditBuf((b) => ({ ...b, start_date: v }))}
              />
              <MobileDateInput
                label="End of Semester"
                value={pastEditBuf.end_date}
                min={pastEditBuf.start_date || undefined}
                invalid={pastChecks.endBadOrder || endOrderHint(pastChecks) != null}
                hint={
                  pastChecks.endBadOrder
                    ? 'End date must be on or after start date.'
                    : endOrderHint(pastChecks)
                }
                disabled={saving}
                onChange={(v) => setPastEditBuf((b) => ({ ...b, end_date: v }))}
              />
            </div>

            <MobileCalendarFieldSet
              buf={pastEditBuf}
              setBuf={setPastEditBuf}
              checks={pastChecks}
              disabled={saving}
            />

            {willReopenPastTerm(editingPast, pastEditBuf) && (
              <MobileAlert tone="warning">
                Today ({fmtDate(today)}) falls within this date range. Saving will reopen this term as
                the <strong>Current Term</strong>
                {currentTerm && currentTerm.id !== editingPast.id
                  ? rank(currentTerm) > rank(editingPast) && !upcomingTerm
                    ? ` and move ${formatPeriodLabel(currentTerm)} to Upcoming.`
                    : ` and replace ${formatPeriodLabel(currentTerm)} as the active term.`
                  : '.'}
              </MobileAlert>
            )}

            {formError && <MobileAlert tone="error">{formError}</MobileAlert>}
          </div>
        )}
      </FullScreenSheet>

      {/* 5. Confirm Past Term Save / Reopen */}
      {(() => {
        const p = confirmPastSave;
        const reopening = Boolean(p && willReopenPastTerm(p, pastEditBuf));
        const extended = Boolean(
          p && pastEditBuf.end_date && p.end_date && pastEditBuf.end_date > String(p.end_date).slice(0, 10)
        );
        const termLabel = p
          ? formatPeriodLabel({ school_year: p.school_year, semester: pastEditBuf.semester || p.semester })
          : '';
        const rangeStr = `${fmtDate(pastEditBuf.start_date)} — ${fmtDate(pastEditBuf.end_date)}`;
        const otherActiveNote =
          reopening && currentTerm && p && currentTerm.id !== p.id
            ? rank(currentTerm) > rank(p) && !upcomingTerm
              ? ` ${formatPeriodLabel(currentTerm)} will move to Upcoming until this term ends.`
              : ` ${formatPeriodLabel(currentTerm)} will no longer be the current term.`
            : '';

        return (
          <MobileConfirmSheet
            open={Boolean(p)}
            title={
              reopening
                ? 'Reopen past term as Current Term?'
                : extended
                  ? 'Save extended dates for past term?'
                  : 'Save changes to past term?'
            }
            tone={reopening ? 'warning' : 'default'}
            confirmLabel={reopening ? 'Yes, Reopen Term' : 'Save Changes'}
            busyLabel="Saving…"
            busy={saving}
            onConfirm={() => p && savePastEdit(p)}
            onCancel={() => {
              if (!saving) setConfirmPastSave(null);
            }}
          >
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
              {reopening
                ? `You updated ${termLabel} to ${rangeStr}. Because today (${fmtDate(
                    today
                  )}) falls within this date range, saving will reopen it as the Current Term and make it editable again.${otherActiveNote}`
                : `You are about to save changes to ${termLabel} (${rangeStr}). It will remain closed in Past Academic Terms.`}
            </p>
          </MobileConfirmSheet>
        );
      })()}
    </MobileShell>
  );
}

export default function MobileAcademicTermsPage() {
  return (
    <ScopedPeriodProvider>
      <MobileAcademicTermsContent />
    </ScopedPeriodProvider>
  );
}
