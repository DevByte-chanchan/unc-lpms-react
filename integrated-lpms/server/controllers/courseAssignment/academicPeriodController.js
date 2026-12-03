'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const { carryOverAllPrograms } = require('../../services/carryOverService');
const { fillTermFromPending } = require('../../services/courseTermService');
const { currentTerm, upcomingTerm, rollTerms, hasEnded } = require('../../services/termGuard');
const { termDeadlines, saveTermDeadlines } = require('../../services/termDueDates');
const curricula = require('../../services/curriculumService');

/**
 * A new term's curriculum per year level (moved up one year level in a new school year)
 * and, from it, each year level's courses. → [{ program, written, archived, kept }]
 */
async function applyCurricula(period, actor) {
  const out = [];
  const programIds = (await db.ProgramCurriculum.findAll({ attributes: ['program_id'], raw: true })).map((r) => r.program_id);
  for (const programId of [...new Set(programIds)]) {
    const program = await db.Program.findByPk(programId);
    if (!program || program.status !== 'Active') continue;
    try {
      await curricula.ensureMapping(programId, period, actor);
      const r = await curricula.applyMappingToTerm({ program, period, actor });
      out.push({ program: program.code, ...r });
    } catch (err) {
      console.error(`[period] curriculum for ${program.code} not applied:`, err.message);
    }
  }
  return out;
}

/** Auto-close before answering: a term past its end date is closed, the upcoming one starts. */
async function rollQuietly() {
  try {
    const r = await rollTerms();
    if (r.started) await carryOverAllPrograms(r.started, null);
  } catch (err) {
    console.error('[period] auto-close failed:', err.message);
  }
}

function makeLabel(semester, schoolYear) {
  const sem = String(semester || '1st Semester').trim();
  const sy = String(schoolYear || '').trim();
  return `${sem} SY ${sy}`.trim();
}

exports.listPeriods = async (_req, res, next) => {
  try {
    await rollQuietly();
    const periods = await db.AcademicPeriod.findAll({
      order: [['sort_order', 'DESC'], ['academic_period_id', 'DESC']],
    });
    return res.json(periods);
  } catch (err) {
    return next(err);
  }
};

exports.getCurrentPeriod = async (_req, res, next) => {
  try {
    await rollQuietly();
    const active = await db.AcademicPeriod.findOne({
      where: { [Op.or]: [{ is_active: true }, { status: 'Active' }] },
      order: [['sort_order', 'DESC'], ['academic_period_id', 'DESC']],
    });
    if (active) return res.json(active);
    const latest = await db.AcademicPeriod.findOne({ order: [['academic_period_id', 'DESC']] });
    return res.json(latest || null);
  } catch (err) {
    return next(err);
  }
};

exports.createPeriod = async (req, res, next) => {
  try {
    const school_year = String(req.body?.school_year || req.body?.schoolYear || '').trim();
    const semester = String(req.body?.semester || '1st Semester').trim();
    const label = String(req.body?.label || makeLabel(semester, school_year)).trim();

    if (!school_year || !semester) {
      return res.status(400).json({ error: 'school_year and semester are required.' });
    }

    const maxSort = (await db.AcademicPeriod.max('sort_order')) || 0;
    // While the current term hasn't ended, the next one opens as Upcoming: it becomes
    // current at the current term's end date (rollTerms). Once it has ended, the new
    // term is current right away, even before its classes start, and the old one closes.
    const current = await currentTerm();
    const early = Boolean(current) && !hasEnded(current) && req.body?.status !== 'Closed';
    if (early) {
      const already = await upcomingTerm();
      if (already) {
        return res.status(409).json({ error: `${already.label} is already the upcoming term. Edit it, or wait until ${current.label} ends.`, code: 'UPCOMING_EXISTS' });
      }
    }
    const setActive = !early && req.body?.is_active !== false && req.body?.status !== 'Closed';
    const status = early ? 'Upcoming' : (setActive ? 'Active' : 'Closed');

    const created = await db.sequelize.transaction(async (t) => {
      if (setActive) {
        await db.AcademicPeriod.update(
          { is_active: false, status: 'Closed', closed_at: new Date() },
          { where: { is_active: true }, transaction: t }
        );
      }
      return db.AcademicPeriod.create({
        label,
        school_year,
        semester,
        is_active: setActive,
        status,
        sort_order: Number(req.body?.sort_order ?? maxSort + 1),
        start_date: req.body?.start_date || null,
        end_date: req.body?.end_date || null,
        classes_start: req.body?.classes_start || null,
        prelim_exam: req.body?.prelim_exam || null,
        midterm_exam: req.body?.midterm_exam || null,
        semifinal_exam: req.body?.semifinal_exam || null,
        final_exam: req.body?.final_exam || null,
      }, { transaction: t });
    });

    // The term's Course Offerings: the courses already uploaded for its school year and
    // semester (a file covering both semesters), for every program. Undoable like an upload.
    let coursesFilled = null;
    try {
      coursesFilled = await fillTermFromPending(created, req.user);
    } catch (err) {
      console.error('[period] could not fill the new term from the uploaded courses:', err.message);
    }

    // Each year level's courses from the revision it follows (the newest revision moves up a
    // year level each school year), before the carry-over looks for the offered courses.
    let curriculaApplied = [];
    if (created.is_active || created.status === 'Upcoming') curriculaApplied = await applyCurricula(created, req.user);

    // A new current or upcoming term starts with last school year's same-semester assignments,
    // per program, so Program Heads can prepare it.
    if (created.is_active || created.status === 'Upcoming') await carryOverAllPrograms(created, req.user);

    return res.status(201).json({ ...created.toJSON(), courses_filled: coursesFilled, curricula: curriculaApplied });
  } catch (err) {
    return next(err);
  }
};

exports.updatePeriod = async (req, res, next) => {
  try {
    const period = await db.AcademicPeriod.findByPk(Number(req.params.id));
    if (!period) return res.status(404).json({ error: 'Academic period not found.' });

    const updates = {};
    const fields = [
      'label', 'school_year', 'semester', 'sort_order',
      'start_date', 'end_date', 'classes_start',
      'prelim_exam', 'midterm_exam', 'semifinal_exam', 'final_exam',
    ];
    for (const f of fields) {
      if (req.body?.[f] !== undefined) updates[f] = req.body[f];
    }
    if (req.body?.school_year || req.body?.semester) {
      updates.label = req.body?.label || makeLabel(updates.semester || period.semester, updates.school_year || period.school_year);
    }

    if (req.body?.is_active === true || req.body?.status === 'Active') {
      await db.AcademicPeriod.update({ is_active: false }, { where: { academic_period_id: { [Op.ne]: period.academic_period_id } } });
      updates.is_active = true;
      updates.status = 'Active';
      updates.closed_at = null;
    }

    await period.update(updates);
    return res.json(period);
  } catch (err) {
    return next(err);
  }
};

exports.closePeriod = async (req, res, next) => {
  try {
    const period = await db.AcademicPeriod.findByPk(Number(req.params.id));
    if (!period) return res.status(404).json({ error: 'Academic period not found.' });
    await period.update({ status: 'Closed', is_active: false, closed_at: new Date() });
    return res.json(period);
  } catch (err) {
    return next(err);
  }
};

exports.reopenPeriod = async (req, res, next) => {
  try {
    const period = await db.AcademicPeriod.findByPk(Number(req.params.id));
    if (!period) return res.status(404).json({ error: 'Academic period not found.' });
    await db.AcademicPeriod.update({ is_active: false }, { where: { academic_period_id: { [Op.ne]: period.academic_period_id } } });
    await period.update({ status: 'Active', is_active: true, closed_at: null });
    return res.json(period);
  } catch (err) {
    return next(err);
  }
};

/** GET /terms/:id/deadlines — the term's deadlines (days and computed dates); any signed-in user, for every module. */
exports.getDeadlines = async (req, res, next) => {
  try {
    const out = await termDeadlines(Number(req.params.id));
    if (!out) return res.status(404).json({ error: 'Academic period not found.' });
    return res.json(out);
  } catch (err) {
    return next(err);
  }
};

/** PUT /terms/:id/deadlines { learning_plan, tos, questionnaire, program_head_review } (days) — VPAA. */
exports.saveDeadlines = async (req, res, next) => {
  try {
    const out = await saveTermDeadlines(Number(req.params.id), req.body || {}, req.user);
    if (!out) return res.status(404).json({ error: 'Academic period not found.' });
    return res.json(out);
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    return next(err);
  }
};

exports.deletePeriod = async (req, res, next) => {
  try {
    const period = await db.AcademicPeriod.findByPk(Number(req.params.id));
    if (!period) return res.status(404).json({ error: 'Academic period not found.' });
    await period.destroy();
    return res.json({ ok: true, id: period.academic_period_id });
  } catch (err) {
    return next(err);
  }
};
