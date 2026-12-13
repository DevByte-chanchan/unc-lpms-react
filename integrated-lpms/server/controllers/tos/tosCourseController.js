'use strict';

const db = require('../../models');
const {
  normalizeExamPeriod,
  loadOfferingTosRecord,
  buildPeriodOutcomes,
  listCoursesForUser,
  canUserAccessOfferingTos,
} = require('../../services/tos/tosService');

async function listCourses(req, res, next) {
  try {
    const records = await listCoursesForUser(req);
    return res.json(records);
  } catch (err) {
    return next(err);
  }
}

async function getCourse(req, res, next) {
  try {
    const record = await loadOfferingTosRecord(req.params.pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });
    const allowed = await canUserAccessOfferingTos(req.user, record);
    if (!allowed) return res.status(403).json({ error: 'You do not have access to this course TOS.' });
    const { _offering, ...publicRec } = record;
    return res.json(publicRec);
  } catch (err) {
    return next(err);
  }
}

async function updateCourse(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.body?.examPeriod || req.params.period || 'Midterm');
    const record = req.tosOfferingRecord || await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });

    const isOwner = (
      (record.instructorUserId && Number(record.instructorUserId) === Number(req.user.user_id))
      || (record.instructorFacultyId && req.user.facultyId && Number(record.instructorFacultyId) === Number(req.user.facultyId))
    );
    if (!isOwner) {
      return res.status(403).json({ error: 'Only the assigned instructor can edit TOS metadata.' });
    }

    const isFinals = period === 'Finals';
    const requestedFormat = req.body?.assessmentFormat;
    const safeFormat = isFinals && ['written', 'output', 'mixed'].includes(requestedFormat)
      ? requestedFormat
      : 'written';

    const [statusRow] = await db.TosStatus.findOrCreate({
      where: { pc_offering_id: pcOfferingId, exam_period: period },
      defaults: {
        pc_offering_id: pcOfferingId,
        exam_period: period,
        status: 'draft',
        assessment_name: typeof req.body?.assessmentName === 'string' ? req.body.assessmentName.trim().slice(0, 150) : `${period} Examination`,
        assessment_format: safeFormat,
        ilo_modes_json: req.body?.iloModes ? JSON.stringify(req.body.iloModes) : null,
        output_spec_json: req.body?.outputSpec ? JSON.stringify(req.body.outputSpec) : null,
        return_dates: '[]',
      },
    });

    let dirty = false;
    if (typeof req.body?.assessmentName === 'string') {
      statusRow.assessment_name = req.body.assessmentName.trim().slice(0, 150);
      dirty = true;
    }
    if (requestedFormat !== undefined) {
      statusRow.assessment_format = safeFormat;
      dirty = true;
    }
    if (req.body?.iloModes !== undefined) {
      statusRow.ilo_modes_json = req.body.iloModes
        ? (typeof req.body.iloModes === 'string' ? req.body.iloModes : JSON.stringify(req.body.iloModes))
        : null;
      dirty = true;
    }
    if (req.body?.outputSpec !== undefined) {
      statusRow.output_spec_json = req.body.outputSpec
        ? (typeof req.body.outputSpec === 'string' ? req.body.outputSpec : JSON.stringify(req.body.outputSpec))
        : null;
      dirty = true;
    }
    if (!dirty) {
      statusRow.changed('updatedAt', true);
    }
    await statusRow.save();

    const updated = await loadOfferingTosRecord(pcOfferingId);
    const { _offering, ...publicRec } = updated;
    return res.json(publicRec);
  } catch (err) {
    return next(err);
  }
}

async function getOutcomes(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period || req.query.period || 'Midterm');
    const record = await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });
    const allowed = await canUserAccessOfferingTos(req.user, record);
    if (!allowed) return res.status(403).json({ error: 'Access denied to this course TOS.' });

    const outcomes = await buildPeriodOutcomes(pcOfferingId, period);
    return res.json(outcomes);
  } catch (err) {
    return next(err);
  }
}

async function updateOutcomes(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period || req.query.period || 'Midterm');
    const record = req.tosOfferingRecord || await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });

    const isOwner = (
      (record.instructorUserId && Number(record.instructorUserId) === Number(req.user.user_id))
      || (record.instructorFacultyId && req.user.facultyId && Number(record.instructorFacultyId) === Number(req.user.facultyId))
    );
    if (!isOwner) {
      return res.status(403).json({ error: 'Only the assigned instructor can update TOS point allocations.' });
    }

    const payload = Array.isArray(req.body) ? req.body : [];
    const currentOutcomes = await buildPeriodOutcomes(pcOfferingId, period);
    const validCoIds = new Set(currentOutcomes.map((o) => Number(o.coId)));
    const validIloIds = new Set(currentOutcomes.flatMap((o) => (o.ilos || []).map((i) => Number(i.id))));

    await db.sequelize.transaction(async (t) => {
      for (const outcome of payload) {
        const coId = Number(outcome.coId || outcome.id);
        if (coId && validCoIds.has(coId)) {
          const totalItems = Math.max(0, parseInt(outcome.totalItems, 10) || 0);
          await db.TosOutcomeConfig.upsert(
            {
              pc_offering_id: pcOfferingId,
              co_id: coId,
              exam_period: period,
              total_items: totalItems,
            },
            { transaction: t }
          );
        }

        for (const ilo of (outcome.ilos || [])) {
          const iloId = Number(ilo.iloDbId || ilo.id);
          if (iloId && validIloIds.has(iloId)) {
            const items = Math.max(0, parseInt(ilo.items, 10) || 0);
            await db.TosIloConfig.upsert(
              {
                pc_offering_id: pcOfferingId,
                ilo_id: iloId,
                exam_period: period,
                items,
              },
              { transaction: t }
            );
          }
        }
      }
    });

    const refreshed = await buildPeriodOutcomes(pcOfferingId, period);
    return res.json(refreshed);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listCourses,
  getCourse,
  updateCourse,
  getOutcomes,
  updateOutcomes,
};
