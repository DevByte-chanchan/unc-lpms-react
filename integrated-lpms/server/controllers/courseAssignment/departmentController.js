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
