'use strict';

// Whose plans an approver sees: a Program Head the programs they head (Programs.program_head_id, or the older
// stakeholder_id), a Dean their own department; the Director of Libraries, the VPAA and everyone else are not limited
// here. Used by the review lists, the Not submitted list, the course-level access check and the notifications, so they
// agree on who is responsible for a plan.

const db = require('../models');
const { Op } = require('sequelize');

const headedProgramIds = async (userId) => (await db.Program.findAll({
  where: { [Op.or]: [{ program_head_id: userId }, { stakeholder_id: userId }] },
  attributes: ['program_id'],
  raw: true,
})).map((p) => Number(p.program_id));

// { programIds } for a Program Head, { deptId } for a Dean, or null (not limited).
const reviewScope = async (user) => {
  if (!user) return null;
  if (user.activeRole === 'Program Head') return { programIds: await headedProgramIds(user.user_id) };
  if (user.activeRole === 'Dean') return { deptId: Number(user.departmentId) || -1 };
  return null;
};

// Is an offering ({ program_id, dept_id }) inside the scope?
const inScope = (scope, offering) => {
  if (!scope) return true;
  if (scope.programIds) return scope.programIds.includes(Number(offering?.program_id));
  if (scope.deptId) return Number(offering?.dept_id) === scope.deptId;
  return true;
};

// The Program Head(s) of a program, and the Dean of a department, as user ids (for notifications).
const headsOfProgram = async (programId) => {
  const p = programId ? await db.Program.findByPk(programId, { attributes: ['program_head_id', 'stakeholder_id'], raw: true }) : null;
  return [...new Set([p?.program_head_id, p?.stakeholder_id].filter(Boolean).map(Number))];
};
const deanOfDepartment = async (deptId) => {
  const d = deptId ? await db.Department.findByPk(deptId, { attributes: ['stakeholder_id'], raw: true }) : null;
  return d?.stakeholder_id ? [Number(d.stakeholder_id)] : [];
};

// The Program Head of the offering's program wrote this plan: they checked it as they wrote it, so on submit their
// step is passed for them and the plan waits on the Director of Libraries, then the Dean. Returns the log, or null.
const passOwnReview = async (assignment, offering, user, transaction) => {
  if (!user?.user_id || !(await headedProgramIds(user.user_id)).includes(Number(offering?.program_id))) return null;
  return db.AssignmentWorkflowLog.create({
    co_assign_id: assignment.co_assign_id,
    stakeholder_id: String(user.user_id),
    actor_user_id: user.user_id,
    actor_name: user.name,
    actor_role: 'PROGRAM_HEAD',
    action_type: 'ACCEPTED',
    note: 'Own plan: the Program Head wrote it, so the Program Head review was skipped.',
    is_viewed: false,
  }, { transaction });
};

module.exports = { reviewScope, inScope, headedProgramIds, headsOfProgram, deanOfDepartment, passOwnReview };
