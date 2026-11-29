'use strict';

/**
 * The Dean's User Accounts page: only the accounts of the people in the Dean's
 * own department's faculty list.
 *
 *   GET  /api/user-accounts/mine        name, email, roles, status, access state
 *   POST /api/user-accounts/:id/resend  a new temporary password (account service rules:
 *                                       only before they set their own, 5 per hour)
 *   POST /api/user-accounts/:id/reset   a password-reset link by email (only once they have
 *                                       set their own password; 5 per hour)
 *
 * Any account outside that list answers 403. The full /api/user-accounts routes
 * are for the Superuser only.
 */

const { renderEmail, esc, withLogo } = require('../../templates/emailLayout');
const crypto = require('crypto');
const { Op } = require('sequelize');
const db = require('../../models');
const { normalizeEmail, normalizeRoleList } = require('../../utils/roles');
const { sendNewTempPassword, accessByUserId, handleAccountError, mailNotice, AccountError } = require('../../services/accountService');
const { sendMail } = require('../../services/mailer');

const RESET_MINUTES = 60;
const RESET_LIMIT_PER_HOUR = 5;

/** The Dean's faculty accounts: Map<user_id, { user, faculty }>. */
async function deanAccounts(dean) {
  const out = new Map();
  if (!dean.departmentId) return out;
  const faculty = await db.Faculty.findAll({ where: { department_id: dean.departmentId } });
  if (!faculty.length) return out;
  const ids = faculty.map((f) => f.faculty_id);
  const emails = faculty.map((f) => f.email && normalizeEmail(f.email)).filter(Boolean);
  const users = await db.User.findAll({
    where: { [Op.or]: [{ faculty_id: { [Op.in]: ids } }, ...(emails.length ? [{ email: { [Op.in]: emails } }] : [])] },
  });
  for (const u of users) {
    const f = faculty.find((x) => x.faculty_id === u.faculty_id) || faculty.find((x) => x.email && normalizeEmail(x.email) === u.email);
    if (f) out.set(u.user_id, { user: u, faculty: f });
  }
  return out;
}

async function accountInScope(req) {
  const id = Number(req.params.id);
  const mine = await deanAccounts(req.user);
  const hit = mine.get(id);
  if (!hit) throw new AccountError(403, 'This account is not in your faculty list.', 'NOT_YOUR_FACULTY');
  return hit;
}

exports.listMine = async (req, res, next) => {
  try {
    const mine = await deanAccounts(req.user);
    const access = await accessByUserId([...mine.keys()]);
    const rows = [...mine.values()]
      .map(({ user, faculty }) => ({
        id: user.user_id,
        user_id: user.user_id,
        name: user.name,
        display_name: user.name,
        email: user.email,
        roles: normalizeRoleList(user.roles || user.role),
        status: user.status,
        is_active: user.is_active,
        access: access.get(user.user_id) || null,
        faculty_id: faculty.faculty_id,
        faculty_no: faculty.faculty_no,
        faculty_status: faculty.status,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return res.json({ accounts: rows, total: rows.length });
  } catch (err) {
    return next(err);
  }
};

exports.resend = async (req, res, next) => {
  try {
    const { user } = await accountInScope(req);
    const result = await sendNewTempPassword({ userId: user.user_id, actor: req.user, source: 'dean_accounts' });
    const access = (await accessByUserId([user.user_id])).get(user.user_id);
    return res.json({ ok: true, access, mail: result.mail, message: mailNotice(result, user.name) });
  } catch (err) {
    return handleAccountError(err, res, next);
  }
};

exports.reset = async (req, res, next) => {
  try {
    const { user } = await accountInScope(req);
    if (user.is_active === false || user.status === 'Disabled') {
      throw new AccountError(409, 'This account is disabled.', 'ACCOUNT_DISABLED');
    }
    if (user.must_change_password) {
      throw new AccountError(409, `${user.name} hasn't set a password yet. Send a new temporary password instead.`, 'NOT_SIGNED_IN_YET');
    }
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const recent = await db.PasswordReset.count({ where: { user_id: user.user_id, createdAt: { [Op.gte]: since } } });
    if (recent >= RESET_LIMIT_PER_HOUR) {
      throw new AccountError(429, `Already sent ${RESET_LIMIT_PER_HOUR} password resets to ${user.name} in the last hour. Try again later.`, 'RESET_LIMIT');
    }

    const raw = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(raw).digest('hex');
    const expiresAt = new Date(Date.now() + RESET_MINUTES * 60 * 1000);
    await db.PasswordReset.create({ user_id: user.user_id, token_hash: tokenHash, expires_at: expiresAt, requested_ip: req.ip || null });
    await db.User.update({ reset_token_hash: tokenHash, reset_expires_at: expiresAt }, { where: { user_id: user.user_id } });

    const link = `${String(process.env.APP_BASE_URL || 'http://localhost:5173').replace(/\/+$/, '')}/reset-password?token=${raw}`;
    const mail = await sendMail({
      to: user.email,
      subject: 'Reset your UNC LPMS password',
      html: renderEmail({
        title: 'Reset your UNC LPMS password',
        greeting: `Hello ${user.name},`,
        introHtml: `${esc(req.user.name)} (Dean) sent you a link to choose a new password for the UNC Learning Plan Management System (${esc(user.email)}).`,
        buttonLabel: 'Choose a new password',
        link,
        smallPrint: [`This link expires in ${RESET_MINUTES} minutes and can be used once.`, 'Your current password keeps working until you use the link. If you did not expect this, ignore this email.'],
        signature: ['— ' + req.user.name, 'Dean'],
      }),
      attachments: withLogo(),
      text: [
        `Hello ${user.name},`,
        '',
        `${req.user.name} (Dean) sent you a link to choose a new password for the UNC Learning Plan Management System (${user.email}).`,
        `Open it within ${RESET_MINUTES} minutes: ${link}`,
        '',
        'Your current password keeps working until you use the link. If you did not expect this, ignore this email.',
      ].join('\n'),
    });
    const sent = ['sent', 'captured'].includes(mail.status);
    return res.json({ ok: true, mail, message: sent ? `Password reset link emailed to ${user.name}.` : `The email was not sent: ${mail.reason || mail.status}.` });
  } catch (err) {
    return handleAccountError(err, res, next);
  }
};
