import { Router } from 'express';
import { Op } from 'sequelize';
import { TosStatus, Comment, CourseOutcome, IloItem, IloAttachment, AssessmentItem } from '../models/index.js';
import { lockGuard } from '../middleware/lockGuard.js';
import { getCourseDeadline } from '../config/season.js';

const router = Router();

router.get('/:code/:period/status', async (req, res) => {
    let status = await TosStatus.findOne({
        where: { courseCode: req.params.code, examPeriod: req.params.period }
    });
    if (!status) {
        status = await TosStatus.create({
            courseCode: req.params.code,
            examPeriod: req.params.period,
            status: 'draft'
        });
    }
    res.json({ ...status.toJSON(), deadline: getCourseDeadline(req.params.code, req.params.period) });
});

const ALLOWED_TRANSITIONS = {
    draft: ['pending'],
    pending: ['returned', 'approved'],
    returned: ['pending'],
    approved: []
};

router.put('/:code/:period/status', lockGuard, async (req, res) => {
    const { status: newStatus } = req.body;
    let status = await TosStatus.findOne({
        where: { courseCode: req.params.code, examPeriod: req.params.period }
    });

    const currentStatus = status ? (status.status || 'draft') : 'draft';

    // Same-status requests are a harmless no-op success (preserves timestamps and returnCount)
    if (status && newStatus === currentStatus) {
        return res.json({ ...status.toJSON(), deadline: getCourseDeadline(req.params.code, req.params.period) });
    }
    if (!status && (!newStatus || newStatus === 'draft')) {
        status = await TosStatus.create({
            courseCode: req.params.code,
            examPeriod: req.params.period,
            status: 'draft'
        });
        return res.json({ ...status.toJSON(), deadline: getCourseDeadline(req.params.code, req.params.period) });
    }

    if (newStatus && newStatus !== currentStatus) {
        const allowed = ALLOWED_TRANSITIONS[currentStatus] || [];
        if (!allowed.includes(newStatus)) {
            return res.status(400).json({
                error: `Invalid status transition from ${currentStatus} to ${newStatus}`
            });
        }
    }

    if (newStatus === 'pending') {
        // Server-side mirror of the frontend Submit rules: every ILO in this TOS needs at
        // least one file, and every point row needs points > 0.
        const coFilter = req.params.period === 'Midterm' ? ['CO1', 'CO2'] : req.params.period === 'Finals' ? ['CO3', 'CO4'] : null;
        let outcomes = await CourseOutcome.findAll({
            where: { courseCode: req.params.code },
            include: [{ model: IloItem, as: 'ilos' }]
        });
        if (coFilter) {
            const scoped = outcomes.filter(o => coFilter.includes(o.co));
            if (scoped.length > 0) outcomes = scoped;
        }
        const iloIds = outcomes.flatMap(o => (o.ilos || []).map(i => i.id));
        if (iloIds.length > 0) {
            const allAttachments = await IloAttachment.findAll({
                where: { courseCode: req.params.code, examPeriod: req.params.period, iloId: iloIds }
            });
            const docAttachments = allAttachments.filter(a => !a.role || a.role === 'assessment');
            const attIdSet = new Set(allAttachments.map(a => Number(a.id)));
            const builderItems = await AssessmentItem.findAll({
                where: { courseCode: req.params.code, examPeriod: req.params.period, iloId: iloIds, source: 'builder' }
            });
            const coveredIlos = new Set([
                ...docAttachments.map(a => a.iloId),
                ...builderItems.map(b => b.iloId)
            ]);
            if (iloIds.some(id => !coveredIlos.has(id))) {
                return res.status(400).json({ error: 'Cannot submit TOS: every ILO needs at least one uploaded file or in-app assessment item' });
            }
            const rowsMissingPoints = await AssessmentItem.count({
                where: {
                    courseCode: req.params.code,
                    examPeriod: req.params.period,
                    iloId: iloIds,
                    points: { [Op.or]: [{ [Op.lte]: 0 }, { [Op.is]: null }] }
                }
            });
            if (rowsMissingPoints > 0) {
                return res.status(400).json({ error: 'Cannot submit TOS: every assessment item needs points greater than 0' });
            }
            const fileRows = await AssessmentItem.findAll({
                where: { courseCode: req.params.code, examPeriod: req.params.period, iloId: iloIds, source: 'file' }
            });
            if (fileRows.some(r => !String(r.instruction || '').trim())) {
                return res.status(400).json({ error: 'Cannot submit TOS: every uploaded file point row needs a section/items label' });
            }
            const builderById = new Map(builderItems.map(b => [String(b.id), b]));
            for (const b of builderItems) {
                let parsed = {};
                try { parsed = b.detailsJson ? JSON.parse(b.detailsJson) : {}; } catch { parsed = {}; }

                if (b.itemType === 'non_objective_task' || b.itemType === 'rubric_criterion') {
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
                            const validCriteria = criteria.filter(c => String(c?.name || '').trim() && Number(c?.points) > 0);
                            if (criteria.length === 0 || validCriteria.length < criteria.length) {
                                return res.status(400).json({ error: 'Cannot submit TOS: every analytic-rubric criterion needs a name and points' });
                            }
                            const rawScale = Number(parsed.scaleLevels) || (criteria[0]?.levels?.length) || 3;
                            const scaleCount = [3, 4, 5].includes(rawScale) ? rawScale : 3;
                            const hasAnyMatrix = criteria.some(c => Array.isArray(c.levels) && c.levels.some(l => String(l?.desc || '').trim()));
                            if (hasAnyMatrix) {
                                const missingMatrix = criteria.some(c => {
                                    const lvls = Array.isArray(c.levels) ? c.levels : [];
                                    return lvls.length < scaleCount || lvls.slice(0, scaleCount).some(l => !String(l?.desc || '').trim());
                                });
                                if (missingMatrix) {
                                    return res.status(400).json({ error: 'Cannot submit TOS: fill every performance level cell in the analytic rubric matrix' });
                                }
                            } else if (criteria.some(c => !String(c?.description || '').trim())) {
                                return res.status(400).json({ error: 'Cannot submit TOS: every analytic-rubric criterion needs a description of what is assessed' });
                            }
                        } else if (sm === 'holistic') {
                            const levels = Array.isArray(parsed.holisticLevels) ? parsed.holisticLevels : [];
                            const maxPts = levels.reduce((m, l) => Math.max(m, Number(l?.points) || 0), 0);
                            if (levels.length < 2 || maxPts <= 0) {
                                return res.status(400).json({ error: 'Cannot submit TOS: every holistic-rubric task needs at least 2 levels with points' });
                            }
                            if (levels.some(l => !String(l?.label || '').trim())) {
                                return res.status(400).json({ error: 'Cannot submit TOS: every holistic rubric level needs a name' });
                            }
                            if (levels.some(l => !String(l?.desc || '').trim())) {
                                return res.status(400).json({ error: 'Cannot submit TOS: every holistic rubric level needs a performance description' });
                            }
                        } else if (sm === 'rubric_file') {
                            if (!parsed.rubricAttachmentId || !attIdSet.has(Number(parsed.rubricAttachmentId))) {
                                return res.status(400).json({ error: 'Cannot submit TOS: attach a rubric file for tasks using a rubric file' });
                            }
                        }
                        // 'points_guide' only requires points > 0 (checked above)
                    }
                } else if (b.itemType === 'matching') {
                    const pairs = Array.isArray(parsed.pairs) ? parsed.pairs : [];
                    const validPairs = pairs.filter(p => String(p?.prompt || '').trim() && String(p?.answer || '').trim());
                    if (validPairs.length < 2) {
                        return res.status(400).json({ error: 'Cannot submit TOS: matching questions need at least 2 complete pairs' });
                    }
                    if (validPairs.length < pairs.length) {
                        return res.status(400).json({ error: 'Cannot submit TOS: fill or remove blank matching pairs' });
                    }
                } else if (b.itemType === 'enumeration') {
                    if (!String(b.instruction || '').trim()) {
                        return res.status(400).json({ error: 'Cannot submit TOS: every enumeration question needs a prompt' });
                    }
                    const rawAnswers = Array.isArray(parsed.answers) ? parsed.answers : [];
                    const answers = rawAnswers.filter(a => String(a || '').trim());
                    if (answers.length < 2) {
                        return res.status(400).json({ error: 'Cannot submit TOS: enumeration questions need at least 2 answers' });
                    }
                    if (answers.length < rawAnswers.length) {
                        return res.status(400).json({ error: 'Cannot submit TOS: fill or remove blank enumeration answer rows' });
                    }
                } else {
                    if (!String(b.instruction || '').trim()) {
                        return res.status(400).json({ error: 'Cannot submit TOS: every in-app question must have text' });
                    }
                }
            }
        }
        const unresolvedCount = await Comment.count({
            where: {
                courseCode: req.params.code,
                examPeriod: req.params.period,
                resolved: false
            }
        });
        if (unresolvedCount > 0) {
            return res.status(400).json({ error: 'Cannot submit TOS while there are unresolved comments' });
        }
    }

    if (newStatus === 'approved') {
        // Discard any open (unresolved) comments added during the current review round
        // while keeping resolved comments from past returns intact for the History Log.
        await Comment.destroy({
            where: {
                courseCode: req.params.code,
                examPeriod: req.params.period,
                resolved: false
            }
        });
    }

    if (newStatus === 'returned') {
        const targetRound = (status ? (status.returnCount || 0) : 0) + 1;
        const currentRoundComments = await Comment.count({
            where: {
                courseCode: req.params.code,
                examPeriod: req.params.period,
                returnNumber: targetRound
            }
        });
        if (currentRoundComments === 0) {
            return res.status(400).json({
                error: 'Cannot return TOS without at least one comment in the current review round'
            });
        }
    }
    const now = new Date();
    if (status) {
        status.status = newStatus || 'draft';
        if (newStatus === 'pending') status.submittedAt = now;
        else if (newStatus === 'returned') { status.returnedAt = now; status.returnCount = (status.returnCount || 0) + 1; const dates = JSON.parse(status.returnDates || '[]'); dates.push(now.toISOString()); status.returnDates = JSON.stringify(dates); }
        else if (newStatus === 'approved') status.approvedAt = now;
        await status.save();
    } else {
        const extra = {};
        if (newStatus === 'pending') extra.submittedAt = now;
        else if (newStatus === 'returned') extra.returnedAt = now;
        else if (newStatus === 'approved') extra.approvedAt = now;
        status = await TosStatus.create({
            courseCode: req.params.code,
            examPeriod: req.params.period,
            status: newStatus || 'draft',
            ...extra
        });
    }
    res.json({ ...status.toJSON(), deadline: getCourseDeadline(req.params.code, req.params.period) });
});

export default router;
