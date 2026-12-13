'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const { carryOverAllPrograms } = require('../../services/carryOverService');
const { fillTermFromPending } = require('../../services/courseTermService');
const { currentTerm, upcomingTerm, plannedTerm, rollTerms, hasEnded, coversDate, manilaToday } = require('../../services/termGuard');
const { computeDeadlines, termDeadlines, saveTermDeadlines } = require('../../services/termDueDates');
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
const {
  nextTermSpec,
  sameTermIdentity,
  isFinalExamEnded,
  isEarlyNextPeriod,
  semesterRank,
  rankPeriod,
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

exports.listPeriods = async (req, res, next) => {
  try {
    await rollQuietly();
    const periods = await db.AcademicPeriod.findAll({
      order: [['sort_order', 'DESC'], ['academic_period_id', 'DESC']],
    });
    // The early-opened next term (status Planned, not yet set by the OVPAA): the Program Heads who
    // prepare it and the VPAA who completes it (Academic Terms) see it; it is not a term for anyone else.
    const headView = req.user && ['Program Head', 'VPAA'].includes(req.user.activeRole);
    return res.json(periods.filter((p) => headView || p.status !== 'Planned')); 
  } catch (err) {
    return next(err);
  }
};

exports.getCurrentPeriod = async (_req, res, next) => {
  try {
    await rollQuietly();
    let row = await currentTerm();
    if (!row) {
      // Pick the chronologically newest non-Planned period (matching VPAA Past Academic Terms ordering)
      // instead of highest academic_period_id, since historical terms can be seeded with higher IDs.
      const allPeriods = await db.AcademicPeriod.findAll();
      const official = allPeriods.filter((p) => p.status !== 'Planned');
      const pool = official.length > 0 ? official : allPeriods;
      row = pool.reduce((best, p) => (!best || rankPeriod(p) > rankPeriod(best) ? p : best), null);
    }
    if (!row) return res.json(null);
    return res.json({
      ...row.toJSON(),
      deadlines: computeDeadlines(row),
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/academic-periods/open-next
 *
 * A Program Head (or Dean / VPAA) opens the immediate next academic term for early setup
 * (Course Offerings, Course Assignment, Industry Consultants, Program Documents) once the
 * current term's final exam date has passed, even if the OVPAA hasn't created it yet
 * (DevByte-chanchan, a9e4cf8: locked until then).
 *
 * If the OVPAA already opened the next term (status 'Upcoming'), that term is returned.
 * Otherwise a placeholder is created for that school year + semester: status 'Planned',
 * is_active false, no calendar (migration 028; services/termGuard.js). It isn't the
 * current term and has no deadlines or notices; when the VPAA creates the same term
 * (createPeriod), this row is completed in place and keeps everything prepared in it.
 * There is only one: the term after the current one.
 */
exports.openNextPeriod = async (req, res, next) => {
  try {
    const current = await currentTerm();
    if (!current) {
      return res.status(404).json({ error: 'There is no current academic term yet.', code: 'NO_CURRENT_TERM' });
    }

    // Locked until the current term's final exam has passed.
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
    // The VPAA may already have opened a different term early: there is only one next term.
    const opened = await upcomingTerm();
    if (opened) {
      return res.json({ ...opened.toJSON(), already_existed: true });
    }

    const already = await plannedTerm();
    if (already) {
      return res.json({ ...already.toJSON(), already_existed: true });
    }

    const maxSort = (await db.AcademicPeriod.max('sort_order')) || 0;
    const created = await db.AcademicPeriod.create({
      label: nextSpec.label,
      school_year: nextSpec.school_year,
      semester: nextSpec.semester,
      is_active: false,
      status: 'Planned',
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

    let curriculaApplied = [];
    try {
      curriculaApplied = await applyCurricula(created, req.user);
    } catch (err) {
      console.error('[period] could not apply curricula to early-open term:', err.message);
    }

    try {
      await carryOverAllPrograms(created, req.user);
    } catch (err) {
      console.error('[period] could not carry over assignments to early-open term:', err.message);
    }

    return res.status(201).json({ ...created.toJSON(), courses_filled: coursesFilled, curricula: curriculaApplied });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/academic-periods/planned (VPAA): the term Program Heads are preparing before the
 * OVPAA created it, and which programs have put something in it.
 * → null | { academic_period_id, label, school_year, semester, programs: ['BSIT', …] }
 */
exports.getPlannedTerm = async (_req, res, next) => {
  try {
    const p = await plannedTerm();
    if (!p) return res.json(null);
    const [rows] = await db.sequelize.query(
      `SELECT DISTINCT pr.code FROM Programs pr
        WHERE pr.program_id IN (SELECT program_id FROM ProgramCourseOfferings WHERE academic_period_id = :id)
           OR pr.program_id IN (SELECT program_id FROM CourseOfferingAssignments WHERE academic_period_id = :id)
        ORDER BY pr.code`,
      { replacements: { id: p.academic_period_id } },
    );
    return res.json({ academic_period_id: p.academic_period_id, label: p.label, school_year: p.school_year, semester: p.semester, programs: rows.map((r) => r.code) });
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
    const current = await currentTerm();
    const allPeriods = await db.AcademicPeriod.findAll();
    const existing = allPeriods.find(
      (p) => sameTermIdentity(p, { school_year, semester }) || String(p.label || '').trim().toLowerCase() === label.toLowerCase()
    );

    // The next term opened early (by a Program Head or the VPAA) is completed in place, so
    // the assignments made in it stay.
    const canPromoteEarly = Boolean(
      existing && !existing.is_active && ['Upcoming', 'Active', 'Planned'].includes(existing.status)
      && (!current || isEarlyNextPeriod(existing, current))
    );
    if (existing && !canPromoteEarly) {
      return res.status(409).json({ error: `${existing.label} already exists.` });
    }

    // While the current term hasn't ended, the new term opens as Upcoming: it becomes
    // current at the current term's end date (rollTerms). Once it has ended, the new
    // term is current right away, even before its classes start, and the old one closes.
    const early = Boolean(current) && current.is_active && !hasEnded(current) && req.body?.status !== 'Closed';
    if (early && !existing) {
      const already = await upcomingTerm();
      if (already) {
        return res.status(409).json({ error: `${already.label} is already the upcoming term. Edit it, or wait until ${current.label} ends.`, code: 'UPCOMING_EXISTS' });
      }
    }
    const setActive = !early && req.body?.is_active !== false && req.body?.status !== 'Closed';
    const status = early ? 'Upcoming' : (setActive ? 'Active' : 'Closed');
    const dates = {
      start_date: req.body?.start_date || null,
      end_date: req.body?.end_date || null,
      classes_start: req.body?.classes_start || null,
      prelim_exam: req.body?.prelim_exam || null,
      midterm_exam: req.body?.midterm_exam || null,
      semifinal_exam: req.body?.semifinal_exam || null,
      final_exam: req.body?.final_exam || null,
    };

    let promotedFromEarly = false;
    const created = await db.sequelize.transaction(async (t) => {
      if (setActive) {
        await db.AcademicPeriod.update(
          { is_active: false, status: 'Closed', closed_at: new Date() },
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
          status,
          closed_at: setActive || early ? null : existing.closed_at,
          sort_order: Number(existing.sort_order || maxSort + 1),
          ...dates,
        }, { transaction: t });
        return existing;
      }

      return db.AcademicPeriod.create({
        label,
        school_year,
        semester,
        is_active: setActive,
        status,
        sort_order: Number(req.body?.sort_order ?? maxSort + 1),
        ...dates,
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
    // per program, so Program Heads can prepare it (once per term and program: term_carryovers).
    if (created.is_active || created.status === 'Upcoming') await carryOverAllPrograms(created, req.user);

    return res.status(201).json({
      ...created.toJSON(),
      courses_filled: coursesFilled,
      curricula: curriculaApplied,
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

    const effectiveStart = updates.start_date !== undefined ? updates.start_date : period.start_date;
    const effectiveEnd = updates.end_date !== undefined ? updates.end_date : period.end_date;
    const explicitActive = req.body?.is_active === true || req.body?.status === 'Active';
    const explicitClosed = req.body?.is_active === false || req.body?.status === 'Closed';
    const touchedDates = updates.start_date !== undefined || updates.end_date !== undefined;
    // Extending a closed past term so today falls back within [start_date, end_date]
    // restores it as the current active term.
    const reopenedByDate = !explicitClosed
      && !period.is_active
      && period.status === 'Closed'
      && touchedDates
      && coversDate({ start_date: effectiveStart, end_date: effectiveEnd }, manilaToday());

    if (explicitActive || reopenedByDate) {
      await db.sequelize.transaction(async (transaction) => {
        const others = await db.AcademicPeriod.findAll({
          where: {
            academic_period_id: { [Op.ne]: period.academic_period_id },
            [Op.or]: [{ is_active: true }, { status: 'Active' }],
          },
          transaction,
        });
        let hasUpcoming = Boolean(await db.AcademicPeriod.findOne({
          where: {
            status: 'Upcoming',
            academic_period_id: { [Op.ne]: period.academic_period_id },
          },
          transaction,
        }));
        const targetRank = rankPeriod({
          academic_period_id: period.academic_period_id,
          school_year: updates.school_year || period.school_year,
          semester: updates.semester || period.semester,
          sort_order: updates.sort_order ?? period.sort_order,
        });
        for (const other of others) {
          if (reopenedByDate && rankPeriod(other) > targetRank && !hasUpcoming) {
            await other.update({ is_active: false, status: 'Upcoming', closed_at: null }, { transaction });
            hasUpcoming = true;
          } else {
            await other.update({ is_active: false, status: 'Closed', closed_at: new Date() }, { transaction });
          }
        }
        updates.is_active = true;
        updates.status = 'Active';
        updates.closed_at = null;
        await period.update(updates, { transaction });
      });
    } else {
      await period.update(updates);
    }

    return res.json({ ...period.toJSON(), ...(reopenedByDate ? { reopened: true } : {}) });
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
