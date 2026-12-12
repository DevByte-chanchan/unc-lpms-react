'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const {
  sendNewTempPassword,
  accessFor,
  accessByUserId,
  handleAccountError,
  mailNotice,
} = require('../../services/accountService');
const { assignProgramHead, unassignProgramHead, ReplaceProgramHeadError } = require('../../services/programHeadService');

/** A 409 asking the Dean to confirm replacing the Program Head. */
const replaceQuestion = (res, err) => res.status(409).json({
  error: err.message, code: err.code, current: err.current, next: err.next, program: err.program,
});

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


exports.listPrograms = async (req, res, next) => {
  try {
    const where = {};
    if (req.query?.dept_id || req.query?.department_id) {
      where.dept_id = Number(req.query.dept_id || req.query.department_id);
    }
    // A Dean sees only their own department's programs (not other departments' BSA, BSCE, …).
    if (req.user?.activeRole === 'Dean' && req.user?.departmentId) where.dept_id = Number(req.user.departmentId);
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

    const program_head_id = req.body?.program_head_id
      ? Number(req.body.program_head_id)
      : await facultyIdByName(req.body?.program_head, dept_id);
    let message = null;

    const created = await db.Program.create({
      code: req.body?.code ? String(req.body.code).trim().toUpperCase() : null,
      name,
      dept_id,
      program_head: null,
      program_head_id: null,
      stakeholder_id: null,
      status: req.body?.status || 'Active',
      academic_period_id: periodId,
    });
    // One Program Head per program (services/programHeadService.js).
    if (program_head_id) {
      const r = await assignProgramHead({ program: created, facultyId: program_head_id, actor: req.user, periodId });
      message = r.message;
    }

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
    // A new head picked by name (the Programs page) resolves to their faculty row.
    let headId = req.body?.program_head_id;
    if (headId === undefined && req.body?.program_head !== undefined && req.body.program_head !== program.program_head) {
      headId = req.body.program_head ? await facultyIdByName(req.body.program_head, updates.dept_id || program.dept_id) : null;
      if (req.body.program_head && !headId) {
        return res.status(400).json({ error: `${req.body.program_head} is not an Active faculty member. Add them to the faculty list first.` });
      }
    }
    const confirmReplace = ['1', 'true', 'yes'].includes(String(req.body?.confirm_replace ?? '').toLowerCase()) || req.body?.confirm_replace === true;

    // One Program Head per program: replacing one asks first (409), then the old one is released.
    if (headId !== undefined) {
      if (headId) {
        const r = await assignProgramHead({ program, facultyId: Number(headId), actor: req.user, periodId: program.academic_period_id, confirmReplace });
        message = r.message;
      } else {
        const r = await unassignProgramHead({ program, actor: req.user });
        if (r.released) message = `${r.released.name} is no longer the ${program.code} Program Head${r.roleRemoved ? ' and keeps their other roles' : ''}.`;
      }
    }

    await program.update(updates);
    const body = program.toJSON();
    if (message) body.message = message;
    return res.json(body);
  } catch (err) {
    if (err instanceof ReplaceProgramHeadError) return replaceQuestion(res, err);
    if (err && err.status === 404) return res.status(404).json({ error: err.message });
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
