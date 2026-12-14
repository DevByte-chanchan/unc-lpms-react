'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const { normalizeEmail } = require('../../utils/roles');
const {
  grantRole,
  sendNewTempPassword,
  sendAccountDetails,
  detailsNotice,
  accessFor,
  accessByUserId,
  handleAccountError,
  mailNotice,
} = require('../../services/accountService');
const { syncArchive, isInForce, provision, userFor } = require('../../services/recordAccounts');
const { runBulkInvite, askedIds, MAX_IDS } = require('../../services/bulkAccounts');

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

/**
 * Make a consultant's assigned courses exactly `codes` (course numbers, e.g.
 * ["BIT313L", "BIT411L"]): adds the missing links, removes the ones no longer
 * picked, and keeps the consultant's account links (CourseConsultants, which
 * decide what they can review) in step. Codes are matched to the course in the
 * consultant's term first, else any course with that number.
 * Returns the codes that didn't match a course.
 */
async function syncConsultantCourses(consultant, codes, actor, transaction = null) {
  const opt = transaction ? { transaction } : {};
  const wanted = [...new Set((Array.isArray(codes) ? codes : []).map((c) => String(c || '').trim().toUpperCase()).filter(Boolean))];
  const courses = wanted.length
    ? await db.Course.findAll({ where: { course_no: wanted }, ...opt })
    : [];
  const pick = (code) => {
    const same = courses.filter((c) => String(c.course_no).toUpperCase() === code);
    return same.find((c) => Number(c.academic_period_id) === Number(consultant.academic_period_id)) || same[0] || null;
  };
  const chosen = wanted.map((code) => ({ code, course: pick(code) }));
  const missing = chosen.filter((x) => !x.course).map((x) => x.code);
  const keepIds = new Set(chosen.filter((x) => x.course).map((x) => Number(x.course.course_id)));

  const existing = await db.ConsultantCourse.findAll({ where: { industry_consultant_id: consultant.industry_consultant_id }, ...opt });
  for (const row of existing) {
    if (!keepIds.has(Number(row.course_id))) await row.destroy(opt);
  }
  const have = new Set(existing.map((r) => Number(r.course_id)));
  for (const { course } of chosen) {
    if (course && !have.has(Number(course.course_id))) {
      await db.ConsultantCourse.create({ industry_consultant_id: consultant.industry_consultant_id, course_id: course.course_id, course_code: course.course_no }, opt);
    }
  }

  if (consultant.user_id) {
    const links = await db.CourseConsultant.findAll({ where: { consultant_user_id: consultant.user_id, is_active: true }, ...opt });
    for (const l of links) {
      if (!keepIds.has(Number(l.course_id))) await l.update({ is_active: false, deactivated_at: new Date(), deactivated_by_user_id: actor?.user_id || null }, opt);
    }
    for (const id of keepIds) {
      await db.CourseConsultant.findOrCreate({
        where: { course_id: id, consultant_user_id: consultant.user_id, is_active: true },
        defaults: { assigned_by_user_id: actor?.user_id || null, is_active: true },
        ...opt,
      });
    }
  }

  // The legacy single-course columns mirror the first course (older screens read them).
  const first = chosen.find((x) => x.course);
  await consultant.update({
    assigned_course_id: first ? first.course.course_id : null,
    assigned_course_code: first ? first.course.course_no : null,
  }, opt);
  return missing;
}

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

    // The courses picked in the Add form ("Assigned Course Offering").
    if (Array.isArray(req.body?.assigned_course_codes)) {
      const missing = await syncConsultantCourses(created, req.body.assigned_course_codes, req.user);
      if (missing.length) message = [message, `Not assigned (no such course): ${missing.join(', ')}.`].filter(Boolean).join(' ');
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
    const beforeStatus = row.status;
    const oldEmail = row.email ? normalizeEmail(row.email) : null;
    const emailChanged = updates.email !== undefined && (updates.email || null) !== oldEmail;
    // A changed email also changes the sign-in email of an account nobody has used yet (never another person's).
    const linked = row.user_id ? await db.User.findByPk(row.user_id) : (oldEmail ? await db.User.findOne({ where: { email: oldEmail } }) : null);
    let emailNote = null;
    let accountEmailChanged = false;
    if (emailChanged && updates.email && linked && linked.email !== updates.email) {
      const clash = await db.User.findOne({ where: { email: updates.email } });
      if (clash && clash.user_id !== linked.user_id) {
        return res.status(409).json({ error: `${updates.email} already belongs to another LPMS account (${clash.name}).` });
      }
      if (linked.must_change_password) accountEmailChanged = true;
      else emailNote = `${row.name} has already signed in with ${linked.email}, so their sign-in email was not changed. Ask an administrator to change it under User Accounts.`;
    }
    await row.update(updates);
    if (accountEmailChanged) await linked.update({ email: updates.email });
    // Edit / Manage send the full list of picked courses; Unavailable clears them.
    let message = null;
    if (Array.isArray(req.body?.assigned_course_codes) || updates.status === 'Unavailable') {
      const codes = updates.status === 'Unavailable' ? [] : req.body.assigned_course_codes;
      const missing = await syncConsultantCourses(row, codes, req.user);
      if (missing.length) message = `Not assigned (no such course): ${missing.join(', ')}.`;
    }
    // Archived / restored: the Industry Consultant role and the account follow (CA-REQ-21).
    const archiveNote = await syncArchive('consultant', row, beforeStatus, req.user);
    // CA-REQ-20: a changed email sends the account details again; an Active consultant without an account gets one.
    let accountNote = null;
    if (isInForce('consultant', row.status)) {
      const user = await userFor('consultant', row);
      if (!user && row.email) accountNote = mailNotice(await provision('consultant', row, req.user), row.name);
      else if (user && accountEmailChanged) accountNote = detailsNotice(await sendAccountDetails({ userId: user.user_id, actor: req.user, source: 'consultant', periodId: row.academic_period_id }), row.name);
    }
    message = [message, archiveNote, emailNote, accountNote].filter(Boolean).join(' ') || null;
    const fresh = await db.IndustryConsultant.findByPk(row.industry_consultant_id, {
      include: [{ model: db.ConsultantCourse, as: 'consultantCourses', include: [{ model: db.Course, as: 'course', attributes: ['course_id', 'course_no', 'course_title'], required: false }], required: false }],
    });
    const body = fresh.toJSON();
    if (message) body.message = message;
    return res.json(body);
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

/**
 * POST /api/industry-consultants/invite-missing  { ids?: number[], retry?: boolean }   (Program Head)
 * "Create missing accounts": the account of every listed Active consultant who has none (services/bulkAccounts.js).
 */
exports.inviteMissingConsultants = async (req, res, next) => {
  try {
    const asked = askedIds(req);
    if (asked && asked.length > MAX_IDS) return res.status(400).json({ error: `Send at most ${MAX_IDS} consultants at a time.` });
    const ids = asked || (await db.IndustryConsultant.findAll({ attributes: ['industry_consultant_id'], order: [['industry_consultant_id', 'ASC']] })).map((x) => x.industry_consultant_id);
    return await runBulkInvite(req, res, { kind: 'consultant', ids, load: (id) => db.IndustryConsultant.findByPk(id), action: 'industry_consultants.invite_missing' });
  } catch (err) {
    if (res.headersSent) { res.end(); return undefined; }
    return next(err);
  }
};
