'use strict';

/**
 * Faculty Compliance (services/complianceService.js).
 *
 *   GET  /api/compliance?period_id=&program_id=&dept_id=
 *          Program Head: the programs they head (can issue NTEs)
 *          Dean:         their department's programs, read-only
 *          VPAA:         one department's programs (dept_id), read-only
 *   POST /api/compliance/nte { period_id, pc_offering_id, item }   Program Head, own program only
 */

const db = require('../../models');
const { complianceFor, issueNte, NteError } = require('../../services/complianceService');
const { headPrograms } = require('../../utils/m1/uploadScope');
const { pastTermProblem, currentTerm } = require('../../services/termGuard');
const { htmlToPdf } = require('../../utils/pdfRenderer');
const { sendMail } = require('../../services/mailer');

async function scope(req) {
  const role = req.user && req.user.activeRole;
  if (role === 'Program Head') {
    const mine = await headPrograms(req);
    return { programs: mine, canIssue: true, role };
  }
  if (role === 'Dean') {
    const programs = req.user.departmentId ? await db.Program.findAll({ where: { dept_id: req.user.departmentId } }) : [];
    return { programs, canIssue: false, role };
  }
  if (role === 'VPAA') {
    const deptId = Number(req.query && req.query.dept_id) || null;
    const programs = deptId ? await db.Program.findAll({ where: { dept_id: deptId } }) : [];
    const departments = await db.Department.findAll({ where: { status: 'Active' }, attributes: ['dept_id', 'code', 'name'], order: [['name', 'ASC']] });
    return { programs, canIssue: false, role, departments, deptId };
  }
  return { programs: [], canIssue: false, role };
}

exports.getCompliance = async (req, res, next) => {
  try {
    const s = await scope(req);
    const periodId = Number(req.query && req.query.period_id) || (await currentTerm())?.academic_period_id;
    if (!periodId) return res.status(400).json({ error: 'There is no current term.' });
    const asked = Number(req.query && req.query.program_id) || null;
    const programs = asked ? s.programs.filter((p) => Number(p.program_id) === asked) : s.programs;
    const data = await complianceFor({ periodId, programIds: programs.map((p) => p.program_id) });
    if (!data) return res.status(404).json({ error: 'Academic period not found.' });
    return res.json({
      ...data,
      can_issue_nte: s.canIssue,
      programs: s.programs.map((p) => ({ program_id: p.program_id, code: p.code, name: p.name })),
      departments: s.departments ? s.departments.map((d) => ({ dept_id: d.dept_id, code: d.code, name: d.name })) : undefined,
      dept_id: s.deptId || undefined,
    });
  } catch (err) {
    return next(err);
  }
};

exports.issueNte = async (req, res, next) => {
  try {
    const periodId = Number(req.body && req.body.period_id);
    const pcOfferingId = Number(req.body && req.body.pc_offering_id);
    const item = String((req.body && req.body.item) || '');
    if (!periodId || !pcOfferingId || !item) return res.status(400).json({ error: 'period_id, pc_offering_id and item are required.' });
    const past = await pastTermProblem(periodId);
    if (past) return res.status(403).json(past);
    const offering = await db.ProgramCourseOffering.findByPk(pcOfferingId);
    const mine = await headPrograms(req);
    if (!offering || !mine.some((p) => Number(p.program_id) === Number(offering.program_id))) {
      return res.status(403).json({ error: 'You can only issue a Notice to Explain for your own program\'s courses.' });
    }
    const result = await issueNte({ periodId, pcOfferingId, item, actor: req.user, renderPdf: htmlToPdf, send: sendMail });
    return res.status(201).json(result);
  } catch (err) {
    if (err instanceof NteError) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
};
