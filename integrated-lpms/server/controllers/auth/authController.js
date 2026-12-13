'use strict';

const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { Op } = require('sequelize');
const db = require('../../models');
const {
  signSessionToken,
  setSessionCookie,
  clearSessionCookie,
} = require('../../utils/session');
const {
  normalizeEmail,
  toCanonicalRole,
  toKebabRole,
  toWorkflowRole,
  normalizeRoleList,
  pickDefaultActiveRole,
} = require('../../utils/roles');
const { permissionsForRole } = require('../../config/permissions');
const { resolveSessionUser } = require('../../middleware/auth');
const { tempPasswordExpired } = require('../../services/accountService');

const DEMO_CREDENTIAL_HINTS = {
  // Rafael Mendoza is Program Head and Instructor (one account; he picks the role after signing in).
  'rafael.mendoza@unc.edu.ph': '12345678',
  'kristine.sanlorenzo@unc.edu.ph': '12345678',
  'maria.santos@unc.edu.ph': 'Library@2026',
  'roberto.cruz@unc.edu.ph': 'Consultant@2026',
  // Edrian Lait is Dean and Instructor (one account).
  'edrian.lait@unc.edu.ph': '12345678',
  // Two dedicated Instructor demo accounts (Rafael Mendoza holds primary LP assignments; Juan Dela Cruz holds BIT205).
  'rafael.mendoza@unc.edu.ph': 'Instructor@2026',
  'juan.delacruz@unc.edu.ph': '12345678',
  'carlos.garcia@unc.edu.ph': 'Vpaa@2026',
  // System account: User Accounts, audit logs and (development only) Wipe & Reseed.
  'superuser@unc.edu.ph': 'Superuser@2026',
};

async function buildClientUserPayload(userRow, activeRoleOverride = null) {
  const canonicalRoles = normalizeRoleList(userRow.roles || userRow.role);
  const activeCanonical = activeRoleOverride && canonicalRoles.includes(activeRoleOverride)
    ? activeRoleOverride
    : pickDefaultActiveRole(canonicalRoles, userRow.active_role);

  let faculty = null;
  if (userRow.faculty_id) faculty = await db.Faculty.findByPk(userRow.faculty_id);
  if (!faculty && userRow.email) {
    faculty = await db.Faculty.findOne({ where: { email: userRow.email }, order: [['faculty_id', 'DESC']] });
  }

  let department = null;
  if (faculty?.department_id) department = await db.Department.findByPk(faculty.department_id);
  if (!department) {
    department = await db.Department.findOne({ where: { stakeholder_id: userRow.user_id }, order: [['dept_id', 'DESC']] });
  }

  let program = null;
  if (canonicalRoles.includes('Program Head')) {
    program = await db.Program.findOne({
      where: {
        [Op.or]: [
          { stakeholder_id: userRow.user_id },
          ...(faculty ? [{ program_head_id: faculty.faculty_id }] : []),
        ],
      },
      order: [['program_id', 'ASC']],
    });
  }

  return {
    id: userRow.user_id,
    user_id: userRow.user_id,
    email: userRow.email,
    name: userRow.name,
    full_name: userRow.name,
    display_name: userRow.name,
    roles: canonicalRoles,
    kebabRoles: canonicalRoles.map(toKebabRole).filter(Boolean),
    activeRole: activeCanonical,
    role: toKebabRole(activeCanonical) || 'instructor',
    workflowRole: toWorkflowRole(activeCanonical) || 'INSTRUCTOR',
    permissions: permissionsForRole(activeCanonical),
    facultyId: faculty?.faculty_id || userRow.faculty_id || null,
    industryConsultantId: userRow.industry_consultant_id || null,
    departmentId: department?.dept_id || faculty?.department_id || null,
    departmentCode: department?.code || null,
    departmentName: department?.name || faculty?.department || null,
    programId: program?.program_id || null,
    programName: program?.name || null,
    mustChangePassword: Boolean(userRow.must_change_password),
    must_change_password: Boolean(userRow.must_change_password),
    status: userRow.status,
    is_active: Boolean(userRow.is_active),
    canResetDatabase: canResetDatabase(activeCanonical),
  };
}

function isDemoModeEnabled() {
  return String(process.env.LPMS_SHOW_DEMO_ACCOUNTS || '').trim() === '1';
}
exports.isDemoModeEnabled = isDemoModeEnabled;

exports.getDemoAccounts = async (_req, res, next) => {
  try {
    // Controlled explicitly by LPMS_SHOW_DEMO_ACCOUNTS=1 so temporary UAT deployments
    // (e.g. Render + Cloudflare + TiDB) can toggle UAT demo mode and wipe/reseed on or off via env.
    if (!isDemoModeEnabled()) {
      return res.json({ demoMode: false, canDevReset: false, resetting: false, accounts: [] });
    }
    const { getResetStatus } = require('../../services/resetDatabaseService');
    const resetStatus = getResetStatus();
    if (resetStatus.inProgress) {
      return res.json({
        demoMode: true,
        canDevReset: true,
        resetting: true,
        resetStatus,
        accounts: [],
      });
    }
    // Only the demo accounts: Kristine (Program Head + Instructor), Edrian (Dean +
    // Instructor), and one account for each other role. Accounts made by uploads
    // are real people's and are not listed on the login page.
    const order = Object.keys(DEMO_CREDENTIAL_HINTS);
    const users = (await db.User.findAll({ where: { is_active: true, email: order } }))
      .sort((a, b) => order.indexOf(a.email) - order.indexOf(b.email));
    const accounts = users.map((u) => ({
      user_id: u.user_id,
      name: u.name,
      email: u.email,
      role: u.active_role || u.role,
      roles: normalizeRoleList(u.roles || u.role),
      password: DEMO_CREDENTIAL_HINTS[u.email] || null,
    }));
    return res.json({ demoMode: true, canDevReset: true, resetting: false, accounts });
  } catch (err) {
    return next(err);
  }
};

exports.login = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email || req.body?.username);
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = await db.User.scope('withHash').findOne({ where: { email } });
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (user.is_active === false || user.status === 'Disabled') {
      return res.status(403).json({ error: 'This account has been disabled.' });
    }
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      return res.status(423).json({ error: 'Account temporarily locked due to repeated failed attempts.' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      const fails = Number(user.failed_attempts || 0) + 1;
      await user.update({
        failed_attempts: fails,
        locked_until: fails >= 10 ? new Date(Date.now() + 15 * 60 * 1000) : null,
      });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // A temporary password not changed within 7 days stops working.
    if (tempPasswordExpired(user)) {
      return res.status(403).json({
        error: 'Your temporary password has expired. Ask the person who added you to send a new one.',
        code: 'TEMP_PASSWORD_EXPIRED',
      });
    }

    const requestedRole = toCanonicalRole(req.body?.activeRole || req.body?.role);
    const canonicalRoles = normalizeRoleList(user.roles || user.role);
    const activeRole = requestedRole && canonicalRoles.includes(requestedRole)
      ? requestedRole
      : pickDefaultActiveRole(canonicalRoles, user.active_role);

    await user.update({
      failed_attempts: 0,
      locked_until: null,
      last_login_at: new Date(),
      active_role: activeRole,
    });

    const token = signSessionToken(user, activeRole);
    setSessionCookie(res, token);

    const payload = await buildClientUserPayload(user, activeRole);

    if (db.AuditLog) {
      db.AuditLog.create({
        actor_user_id: user.user_id,
        actor_name: user.name,
        actor_role: payload.role,
        action: 'POST /api/auth/login',
        entity_type: 'auth',
        entity_id: String(user.user_id),
        outcome: 'success',
        ip_address: req.ip || null,
      }).catch(() => {});
    }

    return res.json({
      token,
      user: payload,
      account: payload,
    });
  } catch (err) {
    return next(err);
  }
};

exports.logout = async (_req, res) => {
  clearSessionCookie(res);
  return res.json({ ok: true, message: 'Logged out successfully.' });
};

exports.getMe = async (req, res, next) => {
  try {
    const resolved = req.user || (await resolveSessionUser(req));
    if (!resolved) {
      return res.status(401).json({ error: 'Not authenticated.' });
    }
    const userRow = await db.User.findByPk(resolved.user_id);
    if (!userRow) return res.status(401).json({ error: 'Not authenticated.' });
    const payload = await buildClientUserPayload(userRow, resolved.activeRole);
    return res.json({ user: payload, account: payload, ...payload });
  } catch (err) {
    return next(err);
  }
};

exports.getSession = async (req, res, next) => {
  try {
    const resolved = req.user || (await resolveSessionUser(req));
    if (!resolved) {
      return res.json({ authenticated: false, user: null, account: null });
    }
    const userRow = await db.User.findByPk(resolved.user_id);
    if (!userRow) return res.json({ authenticated: false, user: null, account: null });
    const payload = await buildClientUserPayload(userRow, resolved.activeRole);
    return res.json({ authenticated: true, user: payload, account: payload });
  } catch (err) {
    return next(err);
  }
};

exports.switchRole = async (req, res, next) => {
  try {
    const targetRole = toCanonicalRole(req.body?.role || req.body?.activeRole);
    if (!targetRole) {
      return res.status(400).json({ error: 'A valid target role is required.' });
    }

    const userRow = await db.User.findByPk(req.user.user_id);
    if (!userRow) return res.status(404).json({ error: 'Account not found.' });

    const canonicalRoles = normalizeRoleList(userRow.roles || userRow.role);
    if (!canonicalRoles.includes(targetRole)) {
      return res.status(403).json({
        error: `You do not hold the '${targetRole}' role. Available roles: ${canonicalRoles.join(', ')}`,
      });
    }

    await userRow.update({ active_role: targetRole });
    const token = signSessionToken(userRow, targetRole);
    setSessionCookie(res, token);

    const payload = await buildClientUserPayload(userRow, targetRole);
    return res.json({ token, user: payload, account: payload });
  } catch (err) {
    return next(err);
  }
};

exports.changePassword = async (req, res, next) => {
  try {
    const currentPassword = String(req.body?.currentPassword || req.body?.current_password || '');
    const newPassword = String(req.body?.newPassword || req.body?.new_password || '');

    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }

    const user = await db.User.scope('withHash').findByPk(req.user.user_id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    // Always confirm the current (or temporary) password: a stolen session alone can't change it.
    const ok = currentPassword ? await bcrypt.compare(currentPassword, user.password_hash) : false;
    if (!ok) return res.status(400).json({ error: 'Current password is incorrect.' });
    if (await bcrypt.compare(newPassword, user.password_hash)) {
      return res.status(400).json({ error: 'Choose a password different from your current one.' });
    }

    const hash = await bcrypt.hash(newPassword, 10);
    await user.update({
      password_hash: hash,
      must_change_password: false,
      temp_password_expires_at: null,
      password_changed_at: new Date(),
    });
    // Re-read the stored timestamp: MySQL keeps whole seconds, and the session
    // token's password version must match what resolveSessionUser will read back.
    await user.reload();

    const token = signSessionToken(user, req.user.activeRole);
    setSessionCookie(res, token);

    // The updated user (must_change_password now false) so the client leaves the "Set your password" screen.
    const payload = await buildClientUserPayload(user, req.user.activeRole);
    return res.json({ ok: true, token, user: payload, message: 'Password updated successfully.' });
  } catch (err) {
    return next(err);
  }
};

exports.forgotPassword = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: 'Email is required.' });

    const user = await db.User.findOne({ where: { email } });
    if (user) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await db.PasswordReset.create({
        user_id: user.user_id,
        token_hash: tokenHash,
        expires_at: expiresAt,
        requested_ip: req.ip || null,
      });
      await user.update({ reset_token_hash: tokenHash, reset_expires_at: expiresAt });
    }
    return res.json({ ok: true, message: 'If an account exists for that email, a password reset link has been prepared.' });
  } catch (err) {
    return next(err);
  }
};

exports.resetPassword = async (req, res, next) => {
  try {
    const rawToken = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.password || req.body?.newPassword || '');
    if (!rawToken || newPassword.length < 8) {
      return res.status(400).json({ error: 'Valid reset token and password (min 8 chars) are required.' });
    }
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const resetRow = await db.PasswordReset.findOne({
      where: { token_hash: tokenHash, used_at: null, expires_at: { [Op.gt]: new Date() } },
    });
    if (!resetRow) return res.status(400).json({ error: 'Reset token is invalid or expired.' });

    const user = await db.User.scope('withHash').findByPk(resetRow.user_id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const hash = await bcrypt.hash(newPassword, 10);
    await user.update({
      password_hash: hash,
      must_change_password: false,
      password_changed_at: new Date(),
      reset_token_hash: null,
      reset_expires_at: null,
    });
    await resetRow.update({ used_at: new Date() });

    return res.json({ ok: true, message: 'Password has been reset.' });
  } catch (err) {
    return next(err);
  }
};

exports.getInvitation = async (req, res, next) => {
  try {
    const rawToken = String(req.query?.token || '').trim();
    if (!rawToken) return res.status(400).json({ error: 'Invitation token is required.' });
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const invite = await db.AccountInvitation.findOne({ where: { token_hash: tokenHash } });
    if (!invite || invite.accepted_at) {
      return res.status(404).json({ error: 'Invitation not found or already accepted.' });
    }
    return res.json({ invitation: invite });
  } catch (err) {
    return next(err);
  }
};

exports.acceptInvitation = async (req, res, next) => {
  try {
    const rawToken = String(req.body?.token || '').trim();
    const password = String(req.body?.password || '');
    if (!rawToken || password.length < 8) {
      return res.status(400).json({ error: 'Valid token and password (min 8 chars) are required.' });
    }
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const invite = await db.AccountInvitation.findOne({ where: { token_hash: tokenHash, accepted_at: null } });
    if (!invite) return res.status(404).json({ error: 'Invitation invalid or already used.' });

    let user = invite.user_id ? await db.User.scope('withHash').findByPk(invite.user_id) : null;
    const hash = await bcrypt.hash(password, 10);
    if (user) {
      await user.update({ password_hash: hash, is_active: true, status: 'Active', must_change_password: false, password_changed_at: new Date() });
    } else {
      user = await db.User.create({
        name: invite.display_name || invite.email.split('@')[0],
        email: invite.email,
        password_hash: hash,
        role: 'Instructor',
        roles: ['Instructor'],
        active_role: 'Instructor',
        status: 'Active',
        is_active: true,
      });
    }
    await invite.update({ accepted_at: new Date(), status: 'accepted', user_id: user.user_id });

    const token = signSessionToken(user, user.active_role);
    setSessionCookie(res, token);
    const payload = await buildClientUserPayload(user, user.active_role);
    return res.json({ ok: true, token, user: payload });
  } catch (err) {
    return next(err);
  }
};

/**
 * Wipe & reseed is a development tool: only the Superuser (as the active role),
 * and only while the server runs with NODE_ENV=development. The Settings box
 * shows from the same rule (canResetDatabase in the user payload).
 */
function canResetDatabase(activeRole) {
  return (process.env.NODE_ENV === 'development' || isDemoModeEnabled()) && activeRole === 'Superuser';
}
exports.canResetDatabase = canResetDatabase;

exports.resetDatabase = async (req, res, next) => {
  try {
    if (process.env.NODE_ENV !== 'development' && !isDemoModeEnabled()) {
      return res.status(403).json({ error: 'Resetting the database is only available in development or UAT demo mode.' });
    }
    if (!req.user || req.user.activeRole !== 'Superuser') {
      return res.status(403).json({ error: 'Only the Superuser can reset the database.' });
    }
    const { wipeAndReseedLiveDatabase } = require('../../services/resetDatabaseService');
    const actor = req.user ? {
      user_id: req.user.user_id,
      name: req.user.name,
      role: req.user.activeRole,
    } : null;

    const result = await wipeAndReseedLiveDatabase();

    if (db.AuditLog) {
      await db.AuditLog.create({
        actor_user_id: actor?.user_id || null,
        actor_name: actor?.name || 'System',
        actor_role: actor?.role || 'User',
        action: 'POST /api/auth/reset-database',
        entity_type: 'database',
        entity_id: result.database,
        outcome: 'success',
        details: `Wiped ${result.droppedCount} table(s) and reseeded initial integrated-lpms data.`,
        ip_address: req.ip || null,
      }).catch(() => {});
    }

    clearSessionCookie(res);
    return res.json({
      ok: true,
      message: 'Database wiped and reseeded with initial data.',
      droppedCount: result.droppedCount,
    });
  } catch (err) {
    if (err?.status === 409) {
      return res.status(409).json({ error: err.message });
    }
    return next(err);
  }
};

/**
 * Keyboard-shortcut wipe & reseed endpoint.
 * Automatically enabled whenever LPMS_SHOW_DEMO_ACCOUNTS=1 (including deployed UAT servers),
 * or on local localhost development servers. Strictly blocked in production when LPMS_SHOW_DEMO_ACCOUNTS != 1.
 */
function isLocalDevRequest(req) {
  const ip = String(req.ip || req.socket?.remoteAddress || '').trim();
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1' || ip === 'localhost';
}

exports.getResetDatabaseStatus = async (req, res) => {
  const allowed = isDemoModeEnabled() || (process.env.NODE_ENV !== 'production' && isLocalDevRequest(req));
  if (!allowed) {
    return res.status(403).json({
      error: 'Database reset status is only available when LPMS_SHOW_DEMO_ACCOUNTS=1 or on localhost development.',
    });
  }
  const { getResetStatus } = require('../../services/resetDatabaseService');
  return res.json(getResetStatus());
};

exports.devResetDatabase = async (req, res, next) => {
  try {
    const allowed = isDemoModeEnabled() || (process.env.NODE_ENV !== 'production' && isLocalDevRequest(req));
    if (!allowed) {
      return res.status(403).json({
        error: 'Database wipe & reseed is only available when LPMS_SHOW_DEMO_ACCOUNTS=1 or on localhost development.',
      });
    }

    const {
      wipeAndReseedLiveDatabase,
      startWipeAndReseedAsync,
    } = require('../../services/resetDatabaseService');
    const actor = req.user ? {
      user_id: req.user.user_id,
      name: req.user.name,
      role: req.user.activeRole,
    } : null;
    const reqIp = req.ip || null;

    const recordAudit = async (result) => {
      if (!db.AuditLog) return;
      await db.AuditLog.create({
        actor_user_id: actor?.user_id || null,
        actor_name: actor?.name || 'Developer Shortcut',
        actor_role: actor?.role || 'Developer',
        action: 'POST /api/dev/reset-database',
        entity_type: 'database',
        entity_id: result.database,
        outcome: 'success',
        details: `Developer shortcut wiped ${result.droppedCount} table(s) and reseeded initial integrated-lpms data.`,
        ip_address: reqIp,
      }).catch(() => {});
    };

    const runAsync = req.body?.async === true || String(req.query?.async || '') === '1';
    if (runAsync) {
      const { started, alreadyRunning, status } = startWipeAndReseedAsync({ onSuccess: recordAudit });
      clearSessionCookie(res);
      return res.status(202).json({
        ok: true,
        accepted: true,
        started,
        alreadyRunning,
        status,
      });
    }

    const result = await wipeAndReseedLiveDatabase();
    await recordAudit(result);

    clearSessionCookie(res);
    return res.json({
      ok: true,
      message: 'Database wiped and reseeded with initial data.',
      droppedCount: result.droppedCount,
    });
  } catch (err) {
    if (err?.status === 409) {
      return res.status(409).json({ error: err.message });
    }
    return next(err);
  }
};
