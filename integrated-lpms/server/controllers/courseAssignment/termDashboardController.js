'use strict';

/**
 * The VPAA dashboard charts (Academic Terms page): real counts for one term.
 *
 *   GET /api/term-submission-counts?academic_period_id=<id>   (VPAA, Dean)
 *
 * → {
 *     period: { academic_period_id, label, school_year, semester },
 *     learning_plans: { total, by_department: [{ dept_id, code, name, count }] },
 *     tos: { tracked: false, total: 0, by_department: [...] },
 *   }
 *
 * A learning plan counts once per course offering of that term that has been
 * submitted at least once (an AssignmentWorkflowLog SUBMITTED row). Nothing is
 * hard-coded: a new term with no submissions answers zero everywhere.
 *
 * TOS: this database has no Table of Specification records, so the honest
 * count is zero for every department; `tracked: false` lets the page say so.
 *
 * Scope: the VPAA sees every Active department; a Dean sees only their own.
 */

const { Op } = require('sequelize');
const db = require('../../models');

exports.getTermSubmissionCounts = async (req, res, next) => {
  try {
    const periodId = Number(req.query?.academic_period_id || req.query?.period_id) || null;
    const period = periodId
      ? await db.AcademicPeriod.findByPk(periodId)
      : await db.AcademicPeriod.findOne({ where: { is_active: true }, order: [['sort_order', 'DESC']] });
    if (!period) return res.status(404).json({ error: 'Term not found.' });

    const isVpaa = req.user.roles.includes('VPAA') && req.user.activeRole !== 'Dean';
    const deptWhere = { status: 'Active' };
    if (!isVpaa) {
      if (!req.user.departmentId) return res.status(403).json({ error: 'Your account is not linked to a department.' });
      deptWhere.dept_id = req.user.departmentId;
    }
    const departments = await db.Department.findAll({ where: deptWhere, order: [['code', 'ASC']] });
    const deptIds = departments.map((d) => d.dept_id);

    // Offerings of this term (in scope) that have at least one SUBMITTED log.
    const submitted = deptIds.length
      ? await db.ProgramCourseOffering.findAll({
          attributes: ['pc_offering_id', 'dept_id'],
          where: { academic_period_id: period.academic_period_id, dept_id: { [Op.in]: deptIds } },
          include: [{
            model: db.CourseOfferingAssignment,
            as: 'assignments',
            attributes: ['co_assign_id'],
            required: true,
            include: [{
              model: db.AssignmentWorkflowLog,
              as: 'logs',
              attributes: ['log_id'],
              where: { action_type: 'SUBMITTED' },
              required: true,
            }],
          }],
        })
      : [];

    const perDept = new Map();
    for (const o of submitted) perDept.set(o.dept_id, (perDept.get(o.dept_id) || 0) + 1);

    const byDepartment = departments.map((d) => ({ dept_id: d.dept_id, code: d.code, name: d.name, count: perDept.get(d.dept_id) || 0 }));
    return res.json({
      period: {
        academic_period_id: period.academic_period_id,
        label: period.label,
        school_year: period.school_year,
        semester: period.semester,
      },
      learning_plans: { total: byDepartment.reduce((s, d) => s + d.count, 0), by_department: byDepartment },
      tos: { tracked: false, total: 0, by_department: byDepartment.map((d) => ({ ...d, count: 0 })) },
    });
  } catch (err) {
    return next(err);
  }
};
