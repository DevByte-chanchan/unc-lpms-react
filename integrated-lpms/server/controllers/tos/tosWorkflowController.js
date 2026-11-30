'use strict';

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
const { reviewScope, inScope } = require('../../utils/reviewScope');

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

    let status = await db.TosStatus.findOne({
      where: { pc_offering_id: pcOfferingId, exam_period: period },
    });
    if (!status) {
      status = await db.TosStatus.create({
        pc_offering_id: pcOfferingId,
        exam_period: period,
        status: 'draft',
        assessment_name: `${period} Examination`,
        return_dates: '[]',
      });
    }

    const deadline = period === 'Finals' ? record.finalsDeadline : record.midtermDeadline;
    return res.json(serializeTosStatus(status, deadline));
  } catch (err) {
    return next(err);
  }
}

async function updateStatus(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period);
    const { status: newStatus } = req.body;
    const record = req.tosOfferingRecord || await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });

    const deadline = period === 'Finals' ? record.finalsDeadline : record.midtermDeadline;
    let status = await db.TosStatus.findOne({
      where: { pc_offering_id: pcOfferingId, exam_period: period },
    });
    const currentStatus = status ? (status.status || 'draft') : 'draft';

    // No-op if unchanged
    if (status && newStatus === currentStatus) {
      return res.json(serializeTosStatus(status, deadline));
    }
    if (!status && (!newStatus || newStatus === 'draft')) {
      status = await db.TosStatus.create({
        pc_offering_id: pcOfferingId,
        exam_period: period,
        status: 'draft',
        assessment_name: `${period} Examination`,
        return_dates: '[]',
      });
      return res.json(serializeTosStatus(status, deadline));
    }

    if (newStatus && newStatus !== currentStatus) {
      const allowed = ALLOWED_TRANSITIONS[currentStatus] || [];
      if (!allowed.includes(newStatus)) {
        return res.status(400).json({ error: `Invalid status transition from ${currentStatus} to ${newStatus}` });
      }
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

    // Server-side Submit validation (mirror of standalone TOS rules)
    if (newStatus === 'pending') {
      const outcomes = await buildPeriodOutcomes(pcOfferingId, period);
      const iloIds = outcomes.flatMap((o) => (o.ilos || []).map((i) => Number(i.id)));

      if (iloIds.length > 0) {
        const allAttachments = await db.TosIloAttachment.findAll({
          where: { pc_offering_id: pcOfferingId, exam_period: period, ilo_id: iloIds },
        });
        const docAttachments = allAttachments.filter((a) => !a.role || a.role === 'assessment');
        const attIdSet = new Set(allAttachments.map((a) => Number(a.id)));
        const builderItems = await db.TosAssessmentItem.findAll({
          where: { pc_offering_id: pcOfferingId, exam_period: period, ilo_id: iloIds, source: 'builder' },
        });

        const coveredIlos = new Set([
          ...docAttachments.map((a) => Number(a.ilo_id)),
          ...builderItems.map((b) => Number(b.ilo_id)),
        ]);
        if (iloIds.some((id) => !coveredIlos.has(id))) {
          return res.status(400).json({ error: 'Cannot submit TOS: every ILO needs at least one uploaded file or in-app assessment item' });
        }

        const rowsMissingPoints = await db.TosAssessmentItem.count({
          where: {
            pc_offering_id: pcOfferingId,
            exam_period: period,
            ilo_id: iloIds,
            points: { [Op.or]: [{ [Op.lte]: 0 }, { [Op.is]: null }] },
          },
        });
        if (rowsMissingPoints > 0) {
          return res.status(400).json({ error: 'Cannot submit TOS: every assessment item needs points greater than 0' });
        }

        const fileRows = await db.TosAssessmentItem.findAll({
          where: { pc_offering_id: pcOfferingId, exam_period: period, ilo_id: iloIds, source: 'file' },
        });
        if (fileRows.some((r) => !String(r.instruction || '').trim())) {
          return res.status(400).json({ error: 'Cannot submit TOS: every uploaded file point row needs a section/items label' });
        }

        // Every uploaded assessment document must have at least one mapped point row
        const mappedAttIds = new Set(fileRows.map((r) => Number(r.attachment_id)).filter(Boolean));
        if (docAttachments.some((a) => !mappedAttIds.has(Number(a.id)))) {
          return res.status(400).json({ error: 'Cannot submit TOS: every uploaded assessment file must have at least one point row' });
        }

        const builderById = new Map(builderItems.map((b) => [String(b.id), b]));
        for (const b of builderItems) {
          let parsed = {};
          try { parsed = b.details_json ? JSON.parse(b.details_json) : {}; } catch { parsed = {}; }

          if (b.item_type === 'non_objective_task' || b.item_type === 'rubric_criterion') {
            const instMode = parsed.instructionMode === 'file' ? 'file' : 'text';
            if (instMode === 'file') {
              if (!parsed.instructionAttachmentId || !attIdSet.has(Number(parsed.instructionAttachmentId))) {
                return res.status(400).json({ error: 'Cannot submit TOS: attach an instruction file for every file-based task' });
              }
            } else if (!String(b.instruction || '').trim()) {
              return res.status(400).json({ error: 'Cannot submit TOS: every in-app task must have instructions' });
            }

            const hasSharedRef = parsed.rubricRef && builderById.has(String(parsed.rubricRef));
            if (!hasSharedRef) {
              const sm = parsed.scoringMethod || 'analytic';
              if (sm === 'analytic') {
                const criteria = Array.isArray(parsed.criteria) ? parsed.criteria : [];
                const validCriteria = criteria.filter((c) => String(c?.name || '').trim() && Number(c?.points) > 0);
                if (criteria.length === 0 || validCriteria.length < criteria.length) {
                  return res.status(400).json({ error: 'Cannot submit TOS: every analytic-rubric criterion needs a name and points' });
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
      status.status = newStatus || 'draft';
      if (newStatus === 'pending') {
        status.submitted_at = now;
        status.submitted_by_user_id = req.user.user_id;
      } else if (newStatus === 'returned') {
        status.returned_at = now;
        status.return_count = Number(status.return_count || 0) + 1;
        const dates = (() => { try { return JSON.parse(status.return_dates || '[]'); } catch { return []; } })();
        dates.push(now.toISOString());
        status.return_dates = JSON.stringify(dates);
        status.reviewed_by_user_id = req.user.user_id;
        status.reviewed_by_role = req.user.activeRole;
        status.reviewed_by_name = req.user.name;
      } else if (newStatus === 'approved') {
        status.approved_at = now;
        status.reviewed_by_user_id = req.user.user_id;
        status.reviewed_by_role = req.user.activeRole;
        status.reviewed_by_name = req.user.name;
      }
      await status.save();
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
        status: newStatus || 'draft',
        assessment_name: `${period} Examination`,
        return_dates: '[]',
        ...extra,
      });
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
          actorRole: req.user.workflowRole,
          sentByAccountId: req.user.user_id,
          academicPeriodId: record.academicPeriodId,
        });
      }
    } catch (notifyErr) {
      console.warn('[tosWorkflow] notification dispatch failed:', notifyErr.message);
    }

    return res.json(serializeTosStatus(status, deadline));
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

    const { co, ilo, cognitiveLevel, itemNumber, type, body, courseOutcomeId, assessmentItemId, returnNumber } = req.body;
    if (!String(body || '').trim()) {
      return res.status(400).json({ error: 'Comment text is required.' });
    }

    const comment = await db.TosComment.create({
      pc_offering_id: pcOfferingId,
      exam_period: period,
      co: co || '',
      ilo: ilo || '',
      cognitive_level: cognitiveLevel || '',
      item_number: itemNumber || '',
      type: type || '',
      body: String(body).trim(),
      co_id: courseOutcomeId ? Number(courseOutcomeId) : null,
      assessment_item_id: assessmentItemId ? Number(assessmentItemId) : null,
      return_number: typeof returnNumber === 'number' ? returnNumber : (Number(tos.return_count || 0) + 1),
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

    await db.TosComment.destroy({
      where: { id, pc_offering_id: pcOfferingId, exam_period: period },
    });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getStatus,
  updateStatus,
  listComments,
  createComment,
  resolveComment,
  deleteComment,
};
