'use strict';

const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const db = require('../../models');
const {
  normalizeExamPeriod,
  loadOfferingTosRecord,
  buildPeriodOutcomes,
  serializeTosStatus,
  canUserAccessOfferingTos,
} = require('../../services/tos/tosService');
const { createNotification, notifyResponsible, notifyUsersByRole } = require('../../services/notifyService');
const { sendMail } = require('../../services/mailer');
const { reviewScope, inScope } = require('../../utils/reviewScope');
const { isOpenEndedItemType } = require('../../utils/tos/assessmentTool');

const NTE_TEMPLATE_PATH = path.resolve(__dirname, '..', '..', 'assets', 'UNC-FM-HR-45-Notice-to-Explain.pdf');

function parseJsonSafe(raw, fallback = null) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return fallback; }
}

/**
 * Determine if an overdue/late TOS is eligible for "Issue NTE" (exact Dean + user rule):
 *   - Overdue unsubmitted (draft past deadline) -> eligible
 *   - Overdue returned (returned past deadline) -> eligible
 *   - Submitted late (pending or approved where submittedAt > deadline) -> eligible
 *   - On-time pending / on-time approved / no deadline -> NOT eligible
 */
function checkNteEligibility({ status, deadline, overdueAt = null, submittedAt, nteIssuedAt, now = new Date() }) {
  if (nteIssuedAt) {
    return { eligible: false, reason: 'A Notice to Explain has already been issued for this TOS.' };
  }
  if (!deadline && !overdueAt) {
    return { eligible: false, reason: 'No deadline is configured for this exam period.' };
  }
  const dueMs = deadline ? new Date(deadline).getTime() : NaN;
  const overdueMs = overdueAt ? new Date(overdueAt).getTime() : dueMs;
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (Number.isNaN(overdueMs) || Number.isNaN(nowMs)) {
    return { eligible: false, reason: 'Invalid deadline timestamp.' };
  }

  const st = String(status || 'draft').toLowerCase();
  if (st === 'draft' || st === 'returned') {
    if (nowMs >= overdueMs && (overdueAt ? nowMs >= overdueMs : nowMs > dueMs)) {
      return { eligible: true, kind: st === 'returned' ? 'overdue_returned' : 'overdue_unsubmitted' };
    }
    return { eligible: false, reason: 'Cannot issue NTE before the TOS becomes overdue.' };
  }
  if (st === 'pending' || st === 'approved') {
    const subMs = submittedAt ? new Date(submittedAt).getTime() : NaN;
    if (!Number.isNaN(subMs) && !Number.isNaN(dueMs) && subMs > dueMs) {
      return { eligible: true, kind: 'submitted_late' };
    }
    return { eligible: false, reason: 'Cannot issue NTE for a TOS submitted on time.' };
  }
  return { eligible: false, reason: 'This TOS is not eligible for an NTE.' };
}

function resolveIloModeMap(period, statusRow, outcomes) {
  const isFinals = period === 'Finals';
  const format = isFinals && ['written', 'output', 'mixed'].includes(statusRow?.assessment_format)
    ? statusRow.assessment_format
    : 'written';
  const rawModes = parseJsonSafe(statusRow?.ilo_modes_json, null);
  const byIlo = rawModes?.byIloId || rawModes || {};
  const map = new Map();
  for (const co of outcomes) {
    (co.ilos || []).forEach((ilo, idx) => {
      const id = Number(ilo.id);
      if (format === 'output') map.set(id, 'output');
      else if (format === 'mixed') {
        const assigned = byIlo[String(id)];
        map.set(id, (assigned === 'output' || assigned === 'written') ? assigned : (idx >= 1 ? 'output' : 'written'));
      } else {
        map.set(id, 'written');
      }
    });
  }
  return { format, map };
}

const ALLOWED_TRANSITIONS = {
  draft: ['pending'],
  pending: ['returned', 'approved'],
  returned: ['pending'],
  approved: [],
};

function serializeComment(row) {
  const plain = typeof row.toJSON === 'function' ? row.toJSON() : row;
  return {
    id: Number(plain.id),
    pcOfferingId: Number(plain.pc_offering_id),
    examPeriod: plain.exam_period,
    courseOutcomeId: plain.co_id ? Number(plain.co_id) : null,
    assessmentItemId: plain.assessment_item_id ? Number(plain.assessment_item_id) : null,
    co: plain.co || '',
    ilo: plain.ilo || '',
    cognitiveLevel: plain.cognitive_level || '',
    itemNumber: plain.item_number || '',
    type: plain.type || '',
    body: plain.body || '',
    resolved: Boolean(plain.resolved),
    returnNumber: Number(plain.return_number || 0),
    authorUserId: plain.author_user_id ? Number(plain.author_user_id) : null,
    authorName: plain.author_name || '',
    authorRole: plain.author_role || '',
    createdAt: plain.createdAt,
    created_at: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}

function isOfferingOwner(user, record) {
  return Boolean(
    (record.instructorUserId && Number(record.instructorUserId) === Number(user.user_id))
    || (record.instructorFacultyId && user.facultyId && Number(record.instructorFacultyId) === Number(user.facultyId))
  );
}

async function isAuthorizedReviewer(user, record) {
  // Strict self-approval block: an instructor can NEVER review/approve/return their own TOS
  if (isOfferingOwner(user, record)) return false;

  const expectedCanonical = record.reviewerRole === 'dean' ? 'Dean' : 'Program Head';
  if (user.activeRole !== expectedCanonical) return false;

  const scope = await reviewScope(user);
  return inScope(scope, record._offering);
}

async function getStatus(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period);
    const record = await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });
    if (!(await canUserAccessOfferingTos(req.user, record))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const status = await db.TosStatus.findOne({
      where: { pc_offering_id: pcOfferingId, exam_period: period },
    });
    const effectiveRow = status || {
      pc_offering_id: pcOfferingId,
      exam_period: period,
      status: 'draft',
      assessment_name: `${period} Examination`,
      return_count: 0,
      return_dates: '[]',
      assessment_format: 'written',
      ilo_modes_json: null,
      output_spec_json: null,
    };

    const schedule = period === 'Finals' ? record.finalsSchedule : record.midtermSchedule;
    return res.json(serializeTosStatus(effectiveRow, schedule || (period === 'Finals' ? record.finalsDeadline : record.midtermDeadline)));
  } catch (err) {
    return next(err);
  }
}

async function updateStatus(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period);
    const newStatus = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : '';
    if (!['draft', 'pending', 'returned', 'approved'].includes(newStatus)) {
      return res.status(400).json({ error: 'A valid target status (draft, pending, returned, approved) is required.' });
    }
    const record = req.tosOfferingRecord || await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });

    const schedule = period === 'Finals' ? record.finalsSchedule : record.midtermSchedule;
    const scheduleOrDeadline = schedule || (period === 'Finals' ? record.finalsDeadline : record.midtermDeadline);
    let status = await db.TosStatus.findOne({
      where: { pc_offering_id: pcOfferingId, exam_period: period },
    });
    const currentStatus = status ? (status.status || 'draft') : 'draft';

    // No-op if unchanged (still require access/ownership)
    if (status && newStatus === currentStatus) {
      if (!(await canUserAccessOfferingTos(req.user, record))) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      return res.json(serializeTosStatus(status, scheduleOrDeadline));
    }
    if (!status && newStatus === 'draft') {
      if (!isOfferingOwner(req.user, record)) {
        return res.status(403).json({ error: 'Only the assigned instructor can initialize a draft TOS.' });
      }
      status = await db.TosStatus.create({
        pc_offering_id: pcOfferingId,
        exam_period: period,
        status: 'draft',
        assessment_name: `${period} Examination`,
        return_dates: '[]',
      });
      return res.json(serializeTosStatus(status, scheduleOrDeadline));
    }

    const allowed = ALLOWED_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(newStatus)) {
      return res.status(400).json({ error: `Invalid status transition from ${currentStatus} to ${newStatus}` });
    }

    // Role authorization per transition
    if (newStatus === 'pending') {
      if (!isOfferingOwner(req.user, record)) {
        return res.status(403).json({ error: 'Only the assigned instructor can submit this TOS.' });
      }
    } else if (newStatus === 'returned' || newStatus === 'approved') {
      if (isOfferingOwner(req.user, record)) {
        return res.status(403).json({ error: 'Instructors cannot review or approve their own TOS.' });
      }
      const okReviewer = await isAuthorizedReviewer(req.user, record);
      if (!okReviewer) {
        const expectedLabel = record.reviewerRole === 'dean' ? 'Dean' : 'Program Head';
        return res.status(403).json({ error: `Only the assigned ${expectedLabel} can review this TOS.` });
      }
    }

    // Server-side Submit validation (mode-aware for Midterm Written & Finals Written / Output / Mixed)
    let activeFormatForCleanup = 'written';
    let activeIloModeMap = null;
    if (newStatus === 'pending') {
      const outcomes = await buildPeriodOutcomes(pcOfferingId, period);
      const allIloObjs = outcomes.flatMap((o) => o.ilos || []);
      const iloIds = allIloObjs.map((i) => Number(i.id));
      const { format: activeFormat, map: iloModeMap } = resolveIloModeMap(period, status, outcomes);
      activeFormatForCleanup = activeFormat;
      activeIloModeMap = iloModeMap;

      const writtenIloIds = iloIds.filter((id) => iloModeMap.get(id) === 'written');
      const outputIloIds = iloIds.filter((id) => iloModeMap.get(id) === 'output');

      if (iloIds.length > 0) {
        const allAttachments = await db.TosIloAttachment.findAll({
          where: { pc_offering_id: pcOfferingId, exam_period: period },
        });
        const attIdSet = new Set(allAttachments.map((a) => Number(a.id)));

        // Validate Written ILOs (mode_bucket === 'written')
        if (writtenIloIds.length > 0) {
          const writtenAtts = allAttachments.filter(
            (a) => a.mode_bucket !== 'output' && (!a.role || a.role === 'assessment') && writtenIloIds.includes(Number(a.ilo_id))
          );
          const writtenBuilderItems = await db.TosAssessmentItem.findAll({
            where: {
              pc_offering_id: pcOfferingId,
              exam_period: period,
              ilo_id: writtenIloIds,
              source: 'builder',
              mode_bucket: 'written',
            },
          });

          const coveredWritten = new Set([
            ...writtenAtts.map((a) => Number(a.ilo_id)),
            ...writtenBuilderItems.map((b) => Number(b.ilo_id)),
          ]);
          if (writtenIloIds.some((id) => !coveredWritten.has(id))) {
            return res.status(400).json({ error: 'Cannot submit TOS: every Written ILO needs at least one uploaded file or in-app assessment item' });
          }

          const rowsMissingPoints = await db.TosAssessmentItem.count({
            where: {
              pc_offering_id: pcOfferingId,
              exam_period: period,
              ilo_id: writtenIloIds,
              mode_bucket: 'written',
              points: { [Op.or]: [{ [Op.lte]: 0 }, { [Op.is]: null }] },
            },
          });
          if (rowsMissingPoints > 0) {
            return res.status(400).json({ error: 'Cannot submit TOS: every assessment item needs points greater than 0' });
          }

          const fileRows = await db.TosAssessmentItem.findAll({
            where: {
              pc_offering_id: pcOfferingId,
              exam_period: period,
              ilo_id: writtenIloIds,
              source: 'file',
              mode_bucket: 'written',
            },
          });
          if (fileRows.some((r) => !String(r.instruction || '').trim())) {
            return res.status(400).json({ error: 'Cannot submit TOS: every uploaded file point row needs a section/items label' });
          }

          const mappedAttIds = new Set(fileRows.map((r) => Number(r.attachment_id)).filter(Boolean));
          if (writtenAtts.some((a) => !mappedAttIds.has(Number(a.id)))) {
            return res.status(400).json({ error: 'Cannot submit TOS: every uploaded assessment file must have at least one point row' });
          }

          const builderById = new Map(writtenBuilderItems.map((b) => [String(b.id), b]));
          for (const b of writtenBuilderItems) {
            let parsed = {};
            try { parsed = b.details_json ? JSON.parse(b.details_json) : {}; } catch { parsed = {}; }

            if (isOpenEndedItemType(b.item_type)) {
              const instMode = parsed.instructionMode === 'file' ? 'file' : 'text';
              if (instMode === 'file') {
                if (!parsed.instructionAttachmentId || !attIdSet.has(Number(parsed.instructionAttachmentId))) {
                  return res.status(400).json({ error: 'Cannot submit TOS: attach an instruction file for every file-based task' });
                }
              } else if (!String(b.instruction || '').trim()) {
                return res.status(400).json({ error: 'Cannot submit TOS: every Essay or Task / Output item must have instructions' });
              }

              const hasSharedRef = parsed.rubricRef && builderById.has(String(parsed.rubricRef));
              if (!hasSharedRef) {
                const sm = parsed.scoringMethod || 'points_guide';
                if (sm === 'analytic') {
                  const criteria = Array.isArray(parsed.criteria) ? parsed.criteria : [];
                  const validCriteria = criteria.filter((c) => String(c?.name || '').trim() && Number(c?.points) > 0);
                  if (criteria.length === 0 || validCriteria.length < criteria.length) {
                    return res.status(400).json({ error: 'Cannot submit TOS: every analytic-rubric criterion needs a name and points' });
                  }
                  const critSum = criteria.reduce((s, c) => s + (Number(c?.points) || 0), 0);
                  if (critSum !== Number(b.points || 0)) {
                    return res.status(400).json({ error: 'Cannot submit TOS: analytic rubric criteria points must sum to the item points' });
                  }
                  const rawScale = Number(parsed.scaleLevels) || (criteria[0]?.levels?.length) || 3;
                  const scaleCount = [3, 4, 5].includes(rawScale) ? rawScale : 3;
                  const hasAnyMatrix = criteria.some((c) => Array.isArray(c.levels) && c.levels.some((l) => String(l?.desc || '').trim()));
                  if (hasAnyMatrix) {
                    const missingMatrix = criteria.some((c) => {
                      const lvls = Array.isArray(c.levels) ? c.levels : [];
                      return lvls.length < scaleCount || lvls.slice(0, scaleCount).some((l) => !String(l?.desc || '').trim());
                    });
                    if (missingMatrix) {
                      return res.status(400).json({ error: 'Cannot submit TOS: fill every performance level cell in the analytic rubric matrix' });
                    }
                  } else if (criteria.some((c) => !String(c?.description || '').trim())) {
                    return res.status(400).json({ error: 'Cannot submit TOS: every analytic-rubric criterion needs a description of what is assessed' });
                  }
                } else if (sm === 'holistic') {
                  const levels = Array.isArray(parsed.holisticLevels) ? parsed.holisticLevels : [];
                  const maxPts = levels.reduce((m, l) => Math.max(m, Number(l?.points) || 0), 0);
                  if (levels.length < 2 || maxPts <= 0) {
                    return res.status(400).json({ error: 'Cannot submit TOS: every holistic-rubric task needs at least 2 levels with points' });
                  }
                  if (levels.some((l) => !String(l?.label || '').trim())) {
                    return res.status(400).json({ error: 'Cannot submit TOS: every holistic rubric level needs a name' });
                  }
                  if (levels.some((l) => !String(l?.desc || '').trim())) {
                    return res.status(400).json({ error: 'Cannot submit TOS: every holistic rubric level needs a performance description' });
                  }
                } else if (sm === 'rubric_file') {
                  if (!parsed.rubricAttachmentId || !attIdSet.has(Number(parsed.rubricAttachmentId))) {
                    return res.status(400).json({ error: 'Cannot submit TOS: attach a rubric file for tasks using a rubric file' });
                  }
                }
              }
            } else if (b.item_type === 'matching') {
              const pairs = Array.isArray(parsed.pairs) ? parsed.pairs : [];
              const validPairs = pairs.filter((p) => String(p?.prompt || '').trim() && String(p?.answer || '').trim());
              if (validPairs.length < 2) {
                return res.status(400).json({ error: 'Cannot submit TOS: matching questions need at least 2 complete pairs' });
              }
              if (validPairs.length < pairs.length) {
                return res.status(400).json({ error: 'Cannot submit TOS: fill or remove blank matching pairs' });
              }
            } else if (b.item_type === 'enumeration') {
              if (!String(b.instruction || '').trim()) {
                return res.status(400).json({ error: 'Cannot submit TOS: every enumeration question needs a prompt' });
              }
              const rawAnswers = Array.isArray(parsed.answers) ? parsed.answers : [];
              const answers = rawAnswers.filter((a) => String(a || '').trim());
              if (answers.length < 2) {
                return res.status(400).json({ error: 'Cannot submit TOS: enumeration questions need at least 2 answers' });
              }
              if (answers.length < rawAnswers.length) {
                return res.status(400).json({ error: 'Cannot submit TOS: fill or remove blank enumeration answer rows' });
              }
            } else if (!String(b.instruction || '').trim()) {
              return res.status(400).json({ error: 'Cannot submit TOS: every in-app question must have text' });
            } else if (b.item_type === 'true_false') {
              if (parsed.answerKey !== 'True' && parsed.answerKey !== 'False') {
                return res.status(400).json({ error: 'Cannot submit TOS: every True / False question needs an answer key' });
              }
              if (parsed.tfModified && parsed.answerKey === 'False' && !String(parsed.correction || '').trim()) {
                return res.status(400).json({ error: 'Cannot submit TOS: every Modified True / False question answered False needs a correction' });
              }
            } else if (b.item_type === 'identification') {
              const accepted = Array.isArray(parsed.acceptedAnswers)
                ? parsed.acceptedAnswers.filter((a) => String(a || '').trim())
                : [];
              if (accepted.length === 0 && !String(parsed.answerKey || '').trim()) {
                return res.status(400).json({ error: 'Cannot submit TOS: every Identification question needs at least one accepted answer' });
              }
            } else {
              // multiple_choice (default objective item)
              const rawChoices = Array.isArray(parsed.choices) ? parsed.choices : [];
              const nonEmptyChoices = rawChoices.filter((c) => String(c || '').trim());
              if (nonEmptyChoices.length < 2) {
                return res.status(400).json({ error: 'Cannot submit TOS: every Multiple Choice question needs at least 2 answer choices' });
              }
              const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
              const keyIdx = letters.indexOf(String(parsed.answerKey || '').toUpperCase());
              if (keyIdx < 0 || !String(rawChoices[keyIdx] || '').trim()) {
                return res.status(400).json({ error: 'Cannot submit TOS: every Multiple Choice question needs a valid answer key' });
              }
            }
          }
        }

        // Validate Output ILOs (Finals Performance / Output or Mixed Output part)
        if (outputIloIds.length > 0) {
          const outputSpec = parseJsonSafe(status?.output_spec_json, {}) || {};
          if (!String(outputSpec.title || '').trim()) {
            return res.status(400).json({ error: 'Cannot submit TOS: enter a title for the Finals Performance / Output assessment' });
          }
          const instMode = outputSpec.instructionMode === 'file' ? 'file' : 'text';
          if (instMode === 'file') {
            if (!outputSpec.instructionAttachmentId || !attIdSet.has(Number(outputSpec.instructionAttachmentId))) {
              return res.status(400).json({ error: 'Cannot submit TOS: attach an instruction file for the Finals Output assessment' });
            }
          } else if (!String(outputSpec.instructions || '').trim()) {
            return res.status(400).json({ error: 'Cannot submit TOS: enter instructions for the Finals Performance / Output assessment' });
          }

          const outputItems = await db.TosAssessmentItem.findAll({
            where: {
              pc_offering_id: pcOfferingId,
              exam_period: period,
              ilo_id: outputIloIds,
              mode_bucket: 'output',
            },
          });
          const coveredOutput = new Set(outputItems.map((it) => Number(it.ilo_id)));
          if (outputIloIds.some((id) => !coveredOutput.has(id))) {
            return res.status(400).json({ error: 'Cannot submit TOS: every Output learning outcome must have at least one rubric criterion with points' });
          }
          if (outputItems.some((it) => (Number(it.points) || 0) <= 0)) {
            return res.status(400).json({ error: 'Cannot submit TOS: every Output rubric criterion needs points greater than 0' });
          }
          if (outputItems.some((it) => !String(it.instruction || '').trim())) {
            return res.status(400).json({ error: 'Cannot submit TOS: every Output rubric criterion needs a name/label' });
          }
        }

        // Verify active item points sum per ILO matches target TOS points (when target points are configured)
        const targetByIloId = new Map(allIloObjs.map((ilo) => [Number(ilo.id), Number(ilo.items || 0)]));
        const allTargetPositive = allIloObjs.length > 0 && allIloObjs.every((ilo) => Number(ilo.items || 0) > 0);
        if (allTargetPositive) {
          const allActiveItems = await db.TosAssessmentItem.findAll({
            where: { pc_offering_id: pcOfferingId, exam_period: period, ilo_id: iloIds },
            attributes: ['ilo_id', 'mode_bucket', 'points'],
            raw: true,
          });
          const actualByIloId = new Map();
          for (const it of allActiveItems) {
            const iid = Number(it.ilo_id);
            const expectedMode = iloModeMap.get(iid) || 'written';
            const itemMode = it.mode_bucket === 'output' ? 'output' : 'written';
            if (itemMode !== expectedMode) continue;
            actualByIloId.set(iid, (actualByIloId.get(iid) || 0) + (Number(it.points) || 0));
          }
          for (const [iid, targetPts] of targetByIloId.entries()) {
            const actualPts = actualByIloId.get(iid) || 0;
            if (actualPts !== targetPts) {
              return res.status(400).json({
                error: `Cannot submit TOS: allocated points (${actualPts}) do not match required points (${targetPts}) for all learning outcomes`,
              });
            }
          }
        }
      }

      const unresolvedCount = await db.TosComment.count({
        where: { pc_offering_id: pcOfferingId, exam_period: period, resolved: false },
      });
      if (unresolvedCount > 0) {
        return res.status(400).json({ error: 'Cannot submit TOS while there are unresolved comments' });
      }
    }

    if (newStatus === 'approved') {
      await db.TosComment.destroy({
        where: { pc_offering_id: pcOfferingId, exam_period: period, resolved: false },
      });
    }

    if (newStatus === 'returned') {
      const targetRound = (status ? Number(status.return_count || 0) : 0) + 1;
      const currentRoundComments = await db.TosComment.count({
        where: { pc_offering_id: pcOfferingId, exam_period: period, return_number: targetRound },
      });
      if (currentRoundComments === 0) {
        return res.status(400).json({
          error: 'Cannot return TOS without at least one comment in the current review round',
        });
      }
    }

    const now = new Date();
    const isResubmission = newStatus === 'pending' && currentStatus === 'returned';

    if (status) {
      const nextFields = { status: newStatus };
      if (newStatus === 'pending') {
        nextFields.submitted_at = now;
        nextFields.submitted_by_user_id = req.user.user_id;
      } else if (newStatus === 'returned') {
        nextFields.returned_at = now;
        nextFields.return_count = Number(status.return_count || 0) + 1;
        const dates = (() => { try { return JSON.parse(status.return_dates || '[]'); } catch { return []; } })();
        dates.push(now.toISOString());
        nextFields.return_dates = JSON.stringify(dates);
        nextFields.reviewed_by_user_id = req.user.user_id;
        nextFields.reviewed_by_role = req.user.activeRole;
        nextFields.reviewed_by_name = req.user.name;
      } else if (newStatus === 'approved') {
        nextFields.approved_at = now;
        nextFields.reviewed_by_user_id = req.user.user_id;
        nextFields.reviewed_by_role = req.user.activeRole;
        nextFields.reviewed_by_name = req.user.name;
      }
      // Guard against concurrent double-click race (e.g., double Return incrementing return_count twice)
      const [affected] = await db.TosStatus.update(nextFields, {
        where: { id: status.id, status: currentStatus },
      });
      if (affected === 0) {
        return res.status(409).json({ error: 'This TOS status was already updated. Please refresh the page.' });
      }
      await status.reload();
    } else {
      const extra = {};
      if (newStatus === 'pending') {
        extra.submitted_at = now;
        extra.submitted_by_user_id = req.user.user_id;
      } else if (newStatus === 'returned') {
        extra.returned_at = now;
        extra.return_count = 1;
        extra.return_dates = JSON.stringify([now.toISOString()]);
        extra.reviewed_by_user_id = req.user.user_id;
        extra.reviewed_by_role = req.user.activeRole;
        extra.reviewed_by_name = req.user.name;
      } else if (newStatus === 'approved') {
        extra.approved_at = now;
        extra.reviewed_by_user_id = req.user.user_id;
        extra.reviewed_by_role = req.user.activeRole;
        extra.reviewed_by_name = req.user.name;
      }
      status = await db.TosStatus.create({
        pc_offering_id: pcOfferingId,
        exam_period: period,
        status: newStatus,
        assessment_name: `${period} Examination`,
        return_dates: '[]',
        ...extra,
      });
    }

    // Clean up any parked inactive-mode items & attachments on final submission so the submitted TOS stays clean
    if (newStatus === 'pending' && activeIloModeMap) {
      try {
        const allPeriodItems = await db.TosAssessmentItem.findAll({
          where: { pc_offering_id: pcOfferingId, exam_period: period },
          attributes: ['id', 'ilo_id', 'mode_bucket'],
        });
        const inactiveIds = allPeriodItems
          .filter((it) => {
            const mapped = it.ilo_id ? activeIloModeMap.get(Number(it.ilo_id)) : null;
            const expected = mapped || (activeFormatForCleanup === 'output' ? 'output' : 'written');
            const actual = it.mode_bucket === 'output' ? 'output' : 'written';
            return actual !== expected;
          })
          .map((it) => Number(it.id));
        if (inactiveIds.length > 0) {
          await db.TosComment.update(
            { assessment_item_id: null },
            { where: { assessment_item_id: { [Op.in]: inactiveIds } } }
          );
          await db.TosAssessmentItem.destroy({
            where: { pc_offering_id: pcOfferingId, exam_period: period, id: { [Op.in]: inactiveIds } },
          });
        }

        const allPeriodAtts = await db.TosIloAttachment.findAll({
          where: { pc_offering_id: pcOfferingId, exam_period: period },
          attributes: ['id', 'ilo_id', 'mode_bucket', 'role', 'filepath'],
        });
        const hasAnyOutputIlo = [...activeIloModeMap.values()].includes('output');
        const hasAnyWrittenIlo = [...activeIloModeMap.values()].includes('written');
        const inactiveAtts = allPeriodAtts.filter((att) => {
          const isOutputAtt = att.mode_bucket === 'output' || String(att.role || '').startsWith('output_');
          if (isOutputAtt) return !hasAnyOutputIlo;
          if (!hasAnyWrittenIlo) return true;
          const expected = att.ilo_id ? activeIloModeMap.get(Number(att.ilo_id)) : 'written';
          return expected && expected !== 'written';
        });
        if (inactiveAtts.length > 0) {
          const uploadDir = path.resolve(__dirname, '..', '..', 'storage', 'tos-uploads');
          for (const att of inactiveAtts) {
            if (att.filepath) {
              const fullPath = path.join(uploadDir, path.basename(att.filepath));
              if (fs.existsSync(fullPath)) {
                try { fs.unlinkSync(fullPath); } catch { /* ignore */ }
              }
            }
          }
          const inactiveAttIds = inactiveAtts.map((a) => Number(a.id));
          await db.TosAlignmentResult.destroy({
            where: { pc_offering_id: pcOfferingId, exam_period: period, attachment_id: { [Op.in]: inactiveAttIds } },
          }).catch(() => {});
          await db.TosIloAttachment.destroy({
            where: { pc_offering_id: pcOfferingId, exam_period: period, id: { [Op.in]: inactiveAttIds } },
          });
        }
      } catch (cleanErr) {
        console.warn('[tosWorkflow] parked-draft cleanup skipped:', cleanErr.message);
      }
    }

    // Dispatch unified LPMS Notifications
    try {
      const reviewerCanonical = record.reviewerRole === 'dean' ? 'Dean' : 'Program Head';
      const reviewerRoutePrefix = record.reviewerRole === 'dean' ? '/dean/tos' : '/program-head/tos';

      if (newStatus === 'pending') {
        await notifyResponsible(reviewerCanonical, record._offering, {
          type: 'workflow',
          title: `${isResubmission ? 'TOS Resubmitted' : 'TOS Submitted'}: ${record.code} (${period})`,
          message: `${req.user.name} ${isResubmission ? 'resubmitted' : 'submitted'} the ${period} Table of Specifications for ${record.code} — ${record.name} for your review.`,
          link: `${reviewerRoutePrefix}/${pcOfferingId}?period=${encodeURIComponent(period)}`,
          offeringId: pcOfferingId,
          actorRole: 'INSTRUCTOR',
          sentByAccountId: req.user.user_id,
          academicPeriodId: record.academicPeriodId,
        });
      } else if (newStatus === 'returned' && record.instructorUserId) {
        await createNotification({
          recipientUserId: record.instructorUserId,
          recipientRole: 'Instructor',
          type: 'returned',
          title: `TOS Returned: ${record.code} (${period})`,
          message: `${req.user.name} returned your ${period} TOS for ${record.code} — ${record.name} for revision.`,
          link: `/instructor/tos/${pcOfferingId}?period=${encodeURIComponent(period)}`,
          offeringId: pcOfferingId,
          actorRole: req.user.workflowRole,
          sentByAccountId: req.user.user_id,
          academicPeriodId: record.academicPeriodId,
        });
      } else if (newStatus === 'approved') {
        if (record.instructorUserId) {
          await createNotification({
            recipientUserId: record.instructorUserId,
            recipientRole: 'Instructor',
            type: 'approved',
            title: `TOS Approved: ${record.code} (${period})`,
            message: `${req.user.name} approved your ${period} TOS for ${record.code} — ${record.name}.${period === 'Midterm' ? ' Finals TOS is now unlocked.' : ''}`,
            link: `/instructor/tos/${pcOfferingId}?period=${encodeURIComponent(period)}`,
            offeringId: pcOfferingId,
            actorRole: req.user.workflowRole,
            sentByAccountId: req.user.user_id,
            academicPeriodId: record.academicPeriodId,
          });
        }
        // Once approved, notify VPAA so it is immediately tracked in Approved TOS Repository
        await notifyUsersByRole('VPAA', {
          type: 'approved',
          title: `Approved TOS Ready: ${record.code} (${period})`,
          message: `${req.user.name} approved the ${period} Table of Specifications for ${record.code} — ${record.name} (${record.departmentCode || 'Department'}).`,
          link: `/vpaa/approved-tos${record.departmentCode ? `?dept=${encodeURIComponent(record.departmentCode)}` : ''}`,
          offeringId: pcOfferingId,
          deptId: record.departmentId || undefined,
          actorRole: req.user.workflowRole,
          sentByAccountId: req.user.user_id,
          academicPeriodId: record.academicPeriodId,
        });
      }
    } catch (notifyErr) {
      console.warn('[tosWorkflow] notification dispatch failed:', notifyErr.message);
    }

    return res.json(serializeTosStatus(status, scheduleOrDeadline));
  } catch (err) {
    return next(err);
  }
}

async function listComments(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period);
    const record = await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });
    if (!(await canUserAccessOfferingTos(req.user, record))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const comments = await db.TosComment.findAll({
      where: { pc_offering_id: pcOfferingId, exam_period: period },
      order: [['createdAt', 'ASC'], ['id', 'ASC']],
    });
    return res.json(comments.map(serializeComment));
  } catch (err) {
    return next(err);
  }
}

async function createComment(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period);
    const record = req.tosOfferingRecord || await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });

    if (!(await isAuthorizedReviewer(req.user, record))) {
      return res.status(403).json({ error: 'Only the assigned reviewer can add review comments.' });
    }

    const tos = await db.TosStatus.findOne({ where: { pc_offering_id: pcOfferingId, exam_period: period } });
    if (!tos || tos.status !== 'pending') {
      return res.status(403).json({ error: 'Comments can only be added while TOS is pending review' });
    }

    const { co, ilo, cognitiveLevel, itemNumber, type, body, courseOutcomeId, assessmentItemId } = req.body;
    if (!String(body || '').trim()) {
      return res.status(400).json({ error: 'Comment text is required.' });
    }

    const comment = await db.TosComment.create({
      pc_offering_id: pcOfferingId,
      exam_period: period,
      co: String(co || '').trim().slice(0, 20),
      ilo: String(ilo || '').trim().slice(0, 20),
      cognitive_level: String(cognitiveLevel || '').trim().slice(0, 50),
      item_number: String(itemNumber || '').trim().slice(0, 20),
      type: String(type || '').trim().slice(0, 50),
      body: String(body).trim(),
      co_id: courseOutcomeId ? Number(courseOutcomeId) : null,
      assessment_item_id: assessmentItemId ? Number(assessmentItemId) : null,
      return_number: Number(tos.return_count || 0) + 1,
      author_user_id: req.user.user_id,
      author_name: req.user.name,
      author_role: req.user.activeRole,
    });
    return res.json(serializeComment(comment));
  } catch (err) {
    return next(err);
  }
}

async function resolveComment(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period);
    const id = Number(req.params.id);
    const record = req.tosOfferingRecord || await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });

    if (!isOfferingOwner(req.user, record)) {
      return res.status(403).json({ error: 'Only the assigned instructor can resolve comments.' });
    }

    const tos = await db.TosStatus.findOne({ where: { pc_offering_id: pcOfferingId, exam_period: period } });
    if (!tos || tos.status !== 'returned') {
      return res.status(403).json({ error: 'Comments can only be resolved while TOS is returned for revision' });
    }

    const comment = await db.TosComment.findOne({
      where: { id, pc_offering_id: pcOfferingId, exam_period: period },
    });
    if (!comment) return res.status(404).json({ error: 'Comment not found' });
    if (typeof req.body?.resolved === 'boolean') comment.resolved = req.body.resolved;
    await comment.save();
    return res.json(serializeComment(comment));
  } catch (err) {
    return next(err);
  }
}

async function deleteComment(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period);
    const id = Number(req.params.id);
    const record = req.tosOfferingRecord || await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });

    if (!(await isAuthorizedReviewer(req.user, record))) {
      return res.status(403).json({ error: 'Only the assigned reviewer can delete review comments.' });
    }

    const tos = await db.TosStatus.findOne({ where: { pc_offering_id: pcOfferingId, exam_period: period } });
    if (!tos || tos.status !== 'pending') {
      return res.status(403).json({ error: 'Comments can only be deleted while TOS is pending review' });
    }

    const currentRound = Number(tos.return_count || 0) + 1;
    const deleted = await db.TosComment.destroy({
      where: { id, pc_offering_id: pcOfferingId, exam_period: period, resolved: false, return_number: currentRound },
    });
    if (!deleted) {
      return res.status(403).json({ error: 'Only open comments from the current review round can be deleted.' });
    }
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
}

async function issueNte(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period);
    const record = await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });

    if (record.isPastTerm) {
      return res.status(403).json({ error: 'Cannot issue an NTE for a closed academic term.' });
    }
    const lock = period === 'Finals' ? record.finalsLock : record.midtermLock;
    if (lock?.locked) {
      return res.status(400).json({ error: lock.reason || 'Cannot issue an NTE while this TOS is locked.' });
    }
    if (isOfferingOwner(req.user, record)) {
      return res.status(403).json({ error: 'You cannot issue a Notice to Explain to yourself.' });
    }
    const okReviewer = await isAuthorizedReviewer(req.user, record);
    if (!okReviewer) {
      const expectedLabel = record.reviewerRole === 'dean' ? 'Dean' : 'Program Head';
      return res.status(403).json({ error: `Only the assigned ${expectedLabel} can issue a Notice to Explain for this TOS.` });
    }

    const deadline = period === 'Finals' ? record.finalsDeadline : record.midtermDeadline;
    const overdueAt = period === 'Finals' ? record.finalsOverdueAt : record.midtermOverdueAt;
    let status = await db.TosStatus.findOne({
      where: { pc_offering_id: pcOfferingId, exam_period: period },
    });

    const check = checkNteEligibility({
      status: status?.status || 'draft',
      deadline,
      overdueAt,
      submittedAt: status?.submitted_at || null,
      nteIssuedAt: status?.nte_issued_at || null,
    });
    if (!check.eligible) {
      return res.status(400).json({ error: check.reason });
    }

    const now = new Date();
    if (!status) {
      status = await db.TosStatus.create({
        pc_offering_id: pcOfferingId,
        exam_period: period,
        status: 'draft',
        assessment_name: `${period} Examination`,
        return_dates: '[]',
        nte_issued_at: now,
        nte_issued_by_user_id: req.user.user_id,
        nte_issued_by_name: req.user.name,
        nte_issued_by_role: req.user.activeRole,
      });
    } else {
      status.nte_issued_at = now;
      status.nte_issued_by_user_id = req.user.user_id;
      status.nte_issued_by_name = req.user.name;
      status.nte_issued_by_role = req.user.activeRole;
      await status.save();
    }

    const dueLabel = deadline
      ? new Date(deadline).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' })
      : 'the scheduled deadline';
    const reasonText = check.kind === 'submitted_late'
      ? `late submission of the ${period} Table of Specifications (due ${dueLabel})`
      : check.kind === 'overdue_returned'
        ? `overdue resubmission of the returned ${period} Table of Specifications (due ${dueLabel})`
        : `overdue submission of the ${period} Table of Specifications (due ${dueLabel})`;

    let emailResult = { status: 'skipped', reason: 'Instructor has no email address on file.' };
    if (record.instructorEmail) {
      const attachments = fs.existsSync(NTE_TEMPLATE_PATH)
        ? [{ filename: 'UNC-FM-HR-45-Notice-to-Explain.pdf', path: NTE_TEMPLATE_PATH, contentType: 'application/pdf' }]
        : [];
      emailResult = await sendMail({
        to: record.instructorEmail,
        subject: `Notice to Explain (NTE): ${record.code} — ${period} TOS`,
        text: [
          `Dear ${record.instructor || 'Faculty Member'},`,
          '',
          `A Notice to Explain (UNC-FM-HR-45) has been issued regarding the ${reasonText} for ${record.code} — ${record.name}.`,
          '',
          `Issued by: ${req.user.name} (${req.user.activeRole})`,
          `Date Issued: ${now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' })}`,
          '',
          'Please accomplish the attached official Notice to Explain form (UNC-FM-HR-45) and submit it through the standard administrative channel.',
          '',
          '— UNC Learning Plan Management System',
        ].join('\n'),
        attachments,
      });
    }

    if (record.instructorUserId) {
      try {
        await createNotification({
          recipientUserId: record.instructorUserId,
          recipientRole: 'Instructor',
          type: 'reminder',
          title: `Notice to Explain Issued: ${record.code} (${period} TOS)`,
          message: `${req.user.name} (${req.user.activeRole}) issued a Notice to Explain regarding ${reasonText}. Please check your email for the UNC-FM-HR-45 form.`,
          link: `/instructor/tos/${pcOfferingId}?period=${encodeURIComponent(period)}`,
          offeringId: pcOfferingId,
          actorRole: req.user.workflowRole,
          sentByAccountId: req.user.user_id,
          academicPeriodId: record.academicPeriodId,
        });
      } catch (notifyErr) {
        console.warn('[tosWorkflow] NTE notification failed:', notifyErr.message);
      }
    }

    const schedule = period === 'Finals' ? record.finalsSchedule : record.midtermSchedule;
    return res.json({
      status: serializeTosStatus(status, schedule || deadline),
      emailResult,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  checkNteEligibility,
  getStatus,
  updateStatus,
  issueNte,
  listComments,
  createComment,
  resolveComment,
  deleteComment,
};
