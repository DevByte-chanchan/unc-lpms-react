'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const {
  grantRole,
  sendNewTempPassword,
  accessFor,
  accessByUserId,
  handleAccountError,
  mailNotice,
} = require('../../services/accountService');

/**
 * Make faculty `facultyId` this program's Program Head: they gain the Program
 * Head role (an account the first time, if they have an email).
 * Returns { program_head, stakeholder_id, account } for the program row.
 */
async function provisionProgramHead(facultyId, actor, periodId) {
  const fac = await db.Faculty.findByPk(facultyId);
  if (!fac) return { program_head: null, stakeholder_id: null, account: null };
  if (!fac.email) return { program_head: fac.name, stakeholder_id: null, account: null, noEmail: true };
  const account = await grantRole({
    email: fac.email,
    name: fac.name,
    role: 'Program Head',
    actor,
    link: { faculty_id: fac.faculty_id },
    source: 'program',
    periodId,
  });
  return { program_head: fac.name, stakeholder_id: account.user?.user_id || null, account };
}

/**
 * The Programs page picks the Program Head by name. Resolve it to an Active
 * faculty member, preferring the program's own department. Null if none.
 */
async function facultyIdByName(name, deptId) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  const rows = await db.Faculty.findAll({ where: { name: clean, status: 'Active' }, order: [['faculty_id', 'ASC']] });
  const pick = rows.find((f) => Number(f.department_id) === Number(deptId)) || rows[0];
  return pick ? pick.faculty_id : null;
}

function provisionMessage(p) {
  if (p.noEmail) return `${p.program_head} has no email address, so no account was created. Add one on the Faculty page.`;
  return p.account ? mailNotice(p.account, p.program_head) : null;
}

exports.listPrograms = async (req, res, next) => {
  try {
    const where = {};
    if (req.query?.dept_id || req.query?.department_id) {
      where.dept_id = Number(req.query.dept_id || req.query.department_id);
    }
    if (req.query?.status) where.status = req.query.status;
    if (req.query?.search) {
      where[Op.or] = [
        { name: { [Op.like]: `%${req.query.search}%` } },
        { code: { [Op.like]: `%${req.query.search}%` } },
        { program_head: { [Op.like]: `%${req.query.search}%` } },
      ];
    }

    const rows = await db.Program.findAll({
      where,
      include: [
        { model: db.Department, as: 'department', attributes: ['dept_id', 'name', 'code'], required: false },
        { model: db.Faculty, as: 'programHeadFaculty', attributes: ['faculty_id', 'name', 'email'], required: false },
      ],
      order: [['program_id', 'ASC']],
    });

    const access = await accessByUserId(rows.map((p) => p.stakeholder_id));
    return res.json(rows.map((p) => {
      const json = p.toJSON();
      json.access = p.program_head_id || p.program_head
        ? ((p.stakeholder_id && access.get(p.stakeholder_id)) || accessFor(null))
        : null;
      return json;
    }));
  } catch (err) {
    return next(err);
  }
};

exports.createProgram = async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const dept_id = Number(req.body?.dept_id || req.body?.department_id || req.user?.departmentId || 3);
    if (!name || !dept_id) {
      return res.status(400).json({ error: 'Program name and department are required.' });
    }

    const activePeriod = await db.AcademicPeriod.findOne({ where: { is_active: true } });
    const periodId = req.body?.academic_period_id || activePeriod?.academic_period_id || null;

    let program_head = req.body?.program_head || null;
    const program_head_id = req.body?.program_head_id
      ? Number(req.body.program_head_id)
      : await facultyIdByName(program_head, dept_id);
    let stakeholder_id = null;
    let message = null;

    if (program_head_id) {
      const p = await provisionProgramHead(program_head_id, req.user, periodId);
      program_head = p.program_head || program_head;
      stakeholder_id = p.stakeholder_id;
      message = provisionMessage(p);
    }

    const created = await db.Program.create({
      code: req.body?.code ? String(req.body.code).trim().toUpperCase() : null,
      name,
      dept_id,
      program_head,
      program_head_id,
      stakeholder_id,
      status: req.body?.status || 'Active',
      academic_period_id: periodId,
    });

    const body = created.toJSON();
    if (message) body.message = message;
    return res.status(201).json(body);
  } catch (err) {
    return next(err);
  }
};

exports.updateProgram = async (req, res, next) => {
  try {
    const program = await db.Program.findByPk(Number(req.params.id));
    if (!program) return res.status(404).json({ error: 'Program not found.' });

    const updates = {};
    let message = null;
    if (req.body?.code !== undefined) updates.code = req.body.code ? String(req.body.code).trim().toUpperCase() : null;
    if (req.body?.name !== undefined) updates.name = String(req.body.name).trim();
    if (req.body?.dept_id !== undefined || req.body?.department_id !== undefined) {
      updates.dept_id = Number(req.body.dept_id || req.body.department_id);
    }
    if (req.body?.status !== undefined) updates.status = req.body.status;
    if (req.body?.program_head !== undefined) updates.program_head = req.body.program_head;
    // A new head picked by name (the Programs page) resolves to their faculty row.
    let headId = req.body?.program_head_id;
    if (headId === undefined && req.body?.program_head !== undefined && req.body.program_head !== program.program_head) {
      headId = req.body.program_head ? await facultyIdByName(req.body.program_head, updates.dept_id || program.dept_id) : null;
    }
    if (headId !== undefined) {
      updates.program_head_id = headId ? Number(headId) : null;
      const changed = updates.program_head_id !== (program.program_head_id || null);
      if (!updates.program_head_id) {
        updates.stakeholder_id = null;
      } else if (changed || !program.stakeholder_id) {
        const p = await provisionProgramHead(updates.program_head_id, req.user, program.academic_period_id);
        if (p.program_head) updates.program_head = p.program_head;
        updates.stakeholder_id = p.stakeholder_id;
        message = provisionMessage(p);
      }
    }

    await program.update(updates);
    const body = program.toJSON();
    if (message) body.message = message;
    return res.json(body);
  } catch (err) {
    return next(err);
  }
};

exports.sendProgramHeadTempPassword = async (req, res, next) => {
  try {
    const program = await db.Program.findByPk(Number(req.params.id));
    if (!program) return res.status(404).json({ error: 'Program not found.' });
    const result = await sendNewTempPassword({
      userId: program.stakeholder_id,
      actor: req.user,
      source: 'program',
      periodId: program.academic_period_id,
    });
    const access = (await accessByUserId([result.user.user_id])).get(result.user.user_id);
    return res.json({ ok: true, access, mail: result.mail, message: mailNotice(result, result.user.name) });
  } catch (err) {
    return handleAccountError(err, res, next);
  }
};

exports.deleteProgram = async (req, res, next) => {
  try {
    const program = await db.Program.findByPk(Number(req.params.id));
    if (!program) return res.status(404).json({ error: 'Program not found.' });
    await program.destroy();
    return res.json({ ok: true, id: program.program_id });
  } catch (err) {
    return next(err);
  }
};
