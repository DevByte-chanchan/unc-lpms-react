'use strict';

/**
 * Account service — the one way a person gets an LPMS account or a new role.
 *
 *   grantRole({ email, name, role, actor, link, source })
 *     No account for that email yet → create it with the role and a random
 *       temporary password (must_change_password = true, expires in 7 days),
 *       and email the password once.
 *     Account already exists → add the role only (no new account, no new
 *       password) and send a short "you now have the <role> role" email.
 *
 *     With sendAfter (an upload), the email is held as a 'scheduled' row and sent
 *     by services/accountEmailWorker.js once the 30-second undo window is over, so
 *     an undone upload sends nothing (cancelScheduledForBatch).
 *
 *   sendNewTempPassword({ userId, actor, source })
 *     A fresh temporary password, allowed only while the person has not yet
 *     set their own password, at most 5 per person per hour.
 *
 *   accessFor(user, lastEmail) / accessByUserId(userIds)
 *     The plain Access state for the M1 tables (none / sent / failed /
 *     expired / active / disabled).
 *
 * Every account email is logged as an AccountInvitations row
 * (email_source 'temp_password' | 'role_added', status = the mailer result).
 * The temporary password exists only in memory long enough to hash it and
 * put it in that one email: it is never stored, logged or returned.
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const db = require('../models');
const { sendMail } = require('./mailer');
const { normalizeEmail, normalizeRoleList, toCanonicalRole, pickDefaultActiveRole } = require('../utils/roles');

const TEMP_PASSWORD_DAYS = 7;
const TEMP_PASSWORD_LENGTH = 14;
const RESEND_LIMIT_PER_HOUR = 5;

// No look-alike characters (0/O, 1/l/I) so a password read from an email is easy to type.
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const DIGIT = '23456789';
const SYMBOL = '!@#$%^&*?';
const ALL = UPPER + LOWER + DIGIT + SYMBOL;

/** A random temporary password from the OS CSPRNG, with every character class present. */
function generateTempPassword(length = TEMP_PASSWORD_LENGTH) {
  const n = Math.max(12, length);
  const chars = [UPPER, LOWER, DIGIT, SYMBOL].map((set) => set[crypto.randomInt(set.length)]);
  while (chars.length < n) chars.push(ALL[crypto.randomInt(ALL.length)]);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

const { renderEmail, esc, signatureFor, withLogo } = require('../templates/emailLayout');

// The sign-in page for this person's account (signs out anyone else on that browser first).
const loginLink = (email) => `${appUrl()}/login?email=${encodeURIComponent(String(email || ''))}`;
const appUrl = () => String(process.env.APP_BASE_URL || 'http://localhost:5173').replace(/\/+$/, '');

function actorLine(actor) {
  if (!actor) return 'the UNC LPMS administrator';
  const role = actor.activeRole || actor.role || '';
  return role ? `${actor.name} (${role})` : actor.name;
}

function tempPasswordEmail({ name, email, password, role, actor, isNew }) {
  const subject = isNew ? 'Your UNC LPMS account and temporary password' : 'Your new UNC LPMS temporary password';
  const text = [
    `Hello ${name},`,
    '',
    isNew
      ? `This is your UNC Learning Plan Management System account (role: ${role}). Please sign in.`
      : 'A new temporary password was issued for your UNC Learning Plan Management System account. Please sign in.',
    '',
    `Account (your UNC email): ${email}`,
    `Temporary password: ${password}`,
    `Sign in at: ${loginLink(email)}`,
    '',
    `You will be asked to change it when you sign in. It expires in ${TEMP_PASSWORD_DAYS} days.`,
    '',
    `${isNew ? 'Added' : 'Sent'} by: ${actorLine(actor)}`,
  ].join('\n');
  const intro = isNew
    ? `This is your UNC Learning Plan Management System account as <strong style="color:#18191A;">${esc(role)}</strong>. Sign in with the temporary password below.`
    : 'A new temporary password was issued for your UNC Learning Plan Management System account. Sign in with it below.';
  const html = renderEmail({
    title: subject,
    greeting: `Hello ${name},`,
    introHtml: intro,
    details: [
      { label: 'Account (your UNC email)', value: email },
      { label: 'Temporary password', value: password, mono: true },
    ],
    buttonLabel: 'Sign in',
    link: loginLink(email),
    smallPrint: [`You will be asked to change it when you sign in. It expires in ${TEMP_PASSWORD_DAYS} days.`],
    signature: signatureFor(actor),
  });
  return { subject, text, html, attachments: withLogo() };
}

function roleAddedEmail({ name, email, role, actor }) {
  const subject = `You now have the ${role} role in UNC LPMS`;
  return {
    subject,
    html: renderEmail({
      title: subject,
      greeting: `Hello ${name},`,
      introHtml: `You now have the <strong style="color:#18191A;">${esc(role)}</strong> role in the UNC Learning Plan Management System. Sign in with your existing account and password; your password has not changed.`,
      details: [{ label: 'Account', value: email }],
      buttonLabel: 'Sign in',
      link: loginLink(email),
      signature: signatureFor(actor),
    }),
    attachments: withLogo(),
    text: [
      `Hello ${name},`,
      '',
      `You now have the ${role} role in the UNC Learning Plan Management System.`,
      `Sign in with your existing account (${email}) and password at ${loginLink(email)}.`,
      'Your password has not changed.',
      '',
      `Added by: ${actorLine(actor)}`,
    ].join('\n'),
  };
}

async function logEmail({ user, kind, source, actor, created, result, periodId, role = null, sendAfter = null, importBatchId = null }) {
  try {
    await db.AccountInvitation.create({
      user_id: user.user_id,
      email: user.email,
      display_name: user.name,
      email_source: kind,
      role,
      send_after: sendAfter,
      import_batch_id: importBatchId,
      source_entity: source || null,
      academic_period_id: periodId || null,
      created_account: Boolean(created),
      sent_by_user_id: actor?.user_id || null,
      status: result.status,
      attempts: result.status === 'scheduled' ? 0 : 1,
      last_error: result.reason ? String(result.reason).slice(0, 255) : null,
      sent_at: ['sent', 'captured'].includes(result.status) ? new Date() : null,
    });
  } catch (err) {
    console.warn('[accountService] could not log account email:', err.message);
  }
}

async function issueTempPassword(user) {
  const password = generateTempPassword();
  const now = new Date();
  const hash = await bcrypt.hash(password, 10);
  await db.User.update({
    password_hash: hash,
    must_change_password: true,
    temp_password_issued_at: now,
    temp_password_expires_at: new Date(now.getTime() + TEMP_PASSWORD_DAYS * 24 * 60 * 60 * 1000),
    failed_attempts: 0,
    locked_until: null,
  }, { where: { user_id: user.user_id } });
  return password;
}

/**
 * Give `email` the `role`, creating the account on first contact.
 * `link` may carry { faculty_id, industry_consultant_id } to attach to the user.
 * Resolves to { user, created, roleAdded, mail } where mail is the mailer
 * result (or null when nothing needed sending). Never throws for mail problems.
 */
async function grantRole({ email, name, role, actor = null, link = {}, source = null, periodId = null, sendAfter = null, importBatchId = null }) {
  const address = normalizeEmail(email);
  const canonicalRole = toCanonicalRole(role) || 'Instructor';
  if (!address) return { user: null, created: false, roleAdded: false, mail: { status: 'skipped', reason: 'No email address.' } };

  let user = await db.User.findOne({ where: { email: address } });

  if (!user) {
    // First contact: a new account with an unusable placeholder hash, then the real temp password.
    user = await db.User.create({
      name: String(name || address.split('@')[0]).trim(),
      email: address,
      password_hash: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10),
      role: canonicalRole,
      roles: [canonicalRole],
      active_role: canonicalRole,
      faculty_id: link.faculty_id || null,
      industry_consultant_id: link.industry_consultant_id || null,
      status: 'Active',
      is_active: true,
      must_change_password: true,
    });
    if (sendAfter) {
      // An upload: the password is made and emailed when the undo window is over.
      const mail = { status: 'scheduled', reason: null };
      await logEmail({ user, kind: 'temp_password', source, actor, created: true, result: mail, periodId, role: canonicalRole, sendAfter, importBatchId });
      return { user: await db.User.findByPk(user.user_id), created: true, roleAdded: true, mail };
    }
    const password = await issueTempPassword(user);
    const msg = tempPasswordEmail({ name: user.name, email: address, password, role: canonicalRole, actor, isNew: true });
    const mail = await sendMail({ to: address, ...msg });
    await logEmail({ user, kind: 'temp_password', source, actor, created: true, result: mail, periodId });
    return { user: await db.User.findByPk(user.user_id), created: true, roleAdded: true, mail };
  }

  // Existing account: add the role and any missing links, never a new password.
  const current = normalizeRoleList(user.roles || user.role);
  const roleAdded = !current.includes(canonicalRole);
  const updates = {};
  if (roleAdded) {
    const roles = normalizeRoleList([...current, canonicalRole]);
    updates.roles = roles;
    updates.role = roles[0];
    updates.active_role = pickDefaultActiveRole(roles, user.active_role);
  }
  if (link.faculty_id && !user.faculty_id) updates.faculty_id = link.faculty_id;
  if (link.industry_consultant_id && !user.industry_consultant_id) updates.industry_consultant_id = link.industry_consultant_id;
  if (Object.keys(updates).length) await user.update(updates);

  let mail = null;
  if (roleAdded && sendAfter) {
    mail = { status: 'scheduled', reason: null };
    await logEmail({ user, kind: 'role_added', source, actor, created: false, result: mail, periodId, role: canonicalRole, sendAfter, importBatchId });
  } else if (roleAdded) {
    mail = await sendMail({ to: address, ...roleAddedEmail({ name: user.name, email: address, role: canonicalRole, actor }) });
    await logEmail({ user, kind: 'role_added', source, actor, created: false, result: mail, periodId });
  }
  return { user, created: false, roleAdded, mail };
}

class AccountError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** A fresh temporary password for someone who hasn't set their own yet. */
async function sendNewTempPassword({ userId, actor = null, source = null, periodId = null }) {
  const user = userId ? await db.User.findByPk(userId) : null;
  if (!user) throw new AccountError(404, 'This person has no account yet.', 'NO_ACCOUNT');
  if (user.is_active === false || user.status === 'Disabled') {
    throw new AccountError(409, 'This account is disabled.', 'ACCOUNT_DISABLED');
  }
  if (!user.must_change_password) {
    throw new AccountError(409, `${user.name} has already signed in and set a password. A new temporary password can't be sent.`, 'ALREADY_SIGNED_IN');
  }
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const recent = await db.AccountInvitation.count({
    // Only emails that actually went out count: a skipped or failed attempt
    // (not on the allowlist, wrong address, SMTP down) doesn't use up the limit.
    // Sends to an earlier (mistyped) address don't count against the corrected one either.
    where: { user_id: user.user_id, email: user.email, email_source: 'temp_password', status: ['sent', 'captured'], createdAt: { [Op.gte]: since } },
  });
  if (recent >= RESEND_LIMIT_PER_HOUR) {
    throw new AccountError(429, `Already sent ${RESEND_LIMIT_PER_HOUR} temporary passwords to ${user.name} in the last hour. Try again later.`, 'RESEND_LIMIT');
  }

  const password = await issueTempPassword(user);
  const role = normalizeRoleList(user.roles || user.role)[0] || 'Instructor';
  const msg = tempPasswordEmail({ name: user.name, email: user.email, password, role, actor, isNew: false });
  const mail = await sendMail({ to: user.email, ...msg });
  await logEmail({ user, kind: 'temp_password', source, actor, created: false, result: mail, periodId });
  return { user: await db.User.findByPk(user.user_id), mail, resent: true };
}

/** True when the temporary password ran out before the person changed it. */
function tempPasswordExpired(user, now = Date.now()) {
  return Boolean(user && user.must_change_password && user.temp_password_expires_at
    && new Date(user.temp_password_expires_at).getTime() <= now);
}

/**
 * The plain Access state for one person.
 * `lastEmail` is their latest temp_password AccountInvitations row (or null).
 */
function accessFor(user, lastEmail = null) {
  if (!user) return { status: 'none', label: 'No account yet' };
  if (user.is_active === false || user.status === 'Disabled') return { status: 'disabled', label: 'Disabled' };
  if (!user.must_change_password) return { status: 'active', label: 'Account active' };
  if (tempPasswordExpired(user)) {
    return { status: 'expired', label: 'Password expired', reason: 'The temporary password expired before it was changed. Send a new one.', expired_at: user.temp_password_expires_at };
  }
  // An upload's email waiting out the undo window: it goes out within seconds.
  if (lastEmail && ['scheduled', 'sending'].includes(lastEmail.status)) {
    return { status: 'sent', label: 'Temporary password sent', sent_at: lastEmail.send_after || lastEmail.createdAt, scheduled: true };
  }
  if (!lastEmail || !['sent', 'captured'].includes(lastEmail.status)) {
    return { status: 'failed', label: 'Email not sent', reason: lastEmail?.last_error || 'The temporary password email was not sent.' };
  }
  return { status: 'sent', label: 'Temporary password sent', sent_at: lastEmail.sent_at || lastEmail.createdAt, expires_at: user.temp_password_expires_at };
}

/** Map<user_id, access> for many users at once (two queries). */
async function accessByUserId(userIds) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(Number))];
  const map = new Map();
  if (!ids.length) return map;
  const [users, emails] = await Promise.all([
    db.User.findAll({ where: { user_id: { [Op.in]: ids } } }),
    db.AccountInvitation.findAll({
      where: { user_id: { [Op.in]: ids }, email_source: 'temp_password' },
      order: [['account_invitation_id', 'DESC']],
    }),
  ]);
  const latest = new Map();
  for (const e of emails) if (!latest.has(e.user_id)) latest.set(e.user_id, e);
  for (const u of users) map.set(u.user_id, accessFor(u, latest.get(u.user_id) || null));
  return map;
}

/**
 * Send one held upload email (a 'scheduled' row whose send_after has passed).
 * A temporary password is made only now, and only if the person still has none
 * of their own. Records the mailer result on the row.
 */
async function deliverScheduled(row) {
  const user = row.user_id ? await db.User.findByPk(row.user_id) : null;
  const sender = row.sent_by_user_id ? await db.User.findByPk(row.sent_by_user_id) : null;
  const actor = sender ? { name: sender.name, activeRole: sender.active_role } : null;
  const role = row.role || (user ? normalizeRoleList(user.roles || user.role)[0] : null) || 'Instructor';
  let mail;
  if (!user) mail = { status: 'skipped', reason: 'The account no longer exists.' };
  else if (user.is_active === false || user.status === 'Disabled') mail = { status: 'skipped', reason: 'The account is disabled.' };
  else if (row.email_source === 'temp_password') {
    if (!user.must_change_password) mail = { status: 'skipped', reason: 'They already set their own password.' };
    else {
      const password = await issueTempPassword(user);
      mail = await sendMail({ to: user.email, ...tempPasswordEmail({ name: user.name, email: user.email, password, role, actor, isNew: Boolean(row.created_account) }) });
    }
  } else {
    mail = await sendMail({ to: user.email, ...roleAddedEmail({ name: user.name, email: user.email, role, actor }) });
  }
  await row.update({
    status: mail.status,
    attempts: (row.attempts || 0) + 1,
    last_error: mail.reason ? String(mail.reason).slice(0, 255) : null,
    sent_at: ['sent', 'captured'].includes(mail.status) ? new Date() : null,
  });
  return mail;
}

/**
 * An upload was undone: its held emails never go out. Accounts the upload made
 * (and nobody has used) are removed; a role it added to an existing account is
 * taken back. Returns { cancelled, accountsRemoved, rolesRemoved }.
 */
async function cancelScheduledForBatch(importBatchId) {
  const out = { cancelled: 0, accountsRemoved: 0, rolesRemoved: 0 };
  if (!importBatchId) return out;
  const rows = await db.AccountInvitation.findAll({ where: { import_batch_id: importBatchId } });
  for (const row of rows) {
    if (row.status === 'scheduled') {
      await row.update({ status: 'cancelled', last_error: 'The upload was undone.' });
      out.cancelled += 1;
    }
    const user = row.user_id ? await db.User.findByPk(row.user_id) : null;
    if (!user) continue;
    if (row.created_account) {
      // Only an account nobody has signed in to: never remove a real one.
      if (user.must_change_password && !user.last_login_at) {
        await db.Department.update({ stakeholder_id: null }, { where: { stakeholder_id: user.user_id } });
        await db.Program.update({ stakeholder_id: null }, { where: { stakeholder_id: user.user_id } });
        await db.IndustryConsultant.update({ user_id: null }, { where: { user_id: user.user_id } });
        await user.destroy();
        out.accountsRemoved += 1;
      }
    } else if (row.role && row.email_source === 'role_added') {
      const roles = normalizeRoleList(user.roles || user.role).filter((r) => r !== row.role);
      if (roles.length) {
        await user.update({ roles, role: roles[0], active_role: pickDefaultActiveRole(roles, user.active_role) });
        out.rolesRemoved += 1;
      }
    }
  }
  return out;
}

/** Send AccountError as its HTTP response; anything else goes to `next`. */
function handleAccountError(err, res, next) {
  if (err instanceof AccountError) return res.status(err.status).json({ error: err.message, code: err.code });
  return next(err);
}

/** The short line the UI shows after a grant/resend, from the mail result. */
function mailNotice(result, name) {
  if (!result || !result.mail) return null;
  const { status, reason } = result.mail;
  // Always name the exact address, so a mistyped one is visible at once.
  const email = result.user && result.user.email ? result.user.email : null;
  const to = email || name;
  if (status === 'scheduled') return result.created ? `Account created. A temporary password is emailed to ${to} in a few seconds.` : `${name} now has the new role and is emailed about it at ${to} in a few seconds.`;
  if (status === 'sent' || status === 'captured') {
    if (result.resent) return `New temporary password emailed to ${to}.`;
    if (result.created) return `Account created. Temporary password emailed to ${to}.`;
    return `${name} already had an account. They now have the new role and were emailed about it at ${to}.`;
  }
  return `${result.created ? 'Account created, but the' : 'The'} email to ${to} was not sent: ${reason || status}.`;
}

module.exports = {
  TEMP_PASSWORD_DAYS,
  RESEND_LIMIT_PER_HOUR,
  generateTempPassword,
  grantRole,
  sendNewTempPassword,
  tempPasswordExpired,
  accessFor,
  accessByUserId,
  handleAccountError,
  mailNotice,
  AccountError,
  deliverScheduled,
  cancelScheduledForBatch,
};
