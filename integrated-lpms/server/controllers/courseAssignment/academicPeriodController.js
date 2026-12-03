'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const { carryOverAllPrograms } = require('../../services/carryOverService');
const { fillTermFromPending } = require('../../services/courseTermService');
const { currentTerm } = require('../../services/termGuard');
const {
  nextTermSpec,
  sameTermIdentity,
  isFinalExamEnded,
  isEarlyNextPeriod,
  semesterRank,
} = require('../../utils/nextTermHelper');

function normalizeSemesterLabel(semester) {
  const r = semesterRank(semester);
  if (r === 1) return '1st Semester';
  if (r === 2) return '2nd Semester';
  if (r === 3) return 'Summer';
  return String(semester || '1st Semester').trim();
}

function makeLabel(semester, schoolYear) {
  const sem = normalizeSemesterLabel(semester);
  const sy = String(schoolYear || '').trim();
  return `${sem} SY ${sy}`.trim();
}

exports.listPeriods = async (_req, res, next) => {
  try {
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
    const active = await currentTerm();
    if (active) return res.json(active);
    const latest = await db.AcademicPeriod.findOne({ order: [['academic_period_id', 'DESC']] });
    return res.json(latest || null);
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/academic-periods/open-next
 *
 * Allows Program Heads (and Deans / VPAA) to unlock & open the immediate next
 * academic term for early Course Assignment once the current term's final exam
 * date has passed — even if the VPAA hasn't created the next term yet.
 *
 * The early-opened term is stored with `is_active: false` and `status: 'Active'`
 * (and null calendar dates) so the VPAA's current term retains its "Current"
 * status. When the VPAA later creates/sets dates for that term via createPeriod,
 * this same row is promoted in place so all early assignments are preserved.
 */
exports.openNextPeriod = async (req, res, next) => {
  try {
    const current = await currentTerm();
    if (!current) {
      return res.status(404).json({ error: 'There is no current academic term yet.', code: 'NO_CURRENT_TERM' });
    }

    if (!isFinalExamEnded(current)) {
      const msg = current.final_exam
        ? `The next term unlocks after the current term's final exam (${current.final_exam}).`
        : 'The next term cannot unlock until the current term has a final exam date that has passed.';
      return res.status(403).json({ error: msg, code: 'NEXT_TERM_LOCKED', final_exam: current.final_exam || null });
    }

    const nextSpec = nextTermSpec(current);
    if (!nextSpec) {
      return res.status(400).json({ error: 'Could not determine the next academic term from the current term.' });
    }

    const allPeriods = await db.AcademicPeriod.findAll();
    const existing = allPeriods.find(
      (p) => sameTermIdentity(p, nextSpec) || String(p.label || '').trim().toLowerCase() === nextSpec.label.toLowerCase()
    );
    if (existing) {
      return res.json({ ...existing.toJSON(), already_existed: true });
    }

    const maxSort = (await db.AcademicPeriod.max('sort_order')) || 0;
    const created = await db.AcademicPeriod.create({
      label: nextSpec.label,
      school_year: nextSpec.school_year,
      semester: nextSpec.semester,
      is_active: false,
      status: 'Active',
      sort_order: maxSort + 1,
      start_date: null,
      end_date: null,
      classes_start: null,
      prelim_exam: null,
      midterm_exam: null,
      semifinal_exam: null,
      final_exam: null,
    });

    let coursesFilled = null;
    try {
      coursesFilled = await fillTermFromPending(created, req.user);
    } catch (err) {
      console.error('[period] could not fill early-open term from pending courses:', err.message);
    }

    try {
      await carryOverAllPrograms(created, req.user);
    } catch (err) {
      console.error('[period] could not carry over assignments to early-open term:', err.message);
    }

    return res.status(201).json({ ...created.toJSON(), courses_filled: coursesFilled });
  } catch (err) {
    return next(err);
  }
};

exports.createPeriod = async (req, res, next) => {
  try {
    const school_year = String(req.body?.school_year || req.body?.schoolYear || '').trim();
    const semester = normalizeSemesterLabel(req.body?.semester || '1st Semester');
    const label = String(req.body?.label || makeLabel(semester, school_year)).trim();

    if (!school_year || !semester) {
      return res.status(400).json({ error: 'school_year and semester are required.' });
    }

    const maxSort = (await db.AcademicPeriod.max('sort_order')) || 0;
    const setActive = req.body?.is_active !== false && req.body?.status !== 'Closed';

    const current = await currentTerm();
    const allPeriods = await db.AcademicPeriod.findAll();
    const existing = allPeriods.find(
      (p) => sameTermIdentity(p, { school_year, semester }) || String(p.label || '').trim().toLowerCase() === label.toLowerCase()
    );

    const canPromoteEarly = Boolean(
      existing && !existing.is_active && existing.status === 'Active'
      && (!current || isEarlyNextPeriod(existing, current))
    );
    if (existing && !canPromoteEarly) {
      return res.status(409).json({ error: `${existing.label} already exists.` });
    }

    let promotedFromEarly = false;
    const created = await db.sequelize.transaction(async (t) => {
      if (setActive) {
        await db.AcademicPeriod.update(
          { is_active: false },
          { where: { is_active: true }, transaction: t }
        );
      }

      if (existing) {
        promotedFromEarly = true;
        await existing.update({
          label,
          school_year,
          semester,
          is_active: setActive,
          status: setActive ? 'Active' : 'Closed',
          closed_at: setActive ? null : existing.closed_at,
          sort_order: Number(existing.sort_order || maxSort + 1),
          start_date: req.body?.start_date || null,
          end_date: req.body?.end_date || null,
          classes_start: req.body?.classes_start || null,
          prelim_exam: req.body?.prelim_exam || null,
          midterm_exam: req.body?.midterm_exam || null,
          semifinal_exam: req.body?.semifinal_exam || null,
          final_exam: req.body?.final_exam || null,
        }, { transaction: t });
        return existing;
      }

      return db.AcademicPeriod.create({
        label,
        school_year,
        semester,
        is_active: setActive,
        status: setActive ? 'Active' : 'Closed',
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

    // A new current term starts with last school year's same-semester assignments, per program.
    if (created.is_active) await carryOverAllPrograms(created, req.user);

    return res.status(201).json({
      ...created.toJSON(),
      courses_filled: coursesFilled,
      ...(promotedFromEarly ? { promoted_from_early_open: true } : {}),
    });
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
