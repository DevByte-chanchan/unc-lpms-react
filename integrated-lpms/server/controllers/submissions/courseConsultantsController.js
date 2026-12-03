'use strict';

// The Program Head's "Industry consultant" window on a plan (client: ConsultantDialog.jsx; ported from the
// Submissions module, composition branch v2). A consultant is a user with the Industry Consultant role. A consultant is
// assigned only once the plan is approved by the Dean (team decision, Dec 2026: assigning one during the review
// conflicted with the approval flow). The record is deactivated, never deleted.
//   GET /api/course-consultants/candidates     { courses: the PH's courses, consultants: active consultant accounts }
//   GET /api/course-consultants/course/:courseId   that course's active consultants
//   POST /api/course-consultants               { course_id, consultant_user_id, pc_offering_id }   assign (or reactivate);
//                                              the plan (pc_offering_id) must be Dean-approved
//   PUT /api/course-consultants/:id/deactivate  end the assignment

const { Op } = require('sequelize');
const db = require('../../models');
const { headedProgramIds } = require('../../utils/reviewScope');
const { createNotification } = require('../../services/notifyService');

const select = (sql, r = []) => db.sequelize.query(sql, { replacements: r, type: db.Sequelize.QueryTypes.SELECT });
const consultantUsers = async () => (await db.User.findAll({ where: { is_active: true }, attributes: ['user_id', 'name', 'role', 'roles'], order: [['name', 'ASC']] }))
  .filter((u) => (Array.isArray(u.roles) ? u.roles : [u.role]).includes('Industry Consultant'))
  .map((u) => ({ user_id: u.user_id, name: u.name }));

// May this Program Head manage the course's consultant? Only when one of their programs offers it.
const headsCourse = async (courseId, userId) => {
  const programs = await headedProgramIds(userId);
  if (!programs.length) return false;
  return Boolean(await db.ProgramCourseOffering.findOne({ where: { course_id: courseId, program_id: { [Op.in]: programs } }, attributes: ['pc_offering_id'] }));
};

exports.candidates = async (req, res, next) => {
  try {
    const programs = await headedProgramIds(req.user.user_id);
    const courses = programs.length ? await select(
      `SELECT c.course_id, c.course_no, c.course_title, MAX(CASE WHEN pco.approved_at IS NOT NULL THEN 1 ELSE 0 END) AS approved
         FROM ProgramCourseOfferings pco INNER JOIN Courses c ON c.course_id = pco.course_id
        WHERE pco.program_id IN (?) GROUP BY c.course_id, c.course_no, c.course_title ORDER BY c.course_no`, [programs]) : [];
    return res.json({ courses, consultants: await consultantUsers() });
  } catch (err) { return next(err); }
};

exports.forCourse = async (req, res, next) => {
  try {
    const rows = await select(
      `SELECT cc.course_consultant_id, cc.course_id, cc.consultant_user_id, cc.is_active, u.name AS consultant_name
         FROM CourseConsultants cc LEFT JOIN Users u ON u.user_id = cc.consultant_user_id
        WHERE cc.course_id = ? AND cc.is_active = 1 ORDER BY cc.course_consultant_id`, [Number(req.params.courseId)]);
    return res.json(rows.map((r) => ({ ...r, is_active: Boolean(r.is_active) })));
  } catch (err) { return next(err); }
};

exports.assign = async (req, res, next) => {
  try {
    const courseId = Number(req.body?.course_id);
    const consultantId = Number(req.body?.consultant_user_id);
    if (!courseId || !consultantId) return res.status(400).json({ error: 'course_id and consultant_user_id are required.' });
    const course = await db.Course.findByPk(courseId);
    if (!course) return res.status(404).json({ error: 'Course not found.' });
    if (!(await headsCourse(courseId, req.user.user_id))) return res.status(403).json({ error: 'Only the head of a program that offers this course can assign its consultant.' });
    if (!(await consultantUsers()).some((u) => u.user_id === consultantId)) return res.status(400).json({ error: 'That account is not an active industry consultant.' });
    // Only for a plan the Dean has approved: the consultant reviews the finished plan, never one still in review.
    const offering = await db.ProgramCourseOffering.findByPk(Number(req.body?.pc_offering_id) || 0, { attributes: ['course_id', 'approved_at'] });
    if (!offering || Number(offering.course_id) !== courseId || !offering.approved_at) {
      return res.status(409).json({ error: 'An industry consultant can be assigned once the Dean has approved this learning plan.' });
    }
    const existing = await db.CourseConsultant.findOne({ where: { course_id: courseId, consultant_user_id: consultantId } });
    if (existing?.is_active) return res.status(409).json({ error: 'This consultant is already assigned to the course.' });
    const row = existing
      ? await existing.update({ is_active: true, deactivated_at: null, deactivated_by_user_id: null, assigned_by_user_id: req.user.user_id })
      : await db.CourseConsultant.create({ course_id: courseId, consultant_user_id: consultantId, assigned_by_user_id: req.user.user_id, is_active: true });
    await createNotification({
      recipientUserId: consultantId, recipientRole: 'Industry Consultant', type: 'course_assigned',
      title: `${course.course_no}: you are its industry consultant`, message: `${course.course_no} — you were assigned as the industry consultant.`,
      link: '/consultant/learning-plans', actorRole: 'PROGRAM_HEAD', sentByAccountId: req.user.user_id,
    });
    return res.status(existing ? 200 : 201).json(row);
  } catch (err) { return next(err); }
};

exports.deactivate = async (req, res, next) => {
  try {
    const row = await db.CourseConsultant.findByPk(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Assignment not found.' });
    if (!(await headsCourse(row.course_id, req.user.user_id))) return res.status(403).json({ error: 'Only the head of a program that offers this course can remove its consultant.' });
    if (row.is_active) await row.update({ is_active: false, deactivated_at: new Date(), deactivated_by_user_id: req.user.user_id });
    return res.json(row);
  } catch (err) { return next(err); }
};
