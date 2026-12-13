'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const {
  normalizeExamPeriod,
  loadOfferingTosRecord,
  buildPeriodOutcomes,
  canUserAccessOfferingTos,
} = require('../../services/tos/tosService');
const { getAllowedCognitiveLevels } = require('../../utils/tos/bloomUtils');

const VALID_BLOOM_LEVELS = new Set([
  'Remembering', 'Understanding', 'Applying',
  'Analyzing', 'Evaluating', 'Creating',
]);

function sortItemsByStoredOrder(rows) {
  return [...rows].sort((a, b) => {
    const getOrder = (row) => {
      try {
        const d = row.details_json ? JSON.parse(row.details_json) : null;
        if (d && Number.isFinite(Number(d.sortOrder))) return Number(d.sortOrder);
      } catch { /* ignore */ }
      return Number.MAX_SAFE_INTEGER;
    };
    const oa = getOrder(a);
    const ob = getOrder(b);
    if (oa !== ob) return oa - ob;
    return (Number(a.id) || 0) - (Number(b.id) || 0);
  });
}

function serializeItem(row) {
  const plain = typeof row.toJSON === 'function' ? row.toJSON() : row;
  return {
    id: Number(plain.id),
    pcOfferingId: Number(plain.pc_offering_id),
    examPeriod: plain.exam_period,
    iloId: plain.ilo_id ? Number(plain.ilo_id) : null,
    iloItem: plain.iloItem || null,
    modeBucket: plain.mode_bucket === 'output' ? 'output' : 'written',
    attachmentId: plain.attachment_id ? Number(plain.attachment_id) : null,
    source: plain.source === 'builder' ? 'builder' : 'file',
    itemType: plain.item_type || null,
    detailsJson: plain.details_json || null,
    instruction: plain.instruction || '',
    points: Number(plain.points || 0),
    span: Number(plain.span || 1),
    cognitiveLevel: plain.cognitive_level,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}

async function listItems(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period);
    const record = await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });
    if (!(await canUserAccessOfferingTos(req.user, record))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const items = await db.TosAssessmentItem.findAll({
      where: { pc_offering_id: pcOfferingId, exam_period: period },
      include: [
        {
          model: db.IntendedLearningOutcome,
          as: 'iloItem',
          include: [{ model: db.CourseOutcome, as: 'courseOutcome' }],
        },
      ],
      order: [['id', 'ASC']],
    });
    return res.json(sortItemsByStoredOrder(items).map(serializeItem));
  } catch (err) {
    return next(err);
  }
}

async function saveItems(req, res, next) {
  const pcOfferingId = Number(req.params.pcOfferingId);
  const period = normalizeExamPeriod(req.params.period);
  const record = req.tosOfferingRecord || await loadOfferingTosRecord(pcOfferingId);
  if (!record) return res.status(404).json({ error: 'Course offering not found' });

  const isOwner = (
    (record.instructorUserId && Number(record.instructorUserId) === Number(req.user.user_id))
    || (record.instructorFacultyId && req.user.facultyId && Number(record.instructorFacultyId) === Number(req.user.facultyId))
  );
  if (!isOwner) {
    return res.status(403).json({ error: 'Only the assigned instructor can edit assessment items.' });
  }

  const items = Array.isArray(req.body) ? req.body : [];

  // Pre-flight Bloom's, scope & points validation (uses COAEP extracted Bloom's + 1 level below per ILO)
  const [periodOutcomes, scopeAttachments] = await Promise.all([
    buildPeriodOutcomes(pcOfferingId, period),
    db.TosIloAttachment.findAll({
      where: { pc_offering_id: pcOfferingId, exam_period: period },
      attributes: ['id'],
      raw: true,
    }),
  ]);
  const allowedByIloId = new Map();
  for (const co of periodOutcomes) {
    for (const iloObj of (co.ilos || [])) {
      allowedByIloId.set(Number(iloObj.id), iloObj.allowedCognitiveLevels || getAllowedCognitiveLevels(iloObj));
    }
  }
  const validAttIds = new Set(scopeAttachments.map((a) => Number(a.id)));

  for (const item of items) {
    if (item.points !== undefined && item.points !== null && item.points !== '') {
      const pts = Number(item.points);
      if (!Number.isInteger(pts) || pts < 0) {
        return res.status(400).json({ error: `Invalid points value: ${item.points}` });
      }
    }
    if (item.iloId !== undefined && item.iloId !== null && item.iloId !== '') {
      if (!allowedByIloId.has(Number(item.iloId))) {
        return res.status(400).json({ error: `ILO ${item.iloId} does not belong to this course offering or exam period` });
      }
    }
    if (item.source !== 'builder' && item.attachmentId !== undefined && item.attachmentId !== null && item.attachmentId !== '') {
      if (!validAttIds.has(Number(item.attachmentId))) {
        return res.status(400).json({ error: `Attachment ${item.attachmentId} does not belong to this course offering or exam period` });
      }
    }
    if (item.cognitiveLevel && !VALID_BLOOM_LEVELS.has(item.cognitiveLevel)) {
      return res.status(400).json({ error: `Invalid cognitive level "${item.cognitiveLevel}"` });
    }
    const allowedLevels = (item.iloId && allowedByIloId.get(Number(item.iloId)))
      || (item.ilo ? getAllowedCognitiveLevels(item.ilo) : null);
    if (allowedLevels && item.cognitiveLevel && !allowedLevels.includes(item.cognitiveLevel)) {
      return res.status(400).json({
        error: `Invalid cognitive level "${item.cognitiveLevel}" for this ILO (allowed: ${allowedLevels.join(', ')})`,
      });
    }
  }

  let t;
  try {
    t = await db.sequelize.transaction();

    const existingItems = await db.TosAssessmentItem.findAll({
      where: { pc_offering_id: pcOfferingId, exam_period: period },
      transaction: t,
    });

    const existingMap = new Map(existingItems.map((item) => [Number(item.id), item]));
    const incomingIds = [];
    const seen = new Set();

    for (const item of items) {
      if (item.id !== undefined && item.id !== null) {
        if (typeof item.id !== 'number' || !Number.isInteger(item.id) || item.id <= 0) {
          await t.rollback();
          return res.status(400).json({ error: `Invalid assessment item id: ${item.id}` });
        }
        if (seen.has(item.id)) {
          await t.rollback();
          return res.status(400).json({ error: `Duplicate item id in payload: ${item.id}` });
        }
        seen.add(item.id);
        const existing = existingMap.get(item.id);
        if (!existing) {
          // If this ID exists under another offering/period, reject for scope security.
          // If it no longer exists anywhere (stale deleted ID from a rapid concurrent autosave),
          // drop the stale ID so it is cleanly re-created in this scope.
          const foreignRow = await db.TosAssessmentItem.findByPk(item.id, {
            attributes: ['id'],
            transaction: t,
          });
          if (foreignRow) {
            await t.rollback();
            return res.status(400).json({ error: `Assessment item ${item.id} does not belong to this scope` });
          }
          item.clientId = item.clientId || String(item.id);
          item.id = null;
          continue;
        }
        if (item.iloId && existing.ilo_id && Number(existing.ilo_id) !== Number(item.iloId)) {
          const isOutputCriterion =
            period === 'Finals'
            && (existing.mode_bucket === 'output' || item.modeBucket === 'output' || item.itemType === 'output_criterion')
            && allowedByIloId.has(Number(item.iloId));
          if (!isOutputCriterion) {
            await t.rollback();
            return res.status(400).json({ error: `Assessment item ${item.id} does not match existing ILO scope` });
          }
        }
        incomingIds.push(item.id);
      }
    }

    // Delete rows missing from payload (detach TosComment links first)
    const incomingIdSet = new Set(incomingIds);
    const idsToDelete = existingItems.filter((e) => !incomingIdSet.has(Number(e.id))).map((e) => Number(e.id));
    if (idsToDelete.length > 0) {
      await db.TosComment.update(
        { assessment_item_id: null },
        { where: { assessment_item_id: { [Op.in]: idsToDelete } }, transaction: t }
      );
      await db.TosAssessmentItem.destroy({
        where: {
          pc_offering_id: pcOfferingId,
          exam_period: period,
          id: { [Op.in]: idsToDelete },
        },
        transaction: t,
      });
    }

    const idRemap = new Map();
    const savedDbIds = new Set();
    const savedWithDetails = [];

    for (const item of items) {
      const normalizedSource = item.source === 'builder' ? 'builder' : 'file';
      const normalizedAttachmentId = normalizedSource === 'builder' ? null : (item.attachmentId ?? null);
      const normalizedDetailsJson = typeof item.detailsJson === 'string'
        ? item.detailsJson
        : (item.details && typeof item.details === 'object' ? JSON.stringify(item.details) : null);

      const normalizedModeBucket = (period === 'Finals' && item.modeBucket === 'output') ? 'output' : 'written';
      const defaultCog = (item.iloId && allowedByIloId.get(Number(item.iloId))?.[0]) || 'Remembering';
      const recordPayload = {
        ilo_id: item.iloId ? Number(item.iloId) : null,
        mode_bucket: normalizedModeBucket,
        source: normalizedSource,
        attachment_id: normalizedAttachmentId ? Number(normalizedAttachmentId) : null,
        item_type: item.itemType || null,
        details_json: normalizedDetailsJson,
        instruction: item.instruction || item.question || '',
        points: parseInt(item.points, 10) || 0,
        span: parseInt(item.span, 10) || 1,
        cognitive_level: item.cognitiveLevel || defaultCog,
      };

      let savedId;
      if (item.id) {
        await db.TosAssessmentItem.update(recordPayload, {
          where: { id: item.id, pc_offering_id: pcOfferingId, exam_period: period },
          transaction: t,
        });
        savedId = Number(item.id);
        idRemap.set(String(item.id), String(savedId));
      } else {
        const created = await db.TosAssessmentItem.create(
          {
            ...recordPayload,
            pc_offering_id: pcOfferingId,
            exam_period: period,
          },
          { transaction: t }
        );
        savedId = Number(created.id);
        if (item.clientId) {
          idRemap.set(String(item.clientId), String(savedId));
        }
      }

      savedDbIds.add(String(savedId));
      if (normalizedDetailsJson && normalizedDetailsJson.includes('rubricRef')) {
        savedWithDetails.push({ id: savedId, detailsJson: normalizedDetailsJson });
      }
    }

    // Remap clientId rubricRef links to newly minted DB IDs
    for (const entry of savedWithDetails) {
      let parsed;
      try {
        parsed = JSON.parse(entry.detailsJson);
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== 'object' || !parsed.rubricRef) continue;
      const rawRef = String(parsed.rubricRef);
      const mapped = idRemap.get(rawRef) || (savedDbIds.has(rawRef) ? rawRef : null);
      const nextRef = mapped && mapped !== String(entry.id) ? mapped : null;
      if (nextRef !== parsed.rubricRef) {
        parsed.rubricRef = nextRef;
        await db.TosAssessmentItem.update(
          { details_json: JSON.stringify(parsed) },
          { where: { id: entry.id, pc_offering_id: pcOfferingId, exam_period: period }, transaction: t }
        );
      }
    }

    const result = await db.TosAssessmentItem.findAll({
      where: { pc_offering_id: pcOfferingId, exam_period: period },
      include: [
        {
          model: db.IntendedLearningOutcome,
          as: 'iloItem',
          include: [{ model: db.CourseOutcome, as: 'courseOutcome' }],
        },
      ],
      order: [['id', 'ASC']],
      transaction: t,
    });

    await t.commit();
    return res.json(sortItemsByStoredOrder(result).map(serializeItem));
  } catch (err) {
    if (t && !t.finished) await t.rollback();
    return next(err);
  }
}

module.exports = {
  listItems,
  saveItems,
};
