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
 *   planAccounts(entries) → planFor(email, role): the upload preview's "Account" column
 *     ("New account" / "Existing account kept" / "Role/scope will change").
 *   setRoleActive({ userId, role, active }): archiving a record takes its role away (the
 *     account is disabled once no role is left); restoring gives it back and re-enables it.
 *   sendAccountDetails({ userId }): a record's email or role changed: the details again
 *     (a new temporary password while they haven't signed in; else a notice, no password).
 *   requeueFailedEmails / importAccountSummary: "Retry failed emails" and the confirm summary.
 *   Every account made, role changed and email sent is also an AuditLogs entry (no password).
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

/** One AuditLogs entry about an account. Never carries a password. Never throws. */
async function auditAccount(action, { user = null, actor = null, outcome = 'success', details = {}, transaction = null } = {}) {
  if (!db.AuditLog) return;
  try {
    await db.AuditLog.create({
      actor_user_id: (actor && (actor.user_id || actor.id)) || null,
      actor_name: (actor && actor.name) || null,
      actor_role: (actor && (actor.activeRole || actor.role)) || null,
      action,
      entity_type: 'user',
      entity_id: user ? String(user.user_id) : null,
      outcome: String(outcome || 'success').slice(0, 20),
      details: JSON.stringify({ email: user ? user.email : undefined, ...details }).slice(0, 4000),
    }, transaction ? { transaction } : {});
  } catch (err) {
    console.warn('[accountService] could not write the audit entry:', err.message);
  }
}

/** The audit entry for an account email that was actually tried. */
const auditEmail = (user, mail, { kind, actor, source }) => auditAccount('account.email', {
  user, actor, outcome: mail.status, details: { kind, source: source || null, reason: mail.reason || undefined },
});

async function logEmail({ user, kind, source, actor, created, result, periodId, role = null, sendAfter = null, importBatchId = null, transaction = null }) {
  if (result.status !== 'scheduled') await auditEmail(user, result, { kind, actor, source });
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
    }, transaction ? { transaction } : {});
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
 * Resolves to { user, created, roleAdded, reactivated, mail } where mail is the mailer
 * result (or null when nothing needed sending). Never throws for mail problems.
 *
 * transaction: the account is made with the rows being saved (an upload's confirm). The email is then
 * never sent inside it: it is queued ('scheduled', at sendAfter or at once) and the worker sends it after
 * the commit, so a rolled-back import sends nothing and a failed email never rolls an import back.
 * reactivate: a disabled account is enabled again (the person is listed as Active again).
 */
async function grantRole({ email, name, role, actor = null, link = {}, source = null, periodId = null, sendAfter = null, importBatchId = null, transaction = null, reactivate = false }) {
  const address = normalizeEmail(email);
  const canonicalRole = toCanonicalRole(role) || 'Instructor';
  if (!address) return { user: null, created: false, roleAdded: false, mail: { status: 'skipped', reason: 'No email address.' } };
  if (transaction && !sendAfter) sendAfter = new Date();
  const opt = transaction ? { transaction } : {};

  let user = await db.User.findOne({ where: { email: address }, ...opt });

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
    }, opt);
    await auditAccount('account.created', { user, actor, transaction, details: { role: canonicalRole, source, import_batch_id: importBatchId || undefined } });
    if (sendAfter) {
      // An upload: the password is made and emailed when the undo window is over.
      const mail = { status: 'scheduled', reason: null };
      await logEmail({ user, kind: 'temp_password', source, actor, created: true, result: mail, periodId, role: canonicalRole, sendAfter, importBatchId, transaction });
      return { user: await db.User.findByPk(user.user_id, opt), created: true, roleAdded: true, mail };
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
  const reactivated = Boolean(reactivate && (user.is_active === false || user.status === 'Disabled'));
  if (reactivated) Object.assign(updates, { is_active: true, status: 'Active' });
  if (Object.keys(updates).length) await user.update(updates, opt);
  if (roleAdded) await auditAccount('account.role_added', { user, actor, transaction, details: { role: canonicalRole, source, import_batch_id: importBatchId || undefined } });
  if (reactivated) await auditAccount('account.enabled', { user, actor, transaction, details: { role: canonicalRole, source } });

  let mail = null;
  if (roleAdded && sendAfter) {
    mail = { status: 'scheduled', reason: null };
    await logEmail({ user, kind: 'role_added', source, actor, created: false, result: mail, periodId, role: canonicalRole, sendAfter, importBatchId, transaction });
  } else if (roleAdded) {
    mail = await sendMail({ to: address, ...roleAddedEmail({ name: user.name, email: address, role: canonicalRole, actor }) });
    await logEmail({ user, kind: 'role_added', source, actor, created: false, result: mail, periodId });
  }
  return { user, created: false, roleAdded, reactivated, mail };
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
  } else if (row.email_source === 'details_update') {
    mail = await sendMail({ to: user.email, ...detailsChangedEmail({ name: user.name, email: user.email, role, actor }) });
  } else {
    mail = await sendMail({ to: user.email, ...roleAddedEmail({ name: user.name, email: user.email, role, actor }) });
  }
  if (user) await auditEmail(user, mail, { kind: row.email_source, actor: sender ? { user_id: sender.user_id, name: sender.name, activeRole: sender.active_role } : null, source: row.source_entity });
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

// ── Upload preview: what Confirm will do to each person's account ─────────────────────────────────────────────
const PLAN_LABELS = { new: 'New account', kept: 'Existing account kept', change: 'Role/scope will change' };

/**
 * Looks every email up once. Returns planFor(email, role, { scopeChanged }) →
 * { outcome: 'new' | 'kept' | 'change', label, user }:
 *   no account with that email → new; the account lacks the role, is disabled, or its scope (department/program)
 *   changes → change; otherwise kept. Nothing is written.
 */
async function planAccounts(emails) {
  const list = [...new Set((emails || []).map(normalizeEmail).filter(Boolean))];
  const users = list.length ? await db.User.findAll({ where: { email: { [Op.in]: list } } }) : [];
  const byEmail = new Map(users.map((u) => [normalizeEmail(u.email), u]));
  return (email, role, { scopeChanged = false } = {}) => {
    const user = byEmail.get(normalizeEmail(email)) || null;
    let outcome = 'new';
    if (user) {
      const has = normalizeRoleList(user.roles || user.role).includes(toCanonicalRole(role));
      const disabled = user.is_active === false || user.status === 'Disabled';
      outcome = !has || disabled || scopeChanged ? 'change' : 'kept';
    }
    return { outcome, label: PLAN_LABELS[outcome], user };
  };
}

// ── Archive / restore (CA-REQ-21) ─────────────────────────────────────────────────────────────────────────────
// Archiving a department, faculty member or consultant takes away the role that record gave. The account is
// disabled only when no role is left (one person may be a Dean and faculty at once). Restoring gives the role back
// and enables the account. A VPAA or Superuser account is never disabled this way.
const NEVER_DISABLE = ['VPAA', 'Superuser'];

async function setRoleActive({ userId, role, active, actor = null, source = null }) {
  const user = userId ? await db.User.findByPk(userId) : null;
  const canonical = toCanonicalRole(role);
  if (!user || !canonical) return { changed: false, user };
  const roles = normalizeRoleList(user.roles || user.role);
  const disabled = user.is_active === false || user.status === 'Disabled';
  if (!active) {
    if (disabled || !roles.includes(canonical)) return { changed: false, user };
    const rest = roles.filter((r) => r !== canonical);
    if (rest.length) {
      await user.update({ roles: rest, role: rest[0], active_role: pickDefaultActiveRole(rest, user.active_role) });
      await auditAccount('account.role_removed', { user, actor, details: { role: canonical, source } });
      return { changed: true, roleRemoved: true, disabled: false, user };
    }
    if (roles.some((r) => NEVER_DISABLE.includes(r))) return { changed: false, user };
    await user.update({ is_active: false, status: 'Disabled' });
    await auditAccount('account.disabled', { user, actor, details: { role: canonical, source } });
    return { changed: true, disabled: true, user };
  }
  const updates = {};
  if (!roles.includes(canonical)) {
    const next = normalizeRoleList([...roles, canonical]);
    Object.assign(updates, { roles: next, role: next[0], active_role: pickDefaultActiveRole(next, user.active_role) });
  }
  if (disabled) Object.assign(updates, { is_active: true, status: 'Active' });
  if (!Object.keys(updates).length) return { changed: false, user };
  await user.update(updates);
  await auditAccount(disabled ? 'account.enabled' : 'account.role_added', { user, actor, details: { role: canonical, source } });
  return { changed: true, enabled: disabled, roleAdded: Boolean(updates.roles), user };
}

/** The line the UI shows after an archive / restore changed an account, or null. */
function accessChangeNotice(result, name) {
  if (!result || !result.changed) return null;
  if (result.disabled) return `${name}'s account is disabled: they can no longer sign in.`;
  if (result.roleRemoved) return `${name} no longer has that role; their account stays active for their other roles.`;
  if (result.enabled) return `${name}'s account is active again.`;
  return null;
}

// ── Details changed (CA-REQ-20) ───────────────────────────────────────────────────────────────────────────────
function detailsChangedEmail({ name, email, role, actor }) {
  const subject = 'Your UNC LPMS account details changed';
  return {
    subject,
    html: renderEmail({
      title: subject,
      greeting: `Hello ${name},`,
      introHtml: `Your UNC Learning Plan Management System account details were updated. Your role is <strong style="color:#18191A;">${esc(role)}</strong>. Sign in with this email and your own password; your password has not changed.`,
      details: [{ label: 'Account (your UNC email)', value: email }, { label: 'Role', value: role }],
      buttonLabel: 'Sign in',
      link: loginLink(email),
      signature: signatureFor(actor),
    }),
    attachments: withLogo(),
    text: [
      `Hello ${name},`,
      '',
      'Your UNC Learning Plan Management System account details were updated.',
      `Account: ${email}`,
      `Role: ${role}`,
      `Sign in at ${loginLink(email)} with your own password; it has not changed.`,
      '',
      `Changed by: ${actorLine(actor)}`,
    ].join('\n'),
  };
}

/**
 * A record's email or role changed: send the account details again. Someone who hasn't signed in yet gets a new
 * temporary password (at the new address); someone who has gets a notice with their login email and role, never a
 * new password. Never throws: { user, mail, resent } with mail.status 'failed' and the reason when it could not go.
 */
async function sendAccountDetails({ userId, actor = null, source = null, periodId = null }) {
  const user = userId ? await db.User.findByPk(userId) : null;
  if (!user) return { user: null, mail: { status: 'skipped', reason: 'This person has no account yet.' } };
  if (user.is_active === false || user.status === 'Disabled') return { user, mail: { status: 'skipped', reason: 'The account is disabled.' } };
  if (user.must_change_password) {
    try {
      return await sendNewTempPassword({ userId: user.user_id, actor, source, periodId });
    } catch (err) {
      if (err instanceof AccountError) return { user, mail: { status: 'failed', reason: err.message } };
      throw err;
    }
  }
  const role = normalizeRoleList(user.roles || user.role)[0] || 'Instructor';
  const mail = await sendMail({ to: user.email, ...detailsChangedEmail({ name: user.name, email: user.email, role, actor }) });
  await logEmail({ user, kind: 'details_update', source, actor, created: false, result: mail, periodId });
  return { user, mail, detailsSent: true };
}

// ── Confirm summary and "Retry failed emails" ─────────────────────────────────────────────────────────────────
const MAIL_DONE = new Set(['sent', 'captured']);
const MAIL_PENDING = new Set(['scheduled', 'sending']);

/** The latest AccountInvitations row per person among `rows` (ordered oldest first). */
function latestPerUser(rows) {
  const latest = new Map();
  for (const r of rows) latest.set(r.user_id, r);
  return [...latest.values()];
}

/**
 * The accounts and emails of one upload: { created, roleChanged, emails: { pending, sent, failed, cancelled },
 * failures: [{ user_id, name, email, reason }], settled }. A retried email counts once, by its latest try.
 */
async function importAccountSummary(importBatchId) {
  const rows = await db.AccountInvitation.findAll({ where: { import_batch_id: importBatchId }, order: [['account_invitation_id', 'ASC']] });
  const created = new Set(rows.filter((r) => r.created_account).map((r) => r.user_id)).size;
  const roleChanged = new Set(rows.filter((r) => !r.created_account && r.email_source === 'role_added').map((r) => r.user_id)).size;
  const emails = { pending: 0, sent: 0, failed: 0, cancelled: 0 };
  const failures = [];
  for (const r of latestPerUser(rows)) {
    if (MAIL_PENDING.has(r.status)) emails.pending += 1;
    else if (MAIL_DONE.has(r.status)) emails.sent += 1;
    else if (r.status === 'cancelled') emails.cancelled += 1;
    else {
      emails.failed += 1;
      failures.push({ user_id: r.user_id, name: r.display_name, email: r.email, reason: r.last_error || 'The email was not sent.' });
    }
  }
  return { created, roleChanged, emails, failures, settled: emails.pending === 0 };
}

/**
 * Queue again the account emails of an upload (or of some people) whose latest try failed. Each gets a new row that
 * the worker sends within seconds (a new temporary password is made then). People who meanwhile set their own
 * password, or whose account is disabled, are left out. Returns { queued, userIds }.
 */
async function requeueFailedEmails({ importBatchId = null, userIds = null, actor = null }) {
  const where = {};
  if (importBatchId) where.import_batch_id = importBatchId;
  if (userIds) where.user_id = { [Op.in]: userIds.map(Number) };
  if (!importBatchId && !userIds) return { queued: 0, userIds: [] };
  const rows = await db.AccountInvitation.findAll({ where, order: [['account_invitation_id', 'ASC']] });
  const queued = [];
  for (const r of latestPerUser(rows)) {
    if (MAIL_DONE.has(r.status) || MAIL_PENDING.has(r.status) || r.status === 'cancelled') continue;
    const user = await db.User.findByPk(r.user_id);
    if (!user || user.is_active === false || user.status === 'Disabled') continue;
    if (r.email_source === 'temp_password' && !user.must_change_password) continue;
    await db.AccountInvitation.create({
      user_id: user.user_id,
      email: user.email,
      display_name: user.name,
      email_source: r.email_source,
      role: r.role,
      send_after: new Date(),
      import_batch_id: r.import_batch_id,
      source_entity: r.source_entity,
      academic_period_id: r.academic_period_id,
      created_account: r.created_account,
      sent_by_user_id: (actor && actor.user_id) || r.sent_by_user_id,
      status: 'scheduled',
      attempts: 0,
    });
    queued.push(user.user_id);
  }
  if (queued.length) await auditAccount('account.email_retry', { actor, details: { import_batch_id: importBatchId || undefined, user_ids: queued } });
  return { queued: queued.length, userIds: queued };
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

/** The line the UI shows after sendAccountDetails (a record's email or role changed). */
function detailsNotice(result, name) {
  if (!result || !result.mail) return null;
  const to = (result.user && result.user.email) || name;
  const { status, reason } = result.mail;
  if (status === 'sent' || status === 'captured') {
    return result.detailsSent ? `Their updated account details were emailed to ${to}.` : `A new temporary password and their account details were emailed to ${to}.`;
  }
  return `The account details were not emailed to ${to}: ${reason || status}.`;
}

module.exports = {
  detailsNotice,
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
  planAccounts,
  setRoleActive,
  accessChangeNotice,
  sendAccountDetails,
  importAccountSummary,
  requeueFailedEmails,
  auditAccount,
};
