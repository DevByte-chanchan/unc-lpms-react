'use strict';

// Ported from the stand-alone Course Assignment module (server/utils/courseNumbers.js).
/**
 * Course numbers — every value implied by a course's LEC / LAB units and its
 * hours per week. The Program of Study gives LEC, LAB, TOTAL and Hrs/Week;
 * everything else here is worked out, never typed in and never stored.
 *
 * The one place that does this arithmetic: the PDF parser and its checks, the
 * upload preview, the course API (and through it the course cards and detail
 * page) and later the syllabus module all call it.
 *
 *   courseNumbers({ lec, lab, totalUnits, hrsPerWeek, nonCredit })
 *   fromCourse(course)       the same numbers, read back from the stored
 *                            `credit` ("2 LEC, 1 LAB") and `contact_hrs`
 *                            ("2 Hrs Lec, 3 Hrs Lab") strings; null if they don't parse
 *   formatCredit / formatContactHrs   the stored formats, written by the upload
 *
 * Hours: one lecture unit is one hour a week, so a course with a lab spends
 * `lec` hours in lecture and the rest of its weekly hours in the lab. A course
 * with no lab spends ALL its hours in lecture; NSTP's 3 units / 4 hrs is what the
 * PDF says, and the PDF is the authority, so the hours are kept as given.
 *
 * A non-credit course (SOCARTS, "(2)" in the PDF) carries 0 credit units but
 * its hours still count towards every hour total.
 *
 * THE HOURS RULE (Dean, 2026): 1 unit = 18 hours a semester.
 *   lecture hrs/week = lecture units; lab hrs/week = lab units × 3
 *     2 lec + 1 lab → 2 + 3 = 5 hrs/week × 18 = 90 hours; 3 lec → 3 × 18 = 54 hours
 *   exam hours: with a lab 5 + 5 = 10, lecture only 3 + 3 = 6
 *   hours for topics = total hours − exam hours
 * The Program of Study's Hrs/Week is used when it gives one; a different value from
 * the rule is flagged (hrs_mismatch) in the upload preview.
 */
const { WEEKS_PER_SEMESTER, EXAM_WEEKS } = require('./courseCodeRules.js');



/** Expected lab hours per week for one lab unit. */
const LAB_HOURS_PER_UNIT = 3;
/** Exam hours in a semester (midterm + final): with a lab 5 + 5, lecture only 3 + 3. */
const EXAM_HOURS_WITH_LAB = 10;
const EXAM_HOURS_LECTURE = 6;

/** Hrs/week from the units alone: lecture units + lab units × 3. */
const hrsPerWeekFromUnits = (lec, lab) => (Number(lec) || 0) + (Number(lab) || 0) * LAB_HOURS_PER_UNIT;

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const round2 = (n) => Math.round(n * 100) / 100;

/**
 * @returns null when LEC is unknown; otherwise
 * { lec, lab, non_credit, credit_units, total_units, hrs_per_week,
 *   lec_hrs_week, lab_hrs_week, hrs_per_lab_unit,
 *   contact_hrs_semester, lec_hrs_semester, lab_hrs_semester,
 *   instructional_hrs, weeks_per_semester, exam_weeks,
 *   total_hours, exam_hours, topic_hours, hrs_per_week_rule, hrs_mismatch, hrs_source }
 * Without Hrs/Week the hours come from the units (the hours rule).
 */
function courseNumbers({ lec, lab, totalUnits, hrsPerWeek, nonCredit = false } = {}) {
  const L = num(lec);
  const B = num(lab) ?? 0;
  if (L === null) return null;
  const ruleH = hrsPerWeekFromUnits(L, B);
  const given = num(hrsPerWeek);
  const H = given ?? ruleH;
  const nc = !!nonCredit;
  const hasLab = B > 0;
  const labHrs = hasLab ? Math.max(0, H - L) : 0;
  const lecHrs = hasLab ? Math.min(L, H) : H;
  return {
    lec: L,
    lab: B,
    non_credit: nc,
    credit_units: nc ? 0 : L + B,
    // What the PDF's TOTAL column said (null when not given). Kept so the row
    // check can compare it with lec + lab.
    total_units: num(totalUnits),
    hrs_per_week: H,
    lec_hrs_week: lecHrs,
    lab_hrs_week: labHrs,
    hrs_per_lab_unit: hasLab ? round2(labHrs / B) : null,
    contact_hrs_semester: H * WEEKS_PER_SEMESTER,
    lec_hrs_semester: lecHrs * WEEKS_PER_SEMESTER,
    lab_hrs_semester: labHrs * WEEKS_PER_SEMESTER,
    instructional_hrs: H * (WEEKS_PER_SEMESTER - EXAM_WEEKS),
    weeks_per_semester: WEEKS_PER_SEMESTER,
    exam_weeks: EXAM_WEEKS,
    // The hours rule: 1 unit = 18 hours a semester; exams 10 hours with a lab, 6 without.
    total_hours: H * WEEKS_PER_SEMESTER,
    exam_hours: hasLab ? EXAM_HOURS_WITH_LAB : EXAM_HOURS_LECTURE,
    topic_hours: H * WEEKS_PER_SEMESTER - (hasLab ? EXAM_HOURS_WITH_LAB : EXAM_HOURS_LECTURE),
    hrs_per_week_rule: ruleH,
    hrs_mismatch: given !== null && given !== ruleH,
    hrs_source: given !== null ? 'program_of_study' : 'units',
  };
}

/** "2 LEC, 1 LAB"; a non-credit course keeps its units in brackets: "(2) LEC, 0 LAB". */
function formatCredit({ lec, lab, nonCredit = false }) {
  const L = num(lec) ?? 0;
  const B = num(lab) ?? 0;
  return (nonCredit ? '(' + L + ')' : String(L)) + ' LEC, ' + B + ' LAB';
}

/** "2 Hrs Lec, 3 Hrs Lab", or "3 Hrs Lec" for a course without a lab. */
function formatContactHrs({ lec, lab, hrsPerWeek }) {
  const n = courseNumbers({ lec, lab, hrsPerWeek });
  if (!n) return null;
  return n.lab > 0
    ? n.lec_hrs_week + ' Hrs Lec, ' + n.lab_hrs_week + ' Hrs Lab'
    : n.lec_hrs_week + ' Hrs Lec';
}

const CREDIT_RE = /^\s*(\(?)\s*(\d+(?:\.\d+)?)\s*\)?\s*LEC\s*(?:,\s*(\d+(?:\.\d+)?)\s*LAB)?\s*$/i;
const HOURS_RE = /^\s*(\d+(?:\.\d+)?)\s*Hrs?\s*Lec\s*(?:,\s*(\d+(?:\.\d+)?)\s*Hrs?\s*Lab)?\s*$/i;

/** The numbers for a stored course, or null when its strings aren't in the fixed format. */
function fromCourse(course) {
  if (!course) return null;
  const c = String(course.credit || '').match(CREDIT_RE);
  const h = String(course.contact_hrs || '').match(HOURS_RE);
  if (!c) return null;
  const nonCredit = c[1] === '(';
  const lec = Number(c[2]);
  const lab = c[3] !== undefined ? Number(c[3]) : 0;
  // No (readable) hours on record: worked out from the units.
  const hrsPerWeek = h ? Number(h[1]) + (h[2] !== undefined ? Number(h[2]) : 0) : null;
  return courseNumbers({ lec, lab, hrsPerWeek, nonCredit });
}

module.exports = {
  LAB_HOURS_PER_UNIT,
  EXAM_HOURS_WITH_LAB,
  EXAM_HOURS_LECTURE,
  hrsPerWeekFromUnits,
  courseNumbers,
  formatCredit,
  formatContactHrs,
  fromCourse,
  WEEKS_PER_SEMESTER,
  EXAM_WEEKS,
};
