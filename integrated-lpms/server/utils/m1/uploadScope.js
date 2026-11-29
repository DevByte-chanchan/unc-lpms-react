'use strict';

/**
 * Who may upload into which term, department and program.
 *
 *   uploadTerm(req, res)        the term the upload writes to: the one asked for,
 *                               else the current term. A past term is read-only
 *                               (403), and so is "no current term".
 *   deanDepartmentId(req)       the Dean's own department (null for the VPAA).
 *   headPrograms(req)           the programs the Program Head heads.
 *   headProgramFor(req, res, id) the program a Program Head upload is for: theirs,
 *                               or 403 when they ask for someone else's.
 */

const { Op } = require('sequelize');
const db = require('../../models');
const { currentTerm, pastTermProblem } = require('../../services/termGuard');

const requestedTermId = (req) => {
  const v = (req.body && (req.body.period_id || req.body.academic_period_id))
    || (req.query && (req.query.period_id || req.query.academic_period_id));
  return v ? Number(v) : null;
};

/** The term an upload writes to, or null after answering 403. */
async function uploadTerm(req, res) {
  const asked = requestedTermId(req);
  const problem = await pastTermProblem(asked);
  if (problem) {
    res.status(403).json(problem);
    return null;
  }
  return asked ? db.AcademicPeriod.findByPk(asked) : currentTerm();
}

const isVpaa = (req) => req.user && req.user.activeRole === 'VPAA';

function deanDepartmentId(req) {
  if (!req.user || isVpaa(req)) return null;
  return req.user.departmentId || null;
}

/** The programs this Program Head heads (by account or by their faculty row). */
async function headPrograms(req) {
  if (!req.user) return [];
  const or = [{ stakeholder_id: req.user.user_id }];
  if (req.user.facultyId) or.push({ program_head_id: req.user.facultyId });
  return db.Program.findAll({ where: { [Op.or]: or } });
}

/**
 * The program a Program Head's upload is for, or null after answering 403/400.
 * The VPAA and Dean may name any program (a Dean only in their department).
 */
async function headProgramFor(req, res, programId) {
  const asked = programId ? Number(programId) : null;
  if (req.user && req.user.activeRole === 'Program Head') {
    const mine = await headPrograms(req);
    if (!mine.length) {
      res.status(403).json({ error: 'You are not the Program Head of any program yet.', code: 'NO_PROGRAM' });
      return null;
    }
    if (asked) {
      const p = mine.find((x) => Number(x.program_id) === asked);
      if (!p) {
        res.status(403).json({ error: 'You can only upload for your own program.', code: 'NOT_YOUR_PROGRAM' });
        return null;
      }
      return p;
    }
    return mine[0];
  }
  if (!asked) {
    res.status(400).json({ error: 'program_id is required.' });
    return null;
  }
  const program = await db.Program.findByPk(asked);
  if (!program) {
    res.status(404).json({ error: 'Program not found.' });
    return null;
  }
  const dept = deanDepartmentId(req);
  if (req.user && req.user.activeRole === 'Dean' && dept && Number(program.dept_id) !== Number(dept)) {
    res.status(403).json({ error: 'You can only upload for programs in your own department.', code: 'NOT_YOUR_DEPARTMENT' });
    return null;
  }
  return program;
}

module.exports = { uploadTerm, deanDepartmentId, headPrograms, headProgramFor, isVpaa };
