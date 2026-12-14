'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const { normalizeEmail } = require('../../utils/roles');
const {
  grantRole,
  sendNewTempPassword,
  accessFor,
  accessByUserId,
  handleAccountError,
  mailNotice,
} = require('../../services/accountService');

/** The Dean's account: the linked stakeholder, else the account with the Dean email. */
async function deanUserFor(dept) {
  if (dept.stakeholder_id) {
    const u = await db.User.findByPk(dept.stakeholder_id);
    if (u) return u;
  }
  return dept.dean_email ? db.User.findOne({ where: { email: normalizeEmail(dept.dean_email) } }) : null;
}

/**
 * Give the department's Dean the Dean role (creating their account the first
 * time) and link it to the department. Returns the grant result, or null when
 * there is no Dean email.
 */
async function provisionDean(dept, { name, email, actor }) {
  const address = normalizeEmail(email || dept.dean_email);
  if (!address) return null;
  const deanName = String(name || dept.dean || `${dept.code} Dean`).trim();
  const result = await grantRole({
    email: address,
    name: deanName,
    role: 'Dean',
    actor,
    source: 'department',
    periodId: dept.academic_period_id,
  });
  await dept.update({ dean: deanName, dean_email: address, stakeholder_id: result.user.user_id });
  return result;
}

exports.listDepartments = async (req, res, next) => {
  try {
    const where = {};
    if (req.query?.status) where.status = req.query.status;
    if (req.query?.search) {
      where[Op.or] = [
        { name: { [Op.like]: `%${req.query.search}%` } },
        { code: { [Op.like]: `%${req.query.search}%` } },
        { dean: { [Op.like]: `%${req.query.search}%` } },
      ];
    }

    const rows = await db.Department.findAll({
      where,
      include: [
        { model: db.User, as: 'deanUser', attributes: ['user_id', 'name', 'email', 'status'], required: false },
        { model: db.Program, as: 'programs', attributes: ['program_id', 'code', 'name', 'program_head', 'status'], required: false },
      ],
      order: [['dept_id', 'ASC']],
    });

    // The Dean's account may be linked by stakeholder_id or only known by email.
    const emails = rows.filter((d) => !d.stakeholder_id && d.dean_email).map((d) => normalizeEmail(d.dean_email));
    const byEmail = new Map();
    if (emails.length) {
      const found = await db.User.findAll({ where: { email: { [Op.in]: emails } }, attributes: ['user_id', 'email'] });
      for (const u of found) byEmail.set(u.email, u.user_id);
    }
    const deanIdOf = (d) => d.stakeholder_id || (d.dean_email ? byEmail.get(normalizeEmail(d.dean_email)) : null) || null;
    const access = await accessByUserId(rows.map(deanIdOf));

    return res.json(rows.map((d) => {
      const json = d.toJSON();
      const uid = deanIdOf(d);
      json.access = (uid && access.get(uid)) || accessFor(null);
      return json;
    }));
  } catch (err) {
    return next(err);
  }
};

exports.createDepartment = async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const code = String(req.body?.code || '').trim().toUpperCase();
    if (!name || !code) {
      return res.status(400).json({ error: 'Department name and code are required.' });
    }

    const deanName = req.body?.dean ? String(req.body.dean).trim() : null;
    const deanEmail = req.body?.dean_email ? normalizeEmail(req.body.dean_email) : null;
    const activePeriod = await db.AcademicPeriod.findOne({ where: { is_active: true } });

    const created = await db.Department.create({
      name,
      code,
      dean: deanName,
      dean_email: deanEmail,
      stakeholder_id: null,
      status: req.body?.status || 'Active',
      academic_period_id: req.body?.academic_period_id || activePeriod?.academic_period_id || null,
    });

    // Setting the Dean gives them the Dean role (an account the first time).
    const account = deanEmail ? await provisionDean(created, { name: deanName, email: deanEmail, actor: req.user }) : null;
    const body = created.toJSON();
    if (account) body.message = mailNotice(account, created.dean);
    return res.status(201).json(body);
  } catch (err) {
    return next(err);
  }
};

exports.updateDepartment = async (req, res, next) => {
  try {
    const dept = await db.Department.findByPk(Number(req.params.id));
    if (!dept) return res.status(404).json({ error: 'Department not found.' });

    const updates = {};
    if (req.body?.name !== undefined) updates.name = String(req.body.name).trim();
    if (req.body?.code !== undefined) updates.code = String(req.body.code).trim().toUpperCase();
    if (req.body?.dean !== undefined) updates.dean = req.body.dean ? String(req.body.dean).trim() : null;
    if (req.body?.dean_email !== undefined) updates.dean_email = req.body.dean_email ? normalizeEmail(req.body.dean_email) : null;
    if (req.body?.status !== undefined) updates.status = req.body.status;

    const deanChanged = updates.dean_email !== undefined
      && updates.dean_email !== (dept.dean_email ? normalizeEmail(dept.dean_email) : null);
    if (deanChanged) updates.stakeholder_id = null;

    await dept.update(updates);

    let message = null;
    if (deanChanged && dept.dean_email) {
      const account = await provisionDean(dept, { name: dept.dean, email: dept.dean_email, actor: req.user });
      message = mailNotice(account, dept.dean);
    }
    const body = dept.toJSON();
    if (message) body.message = message;
    return res.json(body);
  } catch (err) {
    return next(err);
  }
};

exports.unlistDepartment = async (req, res, next) => {
  try {
    const dept = await db.Department.findByPk(Number(req.params.id));
    if (!dept) return res.status(404).json({ error: 'Department not found.' });
    const nextStatus = dept.status === 'Active' ? 'Inactive' : 'Active';
    await dept.update({ status: req.body?.status || nextStatus });
    return res.json(dept);
  } catch (err) {
    return next(err);
  }
};

exports.inviteDean = async (req, res, next) => {
  try {
    const dept = await db.Department.findByPk(Number(req.params.id));
    if (!dept) return res.status(404).json({ error: 'Department not found.' });
    if (!normalizeEmail(req.body?.email || dept.dean_email)) {
      return res.status(400).json({ error: 'Add the email address of the Dean first.' });
    }

    const result = await provisionDean(dept, { name: req.body?.name, email: req.body?.email, actor: req.user });
    const access = (await accessByUserId([result.user.user_id])).get(result.user.user_id);
    return res.json({
      ok: true,
      department: dept,
      user: result.user.toJSON(),
      created: result.created,
      access,
      message: mailNotice(result, dept.dean) || `${dept.dean} already has an account with the Dean role.`,
    });
  } catch (err) {
    return next(err);
  }
};

// ── Create all accounts (VPAA, Departments page) ───────────────────────────────────────────────────────────────
// The same work as "Create account" on each row (provisionDean: Dean user, temporary password, account email), for
// every department that can have one. Eligibility is checked again here, whatever the page showed:
//   Active, a Dean name and a valid Dean email, and no account with that email yet ("No account yet").
// With retry: true, a department whose account was made but whose email did not go out gets a new temporary
// password instead (the "Retry failed" of the summary). One department at a time, one email at a time; a failure is
// recorded for that department and the rest go on. Never a second account: the account is looked up by email right
// before it is made, and a department already being worked on (a double click, a second tab) is skipped.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const inviteInFlight = new Set(); // dept_id being worked on now, across requests

/** Why this department is not eligible, or null. `user` is the account with the Dean email (or null). */
function skipReason(dept, user, access, { retry }) {
  if (dept.status !== 'Active') return 'Inactive';
  if (!String(dept.dean || '').trim()) return 'No dean';
  const email = normalizeEmail(dept.dean_email);
  if (!email || !EMAIL_RE.test(email)) return 'No email';
  if (!user) return null;
  if (retry && access && access.status === 'failed') return null;
  return access && access.status === 'active' ? 'Account active' : (access && access.label) || 'Already has an account';
}

const MAIL_OK = new Set(['sent', 'captured', 'scheduled']);

/** One department → { dept_id, code, name, dean, email, status: created|skipped|failed, reason, access, message }. */
async function inviteOne(deptId, { actor, retry }) {
  const dept = await db.Department.findByPk(deptId);
  if (!dept) return { dept_id: deptId, status: 'skipped', reason: 'Not found' };
  const base = { dept_id: dept.dept_id, code: dept.code, name: dept.name, dean: dept.dean, email: dept.dean_email };
  if (inviteInFlight.has(dept.dept_id)) return { ...base, status: 'skipped', reason: 'Already being created' };
  inviteInFlight.add(dept.dept_id);
  try {
    const user = await deanUserFor(dept);
    const access = user ? (await accessByUserId([user.user_id])).get(user.user_id) : accessFor(null);
    const reason = skipReason(dept, user, access, { retry });
    if (reason) return { ...base, status: 'skipped', reason, access };

    const result = user
      ? { ...(await sendNewTempPassword({ userId: user.user_id, actor, source: 'department', periodId: dept.academic_period_id })), resent: true }
      : await provisionDean(dept, { actor });
    const after = (await accessByUserId([result.user.user_id])).get(result.user.user_id);
    const message = mailNotice(result, dept.dean);
    if (!result.mail || !MAIL_OK.has(result.mail.status)) {
      return { ...base, status: 'failed', reason: (result.mail && result.mail.reason) || 'The email was not sent.', access: after, message };
    }
    return { ...base, status: 'created', access: after, message };
  } catch (err) {
    // The reason the person sees: our own account errors say what to do; anything else stays generic (no internals).
    const known = err && err.status && err.message;
    return { ...base, status: 'failed', reason: known ? err.message : 'The account could not be created. Try again.' };
  } finally {
    inviteInFlight.delete(dept.dept_id);
  }
}

/**
 * POST /api/departments/invite-deans  { ids?: number[], retry?: boolean }   (VPAA)
 * ids: the departments to try (the page sends the ones it showed as eligible); none → every department.
 * ?stream=1 → application/x-ndjson, one line per department as it finishes ({ type: 'result', ... }), first
 *            { type: 'start', total } and last { type: 'done', summary }; otherwise one JSON { results, summary }.
 */
exports.inviteAllDeans = async (req, res, next) => {
  try {
    const asked = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : null;
    if (asked && asked.length > 200) return res.status(400).json({ error: 'Send at most 200 departments at a time.' });
    const ids = asked || (await db.Department.findAll({ attributes: ['dept_id'], order: [['dept_id', 'ASC']] })).map((d) => d.dept_id);
    const retry = req.body?.retry === true;
    const stream = req.query?.stream === '1';

    if (stream) {
      res.status(200);
      res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      res.write(JSON.stringify({ type: 'start', total: ids.length }) + '\n');
    }
    const results = [];
    for (const id of ids) {
      if (stream && res.destroyed) break; // the page went away: stop before the next email
      const r = await inviteOne(id, { actor: req.user, retry });
      results.push(r);
      if (stream) res.write(JSON.stringify({ type: 'result', ...r }) + '\n');
    }
    const summary = {
      total: results.length,
      created: results.filter((r) => r.status === 'created').length,
      skipped: results.filter((r) => r.status === 'skipped').length,
      failed: results.filter((r) => r.status === 'failed').length,
    };

    // One audit entry for the whole run (the request itself is also logged by auditMiddleware).
    if (db.AuditLog) {
      const actor = req.user || {};
      await db.AuditLog.create({
        actor_user_id: actor.id || null,
        actor_name: actor.name || null,
        actor_role: actor.activeRole || actor.role || null,
        action: retry ? 'departments.invite_deans.retry' : 'departments.invite_deans',
        entity_type: 'departments',
        entity_id: null,
        outcome: summary.failed ? 'partial' : 'success',
        details: JSON.stringify({
          ...summary,
          created_ids: results.filter((r) => r.status === 'created').map((r) => r.dept_id),
          failed_ids: results.filter((r) => r.status === 'failed').map((r) => r.dept_id),
        }).slice(0, 4000),
        ip_address: String(req.ip || req.socket?.remoteAddress || '').slice(0, 64),
      }).catch(() => {});
    }

    if (stream) {
      res.write(JSON.stringify({ type: 'done', summary }) + '\n');
      return res.end();
    }
    return res.json({ results, summary });
  } catch (err) {
    if (res.headersSent) { res.end(); return undefined; }
    return next(err);
  }
};

exports.sendDeanTempPassword = async (req, res, next) => {
  try {
    const dept = await db.Department.findByPk(Number(req.params.id));
    if (!dept) return res.status(404).json({ error: 'Department not found.' });
    const user = await deanUserFor(dept);
    const result = await sendNewTempPassword({ userId: user?.user_id, actor: req.user, source: 'department', periodId: dept.academic_period_id });
    const access = (await accessByUserId([result.user.user_id])).get(result.user.user_id);
    return res.json({ ok: true, access, mail: result.mail, message: mailNotice(result, result.user.name) });
  } catch (err) {
    return handleAccountError(err, res, next);
  }
};

exports.deleteDepartment = async (req, res, next) => {
  try {
    const dept = await db.Department.findByPk(Number(req.params.id));
    if (!dept) return res.status(404).json({ error: 'Department not found.' });
    await dept.destroy();
    return res.json({ ok: true, id: dept.dept_id });
  } catch (err) {
    return next(err);
  }
};
