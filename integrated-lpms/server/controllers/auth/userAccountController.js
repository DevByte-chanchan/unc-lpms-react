'use strict';

const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const db = require('../../models');
const { normalizeEmail, normalizeRoleList, pickDefaultActiveRole, toKebabRole } = require('../../utils/roles');
const { grantRole, mailNotice, accessByUserId, sendNewTempPassword, handleAccountError } = require('../../services/accountService');
const { programHeadRoleProblem } = require('../../services/programHeadService');

exports.listAccounts = async (req, res, next) => {
  try {
    const { search, role, status } = req.query;
    const where = {};
    if (status) where.status = status;
    if (search) {
      where[Op.or] = [
        { name: { [Op.like]: `%${search}%` } },
        { email: { [Op.like]: `%${search}%` } },
      ];
    }

    const users = await db.User.findAll({
      where,
      order: [['user_id', 'ASC']],
    });

    const access = await accessByUserId(users.map((u) => u.user_id));
    let rows = users.map((u) => {
      const json = u.toJSON();
      json.kebabRoles = normalizeRoleList(u.roles || u.role).map(toKebabRole);
      json.access = access.get(u.user_id) || null;
      return json;
    });

    if (role) {
      const target = String(role).toLowerCase();
      rows = rows.filter((u) =>
        u.roles.some((r) => r.toLowerCase() === target || toKebabRole(r) === target)
      );
    }

    return res.json({ accounts: rows, users: rows, total: rows.length });
  } catch (err) {
    return next(err);
  }
};

exports.createAccount = async (req, res, next) => {
  try {
    const name = String(req.body?.name || req.body?.full_name || req.body?.display_name || '').trim();
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password ? String(req.body.password) : null;
    const roles = normalizeRoleList(req.body?.roles || req.body?.role || ['Instructor']);

    if (!name || !email) {
      return res.status(400).json({ error: 'Name and email are required.' });
    }
    const roleProblem = await programHeadRoleProblem(null, roles);
    if (roleProblem) return res.status(400).json({ error: roleProblem, code: 'PROGRAM_HEAD_ROLE' });

    const existing = await db.User.findOne({ where: { email } });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    // No password given: the shared account service creates the account with a
    // random temporary password and emails it (never a fixed default).
    if (!password) {
      const [first, ...rest] = roles;
      let result = await grantRole({ email, name, role: first, actor: req.user, source: 'user_accounts' });
      for (const role of rest) {
        result = { ...result, user: (await grantRole({ email, name, role, actor: req.user, source: 'user_accounts' })).user };
      }
      const account = result.user.toJSON();
      return res.status(201).json({ account, user: account, message: mailNotice(result, name) });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }

    const hash = await bcrypt.hash(password, 10);
    const created = await db.User.create({
      name,
      email,
      password_hash: hash,
      role: roles[0],
      roles,
      active_role: pickDefaultActiveRole(roles),
      faculty_id: req.body?.faculty_id || null,
      industry_consultant_id: req.body?.industry_consultant_id || null,
      must_change_password: Boolean(req.body?.must_change_password),
      status: 'Active',
      is_active: true,
    });

    return res.status(201).json({ account: created.toJSON(), user: created.toJSON() });
  } catch (err) {
    return next(err);
  }
};

exports.sendTempPassword = async (req, res, next) => {
  try {
    const result = await sendNewTempPassword({ userId: Number(req.params.id), actor: req.user, source: 'user_accounts' });
    const access = (await accessByUserId([result.user.user_id])).get(result.user.user_id);
    return res.json({ ok: true, access, mail: result.mail, message: mailNotice(result, result.user.name) });
  } catch (err) {
    return handleAccountError(err, res, next);
  }
};

exports.updateAccount = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const user = await db.User.findByPk(id);
    if (!user) return res.status(404).json({ error: 'User account not found.' });

    const updates = {};
    if (req.body?.name || req.body?.full_name) updates.name = String(req.body.name || req.body.full_name).trim();
    if (req.body?.email) updates.email = normalizeEmail(req.body.email);
    if (req.body?.roles || req.body?.role) {
      const roles = normalizeRoleList(req.body.roles || req.body.role);
      // One Program Head per program: the role follows "Assign Program Head", not a role edit.
      const problem = await programHeadRoleProblem(user, roles);
      if (problem) return res.status(400).json({ error: problem, code: 'PROGRAM_HEAD_ROLE' });
      updates.roles = roles;
      updates.role = roles[0];
      updates.active_role = pickDefaultActiveRole(roles, req.body.active_role || user.active_role);
    }
    if (req.body?.status) {
      updates.status = req.body.status;
      updates.is_active = req.body.status !== 'Disabled';
    }
    if (typeof req.body?.is_active === 'boolean') {
      updates.is_active = req.body.is_active;
      updates.status = req.body.is_active ? 'Active' : 'Disabled';
    }
    if (req.body?.password && String(req.body.password).length >= 8) {
      updates.password_hash = await bcrypt.hash(String(req.body.password), 10);
      updates.password_changed_at = new Date();
    }

    await user.update(updates);
    return res.json({ account: user.toJSON(), user: user.toJSON() });
  } catch (err) {
    return next(err);
  }
};

exports.toggleStatus = async (req, res, next) => {
  try {
    const user = await db.User.findByPk(Number(req.params.id));
    if (!user) return res.status(404).json({ error: 'User account not found.' });
    const nextActive = typeof req.body?.is_active === 'boolean' ? req.body.is_active : !user.is_active;
    await user.update({ is_active: nextActive, status: nextActive ? 'Active' : 'Disabled' });
    return res.json({ account: user.toJSON(), user: user.toJSON() });
  } catch (err) {
    return next(err);
  }
};

exports.listAuditLogs = async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query?.limit || 100), 500);
    const offset = Math.max(Number(req.query?.offset || 0), 0);
    const where = {};
    if (req.query?.entity_type) where.entity_type = req.query.entity_type;
    if (req.query?.actor_user_id) where.actor_user_id = Number(req.query.actor_user_id);

    const { rows, count } = await db.AuditLog.findAndCountAll({
      where,
      order: [['audit_id', 'DESC']],
      limit,
      offset,
    });
    return res.json({ logs: rows, total: count, limit, offset });
  } catch (err) {
    return next(err);
  }
};
