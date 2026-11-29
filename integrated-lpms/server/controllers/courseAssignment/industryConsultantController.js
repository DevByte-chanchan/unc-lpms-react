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

exports.listConsultants = async (req, res, next) => {
  try {
    const where = {};
    if (req.query?.status) where.status = req.query.status;
    if (req.query?.search) {
      where[Op.or] = [
        { name: { [Op.like]: `%${req.query.search}%` } },
        { email: { [Op.like]: `%${req.query.search}%` } },
      ];
    }

    const rows = await db.IndustryConsultant.findAll({
      where,
      include: [
        {
          model: db.ConsultantCourse,
          as: 'consultantCourses',
          include: [{ model: db.Course, as: 'course', attributes: ['course_id', 'course_no', 'course_title'], required: false }],
          required: false,
        },
      ],
      order: [['industry_consultant_id', 'ASC']],
    });
    const access = await accessByUserId(rows.map((c) => c.user_id));
    return res.json(rows.map((c) => {
      const json = c.toJSON();
      json.access = (c.user_id && access.get(c.user_id)) || accessFor(null);
      return json;
    }));
  } catch (err) {
    return next(err);
  }
};

exports.createConsultant = async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Consultant name is required.' });
    const email = req.body?.email ? normalizeEmail(req.body.email) : null;
    const activePeriod = await db.AcademicPeriod.findOne({ where: { is_active: true } });

    // 1. The consultant record (and its course link), committed first.
    const created = await db.sequelize.transaction(async (t) => {
      const consultant = await db.IndustryConsultant.create({
        name,
        email,
        user_id: null,
        assigned_course_code: req.body?.assigned_course_code || null,
        assigned_course_id: req.body?.assigned_course_id || null,
        status: req.body?.status || 'Active',
        academic_period_id: req.body?.academic_period_id || activePeriod?.academic_period_id || null,
      }, { transaction: t });

      if (req.body?.assigned_course_id) {
        const c = await db.Course.findByPk(Number(req.body.assigned_course_id), { transaction: t });
        if (c) {
          await db.ConsultantCourse.create({
            industry_consultant_id: consultant.industry_consultant_id,
            course_id: c.course_id,
            course_code: c.course_no,
          }, { transaction: t });
        }
      }
      return consultant;
    });

    // 2. Their account: created with a temporary password the first time, or
    //    the Industry Consultant role added to an existing one. Done after the
    //    commit so a failed save never leaves an emailed account behind.
    let message = null;
    if (email) {
      const account = await grantRole({
        email,
        name,
        role: 'Industry Consultant',
        actor: req.user,
        link: { industry_consultant_id: created.industry_consultant_id },
        source: 'consultant',
        periodId: created.academic_period_id,
      });
      const userId = account.user.user_id;
      await created.update({ user_id: userId });
      if (!account.user.industry_consultant_id) {
        await db.User.update({ industry_consultant_id: created.industry_consultant_id }, { where: { user_id: userId } });
      }
      if (created.assigned_course_id) {
        await db.CourseConsultant.findOrCreate({
          where: { course_id: Number(created.assigned_course_id), consultant_user_id: userId, is_active: true },
          defaults: { assigned_by_user_id: req.user?.user_id || null, is_active: true },
        });
      }
      message = mailNotice(account, name);
    }

    const body = created.toJSON();
    if (message) body.message = message;
    return res.status(201).json(body);
  } catch (err) {
    return next(err);
  }
};

exports.assignCourse = async (req, res, next) => {
  try {
    const consultantId = Number(req.params.id);
    const courseId = Number(req.body?.course_id);
    const consultant = await db.IndustryConsultant.findByPk(consultantId);
    const course = await db.Course.findByPk(courseId);
    if (!consultant || !course) return res.status(404).json({ error: 'Consultant or Course not found.' });

    await db.ConsultantCourse.findOrCreate({
      where: { industry_consultant_id: consultant.industry_consultant_id, course_id: course.course_id },
      defaults: { course_code: course.course_no },
    });

    if (consultant.user_id) {
      await db.CourseConsultant.findOrCreate({
        where: { course_id: course.course_id, consultant_user_id: consultant.user_id, is_active: true },
        defaults: { assigned_by_user_id: req.user?.user_id || null, is_active: true },
      });
    }

    await consultant.update({ assigned_course_id: course.course_id, assigned_course_code: course.course_no });
    return res.json({ ok: true, consultant, course });
  } catch (err) {
    return next(err);
  }
};

exports.updateConsultant = async (req, res, next) => {
  try {
    const row = await db.IndustryConsultant.findByPk(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Industry consultant not found.' });
    const updates = {};
    for (const f of ['name', 'email', 'status', 'assigned_course_code', 'assigned_course_id']) {
      if (req.body?.[f] !== undefined) updates[f] = req.body[f];
    }
    if (updates.email) updates.email = normalizeEmail(updates.email);
    await row.update(updates);
    return res.json(row);
  } catch (err) {
    return next(err);
  }
};

exports.sendTempPassword = async (req, res, next) => {
  try {
    const row = await db.IndustryConsultant.findByPk(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Industry consultant not found.' });
    const result = await sendNewTempPassword({ userId: row.user_id, actor: req.user, source: 'consultant', periodId: row.academic_period_id });
    const access = (await accessByUserId([result.user.user_id])).get(result.user.user_id);
    return res.json({ ok: true, access, mail: result.mail, message: mailNotice(result, row.name) });
  } catch (err) {
    return handleAccountError(err, res, next);
  }
};

exports.deleteConsultant = async (req, res, next) => {
  try {
    const row = await db.IndustryConsultant.findByPk(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Industry consultant not found.' });
    await row.destroy();
    return res.json({ ok: true, id: row.industry_consultant_id });
  } catch (err) {
    return next(err);
  }
};

exports.getMyAssignedCourses = async (req, res, next) => {
  try {
    const userId = req.user.user_id;
    const links = await db.CourseConsultant.findAll({
      where: { consultant_user_id: userId, is_active: true },
      include: [{ model: db.Course, as: 'course' }],
    });
    const courseIds = links.map((l) => l.course_id);
    const offerings = courseIds.length > 0
      ? await db.ProgramCourseOffering.findAll({
          where: { course_id: { [Op.in]: courseIds } },
          include: [
            { model: db.Course, as: 'course' },
            { model: db.Program, as: 'program' },
            { model: db.Department, as: 'department' },
          ],
          order: [['pc_offering_id', 'DESC']],
        })
      : [];
    return res.json({ courses: links.map((l) => l.course).filter(Boolean), offerings });
  } catch (err) {
    return next(err);
  }
};
