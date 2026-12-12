'use strict';

/**
 * A term's deadlines (table term_due_dates, migration 021), as ONE rule with the rest of the
 * system: utils/deadlineHelper.js (DevByte-chanchan, a9e4cf8).
 *
 *   Learning plan   submitted by 7 days before Start of classes (the last week is for approval);
 *                   an unapproved plan is Overdue once Start of classes is reached
 *   TOS             due 7 days before the Midterm / Final exam (unless the TOS sets an override)
 *   Questionnaire   with the TOS: 7 days before the Midterm / Final exam
 *
 * The dates come from the term's own calendar (academic_periods.classes_start / midterm_exam /
 * final_exam) through deadlineHelper and are worked out again on every read, so a corrected
 * calendar shows at once; a missing calendar date gives no due date. The rows are a record of
 * what was shown (Faculty Compliance, NTEs); the number of days is no longer set per term.
 *
 * Other modules read GET /api/terms/:id/deadlines.
 */

const db = require('../models');
const {
  DAYS_BEFORE_DEADLINE, deriveLearningPlanDeadline, deriveTosDeadline,
} = require('../utils/deadlineHelper');

const ANCHORS = {
  start_of_classes: { field: 'classes_start', label: 'Start of classes' },
  midterm: { field: 'midterm_exam', label: 'Midterm exam' },
  final: { field: 'final_exam', label: 'Final exam' },
};

const ITEMS = [
  { item: 'learning_plan', label: 'Learning plan submitted', anchor: 'start_of_classes' },
  { item: 'tos_midterm', label: 'TOS (Midterm)', anchor: 'midterm' },
  { item: 'tos_final', label: 'TOS (Final)', anchor: 'final' },
  { item: 'questionnaire_midterm', label: 'Questionnaire (Midterm)', anchor: 'midterm' },
  { item: 'questionnaire_final', label: 'Questionnaire (Final)', anchor: 'final' },
];
// The one rule (deadlineHelper): 7 days before each anchor; the Program Head's approval week is the last 7.
const DEFAULTS = { learning_plan: DAYS_BEFORE_DEADLINE, tos: DAYS_BEFORE_DEADLINE, questionnaire: DAYS_BEFORE_DEADLINE, program_head_review: DAYS_BEFORE_DEADLINE };
const REVIEW = { item: 'program_head_review' };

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
 * A term's deadlines (no database), from deadlineHelper.
 *   period  { classes_start, midterm_exam, final_exam }
 * → { settings, items: [{ item, label, anchor, anchor_label, anchor_date, days_before, due_date, overdue_date, missing }] }
 *   overdue_date: when an unapproved item is Overdue (the learning plan: Start of classes;
 *   the TOS / questionnaire: the day after its due date).
 */
function computeDeadlines(period) {
  const lp = deriveLearningPlanDeadline(period);
  const items = ITEMS.map((it) => {
    const anchor = ANCHORS[it.anchor];
    const anchorDate = dateOnly(period && period[anchor.field]);
    let due = null;
    let overdue = null;
    if (it.item === 'learning_plan') {
      due = lp.deadlineDate;
      overdue = lp.overdueDate;
    } else {
      const tosInfo = deriveTosDeadline(period, it.anchor === 'final' ? 'Finals' : 'Midterm');
      due = tosInfo.deadlineDate;
      overdue = tosInfo.overdueDate;
    }
    return {
      item: it.item,
      label: it.label,
      anchor: it.anchor,
      anchor_label: anchor.label,
      anchor_date: anchorDate,
      days_before: DAYS_BEFORE_DEADLINE,
      due_date: due,
      overdue_date: overdue,
      missing: anchorDate ? null : `The school calendar has no ${anchor.label} date for this term yet, so there is no due date.`,
    };
  });
  return { settings: { ...DEFAULTS }, items };
}

/** "Submit by Jul 27, Program Head approves by Aug 3": the learning plan's two dates. */
function reviewGuidance(items) {
  const lp = items.find((i) => i.item === 'learning_plan');
  if (!lp || !lp.due_date) return null;
  return { submit_by: lp.due_date, approve_by: dueDateFrom(lp.overdue_date, 1) };
}

/** Store the dates shown (one row per item). */
async function writeRows(period, computed, actor, { transaction } = {}) {
  const rows = [
    ...computed.items.map((i) => ({ item: i.item, days_before: i.days_before, anchor: i.anchor, due_date: i.due_date })),
    { item: REVIEW.item, days_before: DEFAULTS.program_head_review, anchor: null, due_date: null },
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
}

/** A term's deadlines (dates from the calendar, worked out on every read). */
async function termDeadlines(periodId) {
  const period = await db.AcademicPeriod.findByPk(periodId);
  if (!period) return null;
  const computed = computeDeadlines(period);
  await writeRows(period, computed, null);
  return {
    academic_period_id: period.academic_period_id,
    term: period.label,
    settings: computed.settings,
    settings_source: 'rule',
    copied_from: null,
    items: computed.items,
    review: { days: DEFAULTS.program_head_review, ...(reviewGuidance(computed.items) || {}) },
  };
}

/** The number of days is fixed by the one deadline rule; there is nothing to save. */
async function saveTermDeadlines() {
  throw Object.assign(new Error('Deadlines follow one rule: the learning plan is submitted 7 days before Start of classes, the TOS 7 days before each exam. Set the term\'s school calendar dates instead.'), { status: 400 });
}

module.exports = {
  ITEMS, ANCHORS, DEFAULTS,
  dueDateFrom, computeDeadlines, reviewGuidance,
  termDeadlines, saveTermDeadlines,
};
