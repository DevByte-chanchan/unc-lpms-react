import {
    ALL_OBJECTIVE_TYPES,
    OPEN_ENDED_TYPES,
    isObjectiveItemType,
    sumRubricCriteriaPoints
} from './assessmentTool.js';

const STATUS_RANK = { aligned: 0, warning: 1, mismatch: 2 };
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export function worstStatus(...statuses) {
    let best = 'aligned';
    for (const s of statuses) {
        if (s && (STATUS_RANK[s] ?? 0) > (STATUS_RANK[best] ?? 0)) {
            best = s;
        }
    }
    return best;
}

/**
 * Deterministic lightweight hash (FNV-1a 32-bit hex) to detect content edits
 * after an AI alignment check has run.
 */
export function hashString(str = '') {
    let h = 0x811c9dc5;
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

export function computeFileContentHash({ iloData, att }) {
    const payload = {
        ilo: iloData?.id || '',
        desc: iloData?.description || '',
        bloom: iloData?.bloomLevel || '',
        target: Number(iloData?.items) || 0,
        attId: att?.id || 0,
        filepath: att?.filepath || '',
        filename: att?.filename || '',
        size: Number(att?.size) || 0
    };
    return hashString(JSON.stringify(payload));
}

export function computeIloContentHash({ iloData, builderItems = [], fileRows = [], attachments = [] }) {
    const payload = {
        ilo: iloData?.id || '',
        desc: iloData?.description || '',
        bloom: iloData?.bloomLevel || '',
        target: Number(iloData?.items) || 0,
        builder: (builderItems || []).map(q => {
            const d = q.details || {};
            if (OPEN_ENDED_TYPES.has(q.itemType) || q.itemType === 'output_criterion') {
                return {
                    t: q.itemType,
                    i: (q.instruction || '').trim(),
                    p: Number(q.points) || 0,
                    c: q.cognitiveLevel || '',
                    d: {
                        title: (d.title || '').trim(),
                        im: d.instructionMode || 'text',
                        ia: d.instructionAttachmentId || null,
                        sm: d.scoringMethod || 'analytic',
                        ra: d.rubricAttachmentId || null,
                        ref: d.rubricRef || null,
                        ag: (d.answerGuide || '').trim(),
                        sc: Number(d.scaleLevels || d.scaleCount) || 3,
                        sh: Array.isArray(d.scaleHeaderLabels) ? d.scaleHeaderLabels.map(h => String(h || '').trim()) : [],
                        se: d.scaleEnabled !== false,
                        criteria: (d.criteria || []).map(cr => ({
                            n: (cr.name || '').trim(),
                            d: (cr.description || '').trim(),
                            p: Number(cr.points) || 0,
                            lv: Array.isArray(cr.levels) ? cr.levels.map(lv => [String(lv?.label || '').trim(), String(lv?.desc || '').trim()]) : []
                        })),
                        lv: Array.isArray(d.levels) ? d.levels.map(lv => [String(lv?.label || '').trim(), String(lv?.desc || '').trim()]) : [],
                        hl: (d.holisticLevels || []).map(lv => ({
                            l: lv.label || '',
                            p: Number(lv.points) || 0,
                            d: (lv.desc || '').trim()
                        }))
                    }
                };
            }
            return {
                t: q.itemType || 'multiple_choice',
                i: (q.instruction || '').trim(),
                p: Number(q.points) || 0,
                c: q.cognitiveLevel || '',
                d: {
                    choices: (d.choices || []).map(x => String(x || '').trim()),
                    key: String(d.answerKey || '').trim(),
                    tfMod: Boolean(d.tfModified),
                    corr: String(d.correction || '').trim(),
                    acc: (d.acceptedAnswers || []).map(x => String(x || '').trim()),
                    pairs: (d.pairs || []).map(pr => [String(pr?.prompt || '').trim(), String(pr?.answer || '').trim()]),
                    dist: (d.distractors || []).map(x => String(x || '').trim()),
                    ans: (d.answers || []).map(x => String(x || '').trim()),
                    anyO: d.anyOrder !== false,
                    dir: String(d.partDirection || '').trim()
                }
            };
        }),
        files: (attachments || []).map(a => ({
            id: a.id,
            r: a.role || 'assessment',
            fp: a.filepath,
            sz: Number(a.size) || 0
        })),
        fileRows: (fileRows || []).map(r => ({
            aid: r.attachmentId,
            i: (r.instruction || '').trim(),
            p: Number(r.points) || 0,
            c: r.cognitiveLevel || ''
        }))
    };
    return hashString(JSON.stringify(payload));
}

export const RUBRIC_SCALES = {
    3: ['Exemplary', 'Proficient', 'Developing'],
    4: ['Exemplary', 'Proficient', 'Developing', 'Beginning'],
    5: ['Exemplary', 'Accomplished', 'Proficient', 'Developing', 'Beginning']
};

export function getScaleLabels(scaleCount = 3) {
    const n = Number(scaleCount);
    if (n === 5) return RUBRIC_SCALES[5];
    if (n === 4) return RUBRIC_SCALES[4];
    return RUBRIC_SCALES[3];
}

export function resolveScaleHeaders(criteria = [], scaleCount = 3, explicitHeaders = null) {
    const defaults = getScaleLabels(scaleCount);
    if (Array.isArray(explicitHeaders) && explicitHeaders.length === defaults.length) {
        return explicitHeaders.map((h) => String(h ?? ''));
    }
    const firstLevels = Array.isArray(criteria?.[0]?.levels) ? criteria[0].levels : null;
    if (firstLevels && firstLevels.length === defaults.length) {
        return firstLevels.map((lv, idx) => (lv?.label !== undefined ? String(lv.label) : defaults[idx]));
    }
    return defaults;
}

export function normalizeCriteriaLevels(existingLevels = [], scaleCount = 3, customLabels = null) {
    const defaults = getScaleLabels(scaleCount);
    const labels = Array.isArray(customLabels) && customLabels.length === defaults.length
        ? customLabels.map((l) => String(l ?? ''))
        : defaults;

    const existing = Array.isArray(existingLevels) ? existingLevels : [];
    const sameLength = existing.length === labels.length;
    const byLabel = new Map();
    existing.forEach(lv => {
        if (lv?.label) byLabel.set(String(lv.label).toLowerCase(), lv.desc || '');
    });

    return labels.map((label, idx) => ({
        label,
        desc: sameLength
            ? (existing[idx]?.desc || '')
            : (byLabel.get(label.toLowerCase()) || '')
    }));
}

/**
 * Automatic point bands (index-aligned array) for 3-, 4-, or 5-level rubric scales
 * given a criterion's maximum integer points. Works even when level headers are renamed.
 */
export function getRubricPointBandList(maxPts, scaleCount = 3) {
    const labels = getScaleLabels(scaleCount);
    const k = labels.length;
    const n = Math.max(1, Math.round(Number(maxPts) || 0));
    const fmt = (v) => `${v} ${v === 1 ? 'pt' : 'pts'}`;

    if (k === 3) {
        if (n === 1) return ['1 pt', '0.5 pt', '0 pts'];
        if (n === 2) return ['2 pts', '1 pt', '0 pts'];
        if (n === 3) return ['3 pts', '2 pts', '0–1 pt'];
        const profHigh = n - 1;
        const profLow = Math.max(2, Math.ceil(n * 0.6));
        const devHigh = Math.max(1, profLow - 1);
        return [
            fmt(n),
            profLow === profHigh ? fmt(profHigh) : `${profLow}–${profHigh} pts`,
            devHigh === 1 ? '0–1 pt' : `0–${devHigh} pts`
        ];
    }

    if (n < k) {
        return labels.map((_, idx) => {
            if (idx === 0) return fmt(n);
            if (idx === k - 1) return '0 pts';
            const val = Number((n * ((k - 1 - idx) / (k - 1))).toFixed(1));
            return `${val} ${val === 1 ? 'pt' : 'pts'}`;
        });
    }

    return labels.map((_, idx) => {
        if (idx === 0) return fmt(n);
        const j = idx - 1;
        const hi = n - 1 - Math.floor((j * n) / (k - 1));
        const lo = j === k - 2 ? 0 : n - Math.floor(((j + 1) * n) / (k - 1));
        if (lo === hi) return fmt(hi);
        if (lo === 0 && hi === 1) return '0–1 pt';
        return `${lo}–${hi} pts`;
    });
}

/**
 * Automatic point bands keyed by level label (backwards-compatible wrapper).
 */
export function getRubricPointBands(maxPts, scaleCount = 3, customLabels = null) {
    const defaults = getScaleLabels(scaleCount);
    const labels = Array.isArray(customLabels) && customLabels.length === defaults.length
        ? customLabels
        : defaults;
    const list = getRubricPointBandList(maxPts, scaleCount);
    const bands = {};
    labels.forEach((label, idx) => {
        bands[label] = list[idx];
    });
    return bands;
}

/**
 * Trims empty extra Multiple Choice options on save/submit when at least 2 valid choices exist,
 * safely remapping answerKey (A-F) if an empty slot appeared before the selected answer.
 */
export function trimBlankMcChoices(item) {
    if (!item || item.source !== 'builder') return item;
    const t = item.itemType || 'multiple_choice';
    if (t !== 'multiple_choice') return item;
    const d = item.details || {};
    const rawChoices = Array.isArray(d.choices) ? d.choices : [];
    const kept = [];
    let nextKey = String(d.answerKey || '').toUpperCase();
    const origKeyIdx = LETTERS.indexOf(nextKey);
    let remappedKey = '';
    rawChoices.forEach((ch, idx) => {
        if (String(ch || '').trim()) {
            const newIdx = kept.length;
            kept.push(ch);
            if (idx === origKeyIdx) {
                remappedKey = LETTERS[newIdx] || '';
            }
        }
    });
    if (kept.length < 2 || kept.length === rawChoices.length) return item;
    return {
        ...item,
        details: {
            ...d,
            choices: kept,
            answerKey: remappedKey || (origKeyIdx === -1 ? nextKey : '')
        }
    };
}

/**
 * Shared validator for a single builder item — used both by Tier 1 local checks
 * and by Submit readiness checks in TosSections.
 */
export function validateBuilderItem(item, allIloBuilderItems = [], attachmentsById = null) {
    const problems = [];
    if (!item) return problems;
    const pts = Number(item.points) || 0;
    const prompt = String(item.instruction || '').trim();
    const details = item.details || {};
    const isTask = OPEN_ENDED_TYPES.has(item.itemType);

    if (pts <= 0) {
        problems.push('Enter points (at least 1)');
    }

    if (isTask) {
        const instructionMode = details.instructionMode === 'file' ? 'file' : 'text';
        if (instructionMode === 'file') {
            const hasFile = Boolean(details.instructionAttachmentId) &&
                (!attachmentsById || Boolean(attachmentsById[Number(details.instructionAttachmentId)]));
            if (!hasFile) {
                problems.push('Attach an instructions file');
            }
        } else if (!prompt) {
            problems.push('Add instructions');
        }

        const refTask = details.rubricRef
            ? (allIloBuilderItems || []).find(t => String(t.id) === String(details.rubricRef))
            : null;

        if (!refTask) {
            const scoringMethod = details.scoringMethod || 'analytic';
            if (scoringMethod === 'analytic') {
                const criteria = Array.isArray(details.criteria) ? details.criteria : [];
                if (criteria.length === 0) {
                    problems.push('Add at least 1 rubric criterion');
                } else {
                    const blankNames = criteria.filter(c => !String(c.name || '').trim()).length;
                    if (blankNames > 0) {
                        problems.push(`Name ${blankNames === 1 ? 'the blank rubric criterion' : `${blankNames} blank rubric criteria`}`);
                    }
                    const zeroPts = criteria.filter(c => (Number(c.points) || 0) <= 0).length;
                    if (zeroPts > 0) {
                        problems.push(`Give points to ${zeroPts === 1 ? 'the 0-pt criterion' : `${zeroPts} 0-pt criteria`}`);
                    }
                    const critSum = sumRubricCriteriaPoints(criteria);
                    if (critSum <= 0) {
                        problems.push('Rubric criteria need at least 1 point total');
                    }
                    const rawScale = Number(details.scaleLevels) || (criteria[0]?.levels?.length) || 3;
                    const scaleCount = [3, 4, 5].includes(rawScale) ? rawScale : 3;
                    const hasAnyMatrixContent = criteria.some(c =>
                        Array.isArray(c.levels) && c.levels.some(l => String(l?.desc || '').trim())
                    );
                    if (hasAnyMatrixContent) {
                        const headers = resolveScaleHeaders(criteria, scaleCount, details.scaleHeaderLabels);
                        if (headers.some(h => !String(h || '').trim())) {
                            problems.push('Name all rubric matrix performance levels');
                        }
                        const missingCells = criteria.reduce((sum, c) => {
                            const lvls = normalizeCriteriaLevels(c.levels, scaleCount, headers);
                            return sum + lvls.filter(l => !String(l?.desc || '').trim()).length;
                        }, 0);
                        if (missingCells > 0) {
                            problems.push(`Fill ${missingCells === 1 ? 'the blank rubric matrix cell' : `${missingCells} blank rubric matrix cells`}`);
                        }
                    } else {
                        const blankDescs = criteria.filter(c => !String(c.description || '').trim()).length;
                        if (blankDescs > 0) {
                            problems.push(`Describe what is assessed for ${blankDescs === 1 ? 'the blank criterion' : `${blankDescs} criteria`}`);
                        }
                    }
                }
            } else if (scoringMethod === 'holistic') {
                const levels = Array.isArray(details.holisticLevels) ? details.holisticLevels : [];
                const maxLvPts = levels.reduce((m, l) => Math.max(m, Number(l?.points) || 0), 0);
                if (levels.length < 2 || maxLvPts <= 0) {
                    problems.push('Set points on at least 2 holistic rubric levels');
                }
                const blankLabels = levels.filter(l => !String(l?.label || '').trim()).length;
                if (blankLabels > 0) {
                    problems.push(`Name ${blankLabels === 1 ? 'the blank holistic level' : `${blankLabels} blank holistic levels`}`);
                }
                const blankDescs = levels.filter(l => !String(l?.desc || '').trim()).length;
                if (blankDescs > 0) {
                    problems.push(`Add a performance description for ${blankDescs === 1 ? '1 holistic level' : `${blankDescs} holistic levels`}`);
                }
            } else if (scoringMethod === 'rubric_file') {
                const hasRubricFile = Boolean(details.rubricAttachmentId) &&
                    (!attachmentsById || Boolean(attachmentsById[Number(details.rubricAttachmentId)]));
                if (!hasRubricFile) {
                    problems.push('Attach a rubric file');
                }
            }
            // 'points_guide': only requires pts > 0 (checked above); answerGuide is optional!
        }
        return problems;
    }

    // Objective question types
    const t = ALL_OBJECTIVE_TYPES.has(item.itemType) ? item.itemType : 'multiple_choice';

    if (t === 'multiple_choice') {
        if (!prompt) problems.push('Write the question text');
        if (pts > 5) problems.push('Keep objective questions at 5 pts or less');
        const choices = Array.isArray(details.choices) ? details.choices : [];
        const trimmed = choices.map(c => String(c || '').trim());
        const nonEmpty = trimmed.filter(Boolean);
        if (nonEmpty.length < 2) {
            problems.push('Add at least 2 answer choices');
        } else {
            const lower = nonEmpty.map(c => c.toLowerCase());
            if (new Set(lower).size < lower.length) {
                problems.push('Two answer choices are identical');
            }
        }
        const key = String(details.answerKey || '').toUpperCase();
        const keyIdx = LETTERS.indexOf(key);
        if (keyIdx === -1 || keyIdx >= choices.length) {
            problems.push('Select the correct answer');
        } else if (!trimmed[keyIdx]) {
            problems.push(`Fill in choice ${key} (marked as the answer)`);
        }
    } else if (t === 'true_false') {
        if (!prompt) problems.push('Write the statement');
        if (pts > 5) problems.push('Keep objective questions at 5 pts or less');
        if (details.answerKey !== 'True' && details.answerKey !== 'False') {
            problems.push('Choose True or False as the answer');
        }
        if (details.tfModified && details.answerKey === 'False' && !String(details.correction || '').trim()) {
            problems.push('Enter the correction for the False statement');
        }
    } else if (t === 'identification') {
        if (!prompt) problems.push('Write the question text');
        if (pts > 5) problems.push('Keep objective questions at 5 pts or less');
        const accepted = Array.isArray(details.acceptedAnswers)
            ? details.acceptedAnswers.map(a => String(a || '').trim()).filter(Boolean)
            : [];
        if (accepted.length === 0 && !String(details.answerKey || '').trim()) {
            problems.push('Enter at least one accepted answer');
        }
    } else if (t === 'matching') {
        const pairs = Array.isArray(details.pairs) ? details.pairs : [];
        const validPairs = pairs.filter(p => String(p?.prompt || '').trim() && String(p?.answer || '').trim());
        const blankPairs = pairs.length - validPairs.length;
        if (validPairs.length < 2) {
            problems.push('Complete at least 2 matching pairs (Column A and Column B)');
        } else if (blankPairs > 0) {
            problems.push(`Fill or remove ${blankPairs === 1 ? 'the blank matching pair' : `${blankPairs} blank matching pairs`}`);
        }
        const perPair = Number(details.pointsPerPair) || 1;
        if (perPair < 1 || perPair > 5) {
            problems.push('Keep points per pair between 1 and 5');
        }
    } else if (t === 'enumeration') {
        if (!prompt) problems.push('Write the enumeration question');
        const rawAnswers = Array.isArray(details.answers) ? details.answers : [];
        const answers = rawAnswers.map(a => String(a || '').trim()).filter(Boolean);
        const blankAns = rawAnswers.length - answers.length;
        if (answers.length < 2) {
            problems.push('Add at least 2 expected answers');
        } else if (blankAns > 0) {
            problems.push(`Fill or remove ${blankAns === 1 ? 'the blank answer row' : `${blankAns} blank answer rows`}`);
        }
        const perAns = Number(details.pointsPerAnswer) || 1;
        if (perAns < 1 || perAns > 5) {
            problems.push('Keep points per answer between 1 and 5');
        }
    }

    return problems;
}

export function isBuilderItemComplete(item, allIloBuilderItems = [], attachmentsById = null) {
    if (!item || item.source !== 'builder') return true;
    return validateBuilderItem(item, allIloBuilderItems, attachmentsById).length === 0;
}

/**
 * Tier 1 instant deterministic checks (Scoring, Bloom tags, Completeness).
 * Runs synchronously on every edit — zero latency, zero AI hallucinations.
 */
export function computeLocalIloChecks({
    iloData,
    allowedLevels = [],
    builderItems = [],
    fileRows = [],
    attachments = []
}) {
    const target = Number(iloData?.items) || 0;
    const allowedSet = new Set(allowedLevels || []);

    // Only standalone assessment documents belong to the Uploaded Files point-row workflow;
    // task_instructions and task_rubric files belong inline inside their task card.
    const docAttachments = (attachments || []).filter(a => !a.role || a.role === 'assessment');
    const attachmentsById = {};
    (attachments || []).forEach(a => { attachmentsById[Number(a.id)] = a; });

    const builderPts = (builderItems || []).reduce((s, q) => s + (Number(q.points) || 0), 0);
    const filePts = (fileRows || []).reduce((s, q) => s + (Number(q.points) || 0), 0);
    const allocated = builderPts + filePts;
    const hasAnyContent = builderItems.length > 0 || docAttachments.length > 0;

    const itemIssuesById = {};
    const fileIssuesById = {};
    const issues = [];

    const addItemIssue = (itemId, message) => {
        if (!itemIssuesById[itemId]) itemIssuesById[itemId] = [];
        itemIssuesById[itemId].push(message);
        issues.push({ itemId, message });
    };

    const addFileIssue = (attId, message) => {
        if (!fileIssuesById[attId]) fileIssuesById[attId] = [];
        fileIssuesById[attId].push(message);
        issues.push({ attachmentId: attId, message });
    };

    let bloomStatus = 'aligned';
    let bloomNote = allowedLevels.length
        ? `All items within ${allowedLevels.join(' / ')}.`
        : 'Bloom levels tagged.';
    const bloomProblems = [];
    const overMaxObjItems = [];

    let itemCounter = 0;

    (builderItems || []).forEach((item) => {
        const isTask = OPEN_ENDED_TYPES.has(item.itemType);
        const isObj = isObjectiveItemType(item.itemType);
        const label = isTask ? `Item ${++itemCounter}` : `Item ${++itemCounter}`;
        const pts = Number(item.points) || 0;

        if (!item.cognitiveLevel) {
            addItemIssue(item.id, 'Choose a cognitive level');
            bloomProblems.push(`${label} needs a cognitive level`);
        } else if (allowedSet.size > 0 && !allowedSet.has(item.cognitiveLevel)) {
            addItemIssue(item.id, `Level "${item.cognitiveLevel}" isn\u2019t allowed here (use ${allowedLevels.join(' or ')})`);
            bloomProblems.push(`${label} tagged ${item.cognitiveLevel}`);
        }

        if (isObj && item.itemType !== 'matching' && item.itemType !== 'enumeration' && pts > 5) {
            overMaxObjItems.push(`${label} (${pts} pts)`);
        }

        const itemProblems = validateBuilderItem(item, builderItems, attachmentsById);
        itemProblems.forEach(msg => addItemIssue(item.id, msg));
    });

    // Standalone uploaded documents & point rows completeness
    let zeroPtFiles = 0;
    docAttachments.forEach(att => {
        const rows = (fileRows || []).filter(r => Number(r.attachmentId) === Number(att.id));
        const attPts = rows.reduce((s, r) => s + (Number(r.points) || 0), 0);
        if (rows.length === 0 || attPts <= 0) {
            zeroPtFiles += 1;
            addFileIssue(att.id, 'Add a point breakdown or remove this file if it isn\u2019t needed');
        }
        rows.forEach((row, rIdx) => {
            const rLabel = `${att.filename} row ${rIdx + 1}`;
            if (!String(row.instruction || row.question || '').trim()) {
                addItemIssue(row.id, 'Label this section or item range');
                addFileIssue(att.id, `Row ${rIdx + 1} needs a section label`);
            }
            if ((Number(row.points) || 0) <= 0) {
                addItemIssue(row.id, 'Enter points (at least 1)');
            }
            if (!row.cognitiveLevel) {
                addItemIssue(row.id, 'Choose a cognitive level');
                bloomProblems.push(`${rLabel} needs a cognitive level`);
            } else if (allowedSet.size > 0 && !allowedSet.has(row.cognitiveLevel)) {
                addItemIssue(row.id, `Use ${allowedLevels.join(' or ')}`);
                bloomProblems.push(`${rLabel} tagged ${row.cognitiveLevel}`);
            }
        });
    });

    if (bloomProblems.length > 0) {
        bloomStatus = bloomProblems.some(p => p.includes('tagged')) ? 'mismatch' : 'warning';
        bloomNote = bloomProblems.slice(0, 2).join('; ') + (bloomProblems.length > 2 ? ` (+${bloomProblems.length - 2} more)` : '.');
    }

    // Scoring status (deterministic)
    let scoringStatus = 'aligned';
    let scoringNote = `${allocated} / ${target} pts allocated.`;
    if (!hasAnyContent && target > 0) {
        scoringStatus = 'warning';
        scoringNote = `0 / ${target} pts — add items or upload a file.`;
    } else if (allocated > target && target > 0) {
        scoringStatus = 'mismatch';
        scoringNote = `${allocated} / ${target} pts (${allocated - target} pts over target).`;
    } else if (allocated < target && target > 0) {
        scoringStatus = 'warning';
        scoringNote = `${allocated} / ${target} pts (${target - allocated} pts remaining).`;
    } else if (overMaxObjItems.length > 0) {
        scoringStatus = 'warning';
        scoringNote = `Objective items should be ≤ 5 pts (${overMaxObjItems.join(', ')}).`;
    } else if (zeroPtFiles > 0) {
        scoringStatus = 'warning';
        scoringNote = `${allocated} / ${target} pts, but ${zeroPtFiles} file${zeroPtFiles === 1 ? ' has' : 's have'} 0 pts.`;
    }

    const incompleteBuilderCount = (builderItems || []).filter(it => (itemIssuesById[it.id] || []).length > 0).length;
    const incompleteFileCount = docAttachments.filter(att => {
        if ((fileIssuesById[att.id] || []).length > 0) return true;
        const attRows = (fileRows || []).filter(r => Number(r.attachmentId) === Number(att.id));
        return attRows.some(r => (itemIssuesById[r.id] || []).length > 0);
    }).length;
    const affectedCount = incompleteBuilderCount + incompleteFileCount;

    return {
        allocated,
        target,
        builderPts,
        filePts,
        remaining: Math.max(0, target - allocated),
        overBy: Math.max(0, allocated - target),
        hasAnyContent,
        scoring: { status: scoringStatus, note: scoringNote },
        bloom: { status: bloomStatus, note: bloomNote },
        completeness: {
            complete: hasAnyContent && issues.length === 0 && allocated === target,
            issueCount: issues.length,
            incompleteBuilderCount,
            incompleteFileCount,
            affectedCount,
            issues,
            itemIssuesById,
            fileIssuesById
        }
    };
}

/**
 * Deterministic validation for the Finals Performance / Output unified rubric builder.
 * Ensures an output title/instructions, >= 1 criterion per covered ILO, exact point match per ILO,
 * valid Bloom's levels per ILO, and complete criterion details.
 */
export function validateOutputAssessment({
    outputSpec = {},
    criteria = [],
    outputIlos = [],
    attachmentsById = null
}) {
    const errors = [];
    const criterionIssuesById = {};
    const iloStatusById = {};

    const addCritIssue = (id, msg) => {
        if (!criterionIssuesById[id]) criterionIssuesById[id] = [];
        criterionIssuesById[id].push(msg);
    };

    const title = String(outputSpec?.title || '').trim();
    const instructionMode = outputSpec?.instructionMode === 'file' ? 'file' : 'text';
    const instructions = String(outputSpec?.instructions || '').trim();
    const scoringMethod = outputSpec?.scoringMethod || 'analytic';

    let guideValid = true;
    if (!title) {
        guideValid = false;
        errors.push('Enter a title for the Finals Performance / Output.');
    }

    if (instructionMode === 'file') {
        const hasInstrFile = Boolean(outputSpec?.instructionAttachmentId) &&
            (!attachmentsById || Boolean(attachmentsById[Number(outputSpec.instructionAttachmentId)]));
        if (!hasInstrFile) {
            guideValid = false;
            errors.push('Attach an instructions file for the Finals Output.');
        }
    } else if (!instructions) {
        guideValid = false;
        errors.push('Add instructions for the Finals Performance / Output.');
    }

    const resolveIloKeyId = (ilo) => Number(ilo?.iloDbId ?? ilo?.dbIloId ?? ilo?.id);

    const iloMap = new Map();
    (outputIlos || []).forEach(ilo => {
        const keyId = resolveIloKeyId(ilo);
        if (!Number.isFinite(keyId)) return;
        iloMap.set(keyId, ilo);
        iloStatusById[keyId] = {
            target: Number(ilo.items) || 0,
            allocated: 0,
            count: 0,
            hasCriterionIssues: false,
            ok: false
        };
    });

    const rawOutScale = Number(outputSpec?.scaleLevels) || (criteria[0]?.details?.levels?.length) || 3;
    const outScaleCount = [3, 4, 5].includes(rawOutScale) ? rawOutScale : 3;
    const scaleExplicitlyOff = outputSpec?.scaleEnabled === false;
    const anyOutMatrix = !scaleExplicitlyOff && (criteria || []).some(c =>
        Array.isArray(c.details?.levels) && c.details.levels.some(lv => String(lv?.desc || '').trim())
    );
    const outHeaders = anyOutMatrix
        ? resolveScaleHeaders((criteria || []).map(c => c.details || {}), outScaleCount, outputSpec?.scaleHeaderLabels)
        : null;
    if (anyOutMatrix && Array.isArray(outHeaders) && outHeaders.some(h => !String(h || '').trim())) {
        errors.push('Name every performance scale column header.');
    }

    (criteria || []).forEach((crit, idx) => {
        const label = `Criterion ${idx + 1}`;
        const d = crit.details || {};
        const name = String(d.criterionName || crit.instruction || '').trim();
        const desc = String(d.description || '').trim();
        const pts = Number(crit.points) || 0;
        const dbIloId = Number(crit.iloId);
        const targetIlo = iloMap.get(dbIloId);

        if (!name) {
            addCritIssue(crit.id, 'Name this rubric criterion');
            errors.push(`${label} needs a criterion name.`);
        }
        if (anyOutMatrix) {
            const lvls = normalizeCriteriaLevels(d.levels, outScaleCount, outHeaders);
            const missingCells = lvls.filter(l => !String(l?.desc || '').trim()).length;
            if (missingCells > 0) {
                addCritIssue(crit.id, `Fill ${missingCells === 1 ? 'the blank scale cell' : `${missingCells} blank scale cells`}`);
                errors.push(`${label} has ${missingCells} blank performance scale ${missingCells === 1 ? 'cell' : 'cells'}.`);
            }
        } else if (!desc) {
            addCritIssue(crit.id, 'Describe what is graded or fill the performance scale');
            errors.push(`${label} needs a description of what is graded or performance scale levels.`);
        }
        if (pts <= 0) {
            addCritIssue(crit.id, 'Enter points (at least 1)');
            errors.push(`${label} must have at least 1 point.`);
        }
        if (!targetIlo) {
            addCritIssue(crit.id, 'Choose a learning outcome for this criterion');
            errors.push(`${label} needs a learning outcome selected.`);
        } else {
            const st = iloStatusById[dbIloId];
            st.allocated += pts;
            st.count += 1;

            const allowed = Array.isArray(targetIlo.allowedCognitiveLevels) ? targetIlo.allowedCognitiveLevels : [];
            if (!crit.cognitiveLevel) {
                addCritIssue(crit.id, 'Choose a cognitive level');
                errors.push(`${label} needs a cognitive level.`);
            } else if (allowed.length > 0 && !allowed.includes(crit.cognitiveLevel)) {
                addCritIssue(crit.id, `Use ${allowed.join(' or ')}`);
                errors.push(`${label} uses "${crit.cognitiveLevel}" which is outside ${targetIlo.co} ${targetIlo.id}'s allowed levels (${allowed.join(' / ')}).`);
            }
        }
    });

    (outputIlos || []).forEach(ilo => {
        const keyId = resolveIloKeyId(ilo);
        const st = iloStatusById[keyId];
        if (!st) return;
        const iloCritIssues = (criteria || []).some(c => Number(c.iloId) === keyId && (criterionIssuesById[c.id] || []).length > 0);
        st.hasCriterionIssues = iloCritIssues;
        if (st.count === 0) {
            errors.push(`${ilo.co} ${ilo.id} needs at least 1 rubric criterion (${st.target} pts).`);
        } else if (st.allocated !== st.target) {
            errors.push(`${ilo.co} ${ilo.id} rubric criteria total ${st.allocated} pts (target is ${st.target} pts).`);
        } else if (!iloCritIssues) {
            st.ok = true;
        }
    });

    const totalTarget = (outputIlos || []).reduce((s, i) => s + (Number(i.items) || 0), 0);
    const totalAllocated = (criteria || []).reduce((s, c) => s + (Number(c.points) || 0), 0);

    return {
        valid: errors.length === 0 && (outputIlos || []).length > 0,
        guideValid,
        errors,
        criterionIssuesById,
        iloStatusById,
        totalTarget,
        totalAllocated
    };
}
