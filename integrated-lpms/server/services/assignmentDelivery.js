'use strict';

/**
 * Was each Lead / Contributor told about their course? (the "notified / not
 * notified" strip and the Notifications tab of the Course Assignment page).
 * Ported in spirit from the stand-alone module (services/assignmentDelivery.js).
 *
 *   notifyPerson(row, facultyId, actor)  one in-app notification and one email
 *                                        (through the mailer, so MAIL_MODE and
 *                                        MAIL_DEV_ALLOWLIST apply), logged as an
 *                                        AccountInvitations row
 *                                        (email_source 'assignment', source_entity
 *                                        'assignment:<id>', role, status).
 *   deliveryFor(rows)                    Map<co_assign_id, { lead, contributors: { [faculty_id|name]: status } }>
 *
 * A status is { state, label, detail, at, canResend }, the states the page
 * knows: sent | told | bell | queued | failed | not_sent | no_account | inactive.
 */

const { renderEmail, esc, signatureFor, withLogo } = require('../templates/emailLayout');
const { Op } = require('sequelize');
const db = require('../models');
const { sendMail } = require('./mailer');
const { createNotification } = require('./notifyService');
const { normalizeEmail } = require('../utils/roles');
const { findFaculty } = require('./facultyMatch');

const COUNTED = ['Active'];
const appUrl = () => String(process.env.APP_BASE_URL || 'http://localhost:5173').replace(/\/+$/, '');
const sourceOf = (row) => `assignment:${row.co_assign_id}`;
const contributorsOf = (row) => (Array.isArray(row.contributors) ? row.contributors : []).filter(Boolean)
  .map((c) => (typeof c === 'string' ? { faculty_id: null, faculty_name: c } : { faculty_id: c.faculty_id ? Number(c.faculty_id) : null, faculty_name: c.faculty_name || c.name || '' }));

/** The account of a faculty row: linked by faculty_id, else by email. */
async function accountForFaculty(fac) {
  if (!fac) return null;
  const byLink = await db.User.findOne({ where: { faculty_id: fac.faculty_id } });
  if (byLink) return byLink;
  return fac.email ? db.User.findOne({ where: { email: normalizeEmail(fac.email) } }) : null;
}

async function facultyFor(person) {
  if (person.faculty_id) return db.Faculty.findByPk(person.faculty_id);
  if (!person.faculty_name) return null;
  // Not linked yet: the one Active faculty member with that name (the shared matcher).
  return findFaculty(person.faculty_name, await db.Faculty.findAll({ where: { status: 'Active' } }), { activeOnly: true });
}

/** Tell one person on the row about their course: in the app, and by email. */
async function notifyPerson(row, facultyId, actor = null) {
  const people = [
    ...(row.faculty_id ? [{ faculty_id: Number(row.faculty_id), faculty_name: row.faculty_name, role: 'Lead Faculty' }] : []),
    ...contributorsOf(row).map((c) => ({ ...c, role: 'Contributor' })),
  ];
  const person = people.find((p) => Number(p.faculty_id) === Number(facultyId));
  if (!person) return { status: 400, message: 'That person is not on this course.' };
  if (!COUNTED.includes(row.status)) return { status: 409, message: 'Only an Active assignment can be sent.' };
  const termOfRow = await db.AcademicPeriod.findByPk(row.academic_period_id, { attributes: ['status', 'label'] });
  if (termOfRow && termOfRow.status === 'Planned') {
    return { status: 409, message: `${termOfRow.label} is not yet set by the OVPAA. Send it once the OVPAA opens the term.` };
  }
  const fac = await facultyFor(person);
  const user = await accountForFaculty(fac);
  if (!user) return { status: 400, message: `${person.faculty_name} has no LPMS account yet. Create it on the Faculty page first.` };
  if (user.is_active === false || user.status === 'Disabled') return { status: 409, message: 'This account is disabled.' };

  const period = await db.AcademicPeriod.findByPk(row.academic_period_id);
  const offering = row.pc_offering_id ? await db.ProgramCourseOffering.findByPk(row.pc_offering_id) : null;
  await createNotification({
    recipientUserId: user.user_id,
    academicPeriodId: row.academic_period_id,
    type: 'assignment',
    title: `Course Assigned: ${row.course_code}`,
    message: `You are the ${person.role} for ${row.course_code} — ${row.course_name || ''}${period ? ` (${period.label})` : ''}.`,
    link: offering ? `/composition/course/${offering.pc_offering_id}/${offering.revision_number || 1}/course-details` : null,
    offeringId: offering ? offering.pc_offering_id : null,
    actorRole: 'PROGRAM_HEAD',
    sentByAccountId: actor ? actor.user_id : null,
    targetType: 'assignment',
    targetId: row.co_assign_id,
    targetProgramId: row.program_id,
  });
  const subject = `Course assignment for ${period ? period.label : 'this term'}: ${row.course_code}`;
  const mail = await sendMail({
    to: user.email,
    subject,
    html: renderEmail({
      title: subject,
      greeting: `Hello ${user.name},`,
      introHtml: `You are the <strong style="color:#18191A;">${esc(person.role)}</strong> for this course${period ? ` in ${esc(period.label)}` : ''}.`,
      details: [
        { label: 'Course', value: `${row.course_code} — ${row.course_name || ''}` },
        ...(period ? [{ label: 'Term', value: period.label }] : []),
        { label: 'Your role', value: person.role },
      ],
      buttonLabel: 'Open LPMS',
      link: `${appUrl()}/login?email=${encodeURIComponent(user.email)}`,
      smallPrint: user.must_change_password ? [`Sign in with the temporary password sent to you earlier (${user.email}).`] : [],
      signature: signatureFor(actor, 'the Program Head'),
    }),
    attachments: withLogo(),
    text: [
      `Hello ${user.name},`,
      '',
      `You are the ${person.role} for ${row.course_code} — ${row.course_name || ''}${period ? ` in ${period.label}` : ''}.`,
      user.must_change_password
        ? `Sign in with the temporary password sent to you earlier (${user.email}) at ${appUrl()}/login.`
        : `Sign in to the UNC Learning Plan Management System to see it: ${appUrl()}/login?email=${encodeURIComponent(user.email)}`,
      '',
      `Sent by: ${actor ? actor.name : 'the Program Head'}`,
    ].join('\n'),
  });
  await db.AccountInvitation.create({
    user_id: user.user_id,
    email: user.email,
    display_name: user.name,
    email_source: 'assignment',
    role: person.role,
    source_entity: sourceOf(row),
    academic_period_id: row.academic_period_id,
    created_account: false,
    sent_by_user_id: actor ? actor.user_id : null,
    status: mail.status,
    attempts: 1,
    last_error: mail.reason ? String(mail.reason).slice(0, 255) : null,
    sent_at: ['sent', 'captured'].includes(mail.status) ? new Date() : null,
  });
  const sent = ['sent', 'captured'].includes(mail.status);
  return {
    status: 200,
    sent,
    mail,
    message: sent ? `${person.faculty_name} was notified (in the app and by email).` : `${person.faculty_name} was notified in the app; the email was not sent: ${mail.reason || mail.status}.`,
  };
}

function statusFor({ row, user, log, inApp, isLead }) {
  if (!COUNTED.includes(row.status)) return { state: 'inactive', label: 'Not sent', detail: 'Faculty are notified once the assignment is Active.', canResend: false };
  if (!user) return { state: 'no_account', label: 'No account', detail: 'No LPMS account yet: create it on the Faculty page.', canResend: false };
  if (log) {
    const at = log.sent_at || log.createdAt;
    if (['sent', 'captured'].includes(log.status)) return { state: 'sent', label: 'Email sent', detail: 'Emailed; also in their bell.', at, canResend: true };
    if (log.status === 'failed') return { state: 'failed', label: 'Email failed', detail: log.last_error || 'The email could not be sent.', at, canResend: true };
    return { state: 'not_sent', label: 'Not emailed', detail: log.last_error || 'The email was not sent.', at, canResend: true };
  }
  if (isLead && row.carry_notified_at) return { state: 'told', label: 'Notified', detail: 'Told when the carried-over assignment was confirmed.', at: row.carry_notified_at, canResend: true };
  if (inApp) return { state: 'bell', label: 'In the app', detail: 'In their bell; not emailed yet.', at: inApp.created_at, canResend: true };
  return { state: 'queued', label: 'Not notified yet', detail: 'Use Send to tell them.', canResend: true };
}

/** The delivery status of every person on each row. */
async function deliveryFor(rows) {
  const out = new Map();
  if (!rows.length) return out;
  const facultyIds = [...new Set(rows.flatMap((r) => [r.faculty_id, ...contributorsOf(r).map((c) => c.faculty_id)]).filter(Boolean).map(Number))];
  const faculty = facultyIds.length ? await db.Faculty.findAll({ where: { faculty_id: facultyIds } }) : [];
  const emails = faculty.map((f) => f.email && normalizeEmail(f.email)).filter(Boolean);
  const users = await db.User.findAll({ where: { [Op.or]: [{ faculty_id: facultyIds.length ? facultyIds : [-1] }, { email: emails.length ? emails : ['-'] }] } });
  const userOfFaculty = new Map();
  for (const f of faculty) {
    const u = users.find((x) => Number(x.faculty_id) === Number(f.faculty_id)) || users.find((x) => f.email && x.email === normalizeEmail(f.email));
    if (u) userOfFaculty.set(Number(f.faculty_id), u);
  }
  const userIds = [...new Set([...userOfFaculty.values()].map((u) => u.user_id))];
  const sources = rows.map(sourceOf);
  const [logs, notes] = userIds.length ? await Promise.all([
    db.AccountInvitation.findAll({ where: { email_source: 'assignment', source_entity: sources, user_id: userIds }, order: [['account_invitation_id', 'DESC']] }),
    db.Notification.findAll({ where: { recipient_user_id: userIds, type: 'assignment' }, order: [['id', 'DESC']] }),
  ]) : [[], []];
  const logOf = new Map();
  for (const l of logs) { const k = `${l.user_id}|${l.source_entity}`; if (!logOf.has(k)) logOf.set(k, l); }
  for (const r of rows) {
    const entry = { lead: null, contributors: {} };
    const people = [
      ...(r.faculty_id ? [{ faculty_id: Number(r.faculty_id), isLead: true }] : []),
      ...contributorsOf(r).map((c) => ({ ...c, isLead: false })),
    ];
    for (const p of people) {
      const user = p.faculty_id ? userOfFaculty.get(Number(p.faculty_id)) || null : null;
      const log = user ? logOf.get(`${user.user_id}|${sourceOf(r)}`) : null;
      const inApp = user ? notes.find((n) => n.recipient_user_id === user.user_id && (String(n.target_id) === String(r.co_assign_id) || (r.pc_offering_id && n.offering_id === r.pc_offering_id))) : null;
      const status = statusFor({ row: r, user, log, inApp, isLead: p.isLead });
      if (p.isLead) entry.lead = status; else entry.contributors[p.faculty_id || p.faculty_name] = status;
    }
    out.set(r.co_assign_id, entry);
  }
  return out;
}

module.exports = { notifyPerson, deliveryFor };
