'use strict';

/**
 * The VPAA's deadlines per term, in days before a school-calendar date, and the
 * due dates they give (table term_due_dates, migration 021).
 *
 *   Learning plan   approved N days before Start of classes      (default 7)
 *   TOS             due N days before the Midterm and Final exam (default 14)
 *   Questionnaire   due N days before the Midterm and Final exam (default 14)
 *   Program Head review window, in days (default 7): guidance only
 *
 * A new term starts with the previous term's numbers. The dates come from the term's
 * own calendar dates (academic_periods.classes_start / midterm_exam / final_exam) and
 * are worked out again every time they are read, so a corrected calendar shows at
 * once. A missing calendar date gives no due date (never an invented one).
 *
 * Other modules read GET /api/terms/:id/deadlines.
 */

const db = require('../models');

const ANCHORS = {
  start_of_classes: { field: 'classes_start', label: 'Start of classes' },
  midterm: { field: 'midterm_exam', label: 'Midterm exam' },
  final: { field: 'final_exam', label: 'Final exam' },
};

const ITEMS = [
  { item: 'learning_plan', label: 'Learning plan approved', anchor: 'start_of_classes', setting: 'learning_plan', default: 7 },
  { item: 'tos_midterm', label: 'TOS (Midterm)', anchor: 'midterm', setting: 'tos', default: 14 },
  { item: 'tos_final', label: 'TOS (Final)', anchor: 'final', setting: 'tos', default: 14 },
  { item: 'questionnaire_midterm', label: 'Questionnaire (Midterm)', anchor: 'midterm', setting: 'questionnaire', default: 14 },
  { item: 'questionnaire_final', label: 'Questionnaire (Final)', anchor: 'final', setting: 'questionnaire', default: 14 },
];
const REVIEW = { item: 'program_head_review', setting: 'program_head_review', default: 7 };
const SETTINGS = ['learning_plan', 'tos', 'questionnaire', 'program_head_review'];
const DEFAULTS = { learning_plan: 7, tos: 14, questionnaire: 14, program_head_review: 7 };

const dateOnly = (d) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : null);

/** "2026-08-10" − 7 days → "2026-08-03"; null when there is no anchor date. */
function dueDateFrom(anchorDate, daysBefore) {
  const d = dateOnly(anchorDate);
  if (!d || !Number.isFinite(Number(daysBefore))) return null;
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - Number(daysBefore));
  return t.toISOString().slice(0, 10);
}

/**
 * A term's deadlines from its settings (no database).
 *   period    { classes_start, midterm_exam, final_exam }
 *   settings  { learning_plan, tos, questionnaire, program_head_review } in days
 * → { settings, items: [{ item, label, anchor, anchor_label, anchor_date, days_before, due_date, missing }] }
 */
function computeDeadlines(period, settings) {
  const s = { ...DEFAULTS, ...(settings || {}) };
  const items = ITEMS.map((it) => {
    const anchor = ANCHORS[it.anchor];
    const anchorDate = dateOnly(period && period[anchor.field]);
    const days = Number(s[it.setting]);
    return {
      item: it.item,
      label: it.label,
      anchor: it.anchor,
      anchor_label: anchor.label,
      anchor_date: anchorDate,
      days_before: days,
      due_date: dueDateFrom(anchorDate, days),
      missing: anchorDate ? null : `The school calendar has no ${anchor.label} date for this term yet, so there is no due date.`,
    };
  });
  return { settings: s, items };
}

/** "Submit by Jul 27, Program Head approves by Aug 3": the learning plan's two dates. */
function reviewGuidance(items, reviewDays) {
  const lp = items.find((i) => i.item === 'learning_plan');
  if (!lp || !lp.due_date) return null;
  return { submit_by: dueDateFrom(lp.due_date, reviewDays), approve_by: lp.due_date };
}

const rank = (p) => {
  const y = Number((String(p.school_year || '').match(/\d{4}/) || [0])[0]);
  const s = String(p.semester || '').toLowerCase();
  const sem = s.includes('2') || s.includes('second') ? 2 : (s.includes('summer') || s === '3' ? 3 : 1);
  return y * 10 + sem;
};

/** The settings stored for a term, else the previous term's, else the defaults. */
async function settingsFor(period, { transaction } = {}) {
  const read = async (periodId) => {
    const rows = await db.TermDueDate.findAll({ where: { academic_period_id: periodId }, raw: true, transaction });
    if (!rows.length) return null;
    const out = {};
    for (const it of [...ITEMS, REVIEW]) {
      const r = rows.find((x) => x.item === it.item);
      if (r && out[it.setting] === undefined) out[it.setting] = Number(r.days_before);
    }
    return out;
  };
  const own = await read(period.academic_period_id);
  if (own) return { settings: { ...DEFAULTS, ...own }, source: 'term' };
  const all = await db.AcademicPeriod.findAll({ raw: true, transaction });
  const earlier = all.filter((p) => rank(p) < rank(period)).sort((a, b) => rank(b) - rank(a));
  for (const p of earlier) {
    const prev = await read(p.academic_period_id);
    if (prev) return { settings: { ...DEFAULTS, ...prev }, source: 'previous', from: p.label };
  }
  return { settings: { ...DEFAULTS }, source: 'default' };
}

/**
 * Fill the deadline registry (utils/deadlineHelper.js setTermDays) from term_due_dates, so
 * the learning-plan and TOS deadlines used everywhere (Course Details, reminders, dashboards)
 * follow the VPAA's days. Runs at startup, after every save and on the hourly term roll.
 */
async function refreshDeadlineDays() {
  try {
    const rows = await db.TermDueDate.findAll({ attributes: ['academic_period_id', 'item', 'days_before'], raw: true });
    const map = new Map();
    for (const r of rows) {
      const id = Number(r.academic_period_id);
      if (!map.has(id)) map.set(id, {});
      map.get(id)[r.item] = Number(r.days_before);
    }
    require('../utils/deadlineHelper').setTermDays(map);
  } catch (err) {
    // Before migration 021 there is no table: the defaults apply.
  }
}

/** Store the settings and the dates they give (one row per item). */
async function writeRows(period, computed, actor, { transaction } = {}) {
  const rows = [
    ...computed.items.map((i) => ({ item: i.item, days_before: i.days_before, anchor: i.anchor, due_date: i.due_date })),
    { item: REVIEW.item, days_before: computed.settings.program_head_review, anchor: null, due_date: null },
  ];
  for (const r of rows) {
    const had = await db.TermDueDate.findOne({ where: { academic_period_id: period.academic_period_id, item: r.item }, transaction });
    if (had) {
      if (had.days_before !== r.days_before || dateOnly(had.due_date) !== r.due_date || had.anchor !== r.anchor) {
        await had.update({ ...r, ...(actor ? { set_by: actor.user_id } : {}) }, { transaction });
      }
    } else {
      await db.TermDueDate.create({ academic_period_id: period.academic_period_id, ...r, set_by: actor ? actor.user_id : null }, { transaction });
    }
  }
  if (!transaction) await refreshDeadlineDays();
}

/**
 * A term's deadlines (stored the first time they're read, with the previous term's
 * numbers; dates refreshed from the calendar on every read).
 */
async function termDeadlines(periodId) {
  const period = await db.AcademicPeriod.findByPk(periodId);
  if (!period) return null;
  const { settings, source, from } = await settingsFor(period);
  const computed = computeDeadlines(period, settings);
  await writeRows(period, computed, null);
  return {
    academic_period_id: period.academic_period_id,
    term: period.label,
    settings: computed.settings,
    settings_source: source,
    copied_from: from || null,
    items: computed.items,
    review: { days: computed.settings.program_head_review, ...(reviewGuidance(computed.items, computed.settings.program_head_review) || {}) },
  };
}

/** The VPAA saves the numbers. → termDeadlines() */
async function saveTermDeadlines(periodId, input, actor) {
  const period = await db.AcademicPeriod.findByPk(periodId);
  if (!period) return null;
  const { settings } = await settingsFor(period);
  const next = { ...settings };
  for (const k of SETTINGS) {
    if (input[k] === undefined || input[k] === null || input[k] === '') continue;
    const n = Number(input[k]);
    if (!Number.isInteger(n) || n < 0 || n > 120) {
      throw Object.assign(new Error('Days must be a whole number from 0 to 120.'), { status: 400 });
    }
    next[k] = n;
  }
  await writeRows(period, computeDeadlines(period, next), actor);
  return termDeadlines(periodId);
}

/** Every term's learning-plan due date: Map(academic_period_id → 'YYYY-MM-DD'), for the reminders. */
async function learningPlanDueDates() {
  try {
    const rows = await db.TermDueDate.findAll({ where: { item: 'learning_plan' }, raw: true });
    return new Map(rows.filter((r) => r.due_date).map((r) => [Number(r.academic_period_id), dateOnly(r.due_date)]));
  } catch {
    return new Map();   // before migration 021
  }
}

module.exports = {
  refreshDeadlineDays,
  ITEMS, ANCHORS, DEFAULTS,
  dueDateFrom, computeDeadlines, reviewGuidance,
  termDeadlines, saveTermDeadlines, learningPlanDueDates,
};
