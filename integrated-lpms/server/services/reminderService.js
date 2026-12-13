'use strict';

// The automatic reminders (ported from the Submissions module, composition branch v2: utils/reminderJob.js). Once an
// hour it looks at every learning plan still with its instructor (draft or returned), against the due date its program
// set for the term (TermDeadlines), and sends what is due today:
//   - the term's start date: "start your learning plan (due DATE)" to each instructor (panel feedback, Nov 2026)
//   - due-date reminders: the term's remind_before days (default 7, 3, 1 and 0 days before), then every
//     overdue_every days (default 3) once overdue
//   - a returned plan not resubmitted 3 and 7 days after the return: the instructor, and their Program Head
//   - Mondays: the Program Head's summary of plans not submitted; the Director's summary of references that need attention
//   - a plan 7, 14, 21... days overdue: one summary to the Dean of its department
//   - approvers a plan has waited on 3 days (Director, Program Head) or 7 days (Dean), and every multiple of that
// Running it twice changes nothing: every notice is first claimed in ReminderLog under (subject, kind, day), whose
// unique key refuses a second one. Nothing goes out before 8 AM school time, or for a plan whose reminders are paused;
// a plan reminded or poked in the last 20 hours is left alone. Off when LPMS_REMINDERS=0.

const { Op } = require('sequelize');
const db = require('../models');
const { computeWorkflowState } = require('../utils/workflowRules');
const { createNotification } = require('./notifyService');
const { sendMail, currentMode } = require('./mailer');
const { yearsRule, healthCounts, healthText } = require('../utils/referenceHealth');
const { deriveLearningPlanDeadline, deriveTosDeadline } = require('../utils/deadlineHelper');

const BEFORE_DUE = [7, 3, 1, 0];
const OVERDUE_EVERY_DAYS = 3;
const QUIET_HOURS = 20;
const DIGEST_WEEKDAY = 1; // Monday
const APPROVER_WAIT_DAYS = 3;
const DEAN_WAIT_DAYS = 7;
const RETURNED_REMIND_DAYS = [3, 7];
const DEAN_OVERDUE_DAYS = 7;
const SEND_FROM_HOUR = 8;
const CHECK_EVERY_MS = 60 * 60 * 1000;

// ---- pure rules (exported for the tests)
const timezoneOf = (env = process.env) => {
  const zone = String(env.LPMS_TIMEZONE || '').trim() || 'Asia/Manila';
  try { new Intl.DateTimeFormat('en-CA', { timeZone: zone }); return zone; } catch { return 'Asia/Manila'; }
};
// { day: 'YYYY-MM-DD', hour: 0-23, weekday: 0-6 } in the school's zone at `now`
const schoolClock = (now, timeZone) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(now).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday) };
};
const dayOf = (value) => (value ? (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10) : null);
// whole days from today to due: 3 = due in three days, 0 = today, -2 = two days overdue
const daysUntil = (due, today) => Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
const scheduleOf = (deadline) => {
  const raw = deadline?.remind_before;
  const before = raw == null || raw === '' ? BEFORE_DUE : String(raw).split(',').map(Number).filter((n) => Number.isInteger(n) && n >= 0);
  const every = deadline?.overdue_every;
  return { before, every: every == null || every === '' ? OVERDUE_EVERY_DAYS : Number(every) };
};
const reminderKindFor = (days, schedule) => {
  if (!Number.isInteger(days)) return null;
  if (days >= 0) return schedule.before.includes(days) ? (days === 0 ? 'due' : `before-${days}`) : null;
  return schedule.every > 0 && (-days) % schedule.every === 0 ? 'overdue' : null;
};
const reminderText = (days, returned) => {
  const when = days > 1 ? `due in ${days} days` : days === 1 ? 'due tomorrow' : days === 0 ? 'due today' : `${-days} day${days === -1 ? '' : 's'} overdue`;
  return `reminder: ${returned ? 'resubmit' : 'submit'} your learning plan (${when})`;
};
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const formatCalendarDay = (dateOnly) => {
  const d = dayOf(dateOnly);
  if (!d) return '';
  const [y, m, day] = d.split('-').map(Number);
  if (!y || !m || !day) return d;
  return `${SHORT_MONTHS[m - 1]} ${day}, ${y}`;
};
/**
 * Calendar-driven Learning Plan reminder triggers anchored on `classes_start`:
 * - 2 weeks ahead (14 days before classes_start): remind instructor to submit by (classes_start - 7 days)
 * - 1 week ahead (7 days before classes_start): notify instructor if still not submitted
 */
const learningPlanReminderWindow = (classesStart, today) => {
  const lp = deriveLearningPlanDeadline({ classes_start: classesStart });
  if (!lp.classesStartDate || !today) {
    return {
      classesStartDate: null,
      submissionDueDate: null,
      advanceReminderDate: null,
      daysToClasses: null,
      sendTwoWeeksAhead: false,
      sendSubmissionDueUnsubmitted: false,
    };
  }
  const daysToClasses = daysUntil(lp.classesStartDate, today);
  return {
    classesStartDate: lp.classesStartDate,
    submissionDueDate: lp.submissionDueDate,
    advanceReminderDate: lp.advanceReminderDate,
    daysToClasses,
    sendTwoWeeksAhead: daysToClasses <= 14 && daysToClasses > 7,
    sendSubmissionDueUnsubmitted: daysToClasses <= 7,
  };
};
const buildTwoWeeksAheadNotice = ({ courseCode, classesStartDate, submissionDueDate, termLabel = '' }) => {
  const duePretty = formatCalendarDay(submissionDueDate);
  const startPretty = formatCalendarDay(classesStartDate);
  const termPhrase = termLabel ? ` for ${termLabel}` : '';
  const emailText = `classes${termPhrase} start on ${startPretty}; please submit your learning plan by ${duePretty} (1 week before start of classes) to allow 1 week for approval`;
  return {
    title: `${courseCode}: Learning Plan Submission Reminder`,
    message: `${courseCode} — Classes${termPhrase} start on ${startPretty}. Please submit your learning plan by ${duePretty} (1 week before start of classes) so approvers have 1 week for review.`,
    emailText,
  };
};
const buildSubmissionDueUnsubmittedNotice = ({ courseCode, classesStartDate, submissionDueDate, termLabel = '' }) => {
  const duePretty = formatCalendarDay(submissionDueDate);
  const startPretty = formatCalendarDay(classesStartDate);
  const termPhrase = termLabel ? ` for ${termLabel}` : '';
  const emailText = `your learning plan${termPhrase} has not yet been submitted as of the ${duePretty} submission deadline (1 week before classes start on ${startPretty}); submit now to allow approval before classes start`;
  return {
    title: `${courseCode}: Learning Plan Not Yet Submitted`,
    message: `${courseCode} — Your learning plan${termPhrase} has not been submitted yet as of the ${duePretty} submission deadline (1 week before classes start on ${startPretty}). Submit immediately so reviewers can complete approval before classes begin.`,
    emailText,
  };
};

/**
 * Calendar-driven TOS reminder triggers anchored on `midterm_exam` / `final_exam`:
 * - 2 weeks ahead (14 days before exam): remind instructor to create & submit TOS by (exam - 7 days)
 * - 1 week ahead (7 days before exam): notify instructor if still not submitted
 */
const tosReminderWindow = (examDateRaw, today, examPeriod = 'Midterm') => {
  const isFinals = String(examPeriod || 'Midterm').trim().toLowerCase().startsWith('final');
  const periodMock = isFinals ? { final_exam: examDateRaw } : { midterm_exam: examDateRaw };
  const tos = deriveTosDeadline(periodMock, isFinals ? 'Finals' : 'Midterm');
  if (!tos.examDate || !today) {
    return {
      examDate: null,
      submissionDueDate: null,
      advanceReminderDate: null,
      daysToExam: null,
      sendTwoWeeksAhead: false,
      sendSubmissionDueUnsubmitted: false,
    };
  }
  const daysToExam = daysUntil(tos.examDate, today);
  return {
    examDate: tos.examDate,
    submissionDueDate: tos.submissionDueDate,
    advanceReminderDate: tos.advanceReminderDate,
    daysToExam,
    sendTwoWeeksAhead: daysToExam <= 14 && daysToExam > 7,
    sendSubmissionDueUnsubmitted: daysToExam <= 7,
  };
};

const buildTosTwoWeeksAheadNotice = ({ courseCode, examPeriod = 'Midterm', examDate, submissionDueDate, termLabel = '' }) => {
  const duePretty = formatCalendarDay(submissionDueDate);
  const examPretty = formatCalendarDay(examDate);
  const periodName = String(examPeriod || 'Midterm').trim().toLowerCase().startsWith('final') ? 'Final' : 'Midterm';
  const termPhrase = termLabel ? ` (${termLabel})` : '';
  const emailText = `${periodName} exams${termPhrase} begin on ${examPretty}; please create and submit your ${periodName} Table of Specifications by ${duePretty} (1 week before the exam) so your Program Head or Dean has 1 week for approval`;
  return {
    title: `${courseCode}: Prepare ${periodName} TOS`,
    message: `${courseCode} — ${periodName} exams${termPhrase} start on ${examPretty}. Please create and submit your ${periodName} TOS by ${duePretty} (1 week before the exam) to leave 1 week for approval.`,
    emailText,
  };
};

const buildTosSubmissionDueUnsubmittedNotice = ({ courseCode, examPeriod = 'Midterm', examDate, submissionDueDate, termLabel = '' }) => {
  const duePretty = formatCalendarDay(submissionDueDate);
  const examPretty = formatCalendarDay(examDate);
  const periodName = String(examPeriod || 'Midterm').trim().toLowerCase().startsWith('final') ? 'Final' : 'Midterm';
  const termPhrase = termLabel ? ` (${termLabel})` : '';
  const emailText = `your ${periodName} Table of Specifications${termPhrase} has not yet been submitted as of the ${duePretty} deadline (1 week before the exam on ${examPretty}); submit now so it can be approved before exam day`;
  return {
    title: `${courseCode}: ${periodName} TOS Not Yet Submitted`,
    message: `${courseCode} — Your ${periodName} TOS${termPhrase} has not been submitted yet as of the ${duePretty} deadline (1 week before the exam on ${examPretty}). Submit immediately so it can be approved before exam day.`,
    emailText,
  };
};
const someCodes = (codes, shown = 3) => codes.slice(0, shown).join(', ') + (codes.length > shown ? ` +${codes.length - shown} more` : '');
const everyMultiple = (n, limit) => Number.isInteger(n) && n >= limit && n % limit === 0;
const plural = (n, word = 'learning plan') => `${n} ${word}${n === 1 ? '' : 's'}`;

const semesterKey = (sem) => {
  const v = String(sem || '').trim().toLowerCase();
  if (v.startsWith('1') || v.includes('first')) return '1st';
  if (v.startsWith('2') || v.includes('second')) return '2nd';
  if (v.includes('sum') || v.includes('mid')) return 'summer';
  return v;
};

// Writes the row that claims one notice; false when it was already sent.
const claim = async (subject, kind, day) => {
  if (await db.ReminderLog.findOne({ where: { subject, kind, day }, attributes: ['id'], raw: true })) return false;
  try {
    await db.ReminderLog.create({ subject, kind, day });
    return true;
  } catch (err) {
    if (err?.name === 'SequelizeUniqueConstraintError') return false;
    throw err;
  }
};

const notify = (recipientUserId, recipientRole, type, title, message, link, offeringId = null, academicPeriodId = null) =>
  createNotification({ recipientUserId, recipientRole, type, title, message, link, offeringId, academicPeriodId, actorRole: 'SYSTEM' });
const mailOn = () => currentMode() !== 'off';
const email = (to, courseCode, text, areaLabel = 'assigned learning plans') => sendMail({
  to, subject: `LPMS reminder: ${courseCode}`, text: `${courseCode} - ${text}.\n\nOpen LPMS and submit it from your ${areaLabel}.`,
});

// Every plan with its people, stage, academic period calendar, and term deadline (the newest assignment of each offering).
const loadPlans = async () => {
  const [deadlines, periods, assigns] = await Promise.all([
    db.TermDeadline.findAll({ raw: true }),
    db.AcademicPeriod.findAll({ raw: true }),
    db.CourseOfferingAssignment.findAll({
      where: { pc_offering_id: { [Op.ne]: null } },
      include: [
        { model: db.ProgramCourseOffering, as: 'offering', required: true, include: [
          { model: db.Course, as: 'course' }, { model: db.Program, as: 'program' }, { model: db.Department, as: 'department' },
        ] },
        { model: db.User, as: 'instructorUser', attributes: ['user_id', 'email', 'is_active', 'status'], required: false },
        { model: db.AssignmentWorkflowLog, as: 'logs' },
      ],
      order: [['co_assign_id', 'DESC']],
    }),
  ]);
  const seen = new Set();
  const plans = [];
  for (const a of assigns) {
    if (seen.has(a.pc_offering_id)) continue;
    seen.add(a.pc_offering_id);
    const off = a.offering;
    const logs = [...(a.logs || [])].sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt) || x.log_id - y.log_id);
    const wf = computeWorkflowState(logs, off);
    const deadline = deadlines.find((d) => Number(d.program_id) === Number(off.program_id)
      && String(d.school_year || '').trim() === String(off.school_year || '').trim() && semesterKey(d.semester) === semesterKey(off.semester)) || null;
    const period = periods.find((per) => (off.academic_period_id && Number(per.academic_period_id) === Number(off.academic_period_id))
      || (a.academic_period_id && Number(per.academic_period_id) === Number(a.academic_period_id))
      || (String(per.school_year || '').trim() === String(off.school_year || '').trim() && semesterKey(per.semester) === semesterKey(off.semester))) || null;
    // Not yet set by the OVPAA (Planned): no deadlines, no reminders.
    if (period && period.status === 'Planned') continue;
    const lp = deriveLearningPlanDeadline(period);
    const lastOf = (test) => [...logs].reverse().find(test) || null;
    const user = a.instructorUser;
    plans.push({
      offeringId: Number(a.pc_offering_id),
      revisionNumber: Number(off.revision_number || 1),
      courseCode: off.course?.course_no || a.course_code || `Offering ${a.pc_offering_id}`,
      programId: Number(off.program_id),
      academicPeriodId: Number(period?.academic_period_id || off.academic_period_id || a.academic_period_id) || null,
      termLabel: period?.label || (off.semester && off.school_year ? `${off.semester} SY ${off.school_year}` : ''),
      periodStatus: period?.status || null,
      classesStartDate: lp.classesStartDate,
      midtermExamDate: dayOf(period?.midterm_exam),
      finalExamDate: dayOf(period?.final_exam),
      learningPlanApproved: Boolean(off.approved_at),
      submissionDueDate: lp.submissionDueDate || dayOf(deadline?.syllabus_due),
      advanceReminderDate: lp.advanceReminderDate,
      headId: Number(off.program?.program_head_id || off.program?.stakeholder_id) || null,
      deanId: Number(off.department?.stakeholder_id || off.program?.department?.stakeholder_id) || null,
      instructorId: Number(a.stakeholder_id) || null,
      instructorEmail: user?.email || null,
      instructorActive: Boolean(user && user.is_active && user.status !== 'Disabled'),
      stage: wf.stage,
      libraryPending: wf.libraryStatus === 'Pending',
      headPending: wf.programHeadStatus === 'Pending',
      carried: off.carried_from_offering_id != null || Boolean(a.carried_over && !a.carry_confirmed_at),
      deadline,
      lastSubmittedAt: wf.lastSubmittedAt || null,
      lastLogAt: logs.length ? logs[logs.length - 1].createdAt : null,
      returnedAt: wf.stage === 'returned' ? lastOf((l) => ['RETURNED', 'FORWARDED'].includes(l.action_type))?.createdAt || null : null,
    });
  }
  return plans;
};

const usersWithRole = async (role) => (await db.User.findAll({ where: { is_active: true }, attributes: ['user_id', 'role', 'roles'] }))
  .filter((u) => (Array.isArray(u.roles) ? u.roles : [u.role]).includes(role)).map((u) => u.user_id);
const activeUser = async (id) => { const u = id ? await db.User.findByPk(id) : null; return Boolean(u && u.is_active); };

const runReminders = async ({ now = new Date(), env = process.env, log = () => {} } = {}) => {
  const timeZone = timezoneOf(env);
  const clock = schoolClock(now, timeZone);
  const result = {
    day: clock.day,
    twoWeeksAheadNotices: 0,
    submissionDueNotices: 0,
    tosTwoWeeksAheadNotices: 0,
    tosSubmissionDueNotices: 0,
    startNotices: 0,
    sent: 0,
    quiet: 0,
    paused: 0,
    returned: 0,
    digests: 0,
    referenceDigests: 0,
    deanEscalations: 0,
    approverReminders: 0,
    skipped: null,
  };
  if (clock.hour < SEND_FROM_HOUR) { result.skipped = 'before the school day starts'; return result; }

  const plans = await loadPlans();
  const waiting = plans.filter((p) => (p.stage === 'draft' || p.stage === 'returned') && !p.carried && p.periodStatus !== 'Closed');
  const ids = waiting.map((p) => p.offeringId);
  const paused = new Set((await db.ReminderPause.findAll({ raw: true })).map((p) => Number(p.offering_id)));
  const recent = new Set((await db.Notification.findAll({
    where: { offering_id: { [Op.in]: ids.length ? ids : [0] }, type: { [Op.in]: ['poke', 'reminder'] }, created_at: { [Op.gte]: new Date(now.getTime() - QUIET_HOURS * 3600000) } },
    attributes: ['offering_id'], raw: true,
  })).map((n) => Number(n.offering_id)));
  const instructorLink = '/instructor/assigned-courses';
  const planLinkOf = (p) => `/courses/${p.offeringId}/${p.revisionNumber}/${p.stage === 'returned' ? 'returned' : 'draft'}`;

  // 0a. 2 weeks ahead of start of classes: tell the instructor to submit by (classes_start - 7 days)
  // 0b. 1 week ahead of start of classes: notify the instructor if they have not yet submitted
  for (const p of waiting) {
    if (!p.classesStartDate || !p.instructorId || !p.instructorActive) continue;
    const win = learningPlanReminderWindow(p.classesStartDate, clock.day);
    if (win.sendTwoWeeksAhead) {
      if (paused.has(p.offeringId)) { result.paused += 1; continue; }
      if (await claim(`offering:${p.offeringId}`, 'lp-two-weeks-ahead', win.advanceReminderDate)) {
        const notice = buildTwoWeeksAheadNotice({
          courseCode: p.courseCode,
          classesStartDate: win.classesStartDate,
          submissionDueDate: win.submissionDueDate,
          termLabel: p.termLabel,
        });
        await notify(p.instructorId, 'Instructor', 'reminder', notice.title, notice.message, planLinkOf(p), p.offeringId, p.academicPeriodId);
        if (mailOn() && p.instructorEmail) await email(p.instructorEmail, p.courseCode, notice.emailText);
        recent.add(p.offeringId);
        result.twoWeeksAheadNotices += 1;
      }
    } else if (win.sendSubmissionDueUnsubmitted) {
      if (paused.has(p.offeringId)) { result.paused += 1; continue; }
      if (await claim(`offering:${p.offeringId}`, 'lp-submission-due-unsubmitted', win.submissionDueDate)) {
        const notice = buildSubmissionDueUnsubmittedNotice({
          courseCode: p.courseCode,
          classesStartDate: win.classesStartDate,
          submissionDueDate: win.submissionDueDate,
          termLabel: p.termLabel,
        });
        await notify(p.instructorId, 'Instructor', 'reminder', notice.title, notice.message, planLinkOf(p), p.offeringId, p.academicPeriodId);
        if (mailOn() && p.instructorEmail) await email(p.instructorEmail, p.courseCode, notice.emailText);
        recent.add(p.offeringId);
        result.submissionDueNotices += 1;
      }
    }
  }

  // 1. the term's start date (runs first, so a start day that is also a reminder day sends one notice)
  for (const p of waiting) {
    if (p.stage !== 'draft' || dayOf(p.deadline?.start_date) !== clock.day) continue;
    if (!p.instructorId || !p.instructorActive || paused.has(p.offeringId) || recent.has(p.offeringId)) continue;
    if (!(await claim(`offering:${p.offeringId}`, 'start', clock.day))) continue;
    const dueDay = p.submissionDueDate || dayOf(p.deadline?.syllabus_due);
    const text = `start your learning plan${dueDay ? ` (due ${dueDay})` : ''}`;
    await notify(p.instructorId, 'Instructor', 'reminder', `${p.courseCode}: start your learning plan`, `${p.courseCode} — ${text}`, planLinkOf(p), p.offeringId, p.academicPeriodId);
    if (mailOn() && p.instructorEmail) await email(p.instructorEmail, p.courseCode, text);
    recent.add(p.offeringId);
    result.startNotices += 1;
  }

  // 2. due-date reminders
  for (const p of waiting) {
    const due = p.submissionDueDate || dayOf(p.deadline?.syllabus_due);
    if (!due || !p.instructorId || !p.instructorActive) continue;
    const days = daysUntil(due, clock.day);
    const kind = reminderKindFor(days, scheduleOf(p.deadline));
    if (!kind) continue;
    if (paused.has(p.offeringId)) { result.paused += 1; continue; }
    if (recent.has(p.offeringId)) { result.quiet += 1; continue; }
    if (!(await claim(`offering:${p.offeringId}`, kind, clock.day))) continue;
    const text = reminderText(days, p.stage === 'returned');
    await notify(p.instructorId, 'Instructor', 'reminder', `${p.courseCode}: learning plan reminder`, `${p.courseCode} — ${text}`, planLinkOf(p), p.offeringId, p.academicPeriodId);
    if (mailOn() && p.instructorEmail) {
      const sent = await email(p.instructorEmail, p.courseCode, text);
      if (sent.status === 'failed') log(`Reminder e-mail for offering ${p.offeringId} was not sent: ${sent.reason}`);
    }
    recent.add(p.offeringId);
    result.sent += 1;
  }

  // 3. returned and not resubmitted, 3 and 7 days after the return
  for (const p of waiting) {
    if (p.stage !== 'returned' || !p.returnedAt) continue;
    const days = daysUntil(clock.day, schoolClock(new Date(p.returnedAt), timeZone).day);
    if (!RETURNED_REMIND_DAYS.includes(days) || paused.has(p.offeringId)) continue;
    if (!(await claim(`returned:${p.offeringId}`, `returned-${days}`, clock.day))) continue;
    if (p.instructorId && p.instructorActive && !recent.has(p.offeringId)) {
      const text = `reminder: resubmit your learning plan (returned ${days} days ago)`;
      await notify(p.instructorId, 'Instructor', 'reminder', `${p.courseCode}: resubmit your learning plan`, `${p.courseCode} — ${text}`, instructorLink, p.offeringId);
      if (mailOn() && p.instructorEmail) await email(p.instructorEmail, p.courseCode, text);
    }
    if (await activeUser(p.headId)) {
      await notify(p.headId, 'Program Head', 'returned_waiting', `${p.courseCode}: not resubmitted`,
        `${p.courseCode} — returned ${days} days ago and not resubmitted yet`, '/program-head/learning-plans?status=returned', p.offeringId);
    }
    result.returned += 1;
  }

  // 4. Mondays: the Program Head's summary of their programs' plans not submitted, and the Director's reference summary
  if (clock.weekday === DIGEST_WEEKDAY) {
    const perHead = new Map();
    for (const p of waiting) {
      if (!p.headId) continue;
      const e = perHead.get(p.headId) || { total: 0, overdue: [], noDue: 0, noInstructor: 0 };
      e.total += 1;
      const due = p.submissionDueDate || dayOf(p.deadline?.syllabus_due);
      const overdueStart = p.classesStartDate || due;
      if (!due) e.noDue += 1; else if (overdueStart && daysUntil(overdueStart, clock.day) <= 0) e.overdue.push(p.courseCode);
      if (!p.instructorId || !p.instructorActive) e.noInstructor += 1;
      perHead.set(p.headId, e);
    }
    for (const [head, e] of perHead) {
      if (!(await activeUser(head)) || !(await claim(`digest:${head}`, 'digest', clock.day))) continue;
      const parts = [`${plural(e.total)} not submitted`];
      if (e.overdue.length) parts.push(`${e.overdue.length} overdue (${someCodes(e.overdue)})`);
      if (e.noDue) parts.push(`${e.noDue} with no due date, so no reminders`);
      if (e.noInstructor) parts.push(`${e.noInstructor} with no active instructor`);
      await notify(head, 'Program Head', 'missing_digest', 'Weekly summary: plans not submitted', parts.join(', '), '/program-head/learning-plans?status=not-submitted');
      result.digests += 1;
    }
    const refs = await db.Reference.findAll({ where: { archived: false }, raw: true });
    const counts = healthCounts(refs, { years: await yearsRule(db), currentYear: Number(clock.day.slice(0, 4)) });
    if (counts.needAttention > 0) {
      for (const id of await usersWithRole('Director of Libraries')) {
        if (!(await claim(`refhealth:${id}`, 'digest', clock.day))) continue;
        await notify(id, 'Director of Libraries', 'reference_health', 'Weekly summary: references', healthText(counts), '/library/references');
        result.referenceDigests += 1;
      }
    }
  }

  // 5. plans DEAN_OVERDUE_DAYS or more past start of classes: one summary per Dean on a day one of them reaches 7, 14, 21...
  const perDean = new Map();
  for (const p of waiting) {
    const overdueStart = p.classesStartDate || dayOf(p.deadline?.syllabus_due);
    if (!p.deanId || !overdueStart || paused.has(p.offeringId)) continue;
    const overdue = -daysUntil(overdueStart, clock.day);
    if (overdue < DEAN_OVERDUE_DAYS) continue;
    const e = perDean.get(p.deanId) || { codes: [], trigger: false };
    e.codes.push(p.courseCode);
    if (everyMultiple(overdue, DEAN_OVERDUE_DAYS)) e.trigger = true;
    perDean.set(p.deanId, e);
  }
  for (const [dean, e] of perDean) {
    if (!e.trigger || !(await activeUser(dean)) || !(await claim(`overdue:${dean}`, 'dean-overdue', clock.day))) continue;
    await notify(dean, 'Dean', 'overdue_escalation', 'Overdue learning plans',
      `${plural(e.codes.length)} ${e.codes.length === 1 ? 'is' : 'are'} ${DEAN_OVERDUE_DAYS} days or more overdue and not submitted: ${someCodes(e.codes)}`,
      '/dean/learning-plans?status=not-submitted');
    result.deanEscalations += 1;
  }

  // 6. approvers a plan has waited on: 3 days (Director, Program Head), 7 (Dean), then every multiple
  const directors = await usersWithRole('Director of Libraries');
  const perApprover = new Map();
  const wait = (id, role, link, days, limit) => {
    const key = `${id}:${role}`;
    const e = perApprover.get(key) || { id, role, link, count: 0, trigger: false };
    if (days < limit) return;
    e.count += 1;
    if (everyMultiple(days, limit)) e.trigger = true;
    perApprover.set(key, e);
  };
  for (const p of plans) {
    const since = (at) => (at ? daysUntil(clock.day, schoolClock(new Date(at), timeZone).day) : null);
    if (p.stage === 'parallel_review') {
      const days = since(p.lastSubmittedAt);
      if (days == null) continue;
      if (p.libraryPending) for (const id of directors) wait(id, 'Director of Libraries', '/library/learning-plans', days, APPROVER_WAIT_DAYS);
      if (p.headPending && p.headId) wait(p.headId, 'Program Head', '/program-head/learning-plans', days, APPROVER_WAIT_DAYS);
    } else if (p.stage === 'with_program_head' && p.headId) {
      const days = since(p.lastLogAt);
      if (days != null) wait(p.headId, 'Program Head', '/program-head/learning-plans', days, APPROVER_WAIT_DAYS);
    } else if (p.stage === 'dean_review' && p.deanId) {
      const days = since(p.lastLogAt);
      if (days != null) wait(p.deanId, 'Dean', '/dean/learning-plans', days, DEAN_WAIT_DAYS);
    }
  }
  for (const e of perApprover.values()) {
    if (!e.trigger || !(await activeUser(e.id)) || !(await claim(`waiting:${e.id}`, `waiting-${e.role}`.slice(0, 30), clock.day))) continue;
    await notify(e.id, e.role, 'approval_waiting', 'Learning plans waiting for you',
      `${plural(e.count)} ${e.count === 1 ? 'is' : 'are'} waiting for your review`, e.link);
    result.approverReminders += 1;
  }

  // 7. TOS calendar reminders (2 weeks before exam: remind instructor to create TOS;
  //    1 week before exam: notify instructor if still not submitted)
  const lpApprovedPlans = plans.filter((p) => p.learningPlanApproved && !p.carried && p.periodStatus !== 'Closed' && p.instructorId && p.instructorActive);
  if (lpApprovedPlans.length > 0 && db.TosStatus) {
    const offIds = lpApprovedPlans.map((p) => p.offeringId);
    const tosRows = await db.TosStatus.findAll({ where: { pc_offering_id: { [Op.in]: offIds } }, raw: true }).catch(() => []);
    const tosByKey = new Map(tosRows.map((r) => [`${r.pc_offering_id}:${r.exam_period}`, r]));
    for (const p of lpApprovedPlans) {
      if (paused.has(p.offeringId)) continue;
      const midRow = tosByKey.get(`${p.offeringId}:Midterm`) || null;
      const finRow = tosByKey.get(`${p.offeringId}:Finals`) || null;
      const periodsToCheck = [
        { examPeriod: 'Midterm', examDate: p.midtermExamDate, row: midRow, unlocked: true },
        { examPeriod: 'Finals', examDate: p.finalExamDate, row: finRow, unlocked: Boolean(midRow && midRow.status === 'approved') },
      ];
      for (const item of periodsToCheck) {
        if (!item.unlocked || !item.examDate) continue;
        const st = String(item.row?.status || 'draft').toLowerCase();
        if (st === 'pending' || st === 'approved') continue;
        const win = tosReminderWindow(item.examDate, clock.day, item.examPeriod);
        const tosLink = `/instructor/tos/${p.offeringId}?period=${encodeURIComponent(item.examPeriod)}`;
        if (win.sendTwoWeeksAhead) {
          if (await claim(`tos:${p.offeringId}:${item.examPeriod}`, 'tos-two-weeks-ahead', win.advanceReminderDate)) {
            const notice = buildTosTwoWeeksAheadNotice({
              courseCode: p.courseCode,
              examPeriod: item.examPeriod,
              examDate: win.examDate,
              submissionDueDate: win.submissionDueDate,
              termLabel: p.termLabel,
            });
            await notify(p.instructorId, 'Instructor', 'reminder', notice.title, notice.message, tosLink, p.offeringId, p.academicPeriodId);
            if (mailOn() && p.instructorEmail) await email(p.instructorEmail, p.courseCode, notice.emailText, 'assigned tables of specifications');
            result.tosTwoWeeksAheadNotices += 1;
          }
        } else if (win.sendSubmissionDueUnsubmitted) {
          if (await claim(`tos:${p.offeringId}:${item.examPeriod}`, 'tos-submission-due-unsubmitted', win.submissionDueDate)) {
            const notice = buildTosSubmissionDueUnsubmittedNotice({
              courseCode: p.courseCode,
              examPeriod: item.examPeriod,
              examDate: win.examDate,
              submissionDueDate: win.submissionDueDate,
              termLabel: p.termLabel,
            });
            await notify(p.instructorId, 'Instructor', 'reminder', notice.title, notice.message, tosLink, p.offeringId, p.academicPeriodId);
            if (mailOn() && p.instructorEmail) await email(p.instructorEmail, p.courseCode, notice.emailText, 'assigned tables of specifications');
            result.tosSubmissionDueNotices += 1;
          }
        }
      }
    }
  }

  return result;
};

// Runs once now and then every hour. Off when LPMS_REMINDERS=0.
const startReminders = ({ env = process.env, log = console.log } = {}) => {
  if (String(env.LPMS_REMINDERS ?? '').trim() === '0') { log('[reminders] Automatic reminders are off (LPMS_REMINDERS=0).'); return null; }
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const r = await runReminders({ env, log });
      const total = r.twoWeeksAheadNotices + r.submissionDueNotices + r.tosTwoWeeksAheadNotices + r.tosSubmissionDueNotices + r.startNotices + r.sent + r.returned + r.digests + r.referenceDigests + r.deanEscalations + r.approverReminders;
      if (total) log(`[reminders] ${r.day}: 2wk ${r.twoWeeksAheadNotices}, due-unsubmitted ${r.submissionDueNotices}, tos-2wk ${r.tosTwoWeeksAheadNotices}, tos-due ${r.tosSubmissionDueNotices}, start ${r.startNotices}, due ${r.sent}, returned ${r.returned}, digests ${r.digests}, references ${r.referenceDigests}, Dean escalations ${r.deanEscalations}, approvers ${r.approverReminders}.`);
    } catch (err) {
      console.error(`[reminders] did not run: ${err.message}`);
    } finally {
      running = false;
    }
  };
  run();
  const timer = setInterval(run, CHECK_EVERY_MS);
  if (timer.unref) timer.unref();
  return timer;
};

module.exports = {
  runReminders,
  startReminders,
  claim,
  schoolClock,
  daysUntil,
  reminderKindFor,
  scheduleOf,
  reminderText,
  formatCalendarDay,
  learningPlanReminderWindow,
  buildTwoWeeksAheadNotice,
  buildSubmissionDueUnsubmittedNotice,
  tosReminderWindow,
  buildTosTwoWeeksAheadNotice,
  buildTosSubmissionDueUnsubmittedNotice,
};
