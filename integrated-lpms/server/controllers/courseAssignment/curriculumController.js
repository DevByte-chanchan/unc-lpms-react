'use strict';

/**
 * Curriculum revisions per program (services/curriculumService.js).
 *
 *   GET /api/programs/:id/curricula?period_id=      the revisions, and which one each year level
 *                                                   follows in that term ("1st Year · Rev 5 · CMO …")
 *   PUT /api/programs/:id/curricula/mapping         { period_id, mapping: { 1: curriculum_id, … 4 } }
 *        Program Head of the program, current or upcoming term only. The changed year levels'
 *        courses are rewritten from their revision; undoable like an upload.
 */

const db = require('../../models');
const curricula = require('../../services/curriculumService');
const { pastTermProblem, isWritableTerm } = require('../../services/termGuard');
const { headPrograms } = require('../../utils/m1/uploadScope');
const { beginImportBatch, completeImportBatch } = require('./importController');

exports.getCurricula = async (req, res, next) => {
  try {
    const programId = Number(req.params.id);
    const periodId = Number(req.query && req.query.period_id) || null;
    const period = periodId ? await db.AcademicPeriod.findByPk(periodId) : null;
    if (period && isWritableTerm(period)) await curricula.ensureMapping(programId, period, null);
    const data = await curricula.curriculaFor(programId, periodId);
    const mine = req.user && req.user.activeRole === 'Program Head' ? await headPrograms(req) : [];
    return res.json({
      ...data,
      editable: Boolean(period && isWritableTerm(period) && mine.some((p) => Number(p.program_id) === programId) && data.revisions.length > 1),
    });
  } catch (err) {
    return next(err);
  }
};

exports.setMapping = async (req, res, next) => {
  try {
    const programId = Number(req.params.id);
    const periodId = Number(req.body && req.body.period_id);
    const mapping = (req.body && req.body.mapping) || {};
    const past = await pastTermProblem(periodId);
    if (past) return res.status(403).json(past);
    const mine = await headPrograms(req);
    const program = mine.find((p) => Number(p.program_id) === programId);
    if (!program) return res.status(403).json({ error: 'Only the program\'s Program Head can change its curriculum per year level.' });
    const period = await db.AcademicPeriod.findByPk(periodId);
    const ids = new Set((await db.ProgramCurriculum.findAll({ where: { program_id: programId }, raw: true })).map((c) => Number(c.curriculum_id)));
    const before = (await curricula.mappingOf(programId, periodId)) || {};
    const next = { ...before };
    for (const y of curricula.YEARS) {
      if (mapping[y] === undefined) continue;
      if (!ids.has(Number(mapping[y]))) return res.status(400).json({ error: `Year ${y}: that is not one of this program's revisions.` });
      next[y] = Number(mapping[y]);
    }
    const changed = curricula.YEARS.filter((y) => Number(next[y]) !== Number(before[y]));
    if (!changed.length) return res.json({ ...(await curricula.curriculaFor(programId, periodId)), changed: [] });
    const batch = await beginImportBatch('courses', periodId, 'Curriculum per year level', req.user, { action: 'curriculum', subject: program.code });
    await curricula.setMapping(programId, periodId, next, req.user);
    const applied = await curricula.applyMappingToTerm({ program, period, actor: req.user, years: changed });
    await completeImportBatch(batch, { inserted: 0, updated: applied.written, archived: applied.archived.length });
    return res.json({ ...(await curricula.curriculaFor(programId, periodId)), changed, applied, batch_id: batch ? batch.import_batch_id : null });
  } catch (err) {
    return next(err);
  }
};
