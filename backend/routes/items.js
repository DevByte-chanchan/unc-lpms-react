import { Router } from 'express';
import { Op } from 'sequelize';
import { AssessmentItem, IloItem, CourseOutcome, Comment, sequelize } from '../models/index.js';
import { lockGuard } from '../middleware/lockGuard.js';

const router = Router();

const sortItemsByStoredOrder = (rows) => {
    return [...rows].sort((a, b) => {
        const getOrder = (row) => {
            try {
                const d = row.detailsJson ? JSON.parse(row.detailsJson) : null;
                if (d && Number.isFinite(Number(d.sortOrder))) return Number(d.sortOrder);
            } catch { /* ignore */ }
            return Number.MAX_SAFE_INTEGER;
        };
        const oa = getOrder(a);
        const ob = getOrder(b);
        if (oa !== ob) return oa - ob;
        return (Number(a.id) || 0) - (Number(b.id) || 0);
    });
};

router.get('/:code/:period/items', async (req, res) => {
    const items = await AssessmentItem.findAll({
        where: { courseCode: req.params.code, examPeriod: req.params.period },
        include: [
            { model: IloItem, as: 'iloItem', include: [{ model: CourseOutcome, as: 'outcome' }] }
        ],
        order: [['id', 'ASC']]
    });
    res.json(sortItemsByStoredOrder(items));
});

router.put('/:code/:period/items', lockGuard, async (req, res) => {
    const { code, period } = req.params;
    const items = Array.isArray(req.body) ? req.body : [];

    // Pre-flight validation
    for (const item of items) {
        const itemData = item;
        const ilo = item.ilo;
        // Drafts may still hold a blank (0) row, so 0 is tolerated here and enforced on
        // submit (frontend canSubmit + status route). Negative / fractional / non-numeric
        // points are never valid.
        if (item.points !== undefined && item.points !== null) {
            const pts = Number(item.points);
            if (!Number.isInteger(pts) || pts < 0) {
                return res.status(400).json({ error: `Invalid points value: ${item.points}` });
            }
        }
        if (ilo === 'ILO1' && !['Remembering', 'Understanding'].includes(itemData.cognitiveLevel)) {
            return res.status(400).json({ error: `Invalid cognitive level for ILO1: ${itemData.cognitiveLevel}` });
        }
        if (ilo === 'ILO2' && !['Applying', 'Analyzing'].includes(itemData.cognitiveLevel)) {
            return res.status(400).json({ error: `Invalid cognitive level for ILO2: ${itemData.cognitiveLevel}` });
        }
        if (ilo === 'ILO3' && !['Evaluating', 'Creating'].includes(itemData.cognitiveLevel)) {
            return res.status(400).json({ error: `Invalid cognitive level for ILO3: ${itemData.cognitiveLevel}` });
        }
    }

    let t;
    try {
        t = await sequelize.transaction();

        const existingItems = await AssessmentItem.findAll({
            where: { courseCode: code, examPeriod: period },
            transaction: t
        });

        const existingMap = new Map(existingItems.map(item => [item.id, item]));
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
                    await t.rollback();
                    return res.status(400).json({ error: `Assessment item ${item.id} does not belong to this scope` });
                }
                if (item.iloId && existing.iloId !== item.iloId) {
                    await t.rollback();
                    return res.status(400).json({ error: `Assessment item ${item.id} does not match existing ILO scope` });
                }
                incomingIds.push(item.id);
            }
        }

        // Delete rows missing from payload (detach any Comment FKs first so deleting a commented item never fails)
        const incomingIdSet = new Set(incomingIds);
        const idsToDelete = existingItems.filter(e => !incomingIdSet.has(e.id)).map(e => e.id);
        if (idsToDelete.length > 0) {
            await Comment.update(
                { assessmentItemId: null },
                { where: { assessmentItemId: { [Op.in]: idsToDelete } }, transaction: t }
            );
            await AssessmentItem.destroy({
                where: {
                    courseCode: code,
                    examPeriod: period,
                    id: { [Op.in]: idsToDelete }
                },
                transaction: t
            });
        }

        // Update rows with id, create rows without id (tracking clientId -> DB id for shared rubricRef remapping)
        const idRemap = new Map();
        const savedDbIds = new Set();
        const savedWithDetails = [];

        for (const item of items) {
            // eslint-disable-next-line no-unused-vars
            const { choices, rubrics, co, ilo, details, id: _id, clientId, ...itemData } = item;
            const normalizedSource = item.source === 'builder' ? 'builder' : 'file';
            const normalizedAttachmentId = normalizedSource === 'builder'
                ? null
                : (item.attachmentId ?? null);
            const normalizedDetailsJson = typeof item.detailsJson === 'string'
                ? item.detailsJson
                : (details && typeof details === 'object' ? JSON.stringify(details) : null);

            const recordPayload = {
                ...itemData,
                source: normalizedSource,
                attachmentId: normalizedAttachmentId,
                itemType: item.itemType || null,
                detailsJson: normalizedDetailsJson
            };

            let savedId;
            if (item.id) {
                await AssessmentItem.update(
                    recordPayload,
                    {
                        where: { id: item.id, courseCode: code, examPeriod: period },
                        transaction: t
                    }
                );
                savedId = item.id;
                idRemap.set(String(item.id), String(savedId));
            } else {
                const created = await AssessmentItem.create(
                    {
                        ...recordPayload,
                        courseCode: code,
                        examPeriod: period
                    },
                    { transaction: t }
                );
                savedId = created.id;
                if (clientId) {
                    idRemap.set(String(clientId), String(savedId));
                }
            }
            savedDbIds.add(String(savedId));
            if (normalizedDetailsJson && normalizedDetailsJson.includes('rubricRef')) {
                savedWithDetails.push({ id: savedId, detailsJson: normalizedDetailsJson });
            }
        }

        // Remap clientId rubricRef links to newly minted DB IDs (and clear dangling refs)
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
                await AssessmentItem.update(
                    { detailsJson: JSON.stringify(parsed) },
                    { where: { id: entry.id, courseCode: code, examPeriod: period }, transaction: t }
                );
            }
        }

        const result = await AssessmentItem.findAll({
            where: { courseCode: code, examPeriod: period },
            include: [
                { model: IloItem, as: 'iloItem', include: [{ model: CourseOutcome, as: 'outcome' }] }
            ],
            order: [['id', 'ASC']],
            transaction: t
        });

        await t.commit();
        res.json(sortItemsByStoredOrder(result));
    } catch (err) {
        if (t && !t.finished) {
            await t.rollback();
        }
        console.error('Failed to save assessment items:', err);
        res.status(500).json({ error: 'Failed to save assessment items' });
    }
});

export default router;
