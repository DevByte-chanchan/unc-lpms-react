'use strict';

const db = require('../models');

async function resolveOfferingFromRequest(req) {
  const pcId = req.params.pcId || req.params.offeringId || req.body?.pcId || req.body?.pc_offering_id || req.query?.pcId || req.query?.pcOfferingId;
  if (pcId) {
    return db.ProgramCourseOffering.findByPk(pcId, {
      include: [
        { model: db.Course, as: 'course' },
        { model: db.Program, as: 'program' },
        { model: db.Department, as: 'department' },
      ],
    });
  }
  return null;
}

async function requireOfferingAccess(req, res, next) {
  try {
    const user = req.user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });

    const offering = await resolveOfferingFromRequest(req);
    if (!offering) return next(); // Let downstream controller return 404 if needed
    req.offering = offering;

    const role = user.role;
    // A Dean opens only their own department's plans (any term); the VPAA sees all departments.
    if (role === 'dean') {
      if (Number(offering.dept_id) !== Number(user.departmentId)) {
        return res.status(403).json({ error: 'This learning plan belongs to another department.' });
      }
      return next();
    }
    // A Program Head opens only the plans of the programs they head (utils/reviewScope.js).
    if (role === 'program-head') {
      const { headedProgramIds } = require('../utils/reviewScope');
      if (!(await headedProgramIds(user.id)).includes(Number(offering.program_id))) {
        return res.status(403).json({ error: 'This learning plan belongs to another program.' });
      }
      return next();
    }
    if (role === 'vpaa' || role === 'director-of-libraries') {
      return next();
    }

    if (role === 'industry-consultant') {
      if (!offering.approved_at) {
        return res.status(403).json({ error: 'Industry Consultants can only view Dean-approved learning plans.' });
      }
      // only the courses the Program Head assigned to this consultant (CourseConsultants, active)
      const assigned = await db.CourseConsultant.findOne({
        where: { course_id: offering.course_id, consultant_user_id: user.id, is_active: true },
        attributes: ['course_consultant_id'],
      });
      if (!assigned) return res.status(403).json({ error: 'This course is not assigned to you.' });
      return next();
    }

    if (role === 'instructor') {
      // Instructor can view their assigned offerings OR historical offerings of a course they are assigned to
      const assigned = await db.CourseOfferingAssignment.findOne({
        where: {
          pc_offering_id: offering.pc_offering_id,
          stakeholder_id: user.id,
        },
      });
      if (assigned) return next();
      // Allow viewing prior approved baseline of same course
      const assignedSameCourse = await db.CourseOfferingAssignment.findOne({
        where: { stakeholder_id: user.id },
        include: [{
          model: db.ProgramCourseOffering,
          as: 'offering',
          where: { course_id: offering.course_id },
          required: true,
        }],
      });
      if (assignedSameCourse) return next();
      return res.status(403).json({ error: 'You are not assigned to this course offering.' });
    }

    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  resolveOfferingFromRequest,
  requireOfferingAccess,
};
