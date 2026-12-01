'use strict';
const { Router } = require('express');
const path = require('path');
const crypto = require('crypto');
const db = require('../models');
const { classifyAssessmentTool, ALL_OBJECTIVE_TYPES } = require('../utils/tos/assessmentTool');
const { parseUploadedFile } = require('../utils/tos/fileParser');
const { normalizeExamPeriod } = require('../services/tos/tosService');
const {
    loadTosReferenceContext,
    hasReferences,
    buildSuggestReferenceBlock,
    buildAuditReferenceBlock,
    resolveItemSource,
    scrubSourceMentions
} = require('../services/tos/tosReferenceContext');

const router = Router();

/** What the client shows about reference grounding for a suggestion run. */
function summarizeReferenceContext(ctx) {
    if (!hasReferences(ctx)) {
        return { used: false, scope: 'none', references: [], note: 'No verified textbook for this course, so suggestions are based on the CO, ILO and topics only.' };
    }
    return {
        used: true,
        scope: ctx.scope,
        references: ctx.all.map(r => ({ referenceId: r.reference_id, title: r.title, isTextbook: r.is_textbook, chapterCount: r.chapterCount })),
        // Unverified references left out of generation (shown as the Anti-Hallucination Notice)
        excluded: (ctx.excluded || []).map(r => ({ referenceId: r.reference_id, title: r.title, isTextbook: r.is_textbook }))
    };
}

/**
 * Attaches a validated `details.referenceSource` to each suggested item and strips any source
 * mention that slipped into student-facing text.
 */
function applyReferenceGrounding(items, rawItems, ctx) {
    if (!hasReferences(ctx)) return items;
    return items.map((it, idx) => {
        const raw = rawItems[idx] || {};
        const d = { ...(it.details || {}) };
        const scrub = (v) => scrubSourceMentions(v, ctx);
        if (d.title) d.title = scrub(d.title);
        if (d.answerGuide) d.answerGuide = scrub(d.answerGuide);
        if (Array.isArray(d.choices)) d.choices = d.choices.map(scrub);
        const instruction = scrub(it.instruction || '');
        const itemText = `${instruction} ${d.title || ''} ${(d.choices || []).join(' ')}`;
        d.referenceSource = resolveItemSource(raw.source || raw.details?.source, ctx, itemText);
        return { ...it, instruction, details: d };
    });
}
const uploadDir = path.resolve(__dirname, '..', 'storage', 'tos-uploads');

const GEMINI_MODELS = [
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-3-flash-preview',
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash-lite'
];

const DANGLING_END_WORDS = new Set([
    'a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'from', 'with',
    'without', 'into', 'onto', 'about', 'between', 'among', 'through', 'during',
    'under', 'over', 'against', 'toward', 'towards', 'and', 'or', 'but', 'nor',
    'yet', 'so', 'that', 'which', 'who', 'whom', 'whose', 'where', 'when', 'while',
    'if', 'unless', 'until', 'because', 'although', 'since', 'as', 'than',
    'is', 'are', 'was', 'were', 'be', 'been', 'being', 'has', 'have', 'had',
    'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must',
    'using', 'based', 'including', 'such', 'your', 'its', 'their', 'our', 'his', 'her',
    'this', 'these', 'those', 'each', 'every', 'any', 'some', 'both', 'either'
]);

function detectIncompleteInstruction(it) {
    if (!it || it.source !== 'builder') return null;
    const d = it.details || {};
    const isTask = it.itemType === 'non_objective_task' || it.itemType === 'rubric_criterion';
    if (isTask && d.instructionMode === 'file' && d.instructionAttachmentId) return null;
    if (it.itemType === 'matching' && Array.isArray(d.pairs) && d.pairs.length >= 2) return null;

    const text = cleanText(it.instruction || '');
    if (!text) return 'Question or task instruction is blank.';

    const words = text.split(/\s+/).filter(Boolean);
    const minWords = isTask ? 5 : 3;
    const minChars = isTask ? 24 : 12;
    if (words.length < minWords || text.length < minChars) {
        return 'Instruction is too short or appears cut off.';
    }

    if (/[,;:\-–—/(\[{]$/.test(text) || /\.{2,}$/.test(text)) {
        return 'Instruction ends mid-sentence and appears cut off.';
    }

    const openParens = (text.match(/\(/g) || []).length;
    const closeParens = (text.match(/\)/g) || []).length;
    const dblQuotes = (text.match(/"/g) || []).length;
    if (openParens > closeParens || dblQuotes % 2 === 1) {
        return 'Instruction has unclosed quotes or parentheses and appears cut off.';
    }

    if (!/[.?!]$/.test(text)) {
        const lastRaw = words[words.length - 1] || '';
        const lastClean = lastRaw.toLowerCase().replace(/[^a-z]/g, '');
        if (lastClean && DANGLING_END_WORDS.has(lastClean)) {
            return `Instruction ends abruptly with "${lastRaw}" and appears cut off.`;
        }
        if (lastRaw.length === 1 && /^[a-z]$/.test(lastRaw)) {
            return `Instruction ends abruptly with "${lastRaw}" and appears cut off.`;
        }
    }

    return null;
}

const BLOOM_ORDER = ['Remembering', 'Understanding', 'Applying', 'Analyzing', 'Evaluating', 'Creating'];
const CATEGORIES = ['co', 'ilo', 'topics', 'coaep', 'bloom', 'scoring'];

const BLOOM_DEFINITIONS = {
    Remembering: 'Recall facts, terms, basic concepts, or definitions (verbs: define, list, identify, state, recall, name).',
    Understanding: 'Explain ideas, summarize, classify, compare, or interpret concepts (verbs: explain, describe, summarize, distinguish, classify).',
    Applying: 'Use learned procedures, rules, or concepts in a new or concrete scenario (verbs: apply, solve, compute, implement, trace, demonstrate, configure).',
    Analyzing: 'Break down information, debug, diagnose root causes, examine relationships, or contrast trade-offs (verbs: analyze, debug, diagnose, differentiate, examine).',
    Evaluating: 'Critique, justify decisions, audit against criteria, or defend a recommendation (verbs: evaluate, critique, justify, judge, assess, recommend).',
    Creating: 'Design, architect, formulate, prototype, or synthesize a new artifact or solution (verbs: design, create, develop, formulate, propose, architect).'
};

const BLOOM_VERBS = {
    Remembering: ['define', 'list', 'name', 'identify', 'recall', 'state', 'label', 'match', 'memorize', 'recognize', 'what is', 'who is', 'which of the following defines'],
    Understanding: ['explain', 'describe', 'summarize', 'classify', 'paraphrase', 'discuss', 'interpret', 'illustrate', 'compare', 'contrast', 'distinguish'],
    Applying: ['apply', 'implement', 'solve', 'demonstrate', 'calculate', 'compute', 'execute', 'use', 'construct', 'trace', 'configure', 'write a', 'build'],
    Analyzing: ['analyze', 'analyse', 'differentiate', 'examine', 'debug', 'diagnose', 'deconstruct', 'compare and contrast', 'investigate', 'troubleshoot', 'distinguish between'],
    Evaluating: ['evaluate', 'critique', 'justify', 'assess', 'judge', 'recommend', 'defend', 'prioritize', 'argue', 'appraise', 'validate', 'audit'],
    Creating: ['create', 'design', 'develop', 'architect', 'formulate', 'propose', 'synthesize', 'prototype', 'compose', 'invent', 'produce']
};

const PURE_OBJECTIVE_TYPES = ['multiple_choice', 'true_false', 'identification', 'matching', 'enumeration'];

function cleanText(str = '') {
    return String(str || '').replace(/\s+/g, ' ').trim();
}

const NOT_APPLICABLE_RE = /^(n\/?a|not\s+applicable|none|tbd|null|undefined|-+|—+)$/i;
function stripPlaceholder(str = '', fallback = '') {
    const c = cleanText(str);
    if (!c || NOT_APPLICABLE_RE.test(c)) return fallback;
    return c;
}

function cleanMultiline(str = '') {
    return String(str || '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map(line => line.replace(/[ \t]+/g, ' ').trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function stripPlaceholderMultiline(str = '', fallback = '') {
    const c = cleanMultiline(str);
    if (!c || NOT_APPLICABLE_RE.test(c)) return fallback;
    return c;
}

function truncateWords(str = '', maxLen = 70) {
    const clean = cleanText(str);
    if (clean.length <= maxLen) return clean;
    const cut = clean.slice(0, maxLen);
    const lastSpace = cut.lastIndexOf(' ');
    const safe = lastSpace > Math.floor(maxLen * 0.5) ? cut.slice(0, lastSpace) : cut;
    return `${safe.replace(/[,:;.-]+$/, '')}…`;
}

function rotateChoices(choices, correctIdx, shift) {
    if (!Array.isArray(choices) || choices.length < 2) {
        return { choices: choices || [], answerKey: 'A' };
    }
    const letters = ['A', 'B', 'C', 'D'];
    const n = choices.length;
    const offset = ((shift % n) + n) % n;
    const rotated = choices.map((_, i) => choices[(i - offset + n) % n]);
    const newCorrectIdx = (correctIdx + offset) % n;
    return { choices: rotated, answerKey: letters[newCorrectIdx] || 'A' };
}

// TOS AI has its own Gemini key (TOS_GEMINI_API_KEY); without it, the shared GEMINI_API_KEY is used.
function getApiKey() {
    const raw = (process.env.TOS_GEMINI_API_KEY || process.env.GEMINI_API_KEY || '').trim();
    const valid = raw.length > 20 && (raw.startsWith('AIza') || raw.startsWith('AQ.'));
    return valid ? raw : null;
}

async function callGeminiJson(parts, { temperature = 0.45, timeoutMs = 45000 } = {}) {
    const apiKey = getApiKey();
    if (!apiKey) return { ok: false, reason: 'missing_key' };

    for (const model of GEMINI_MODELS) {
        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(timeoutMs),
                body: JSON.stringify({
                    contents: [{ parts }],
                    generationConfig: {
                        responseMimeType: 'application/json',
                        temperature
                    }
                })
            });

            if (!response.ok) {
                console.warn(`[TOS AI] Model ${model} returned HTTP ${response.status}`);
                continue;
            }

            const data = await response.json();
            const respParts = data?.candidates?.[0]?.content?.parts || [];
            const textPart = respParts.find(p => p.text && !p.thought) || respParts.find(p => p.text) || respParts[0];
            const rawText = textPart?.text;
            if (!rawText) continue;

            const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
            const parsed = JSON.parse(cleaned);
            return { ok: true, model, data: parsed };
        } catch (err) {
            console.warn(`[TOS AI] Model ${model} failed:`, err.message);
        }
    }
    return { ok: false, reason: 'all_models_failed' };
}

function distributePoints(count, totalPoints, defaultPerItem = 1) {
    const n = Math.max(1, count);
    const total = Number(totalPoints) || 0;
    if (total <= 0) {
        return Array.from({ length: n }, () => defaultPerItem);
    }
    const base = Math.max(1, Math.floor(total / n));
    const arr = Array.from({ length: n }, () => base);
    let rem = total - base * n;
    let i = 0;
    while (rem > 0) {
        arr[i % n] += 1;
        rem -= 1;
        i += 1;
    }
    let excess = arr.reduce((s, v) => s + v, 0) - total;
    let j = n - 1;
    while (excess > 0 && j >= 0) {
        if (arr[j] > 1) {
            arr[j] -= 1;
            excess -= 1;
        }
        j -= 1;
    }
    return arr;
}

function normalizeTopicsText(topics = []) {
    if (!Array.isArray(topics)) return [];
    return topics
        .map(t => {
            if (typeof t === 'string') return cleanText(t);
            if (t && typeof t === 'object') {
                const title = cleanText(t.title || t.name || '');
                const subs = (t.subtopics || t.children || [])
                    .map(s => cleanText(typeof s === 'string' ? s : (s?.title || s?.name || '')))
                    .filter(Boolean);
                if (!title) return '';
                return subs.length ? `${title} (${subs.join(', ')})` : title;
            }
            return '';
        })
        .filter(Boolean);
}

function normalizeStatus(val) {
    return ['aligned', 'warning', 'mismatch'].includes(val) ? val : 'aligned';
}

function normalizeCategory(val, issueType = '') {
    const raw = String(val || '').toLowerCase().trim();
    if (CATEGORIES.includes(raw)) return raw;
    if (raw.includes('bloom') || issueType === 'bloom_mismatch') return 'bloom';
    if (raw.includes('coaep') || issueType === 'coaep_mismatch') return 'coaep';
    if (raw.includes('score') || raw.includes('point') || issueType === 'points_balance') return 'scoring';
    if (raw.includes('topic')) return 'topics';
    if (raw === 'co' || raw.includes('course outcome')) return 'co';
    return 'ilo';
}

function buildFallbackSuggestions({
    courseCode,
    courseName,
    ilo,
    iloDescription,
    topics,
    toolInfo,
    isRubric = false,
    scoringMethod = 'analytic',
    scaleLabels = ['Exemplary', 'Proficient', 'Developing'],
    tfModified = false,
    targetLevels,
    allowedTypes,
    targetPoints,
    desiredCount,
    criteriaPerTask = 3,
    existingItems
}) {
    const topicNames = normalizeTopicsText(topics).map(t => cleanText(t.split('(')[0])).filter(Boolean);
    const fallbackTopics = topicNames.length > 0
        ? topicNames
        : [iloDescription ? truncateWords(iloDescription, 50) : cleanText(courseName || courseCode || 'Core Course Concepts')];

    const existingLower = new Set((existingItems || []).map(s => cleanText(s).toLowerCase()));
    const shortIlo = truncateWords(iloDescription || 'the learning outcome', 65);
    const courseLabel = cleanText(courseName || courseCode || 'this course');

    if (isRubric) {
        const taskCount = Math.max(1, Math.min(5, Number(desiredCount) || 1));
        const critCount = Math.max(2, Math.min(5, Number(criteriaPerTask) || 3));
        const taskTotals = distributePoints(taskCount, targetPoints > 0 ? targetPoints : taskCount * 10, 10);

        const tasks = taskTotals.map((taskPts, tIdx) => {
            const topicRef = fallbackTopics[tIdx % fallbackTopics.length];
            const lvl = targetLevels[tIdx % targetLevels.length] || 'Applying';

            let promptText = `Complete a "${toolInfo.toolName}" task on ${topicRef} demonstrating ${ilo} (${shortIlo}).`;
            if (existingLower.has(cleanText(promptText).toLowerCase())) {
                promptText = `[Alternate] ${promptText}`;
            }

            if (scoringMethod === 'holistic') {
                const k = scaleLabels.length;
                const holisticLevels = scaleLabels.map((label, idx) => ({
                    label,
                    points: idx === 0 ? taskPts : idx === k - 1 ? Math.max(0, Math.round(taskPts * 0.25)) : Math.max(1, Math.round(taskPts * ((k - 1 - idx) / (k - 1)))),
                    desc: idx === 0
                        ? `Demonstrates complete mastery of ${topicRef} with zero major errors.`
                        : idx === k - 1
                            ? `Shows partial understanding of ${topicRef}; key deliverables missing.`
                            : `Meets core requirements for ${topicRef} with minor gaps.`
                }));
                return {
                    itemType: 'non_objective_task',
                    instruction: promptText,
                    points: taskPts,
                    cognitiveLevel: lvl,
                    details: {
                        title: `${toolInfo.toolName}: ${topicRef}`,
                        instructionMode: 'text',
                        scoringMethod: 'holistic',
                        scaleCount: k,
                        holisticLevels
                    }
                };
            }

            if (scoringMethod === 'points_guide') {
                return {
                    itemType: 'non_objective_task',
                    instruction: promptText,
                    points: taskPts,
                    cognitiveLevel: lvl,
                    details: {
                        title: `${toolInfo.toolName}: ${topicRef}`,
                        instructionMode: 'text',
                        scoringMethod: 'points_guide',
                        answerGuide: `Expected output should accurately apply ${topicRef}, show clear steps/reasoning, and directly satisfy ${ilo}.`
                    }
                };
            }

            const critPts = distributePoints(critCount, taskPts, 3);
            const critDefs = [
                { name: 'Conceptual Accuracy', description: `Accurately applies ${topicRef} aligned with ${ilo}.` },
                { name: 'Completeness & Execution', description: `Meets all requirements of ${toolInfo.toolName}.` },
                { name: 'Analysis & Justification', description: 'Clearly justifies decisions and trade-offs.' },
                { name: 'Clarity & Organization', description: 'Deliverable is structured and clearly presented.' },
                { name: 'Depth & Originality', description: 'Addresses edge cases thoughtfully beyond basic requirements.' }
            ];

            return {
                itemType: 'non_objective_task',
                instruction: promptText,
                points: taskPts,
                cognitiveLevel: lvl,
                details: {
                    title: `${toolInfo.toolName}: ${topicRef}`,
                    instructionMode: 'text',
                    scoringMethod: 'analytic',
                    scaleCount: scaleLabels.length,
                    criteria: critPts.map((pts, cIdx) => ({
                        name: critDefs[cIdx % critDefs.length].name,
                        description: critDefs[cIdx % critDefs.length].description,
                        points: pts,
                        levels: scaleLabels.map((lbl, li) => ({
                            label: lbl,
                            desc: li === 0
                                ? 'Exceeds expectations with complete, accurate work.'
                                : li === scaleLabels.length - 1
                                    ? 'Partially meets expectations; needs revision.'
                                    : 'Meets core requirements with minor gaps.'
                        }))
                    }))
                }
            };
        });

        return { demoMode: true, model: 'heuristic-fallback', mode: 'rubric', items: tasks };
    }

    const types = (Array.isArray(allowedTypes) && allowedTypes.length > 0 ? allowedTypes : ['multiple_choice'])
        .filter(t => PURE_OBJECTIVE_TYPES.includes(t));
    const safeTypes = types.length > 0 ? types : ['multiple_choice'];
    const count = Math.max(1, Math.min(15, Number(desiredCount) || 5));
    const ptsList = distributePoints(count, targetPoints > 0 ? targetPoints : count, 1);

    const items = [];
    for (let idx = 0; idx < count; idx++) {
        const lvl = targetLevels[idx % targetLevels.length] || 'Remembering';
        const topic = fallbackTopics[idx % fallbackTopics.length];
        const qType = safeTypes[idx % safeTypes.length];

        let instruction = '';
        let details = {};
        let itemPts = ptsList[idx];

        if (qType === 'true_false') {
            const isTrue = idx % 2 === 0;
            instruction = isTrue
                ? `In ${courseLabel}, ${topic} directly supports ${shortIlo}.`
                : `${topic} has no role in achieving ${shortIlo} in ${courseLabel}.`;
            details = {
                choices: ['True', 'False'],
                answerKey: isTrue ? 'True' : 'False',
                tfModified: Boolean(tfModified),
                correction: tfModified && !isTrue ? 'plays an essential role' : ''
            };
        } else if (qType === 'identification') {
            instruction = `Identify the core concept in ${courseLabel} governing ${topic}.`;
            details = { choices: [], answerKey: topic, acceptedAnswers: [topic] };
        } else if (qType === 'matching') {
            const pairCount = Math.max(3, Math.min(5, fallbackTopics.length >= 3 ? fallbackTopics.length : 4));
            const pairs = Array.from({ length: pairCount }, (_, pi) => {
                const tName = fallbackTopics[pi % fallbackTopics.length];
                return { prompt: `Concept ${pi + 1}: ${tName}`, answer: `Core principle applied in ${tName}` };
            });
            instruction = `Match each concept in Column A with its correct description in Column B.`;
            details = { pairs, distractors: ['Unrelated manual procedure'], pointsPerPair: 1 };
            itemPts = pairs.length;
        } else if (qType === 'enumeration') {
            const answers = fallbackTopics.length >= 3
                ? fallbackTopics.slice(0, 3)
                : [`Key principle of ${topic}`, `Primary method in ${topic}`, `Validation step for ${topic}`];
            instruction = `Enumerate ${answers.length} key elements related to ${topic} in ${courseLabel}.`;
            details = { answers, anyOrder: true, pointsPerAnswer: 1 };
            itemPts = answers.length;
        } else {
            const rot = rotateChoices([
                `It establishes the core principles of ${topic} aligned with ${ilo}.`,
                `It replaces structured design with unrelated manual steps.`,
                `It applies only after a system is permanently retired.`,
                `It removes the need for validating requirements.`
            ], 0, idx);
            instruction = lvl === 'Remembering'
                ? `Which statement best defines ${topic} in ${courseLabel}?`
                : `Why is ${topic} essential when demonstrating ${ilo} in ${courseLabel}?`;
            details = { choices: rot.choices, answerKey: rot.answerKey };
        }

        if (existingLower.has(cleanText(instruction).toLowerCase())) {
            instruction = `[Alternate] ${instruction}`;
        }

        items.push({
            itemType: qType,
            instruction,
            points: itemPts,
            cognitiveLevel: lvl,
            details
        });
    }

    return { demoMode: true, model: 'heuristic-fallback', mode: 'objective', items };
}

function detectVerbBloom(text = '') {
    const lower = String(text || '').toLowerCase();
    for (let i = BLOOM_ORDER.length - 1; i >= 0; i--) {
        const level = BLOOM_ORDER[i];
        const verbs = BLOOM_VERBS[level];
        if (verbs.some(v => {
            const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return new RegExp(`\\b${escaped}\\b`, 'i').test(lower);
        })) {
            return level;
        }
    }
    return null;
}

function runFallbackAlignmentCheck({
    ilo,
    toolInfo,
    targetPoints,
    items = [],
    files = [],
    extractedFileTexts = []
}) {
    const findings = [];
    const categories = { co: 'aligned', ilo: 'aligned', topics: 'aligned', coaep: 'aligned', bloom: 'aligned', scoring: 'aligned' };
    const totalPts = items.reduce((s, it) => s + (Number(it.points) || 0), 0);
    const target = Number(targetPoints) || 0;

    const allTexts = [
        ...items.map(i => `${i.instruction || ''} ${i.details?.title || ''}`),
        ...files.map(f => f.filename || ''),
        ...extractedFileTexts
    ].join(' ');

    // COAEP check (mixed mode allows both objective and non-objective items)
    if (toolInfo.mode === 'objective') {
        const hasTaskItems = items.some(i => i.itemType === 'non_objective_task' || i.itemType === 'rubric_criterion');
        const looksLikeRubric = /\b(essay|scoring rubric|rubric criteria|reflection paper|portfolio)\b/i.test(allTexts);
        if (hasTaskItems || looksLikeRubric) {
            categories.coaep = 'mismatch';
            findings.push({
                category: 'coaep',
                target: `${ilo} Format`,
                severity: 'warning',
                taggedBloom: null,
                detectedBloom: null,
                message: `Content looks non-objective, but COAEP requires "${toolInfo.toolName}".`,
                suggestion: 'Use closed-ended objective items (MC, True/False, Identification, Matching, Enumeration).'
            });
        }
    } else if (toolInfo.mode === 'rubric') {
        const hasOnlyObjectiveBuilt = items.length > 0 && items.every(i => i.source === 'builder' && ALL_OBJECTIVE_TYPES.has(i.itemType));
        if (hasOnlyObjectiveBuilt) {
            categories.coaep = 'mismatch';
            findings.push({
                category: 'coaep',
                target: `${ilo} Format`,
                severity: 'warning',
                taggedBloom: null,
                detectedBloom: null,
                message: `Items are objective quiz questions, but COAEP requires "${toolInfo.toolName}".`,
                suggestion: 'Author a Task Card matching the non-objective COAEP format.'
            });
        }
    }

    // Bloom & Item text check
    let bCount = 0;
    let fCount = 0;
    items.forEach((it) => {
        let label;
        if (it.source === 'builder') {
            bCount += 1;
            label = it.itemType === 'non_objective_task' ? `Task ${bCount}` : `Q${bCount}`;
        } else {
            fCount += 1;
            label = `Row ${fCount}`;
        }
        const text = cleanText(it.instruction || '');
        const incompleteReason = detectIncompleteInstruction(it);
        if (incompleteReason) {
            categories.ilo = 'mismatch';
            findings.push({
                category: 'ilo',
                target: label,
                severity: 'warning',
                taggedBloom: it.cognitiveLevel || null,
                detectedBloom: null,
                message: incompleteReason,
                suggestion: 'Complete the instruction so students have a clear, self-contained prompt.'
            });
            return;
        }

        const detected = detectVerbBloom(text);
        const tagged = it.cognitiveLevel;
        if (detected && tagged && detected !== tagged) {
            const detIdx = BLOOM_ORDER.indexOf(detected);
            const tagIdx = BLOOM_ORDER.indexOf(tagged);
            if (Math.abs(detIdx - tagIdx) >= 2) {
                categories.bloom = 'warning';
                findings.push({
                    category: 'bloom',
                    target: label,
                    severity: 'warning',
                    taggedBloom: tagged,
                    detectedBloom: detected,
                    message: `Phrasing tests ${detected}, not ${tagged}.`,
                    suggestion: `Revise wording to match ${tagged} or reclassify.`
                });
            }
        }
    });

    const catVals = Object.values(categories);
    const overallStatus = catVals.includes('mismatch') ? 'mismatch' : catVals.includes('warning') ? 'warning' : 'aligned';

    return {
        demoMode: true,
        model: 'heuristic-fallback',
        overallStatus,
        summary: overallStatus === 'aligned'
            ? `Aligned across CO, ILO, Topics, COAEP, Bloom's, and Scoring.`
            : `${findings.length} advisory note(s) found for ${ilo}.`,
        categories,
        coaepCheck: {
            status: categories.coaep === 'mismatch' ? 'mismatch' : 'aligned',
            message: categories.coaep === 'mismatch'
                ? `Format mismatches COAEP "${toolInfo.toolName}".`
                : `Matches COAEP "${toolInfo.toolName}".`
        },
        findings: findings.slice(0, 4)
    };
}

/**
 * POST /api/ai/suggest-items
 * Generates Pure Objective Trio questions OR complete Non-Objective Task Cards (Prompt + Rubric)
 * with exact count/points, Bloom's focus, syllabus grounding, and anti-recycling.
 */
router.post('/suggest-items', async (req, res) => {
    try {
        const {
            courseCode = '',
            courseName = '',
            co = 'CO1',
            coDescription = '',
            ilo = 'ILO1',
            iloDescription = '',
            topics = [],
            assessmentTool = '',
            sectionMode = null,
            allowedCognitiveLevels = ['Remembering', 'Understanding'],
            bloomFocus = 'balanced',
            allowedTypes = ['multiple_choice'],
            tfModified = false,
            scoringMethod = 'analytic',
            remainingPoints = 0,
            targetPoints = 0,
            desiredCount = 0,
            pointsPerItem = 0,
            criteriaPerTask = 3,
            scaleLevels = 3,
            focusNote = '',
            existingItems = [],
            iloId = null,
            pcOfferingId = null
        } = req.body || {};

        const refCtx = await loadTosReferenceContext({ iloId, pcOfferingId });
        const refBlock = buildSuggestReferenceBlock(refCtx);
        const referencesInfo = summarizeReferenceContext(refCtx);

        const toolInfo = classifyAssessmentTool(assessmentTool, ilo);
        const allowedLevels = Array.isArray(allowedCognitiveLevels) && allowedCognitiveLevels.length > 0
            ? allowedCognitiveLevels
            : ['Remembering', 'Understanding'];
        const targetLevels = bloomFocus && bloomFocus !== 'balanced' && allowedLevels.includes(bloomFocus)
            ? [bloomFocus]
            : allowedLevels;

        const topicLines = normalizeTopicsText(topics);
        const existingList = (Array.isArray(existingItems) ? existingItems : []).map(cleanText).filter(Boolean);
        const cleanFocus = cleanText(focusNote);

        const isRubric = sectionMode ? sectionMode === 'rubric' : toolInfo.mode === 'rubric';
        const safeScoringMethod = ['analytic', 'holistic', 'points_guide'].includes(scoringMethod) ? scoringMethod : 'analytic';
        const safeCriteriaCount = Math.max(2, Math.min(5, Number(criteriaPerTask) || 3));
        const safeScaleCount = [3, 4, 5].includes(Number(scaleLevels)) ? Number(scaleLevels) : 3;
        const scaleLabelMap = {
            3: ['Exemplary', 'Proficient', 'Developing'],
            4: ['Exemplary', 'Proficient', 'Developing', 'Beginning'],
            5: ['Exemplary', 'Accomplished', 'Proficient', 'Developing', 'Beginning']
        };
        const scaleLabels = scaleLabelMap[safeScaleCount];
        const safePtsPerItem = Number(pointsPerItem) > 0 ? Math.max(1, Math.min(5, Number(pointsPerItem))) : 0;
        const count = isRubric
            ? Math.max(1, Math.min(5, Number(desiredCount) || 1))
            : Math.max(1, Math.min(15, Number(desiredCount) || Math.min(10, Number(targetPoints) || Number(remainingPoints) || 5)));
        const effectiveTargetPts = !isRubric && safePtsPerItem > 0
            ? count * safePtsPerItem
            : (Number(targetPoints) > 0
                ? Number(targetPoints)
                : (Number(remainingPoints) > 0 ? Number(remainingPoints) : (isRubric ? 10 : count)));

        const safeObjTypes = (Array.isArray(allowedTypes) && allowedTypes.length > 0 ? allowedTypes : ['multiple_choice'])
            .filter(t => PURE_OBJECTIVE_TYPES.includes(t));
        const finalObjTypes = safeObjTypes.length > 0 ? safeObjTypes : ['multiple_choice'];

        const bloomGuide = targetLevels.map(l => `  - ${l}: ${BLOOM_DEFINITIONS[l] || ''}`).join('\n');
        const bloomBalanceNote = targetLevels.length === 1
            ? `Every generated item MUST strictly target "${targetLevels[0]}".`
            : `Distribute items evenly across [${targetLevels.join(', ')}].`;

        const rubricScoringPromptBlock = safeScoringMethod === 'holistic'
            ? `7. Scoring Method: HOLISTIC RUBRIC (${safeScaleCount} fixed levels: ${scaleLabels.join(', ')}). Generate EXACTLY ${count} task(s) totaling EXACTLY ${effectiveTargetPts} points. Each task has "scoringMethod": "holistic" and "holisticLevels" with ${safeScaleCount} entries from highest (equal to task points) down to lowest.
Return strictly valid JSON:
{
  "items": [
    {
      "itemType": "non_objective_task",
      "instruction": "Complete, self-contained task prompt with any needed scenario or data included directly",
      "points": ${Math.max(1, Math.round(effectiveTargetPts / count))},
      "cognitiveLevel": "${targetLevels[0]}",
      "details": {
        "title": "Concise Task Title",
        "scoringMethod": "holistic",
        "holisticLevels": [
          { "label": "${scaleLabels[0]}", "points": ${Math.max(1, Math.round(effectiveTargetPts / count))}, "desc": "Concrete, observable criteria for full mastery" }
        ]
      }
    }
  ]
}`
            : safeScoringMethod === 'points_guide'
                ? `7. Scoring Method: POINTS + ANSWER GUIDE (NO rubric required). Generate EXACTLY ${count} task(s) totaling EXACTLY ${effectiveTargetPts} points. Each task has "scoringMethod": "points_guide" and a concise "answerGuide" outlining expected solution steps or key points.
Return strictly valid JSON:
{
  "items": [
    {
      "itemType": "non_objective_task",
      "instruction": "Complete, self-contained task prompt or problem with all needed inputs/context included directly",
      "points": ${Math.max(1, Math.round(effectiveTargetPts / count))},
      "cognitiveLevel": "${targetLevels[0]}",
      "details": {
        "title": "Concise Task Title",
        "scoringMethod": "points_guide",
        "answerGuide": "Expected solution steps, key criteria, or grading checklist"
      }
    }
  ]
}`
                : `7. Scoring Structure: EXACTLY ${count} complete task(s) totaling EXACTLY ${effectiveTargetPts} points, with EXACTLY ${safeCriteriaCount} distinct rubric criteria per task.
STRICT RUBRIC RULES:
- Each task MUST include EXACTLY ${safeCriteriaCount} distinct, measurable rubric criteria whose integer points sum to that task's points, and all tasks sum to EXACTLY ${effectiveTargetPts}.
- Weight criteria fairly toward core CO/ILO mastery (do NOT over-weight minor formatting/neatness).
- Include EXACTLY ${safeScaleCount} concrete, observable performance level descriptors per criterion using these exact labels in order: ${scaleLabels.join(', ')}.

Return strictly valid JSON:
{
  "items": [
    {
      "itemType": "non_objective_task",
      "instruction": "Complete, self-contained task prompt with any needed scenario or data included directly",
      "points": ${Math.max(1, Math.round(effectiveTargetPts / count))},
      "cognitiveLevel": "${targetLevels[0]}",
      "details": {
        "title": "Concise Task Title",
        "scoringMethod": "analytic",
        "criteria": [
          {
            "name": "Criterion 1 Name",
            "description": "Specific observable quality assessed",
            "points": 4,
            "levels": [
              { "label": "${scaleLabels[0]}", "desc": "Concrete, observable description of full mastery" }
            ]
          }
        ]
      }
    }
  ]
}`;

        const prompt = isRubric
            ? `You are a university assessment architect creating cohesive, ready-to-administer Non-Objective Assessment Task(s) for a Table of Specifications (TOS).

CONSTRUCTIVE ALIGNMENT CONTEXT (CO, ILO, TOPICS, COAEP, BLOOM'S, SCORING):
1. Course: ${courseCode} - ${courseName || 'University Course'}
2. CO (${co}): "${coDescription || 'Core competency'}"
3. ILO (${ilo}): "${iloDescription || 'Learning outcome'}"
4. CO Syllabus Topics (select ONLY the 1–3 topics below that most directly match ${ilo}'s statement — ignore topics meant for other ILOs):
${topicLines.length ? topicLines.map((t, i) => `   ${i + 1}. ${t}`).join('\n') : '   - Core course topics'}
5. COAEP Assessment Tool: "${toolInfo.toolName}"
6. Target Bloom's Level(s):
${bloomGuide}
   ${bloomBalanceNote}
${cleanFocus ? `8. Instructor Focus: "${cleanFocus}"` : ''}
${existingList.length ? `\nDO NOT REPEAT OR RECYCLE THESE EXISTING TASKS:\n${existingList.map(x => `- ${x}`).join('\n')}\n` : ''}
${refBlock ? `\n${refBlock}\n` : ''}

CRITICAL QUALITY & COMPLETENESS RULES (NEVER VIOLATE):
- 100% SELF-CONTAINED & DOABLE: A student must be able to complete the task immediately using ONLY the text inside "instruction".
- NO PHANTOM ARTIFACTS: NEVER refer to an unprovided transcript, interview notes, case study, dataset, diagram, code snippet, wireframe, or attached file (e.g., NEVER write "using the provided transcript", "based on the dataset below", "from the attached case study"). If the task needs user interview findings, a scenario, sample inputs, or code to be doable, WRITE a concise, concrete scenario/snippet directly inside "instruction"!
- NO "N/A" OR PLACEHOLDER TEXT: NEVER write "N/A", "Not applicable", "None", "TBD", or generic filler in ANY field (title, instruction, criteria, levels, holisticLevels, or answerGuide). Every field must contain specific, course-relevant content.
- BALANCED RIGOR FOR THE POINT VALUE: Scope the deliverable realistically to its assigned points (${Math.max(1, Math.round(effectiveTargetPts / count))} pts) with genuine university-level rigor — neither overwhelming/tedious for modest points nor overly easy or trivial. Challenge students meaningfully at the target Bloom's level and explicitly specify the exact output they must submit.
- READABLE FORMATTING (MANDATORY): Format "instruction"${safeScoringMethod === 'points_guide' ? ' and "answerGuide"' : ''} cleanly using actual line breaks (\\n) — NEVER cram a scenario and numbered steps into a single run-on paragraph! Specifically:
  * Put any scenario/context on its own paragraph, followed by a blank line (\\n\\n), then the task directions.
  * Put every numbered requirement or step (1. ..., 2. ..., 3. ...) on its OWN new line (\\n).
  * Write clear, natural academic English (never shorthand like "ff.").${safeScoringMethod === 'points_guide' ? '\n  * In "answerGuide", list each expected answer point or grading check on its own numbered line (1. ..., 2. ...).' : ''}
- STRONG CONSTRUCTIVE ALIGNMENT: Explicitly integrate the CO, ILO, and the relevant syllabus topic(s) so the task directly measures ${ilo} at the target Bloom's level.

${rubricScoringPromptBlock}`
            : `You are a university exam author writing original, ready-to-administer, strictly CLOSED-ENDED Objective Test Questions for a Table of Specifications (TOS).

CONSTRUCTIVE ALIGNMENT CONTEXT (CO, ILO, TOPICS, COAEP, BLOOM'S, SCORING):
1. Course: ${courseCode} - ${courseName || 'University Course'}
2. CO (${co}): "${coDescription || 'Core competency'}"
3. ILO (${ilo}): "${iloDescription || 'Learning outcome'}"
4. CO Syllabus Topics (select ONLY the 1–3 topics below that most directly match ${ilo}'s statement — ignore topics meant for other ILOs):
${topicLines.length ? topicLines.map((t, i) => `   ${i + 1}. ${t}`).join('\n') : '   - Core course topics'}
5. COAEP Assessment Tool: "${toolInfo.toolName}" (Closed-Ended Objective Test)
6. Target Bloom's Level(s):
${bloomGuide}
   ${bloomBalanceNote}
7. Allowed Question Types (USE ONLY THESE): ${finalObjTypes.join(', ')}
8. Target Count & Points: EXACTLY ${count} question block(s)${safePtsPerItem > 0 ? ` (${safePtsPerItem} pt(s) per item/pair)` : ''}, aiming for ${effectiveTargetPts} points total.
${cleanFocus ? `9. Instructor Focus: "${cleanFocus}"` : ''}
${existingList.length ? `\nDO NOT REPEAT OR RECYCLE THESE EXISTING QUESTIONS:\n${existingList.map(x => `- ${x}`).join('\n')}\n` : ''}
${refBlock ? `\n${refBlock}\n` : ''}

STRICT QUALITY & COMPLETENESS RULES (NEVER VIOLATE):
- 100% SELF-CONTAINED & SOLVABLE: Every question must be completely answerable using ONLY the text in "instruction" (and choices/pairs). NEVER reference an unprovided diagram, figure, table, transcript, passage, or code block ("based on the figure above", "from the provided transcript", "in the diagram below"). If a short scenario or snippet is needed, include it directly inside "instruction".
- NO "N/A" OR PLACEHOLDER TEXT: NEVER output "N/A", "Not applicable", "None of the above" filler abuse, "TBD", or "Option 1". Every choice, prompt, pair, and answer must be substantive, accurate, and grounded in ${courseCode} / ${co} / ${ilo} and the relevant syllabus topics.
- BALANCED RIGOR FOR POINTS: Match question difficulty and depth fairly to the point value and target Bloom's level — avoid trivial/obvious giveaways while keeping each item reasonable to answer within an exam.
- READABLE FORMATTING: If a question includes a short scenario, code snippet, or multi-part stem, separate the scenario/snippet from the question with a newline (\\n\\n), and put any numbered lines or steps on separate lines (\\n). Write clean academic English (never shorthand like "ff.").
- Use ONLY itemType values in [${finalObjTypes.join(', ')}]. Never generate essays or open-ended short answers.
- Every question's "cognitiveLevel" MUST be from [${targetLevels.join(', ')}] and genuinely test that cognitive level.
- For "multiple_choice": 4 plausible choices (no A./B. prefixes), vary "answerKey" across A/B/C/D.
- For "true_false": choices MUST be ["True", "False"], "answerKey" MUST be "True" or "False".${tfModified ? ' USE MODIFIED TRUE/FALSE: set "tfModified": true; for every False item, include a concise "correction" string stating the word/phrase that makes the statement true.' : ''}
- For "identification": choices MUST be [], "answerKey" MUST be a single concise term/value, and "acceptedAnswers" MUST list the primary answer plus 0–2 acceptable synonyms/abbreviations.
- For "matching": provide "pairs" (3–5 objects with { "prompt": "Column A term", "answer": "Column B match" }), optional "distractors" (1–2 extra Column B strings), and "pointsPerPair": ${safePtsPerItem || 1}. Set "points" = pairs.length * pointsPerPair.
- For "enumeration": provide "answers" (3–5 concise strings), "anyOrder": true, and "pointsPerAnswer": ${safePtsPerItem || 1}. Set "points" = answers.length * pointsPerAnswer.

Return strictly valid JSON:
{
  "items": [
    {
      "itemType": "${finalObjTypes[0]}",
      "instruction": "The complete, self-contained question text",
      "points": ${safePtsPerItem || Math.max(1, Math.round(effectiveTargetPts / count))},
      "cognitiveLevel": "${targetLevels[0]}",
      "details": {
        "choices": ["Plausible option A", "Plausible option B", "Plausible option C", "Plausible option D"],
        "answerKey": "B"
      }
    }
  ]
}`;

        const aiResp = await callGeminiJson([{ text: prompt }], { temperature: 0.7 });

        if (aiResp.ok && Array.isArray(aiResp.data?.items) && aiResp.data.items.length > 0) {
            const rawItems = aiResp.data.items.slice(0, count);

            if (isRubric) {
                const taskTotals = distributePoints(rawItems.length, effectiveTargetPts, 10);
                const normalized = rawItems.map((it, idx) => {
                    const lvl = targetLevels.includes(it.cognitiveLevel)
                        ? it.cognitiveLevel
                        : targetLevels[idx % targetLevels.length];
                    const desiredTaskPts = taskTotals[idx];

                    if (safeScoringMethod === 'holistic') {
                        const rawLevels = Array.isArray(it.details?.holisticLevels) ? it.details.holisticLevels : [];
                        const k = scaleLabels.length;
                        const holisticLevels = scaleLabels.map((lbl, li) => {
                            const found = rawLevels.find(r => String(r?.label || '').toLowerCase() === lbl.toLowerCase()) || rawLevels[li];
                            const fallbackPts = li === 0
                                ? desiredTaskPts
                                : li === k - 1
                                    ? Math.max(0, Math.round(desiredTaskPts * 0.25))
                                    : Math.max(1, Math.round(desiredTaskPts * ((k - 1 - li) / (k - 1))));
                            return {
                                label: lbl,
                                points: li === 0 ? desiredTaskPts : (Number.isFinite(Number(found?.points)) ? Math.min(desiredTaskPts - 1, Math.max(0, Math.round(Number(found.points)))) : fallbackPts),
                                desc: stripPlaceholder(found?.desc || '')
                            };
                        });
                        return {
                            itemType: 'non_objective_task',
                            instruction: stripPlaceholderMultiline(it.instruction || ''),
                            points: desiredTaskPts,
                            cognitiveLevel: lvl,
                            details: {
                                title: stripPlaceholder(it.details?.title, `${toolInfo.toolName} #${idx + 1}`),
                                instructionMode: 'text',
                                scoringMethod: 'holistic',
                                scaleCount: k,
                                holisticLevels
                            }
                        };
                    }

                    if (safeScoringMethod === 'points_guide') {
                        return {
                            itemType: 'non_objective_task',
                            instruction: stripPlaceholderMultiline(it.instruction || ''),
                            points: desiredTaskPts,
                            cognitiveLevel: lvl,
                            details: {
                                title: stripPlaceholder(it.details?.title, `${toolInfo.toolName} #${idx + 1}`),
                                instructionMode: 'text',
                                scoringMethod: 'points_guide',
                                answerGuide: stripPlaceholderMultiline(it.details?.answerGuide || '')
                            }
                        };
                    }

                    const rawCrit = Array.isArray(it.details?.criteria) && it.details.criteria.length > 0
                        ? it.details.criteria
                        : [{ name: 'Task Execution', description: 'Completes the task accurately.', points: desiredTaskPts, levels: [] }];
                    const critSum = rawCrit.reduce((s, c) => s + (Number(c.points) || 0), 0);
                    const balancedCritPts = critSum === desiredTaskPts && rawCrit.every(c => Number(c.points) > 0)
                        ? rawCrit.map(c => Number(c.points))
                        : distributePoints(rawCrit.length, desiredTaskPts, 3);

                    const criteria = rawCrit.map((c, ci) => {
                        const rawMap = new Map();
                        if (Array.isArray(c.levels)) {
                            c.levels.forEach(l => {
                                if (l?.label) rawMap.set(String(l.label).toLowerCase(), stripPlaceholder(l.desc || ''));
                            });
                        }
                        const levels = scaleLabels.map((lbl, li) => ({
                            label: lbl,
                            desc: rawMap.get(lbl.toLowerCase()) || stripPlaceholder(c.levels?.[li]?.desc || '')
                        }));
                        return {
                            name: stripPlaceholder(c.name, `Criterion ${ci + 1}`),
                            description: stripPlaceholder(c.description || ''),
                            points: balancedCritPts[ci],
                            levels
                        };
                    });

                    return {
                        itemType: 'non_objective_task',
                        instruction: stripPlaceholderMultiline(it.instruction || ''),
                        points: criteria.reduce((s, c) => s + c.points, 0),
                        cognitiveLevel: lvl,
                        details: {
                            title: stripPlaceholder(it.details?.title, `${toolInfo.toolName} #${idx + 1}`),
                            instructionMode: 'text',
                            scoringMethod: 'analytic',
                            scaleCount: safeScaleCount,
                            criteria
                        }
                    };
                });

                return res.json({ demoMode: false, model: aiResp.model, mode: 'rubric', items: applyReferenceGrounding(normalized, rawItems, refCtx), references: referencesInfo });
            }

            const hasBlockTypes = finalObjTypes.includes('matching') || finalObjTypes.includes('enumeration');
            const fallbackPts = distributePoints(rawItems.length, effectiveTargetPts, 1);
            const normalized = rawItems.map((it, idx) => {
                const lvl = targetLevels.includes(it.cognitiveLevel)
                    ? it.cognitiveLevel
                    : targetLevels[idx % targetLevels.length];
                const itemType = finalObjTypes.includes(it.itemType) ? it.itemType : finalObjTypes[idx % finalObjTypes.length];
                let pts = safePtsPerItem > 0
                    ? safePtsPerItem
                    : (Number.isInteger(Number(it.points)) && Number(it.points) > 0
                        ? Number(it.points)
                        : fallbackPts[idx]);

                let details = {};
                if (itemType === 'multiple_choice') {
                    const choices = Array.isArray(it.details?.choices)
                        ? it.details.choices.map(c => stripPlaceholder(c).replace(/^[A-F][.)]\s*/i, '')).filter(Boolean).slice(0, 6)
                        : [];
                    const rawKey = cleanText(it.details?.answerKey || '').toUpperCase();
                    const validKeys = ['A', 'B', 'C', 'D', 'E', 'F'].slice(0, Math.max(2, choices.length));
                    details = { choices, answerKey: validKeys.includes(rawKey) ? rawKey : 'A' };
                } else if (itemType === 'true_false') {
                    const isFalse = /^false$/i.test(cleanText(it.details?.answerKey || ''));
                    const isMod = Boolean(tfModified || it.details?.tfModified);
                    details = {
                        choices: ['True', 'False'],
                        answerKey: isFalse ? 'False' : 'True',
                        tfModified: isMod,
                        correction: isMod && isFalse ? stripPlaceholder(it.details?.correction || '') : ''
                    };
                } else if (itemType === 'identification') {
                    const primary = stripPlaceholder(it.details?.answerKey || (Array.isArray(it.details?.acceptedAnswers) ? it.details.acceptedAnswers[0] : ''));
                    const accepted = Array.isArray(it.details?.acceptedAnswers)
                        ? it.details.acceptedAnswers.map(a => stripPlaceholder(a)).filter(Boolean)
                        : (primary ? [primary] : []);
                    if (primary && !accepted.some(a => a.toLowerCase() === primary.toLowerCase())) accepted.unshift(primary);
                    details = { choices: [], answerKey: primary || accepted[0] || '', acceptedAnswers: accepted };
                } else if (itemType === 'matching') {
                    const rawPairs = Array.isArray(it.details?.pairs) ? it.details.pairs : [];
                    const pairs = rawPairs
                        .map(p => ({ prompt: stripPlaceholder(p?.prompt || ''), answer: stripPlaceholder(p?.answer || '') }))
                        .filter(p => p.prompt && p.answer);
                    const distractors = Array.isArray(it.details?.distractors)
                        ? it.details.distractors.map(x => stripPlaceholder(x)).filter(Boolean)
                        : [];
                    const pointsPerPair = Math.max(1, Math.min(5, Number(it.details?.pointsPerPair) || safePtsPerItem || 1));
                    pts = Math.max(2, pairs.length) * pointsPerPair;
                    details = { pairs, distractors, pointsPerPair };
                } else if (itemType === 'enumeration') {
                    const answers = Array.isArray(it.details?.answers)
                        ? it.details.answers.map(x => stripPlaceholder(x)).filter(Boolean)
                        : [];
                    const pointsPerAnswer = Math.max(1, Math.min(5, Number(it.details?.pointsPerAnswer) || safePtsPerItem || 1));
                    pts = Math.max(2, answers.length) * pointsPerAnswer;
                    details = { answers, anyOrder: it.details?.anyOrder !== false, pointsPerAnswer };
                }

                return {
                    itemType,
                    instruction: stripPlaceholderMultiline(it.instruction, itemType === 'matching' ? 'Match each item in Column A with its correct match in Column B.' : ''),
                    points: pts,
                    cognitiveLevel: lvl,
                    details
                };
            });

            if (effectiveTargetPts > 0 && !hasBlockTypes) {
                const sum = normalized.reduce((s, x) => s + x.points, 0);
                if (sum !== effectiveTargetPts) {
                    const balanced = distributePoints(normalized.length, effectiveTargetPts, 1);
                    normalized.forEach((x, idx) => { x.points = balanced[idx]; });
                }
            }

            return res.json({ demoMode: false, model: aiResp.model, mode: 'objective', items: applyReferenceGrounding(normalized, rawItems, refCtx), references: referencesInfo });
        }

        const fallback = buildFallbackSuggestions({
            courseCode,
            courseName,
            ilo,
            iloDescription,
            topics,
            toolInfo,
            isRubric,
            scoringMethod: safeScoringMethod,
            scaleLabels,
            tfModified: Boolean(tfModified),
            targetLevels,
            allowedTypes: finalObjTypes,
            targetPoints: effectiveTargetPts,
            desiredCount: count,
            criteriaPerTask: safeCriteriaCount,
            existingItems: existingList
        });
        return res.json({ ...fallback, references: referencesInfo });
    } catch (err) {
        console.error('[TOS AI] suggest-items error:', err);
        res.status(500).json({ error: 'Failed to generate AI suggestions' });
    }
});

const STATUS_RANK = { aligned: 0, warning: 1, mismatch: 2 };

function worstStatus(...vals) {
    let worst = 'aligned';
    for (const v of vals) {
        const norm = normalizeStatus(v);
        if ((STATUS_RANK[norm] ?? 0) > (STATUS_RANK[worst] ?? 0)) worst = norm;
    }
    return worst;
}

function hashStr(str = '') {
    let h = 0x811c9dc5;
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

function computeFileHash(att, { ilo, iloDescription, assessmentTool, targetPoints }) {
    return hashStr(JSON.stringify({
        ilo: ilo || '',
        desc: iloDescription || '',
        tool: assessmentTool || '',
        target: Number(targetPoints) || 0,
        attId: att.id,
        filepath: att.filepath,
        filename: att.filename,
        size: Number(att.size) || 0
    }));
}

async function upsertAlignmentResult({ pcOfferingId, examPeriod, iloId, scope, attachmentId = null, contentHash = '', result }) {
    const offId = Number(pcOfferingId);
    if (!Number.isInteger(offId) || offId <= 0 || !Number.isInteger(Number(iloId)) || Number(iloId) <= 0) return;
    const where = {
        pc_offering_id: offId,
        exam_period: normalizeExamPeriod(examPeriod || 'Midterm'),
        ilo_id: Number(iloId),
        scope,
        attachment_id: scope === 'file' && attachmentId ? Number(attachmentId) : null
    };
    const payload = {
        ...where,
        content_hash: String(contentHash || ''),
        overall_status: normalizeStatus(result?.overallStatus),
        result_json: JSON.stringify(result || {})
    };
    const existing = await db.TosAlignmentResult.findOne({ where });
    if (existing) {
        await existing.update(payload);
    } else {
        await db.TosAlignmentResult.create(payload);
    }
}

function normalizeCategoryNotes(rawNotes, categories, findings, toolInfo) {
    const notes = {};
    for (const c of CATEGORIES) {
        const direct = cleanText(rawNotes?.[c] || '');
        if (direct) {
            notes[c] = direct;
            continue;
        }
        const matchFinding = (findings || []).find(f => f.category === c && f.message);
        if (matchFinding) {
            notes[c] = matchFinding.message;
        } else if (categories[c] === 'aligned') {
            if (c === 'coaep') notes[c] = `Matches COAEP "${toolInfo.toolName}".`;
            else if (c === 'scoring') notes[c] = 'Point weights and scoring criteria are proportionate and clear.';
            else if (c === 'bloom') notes[c] = "Cognitive demand matches allowed Bloom's levels.";
            else if (c === 'topics') notes[c] = 'Content aligns with relevant syllabus topics.';
            else if (c === 'co') notes[c] = 'Content assesses the Course Outcome.';
            else notes[c] = 'Content measures the Intended Learning Outcome.';
        } else {
            notes[c] = 'Needs review.';
        }
    }
    return notes;
}

async function evaluateSingleFileWithAi({
    att,
    courseCode,
    courseName,
    co,
    coDescription,
    ilo,
    iloDescription,
    topicLines,
    referenceBlock = '',
    toolInfo,
    allowedLevels,
    targetPoints
}) {
    const diskPath = path.join(uploadDir, att.filepath);
    const parsed = parseUploadedFile(diskPath, att.filename);
    const fileMeta = {
        id: att.id,
        filename: att.filename,
        parsed: parsed.parsed,
        reason: parsed.reason || ''
    };

    if (!parsed.parsed) {
        const unparsedRes = {
            demoMode: false,
            model: 'file-guard',
            parsedFiles: [fileMeta],
            overallStatus: 'warning',
            summary: `${att.filename} could not be parsed for AI inspection.`,
            categories: { co: 'warning', ilo: 'warning', topics: 'warning', coaep: 'warning', bloom: 'warning', scoring: 'warning' },
            categoryNotes: {
                co: 'File unreadable; verify CO alignment manually.',
                ilo: 'File unreadable; verify ILO alignment manually.',
                topics: 'File unreadable; verify syllabus topic fit manually.',
                coaep: 'File unreadable; verify assessment format manually.',
                bloom: "File unreadable; verify Bloom's levels manually.",
                scoring: 'File unreadable; verify point distribution manually.'
            },
            coaepCheck: { status: 'warning', message: 'File unreadable; verify manually.' },
            findings: [{
                category: 'coaep',
                target: att.filename,
                severity: 'warning',
                taggedBloom: null,
                detectedBloom: null,
                message: parsed.reason || 'File format or size cannot be read automatically.',
                suggestion: 'Upload a PDF/DOCX/XLSX/Image under 18 MB or review manually.'
            }]
        };
        return unparsedRes;
    }

    const roleHint = att.role === 'task_rubric'
        ? 'NOTE: This file is an attached SCORING RUBRIC for an in-app task (judge it as a rubric/criteria sheet, not a standalone exam).'
        : att.role === 'task_instructions'
            ? 'NOTE: This file contains TASK INSTRUCTIONS/SPECIFICATION for an in-app task (judge its instructions & alignment with the ILO).'
            : '';

    const prompt = `You are a STRICT university academic QA auditor inspecting a single uploaded assessment file for a Table of Specifications (TOS). Feedback is advisory and ultra-concise.

TARGET SPECIFICATION:
- Course: ${courseCode} - ${courseName || 'University Course'}
- CO (${co}): "${coDescription || 'N/A'}"
- ILO (${ilo}): "${iloDescription || 'N/A'}"
- CO Syllabus Topics (evaluate against ONLY the 1–3 topics most directly relevant to ${ilo}'s statement):
${topicLines.length ? topicLines.map((t, i) => `  ${i + 1}. ${t}`).join('\n') : '  - Not specified'}
${referenceBlock ? `${referenceBlock}\n` : ''}- COAEP Tool (Course Outcomes and Assessment Evaluation Plan): "${toolInfo.toolName}" (${toolInfo.mode === 'mixed' ? 'Mixed Objective & Non-Objective' : toolInfo.mode === 'rubric' ? 'Non-Objective Task / Rubric' : 'Closed-Ended Objective Test'})
- Allowed Bloom's Levels: ${allowedLevels.join(', ')}

UPLOADED FILE TO INSPECT: ${att.filename}
${roleHint}
${parsed.extractedText ? `\nEXTRACTED FILE TEXT:\n${parsed.extractedText}\n` : '(Binary document/image attached inline — inspect its actual pages/contents carefully.)'}

CRITICAL ANTI-RUBBER-STAMP RULES:
- Base your judgment strictly on the ACTUAL content inside ${att.filename} — NEVER assume alignment from the filename alone.
- If ${att.filename} is UNRELATED to ${courseCode} / ${courseName}, is NOT an assessment (e.g., engineering plan, syllabus, lecture slides, flyer, random report, wrong subject), or does not match ${co}/${ilo}, you MUST mark "co", "ilo", "topics", "coaep", "bloom", and "scoring" as "mismatch"!
- If the file is an assessment of the wrong format (e.g., essay/rubric uploaded for an Objective exam, or objective quiz uploaded for a Non-Objective rubric), mark "coaep" as "mismatch".

EVALUATE THESE 6 CATEGORIES ("aligned", "warning", or "mismatch") and provide a 1-line rationale (<= 12 words) in "categoryNotes" for EVERY category:
1. "co": Does the actual file content genuinely assess ${co}?
2. "ilo": Does it directly measure ${ilo}?
3. "topics": Does it cover the 1–3 CO topics relevant to ${ilo}?${referenceBlock ? ' Is its content consistent with the matching chapters of the course references (flag content that contradicts them or is outside them)?' : ''}
4. "coaep": Is it a valid assessment matching "${toolInfo.toolName}"?
5. "bloom": Does the actual cognitive demand match [${allowedLevels.join(', ')}]?
6. "scoring": Does the file have a fair, clear scoring/rubric system (proportionate point weights, measurable criteria)? Do NOT flag total ILO point allocation or remaining/exceeded totals (handled separately by the UI).

CONCISENESS RULES:
- "summary": max 12 words.
- "categoryNotes": 1 short sentence (<= 12 words) for EACH of the 6 categories.
- "findings": ONLY include categories that are "warning" or "mismatch" (max 4 findings). Each "target" MUST be "${att.filename}".

Return strictly valid JSON:
{
  "overallStatus": "aligned | warning | mismatch",
  "summary": "Short summary (<= 12 words).",
  "categories": {
    "co": "aligned | warning | mismatch",
    "ilo": "aligned | warning | mismatch",
    "topics": "aligned | warning | mismatch",
    "coaep": "aligned | warning | mismatch",
    "bloom": "aligned | warning | mismatch",
    "scoring": "aligned | warning | mismatch"
  },
  "categoryNotes": {
    "co": "Short rationale.",
    "ilo": "Short rationale.",
    "topics": "Short rationale.",
    "coaep": "Short rationale.",
    "bloom": "Short rationale.",
    "scoring": "Short rationale."
  },
  "findings": [
    {
      "category": "co | ilo | topics | coaep | bloom | scoring",
      "target": "${att.filename}",
      "severity": "warning | info",
      "taggedBloom": "Applying or null",
      "detectedBloom": "Remembering or null",
      "message": "Concise issue (<= 14 words).",
      "suggestion": "Short fix (<= 12 words)."
    }
  ]
}`;

    const parts = [{ text: prompt }];
    if (parsed.geminiPart) parts.push(parsed.geminiPart);
    const aiResp = await callGeminiJson(parts, { temperature: 0.2 });

    if (aiResp.ok && aiResp.data && typeof aiResp.data === 'object') {
        const d = aiResp.data;
        const rawCats = d.categories && typeof d.categories === 'object' ? d.categories : {};
        const categories = {};
        for (const c of CATEGORIES) categories[c] = normalizeStatus(rawCats[c]);

        const findings = Array.isArray(d.findings) ? d.findings.slice(0, 4).map(f => {
            const cat = normalizeCategory(f.category, f.issueType);
            const tagged = f.taggedBloom || f.currentBloom || null;
            const detected = f.detectedBloom || f.suggestedBloom || null;
            return {
                category: cat,
                target: cleanText(f.target || att.filename),
                severity: f.severity === 'info' ? 'info' : 'warning',
                taggedBloom: tagged,
                detectedBloom: detected && detected !== tagged ? detected : null,
                message: cleanText(f.message || ''),
                suggestion: cleanText(f.suggestion || '')
            };
        }) : [];

        const categoryNotes = normalizeCategoryNotes(d.categoryNotes, categories, findings, toolInfo);
        const catVals = Object.values(categories);
        const derivedOverall = catVals.includes('mismatch')
            ? 'mismatch'
            : (catVals.includes('warning') || findings.length > 0)
                ? 'warning'
                : 'aligned';

        return {
            demoMode: false,
            model: aiResp.model,
            parsedFiles: [fileMeta],
            overallStatus: worstStatus(derivedOverall, d.overallStatus),
            summary: cleanText(d.summary || 'File alignment check completed.'),
            categories,
            categoryNotes,
            coaepCheck: {
                status: categories.coaep === 'mismatch' ? 'mismatch' : 'aligned',
                message: categoryNotes.coaep
            },
            findings
        };
    }

    const fallback = runFallbackAlignmentCheck({
        ilo,
        toolInfo,
        targetPoints,
        items: [],
        files: [fileMeta],
        extractedFileTexts: parsed.extractedText ? [parsed.extractedText] : []
    });
    return {
        ...fallback,
        parsedFiles: [fileMeta],
        categoryNotes: normalizeCategoryNotes(null, fallback.categories, fallback.findings, toolInfo)
    };
}

async function evaluateBuiltItemsWithAi({
    builderItems,
    courseCode,
    courseName,
    co,
    coDescription,
    ilo,
    iloDescription,
    topicLines,
    referenceBlock = '',
    toolInfo,
    allowedLevels,
    targetPoints
}) {
    const itemSummaryLines = builderItems.map((it, idx) => {
        const d = it.details || {};
        if (it.itemType === 'non_objective_task' || it.itemType === 'rubric_criterion') {
            const sm = d.scoringMethod || 'analytic';
            const instTxt = d.instructionMode === 'file'
                ? `[Attached instructions file${it.instruction ? `: ${cleanText(it.instruction)}` : ''}]`
                : `"${cleanText(it.instruction)}"`;
            let scoringTxt = '';
            if (d.rubricRef) {
                scoringTxt = ' | Shared rubric from another task';
            } else if (sm === 'holistic' && Array.isArray(d.holisticLevels)) {
                scoringTxt = ` | Holistic rubric: ${d.holisticLevels.map(l => `${l.label} (${l.points} pts)`).join(', ')}`;
            } else if (sm === 'rubric_file') {
                scoringTxt = ' | Scoring: Attached rubric file';
            } else if (sm === 'points_guide') {
                scoringTxt = ` | Scoring: Points + guide${d.answerGuide ? ` (${truncateWords(d.answerGuide, 80)})` : ''}`;
            } else if (Array.isArray(d.criteria)) {
                scoringTxt = ` | Analytic rubric: ${d.criteria.map(c => `${c.name} (${c.points} pts)`).join(', ')}`;
            }
            return `Task ${idx + 1}${d.title ? ` (${cleanText(d.title)})` : ''}: ${instTxt} — ${it.points || 0} pts, Tagged: ${it.cognitiveLevel || 'None'}${scoringTxt}`;
        }
        if (it.itemType === 'matching') {
            const pairs = Array.isArray(d.pairs) ? d.pairs.map(p => `${p.prompt} -> ${p.answer}`).join('; ') : '';
            return `Q${idx + 1} [matching]: "${cleanText(it.instruction)}" (${pairs}) — ${it.points || 0} pts, Tagged: ${it.cognitiveLevel || 'None'}`;
        }
        if (it.itemType === 'enumeration') {
            const ans = Array.isArray(d.answers) ? d.answers.join(', ') : '';
            return `Q${idx + 1} [enumeration]: "${cleanText(it.instruction)}" [Answers: ${ans}] — ${it.points || 0} pts, Tagged: ${it.cognitiveLevel || 'None'}`;
        }
        return `Q${idx + 1} [${it.itemType || 'objective'}${d.tfModified ? '/modified' : ''}]: "${cleanText(it.instruction)}" — ${it.points || 0} pts, Tagged: ${it.cognitiveLevel || 'None'}`;
    });

    const prompt = `You are a STRICT university academic QA auditor checking in-app authored assessment items for a Table of Specifications (TOS). Feedback is advisory and ultra-concise.

TARGET SPECIFICATION:
- Course: ${courseCode} - ${courseName || 'University Course'}
- CO (${co}): "${coDescription || 'N/A'}"
- ILO (${ilo}): "${iloDescription || 'N/A'}"
- CO Syllabus Topics (evaluate against ONLY the 1–3 topics most directly relevant to ${ilo}'s statement):
${topicLines.length ? topicLines.map((t, i) => `  ${i + 1}. ${t}`).join('\n') : '  - Not specified'}
${referenceBlock ? `${referenceBlock}\n` : ''}- COAEP Tool: "${toolInfo.toolName}" (${toolInfo.mode === 'mixed' ? 'Mixed Objective & Non-Objective' : toolInfo.mode === 'rubric' ? 'Non-Objective Task / Rubric' : 'Closed-Ended Objective Test'})
- Allowed Bloom's Levels: ${allowedLevels.join(', ')}

AUTHORED ITEMS FOR ${ilo}:
${itemSummaryLines.join('\n')}

EVALUATE THESE 6 CATEGORIES ("aligned", "warning", or "mismatch") and provide a 1-line rationale (<= 12 words) in "categoryNotes" for EVERY category:
1. "co": Do the items genuinely assess ${co}?
2. "ilo": Do they directly measure ${ilo} with complete, unambiguous, student-ready prompts?
3. "topics": Are they grounded in the 1–3 CO topics most relevant to ${ilo}?${referenceBlock ? ' Is their content consistent with the matching chapters of the course references (flag content that contradicts them or is outside them)?' : ''}
4. "coaep": Do item formats match "${toolInfo.toolName}"?
5. "bloom": Does each item's actual phrasing match its tagged Bloom's level and [${allowedLevels.join(', ')}]? (If flagging a bloom mismatch, detectedBloom MUST differ from taggedBloom.)
6. "scoring": Are individual item point weights and rubric criterion weights proportionate to cognitive complexity and core CO/ILO mastery (fair, clear, measurable)? Do NOT comment on total ILO point allocation, missing/remaining points, or exceeded targets (handled separately by deterministic UI rules).

CRITICAL COMPLETENESS & ANTI-RUBBER-STAMP RULES:
- Inspect EVERY question and task instruction word-for-word for truncation, cut-off sentences, cut-off words, grammar breaks, placeholder/gibberish text, or missing requirements.
- If ANY item instruction is cut off mid-sentence or mid-word, incomplete, or too vague for a student to answer, you MUST mark "ilo" as "mismatch" (and "bloom" as "warning" if the cognitive action is unclear) and include a finding naming that exact item (e.g., Q1 or Task 1). NEVER mark truncated or unfinished instructions as "aligned".

CONCISENESS RULES:
- "summary": max 12 words.
- "categoryNotes": 1 short sentence (<= 12 words) for EACH of the 6 categories.
- "findings": ONLY include categories that are "warning" or "mismatch" (max 4 findings).

Return strictly valid JSON:
{
  "overallStatus": "aligned | warning | mismatch",
  "summary": "Short summary (<= 12 words).",
  "categories": {
    "co": "aligned | warning | mismatch",
    "ilo": "aligned | warning | mismatch",
    "topics": "aligned | warning | mismatch",
    "coaep": "aligned | warning | mismatch",
    "bloom": "aligned | warning | mismatch",
    "scoring": "aligned | warning | mismatch"
  },
  "categoryNotes": {
    "co": "Short rationale.",
    "ilo": "Short rationale.",
    "topics": "Short rationale.",
    "coaep": "Short rationale.",
    "bloom": "Short rationale.",
    "scoring": "Short rationale."
  },
  "findings": [
    {
      "category": "co | ilo | topics | coaep | bloom | scoring",
      "target": "Q1 or Task 1",
      "severity": "warning | info",
      "taggedBloom": "Applying or null",
      "detectedBloom": "Remembering or null",
      "message": "Concise issue (<= 14 words).",
      "suggestion": "Short fix (<= 12 words)."
    }
  ]
}`;

    const aiResp = await callGeminiJson([{ text: prompt }], { temperature: 0.2 });
    if (aiResp.ok && aiResp.data && typeof aiResp.data === 'object') {
        const d = aiResp.data;
        const rawCats = d.categories && typeof d.categories === 'object' ? d.categories : {};
        const categories = {};
        for (const c of CATEGORIES) categories[c] = normalizeStatus(rawCats[c]);

        const findings = Array.isArray(d.findings) ? d.findings.slice(0, 4).map(f => {
            const cat = normalizeCategory(f.category, f.issueType);
            const tagged = f.taggedBloom || f.currentBloom || null;
            const detected = f.detectedBloom || f.suggestedBloom || null;
            return {
                category: cat,
                target: cleanText(f.target || ilo),
                severity: f.severity === 'info' ? 'info' : 'warning',
                taggedBloom: tagged,
                detectedBloom: detected && detected !== tagged ? detected : null,
                message: cleanText(f.message || ''),
                suggestion: cleanText(f.suggestion || '')
            };
        }) : [];

        const categoryNotes = normalizeCategoryNotes(d.categoryNotes, categories, findings, toolInfo);
        const catVals = Object.values(categories);
        const derivedOverall = catVals.includes('mismatch')
            ? 'mismatch'
            : (catVals.includes('warning') || findings.length > 0)
                ? 'warning'
                : 'aligned';

        return {
            demoMode: false,
            model: aiResp.model,
            parsedFiles: [],
            overallStatus: worstStatus(derivedOverall, d.overallStatus),
            summary: cleanText(d.summary || 'Authored items check completed.'),
            categories,
            categoryNotes,
            coaepCheck: { status: categories.coaep === 'mismatch' ? 'mismatch' : 'aligned', message: categoryNotes.coaep },
            findings
        };
    }

    const fallback = runFallbackAlignmentCheck({ ilo, toolInfo, targetPoints, items: builderItems, files: [] });
    return {
        ...fallback,
        parsedFiles: [],
        categoryNotes: normalizeCategoryNotes(null, fallback.categories, fallback.findings, toolInfo)
    };
}

function applyDeterministicGuards({ result, ilo, toolInfo, allItems }) {
    const categories = { ...result.categories };
    const categoryNotes = { ...(result.categoryNotes || {}) };
    const findings = [...(result.findings || [])];

    // Allocation math (remaining/exceeded totals, 0-pt files, >5 pt caps, blank fields,
    // and out-of-range Bloom dropdown tags) is handled deterministically on the client.
    // Here we only guard against an obvious COAEP format mismatch that AI might overlook.
    const builderItems = allItems.filter(i => i.source === 'builder');
    if (toolInfo.mode === 'objective') {
        const wrong = builderItems.find(i => i.itemType && !ALL_OBJECTIVE_TYPES.has(i.itemType));
        if (wrong) {
            categories.coaep = 'mismatch';
            categoryNotes.coaep = `Built item format mismatches COAEP "${toolInfo.toolName}".`;
            if (!findings.some(f => f.category === 'coaep')) {
                findings.push({
                    category: 'coaep',
                    target: `${ilo} Format`,
                    severity: 'warning',
                    taggedBloom: null,
                    detectedBloom: null,
                    message: categoryNotes.coaep,
                    suggestion: 'Use Multiple Choice, True/False, Identification, Matching, or Enumeration.'
                });
            }
        }
    } else if (toolInfo.mode === 'rubric') {
        const wrong = builderItems.find(i => i.itemType && ALL_OBJECTIVE_TYPES.has(i.itemType));
        if (wrong) {
            categories.coaep = 'mismatch';
            categoryNotes.coaep = `Objective item mismatches COAEP "${toolInfo.toolName}".`;
            if (!findings.some(f => f.category === 'coaep')) {
                findings.push({
                    category: 'coaep',
                    target: `${ilo} Format`,
                    severity: 'warning',
                    taggedBloom: null,
                    detectedBloom: null,
                    message: categoryNotes.coaep,
                    suggestion: 'Use a Non-Objective Task Card matching the COAEP format.'
                });
            }
        }
    }

    // Guard against truncated, cut-off, or blank instructions even if AI was overly lenient.
    let builderIdx = 0;
    for (const item of builderItems) {
        builderIdx += 1;
        const incompleteReason = detectIncompleteInstruction(item);
        if (incompleteReason) {
            const label = (item.itemType === 'non_objective_task' || item.itemType === 'rubric_criterion')
                ? `Task ${builderIdx}`
                : `Q${builderIdx}`;
            categories.ilo = 'mismatch';
            categoryNotes.ilo = `${label}: ${incompleteReason}`;
            if (!findings.some(f => f.category === 'ilo' && f.target === label)) {
                findings.unshift({
                    category: 'ilo',
                    target: label,
                    severity: 'warning',
                    taggedBloom: item.cognitiveLevel || null,
                    detectedBloom: null,
                    message: incompleteReason,
                    suggestion: 'Complete the instruction so students have a clear, self-contained prompt.'
                });
            }
        }
    }

    const overallStatus = worstStatus(...Object.values(categories));
    return {
        ...result,
        overallStatus,
        categories,
        categoryNotes,
        coaepCheck: {
            status: categories.coaep === 'mismatch' ? 'mismatch' : 'aligned',
            message: categoryNotes.coaep || `Matches COAEP "${toolInfo.toolName}".`
        },
        findings: findings.slice(0, 6)
    };
}

/**
 * GET /api/ai/alignment-results/:courseCode/:examPeriod
 * Returns persisted ILO and per-file alignment results so they survive reload and are visible to reviewers.
 */
router.get('/alignment-results/:pcOfferingId/:examPeriod', async (req, res) => {
    try {
        const pcOfferingId = Number(req.params.pcOfferingId);
        const examPeriod = normalizeExamPeriod(req.params.examPeriod || 'Midterm');
        if (!Number.isInteger(pcOfferingId) || pcOfferingId <= 0) {
            return res.json({ ilo: {}, files: {} });
        }
        const rows = await db.TosAlignmentResult.findAll({
            where: { pc_offering_id: pcOfferingId, exam_period: examPeriod }
        });
        const ilo = {};
        const files = {};
        for (const r of rows) {
            let parsed = null;
            try { parsed = JSON.parse(r.result_json); } catch { parsed = null; }
            if (!parsed) continue;
            const entry = {
                iloId: Number(r.ilo_id),
                attachmentId: r.attachment_id ? Number(r.attachment_id) : null,
                contentHash: r.content_hash,
                overallStatus: r.overall_status,
                updatedAt: r.updatedAt,
                result: parsed
            };
            if (r.scope === 'file' && r.attachment_id) {
                files[r.attachment_id] = entry;
            } else if (r.scope === 'ilo') {
                ilo[r.ilo_id] = entry;
            }
        }
        return res.json({ ilo, files });
    } catch (err) {
        console.error('[TOS AI] fetch alignment-results error:', err);
        return res.status(500).json({ error: 'Failed to load alignment results' });
    }
});

/**
 * POST /api/ai/check-alignment
 * Two-tier, aggregate 6-Category Constructive Alignment Check.
 * - fileOnly=true: evaluates a single uploaded file and saves its cached result.
 * - fileOnly=false: evaluates built items separately + each attached file separately (reusing cached file checks),
 *   then aggregates with worst-status-wins + deterministic Scoring/COAEP/Bloom guards so one bad file can NEVER hide.
 */
router.post('/check-alignment', async (req, res) => {
    try {
        const {
            pcOfferingId = null,
            courseCode = '',
            courseName = '',
            examPeriod = 'Midterm',
            co = 'CO1',
            coDescription = '',
            ilo = 'ILO1',
            iloId = null,
            iloDescription = '',
            topics = [],
            assessmentTool = '',
            allowedCognitiveLevels = ['Remembering', 'Understanding'],
            targetPoints = 0,
            items = [],
            attachmentIds = [],
            fileOnly = false,
            contentHash = '',
            forceRefresh = false
        } = req.body || {};

        const toolInfo = classifyAssessmentTool(assessmentTool, ilo);
        const allowedLevels = Array.isArray(allowedCognitiveLevels) && allowedCognitiveLevels.length > 0
            ? allowedCognitiveLevels
            : ['Remembering', 'Understanding'];
        const topicLines = normalizeTopicsText(topics);
        const safeItems = Array.isArray(items) ? items : [];
        const numericIds = Array.isArray(attachmentIds)
            ? attachmentIds.map(Number).filter(n => Number.isInteger(n) && n > 0)
            : [];
        const atts = numericIds.length > 0
            ? await db.TosIloAttachment.findAll({ where: { id: numericIds } })
            : [];

        const evalCtx = {
            courseCode,
            courseName,
            co,
            coDescription,
            ilo,
            iloDescription,
            topicLines,
            referenceBlock: buildAuditReferenceBlock(await loadTosReferenceContext({ iloId, pcOfferingId })),
            toolInfo,
            allowedLevels,
            targetPoints
        };

        // --- SINGLE-FILE CHECK MODE ---
        if (fileOnly && atts.length > 0) {
            const att = atts[0];
            const fHash = contentHash || computeFileHash(att, { ilo, iloDescription, assessmentTool, targetPoints });
            const fileResult = await evaluateSingleFileWithAi({ ...evalCtx, att });
            const checkedAt = new Date().toISOString();
            const enriched = { ...fileResult, contentHash: fHash, checkedAt };

            await upsertAlignmentResult({
                pcOfferingId,
                examPeriod,
                iloId: iloId || (att.ilo_id || att.iloId),
                scope: 'file',
                attachmentId: att.id,
                contentHash: fHash,
                result: enriched
            }).catch(e => console.error('[TOS AI] save file alignment failed:', e.message));

            return res.json(enriched);
        }

        // --- AGGREGATE ILO-WIDE CHECK MODE ---
        const builderItems = safeItems.filter(i => i.source === 'builder');
        const subResults = [];
        const fileResultsById = {};

        // 1. Check built items (if any) in isolation — never dilute with file point-row labels
        if (builderItems.length > 0) {
            const bRes = await evaluateBuiltItemsWithAi({ ...evalCtx, builderItems });
            subResults.push({ label: 'Built items', result: bRes });
        }

        // 2. Check each uploaded file individually (reusing saved DB result when hash matches & !forceRefresh)
        for (const att of atts) {
            const fHash = computeFileHash(att, { ilo, iloDescription, assessmentTool, targetPoints });
            let fRes = null;
            if (!forceRefresh && pcOfferingId) {
                const cached = await db.TosAlignmentResult.findOne({
                    where: {
                        pc_offering_id: Number(pcOfferingId),
                        exam_period: normalizeExamPeriod(examPeriod || 'Midterm'),
                        scope: 'file',
                        attachment_id: att.id
                    }
                });
                if (cached && cached.content_hash === fHash) {
                    try { fRes = JSON.parse(cached.result_json); } catch { fRes = null; }
                }
            }
            if (!fRes) {
                fRes = await evaluateSingleFileWithAi({ ...evalCtx, att });
                const enrichedFile = { ...fRes, contentHash: fHash, checkedAt: new Date().toISOString() };
                fRes = enrichedFile;
                await upsertAlignmentResult({
                pcOfferingId,
                    examPeriod,
                    iloId: iloId || (att.ilo_id || att.iloId),
                    scope: 'file',
                    attachmentId: att.id,
                    contentHash: fHash,
                    result: enrichedFile
                }).catch(e => console.error('[TOS AI] save file alignment failed:', e.message));
            }
            fileResultsById[att.id] = fRes;
            subResults.push({ label: att.filename, result: fRes });
        }

        // Empty ILO (nothing built and no files uploaded)
        if (subResults.length === 0) {
            const emptyRes = {
                demoMode: false,
                model: 'local-check',
                parsedFiles: [],
                overallStatus: 'warning',
                summary: 'No questions, tasks, or files added yet.',
                categories: { co: 'warning', ilo: 'warning', topics: 'warning', coaep: 'aligned', bloom: 'aligned', scoring: 'warning' },
                categoryNotes: {
                    co: 'Add questions/tasks or upload a file to evaluate CO alignment.',
                    ilo: 'Add questions/tasks or upload a file to evaluate ILO alignment.',
                    topics: 'No content to verify against syllabus topics yet.',
                    coaep: `Expected format: ${toolInfo.toolName}.`,
                    bloom: `Allowed levels: ${allowedLevels.join(', ')}.`,
                    scoring: `0 / ${targetPoints} pts allocated.`
                },
                coaepCheck: { status: 'aligned', message: `Expected format: ${toolInfo.toolName}.` },
                findings: [],
                checkedAt: new Date().toISOString(),
                contentHash
            };
            return res.json(emptyRes);
        }

        // 3. Aggregate subResults using worst-status-wins per category
        const aggCategories = {};
        const aggNotes = {};
        const aggFindings = [];
        const aggParsedFiles = [];
        let anyDemo = false;
        let modelUsed = 'gemini';

        for (const c of CATEGORIES) {
            let worst = 'aligned';
            let note = '';
            for (const { result } of subResults) {
                const st = normalizeStatus(result.categories?.[c]);
                const candNote = result.categoryNotes?.[c] || '';
                if ((STATUS_RANK[st] ?? 0) > (STATUS_RANK[worst] ?? 0)) {
                    worst = st;
                    note = candNote;
                } else if (!note && candNote) {
                    note = candNote;
                }
            }
            aggCategories[c] = worst;
            aggNotes[c] = note;
        }

        for (const { result } of subResults) {
            if (result.demoMode) anyDemo = true;
            if (result.model && result.model !== 'heuristic-fallback') modelUsed = result.model;
            if (Array.isArray(result.parsedFiles)) aggParsedFiles.push(...result.parsedFiles);
            if (Array.isArray(result.findings)) aggFindings.push(...result.findings);
        }

        const worstSub = subResults.reduce((acc, cur) =>
            (STATUS_RANK[normalizeStatus(cur.result.overallStatus)] ?? 0) > (STATUS_RANK[normalizeStatus(acc.result.overallStatus)] ?? 0)
                ? cur
                : acc
        , subResults[0]);

        const baseAgg = {
            demoMode: anyDemo && subResults.every(s => s.result.demoMode),
            model: modelUsed,
            parsedFiles: aggParsedFiles,
            overallStatus: worstStatus(...Object.values(aggCategories)),
            summary: worstSub.result.summary || 'Alignment check completed.',
            categories: aggCategories,
            categoryNotes: normalizeCategoryNotes(aggNotes, aggCategories, aggFindings, toolInfo),
            findings: aggFindings.slice(0, 6),
            fileResults: fileResultsById
        };

        // 4. Apply deterministic guards (Scoring, COAEP, Bloom tags) so AI can never rubber-stamp violations
        const guarded = applyDeterministicGuards({
            result: baseAgg,
            ilo,
            toolInfo,
            allowedLevels,
            targetPoints,
            allItems: safeItems,
            attachments: atts
        });

        const finalResult = {
            ...guarded,
            contentHash,
            checkedAt: new Date().toISOString()
        };

        await upsertAlignmentResult({
                pcOfferingId,
            examPeriod,
            iloId: iloId || (atts[0]?.ilo_id || atts[0]?.iloId),
            scope: 'ilo',
            attachmentId: null,
            contentHash,
            result: finalResult
        }).catch(e => console.error('[TOS AI] save ilo alignment failed:', e.message));

        return res.json(finalResult);
    } catch (err) {
        console.error('[TOS AI] check-alignment error:', err);
        res.status(500).json({ error: 'Failed to analyze alignment' });
    }
});

/**
 * POST /api/ai/check-tos-alignment
 * Single-call pre-submit advisory alignment check across all ILOs in a TOS using the 6 categories.
 */
router.post('/check-tos-alignment', async (req, res) => {
    try {
        const {
            pcOfferingId = null,
            courseCode = '',
            courseName = '',
            examPeriod = 'Midterm',
            ilos = []
        } = req.body || {};

        const safeIlos = Array.isArray(ilos) ? ilos : [];
        if (safeIlos.length === 0) {
            return res.json({ demoMode: false, overallStatus: 'aligned', summary: 'No ILOs to check.', results: [] });
        }

        const iloBlocks = [];
        const refBlockCache = new Map();
        let anyRefs = false;
        for (const entry of safeIlos) {
            const toolInfo = classifyAssessmentTool(entry.assessmentTool, entry.ilo);
            const topicText = normalizeTopicsText(entry.topics || []).join('; ');
            const refKey = `${entry.iloId || ''}|${entry.coId || ''}`;
            if (!refBlockCache.has(refKey)) {
                const ctx = await loadTosReferenceContext({ iloId: entry.iloId, coId: entry.coId, pcOfferingId });
                refBlockCache.set(refKey, buildAuditReferenceBlock(ctx, { maxEntries: 10, indent: '  ' }));
            }
            const refLines = refBlockCache.get(refKey);
            if (refLines) anyRefs = true;
            const itemLines = (entry.items || []).map(it => {
                if (it.source === 'builder') {
                    const d = it.details || {};
                    if (it.itemType === 'non_objective_task' || it.itemType === 'rubric_criterion') {
                        const sm = d.scoringMethod || 'analytic';
                        const scoringInfo = d.rubricRef
                            ? 'shared rubric'
                            : sm === 'holistic'
                                ? `holistic rubric (${(d.holisticLevels || []).length} levels)`
                                : sm === 'rubric_file'
                                    ? 'rubric file attached'
                                    : sm === 'points_guide'
                                        ? (d.answerGuide ? 'points + answer guide' : 'points only')
                                        : `analytic rubric (${(d.criteria || []).map(c => `${c.name} ${c.points}pts`).join(', ')})`;
                        return `  - [In-App Task${d.title ? `: ${truncateWords(d.title, 45)}` : ''}] "${truncateWords(it.instruction || '(file instructions)', 120)}" (${it.points || 0} pts, ${it.cognitiveLevel || 'None'}, ${scoringInfo})`;
                    }
                    if (it.itemType === 'matching') {
                        const pSummary = (d.pairs || []).slice(0, 4).map(p => `${p.prompt} -> ${p.answer}`).join('; ');
                        return `  - [In-App Matching] "${truncateWords(it.instruction || '', 80)}" [${truncateWords(pSummary, 110)}] (${it.points || 0} pts, ${it.cognitiveLevel || 'None'})`;
                    }
                    if (it.itemType === 'enumeration') {
                        return `  - [In-App Enumeration] "${truncateWords(it.instruction || '', 90)}" [Answers: ${truncateWords((d.answers || []).join(', '), 80)}] (${it.points || 0} pts, ${it.cognitiveLevel || 'None'})`;
                    }
                    return `  - [In-App ${it.itemType || 'question'}${d.tfModified ? '/modified' : ''}] "${truncateWords(it.instruction || '', 110)}" (${it.points || 0} pts, ${it.cognitiveLevel || 'None'})`;
                }
                return `  - [Uploaded File Section Summary] "${truncateWords(it.instruction || '', 80)}" (${it.points || 0} pts, tagged ${it.cognitiveLevel || 'None'})`;
            });
            const fileLines = [];
            if (Array.isArray(entry.attachmentIds) && entry.attachmentIds.length > 0) {
                const numericIds = entry.attachmentIds.map(Number).filter(n => Number.isInteger(n) && n > 0);
                if (numericIds.length > 0) {
                    const atts = await db.TosIloAttachment.findAll({ where: { id: numericIds } });
                    for (const att of atts) {
                        const parsed = parseUploadedFile(path.join(uploadDir, att.filepath), att.filename);
                        const excerpt = parsed.extractedText ? ` — "${truncateWords(parsed.extractedText, 220)}"` : ' (attached PDF/document)';
                        fileLines.push(`  - File (${att.role || 'assessment'}): ${att.filename}${excerpt}`);
                    }
                }
            }
            iloBlocks.push(
                `${entry.co} · ${entry.ilo} (Allowed Bloom's: ${(entry.allowedCognitiveLevels || []).join(', ')}; COAEP Format: "${toolInfo.toolName}" [${toolInfo.shortLabel}])\n`
                + (entry.coDescription ? `  CO: "${truncateWords(entry.coDescription, 130)}"\n` : '')
                + `  ILO: "${truncateWords(entry.iloDescription || '', 140)}"\n`
                + (topicText ? `  CO Topics: ${truncateWords(topicText, 180)}\n` : '')
                + (refLines ? `${refLines}\n` : '')
                + (itemLines.length ? itemLines.join('\n') + '\n' : '')
                + (fileLines.length ? fileLines.join('\n') + '\n' : '')
            );
        }

        const prompt = `You are reviewing a ${examPeriod} Table of Specifications (TOS) for ${courseCode} - ${courseName || 'University Course'} before submission. Evaluate each ILO across 6 pillars: co, ilo, topics, coaep, bloom, scoring.

IMPORTANT FAIRNESS & CLARITY RULES:
- [Uploaded File Section Summary] lines are brief labels summarizing sections inside an attached exam/rubric PDF (the full questions/criteria live inside the PDF). Do NOT flag a section summary just because it is brief or lacks full question wording — ONLY flag it if the section's topic, format, or Bloom's tag clearly contradicts the ILO, CO, or COAEP!
- CRITICAL COMPLETENESS RULE: For [In-App ...] questions and tasks, inspect instructions carefully. If ANY in-app instruction is cut off mid-sentence/mid-word, incomplete, or too vague for a student to answer, you MUST mark that ILO as "mismatch", include "ilo" in "flaggedCategories", and explain which item is incomplete. NEVER rubber-stamp truncated in-app items as "aligned".
- Do NOT flag or comment on total ILO point allocation sums (already verified before submit). For "scoring", check only whether individual point weights look unreasonable.
- Write clear, plain-English "note" explanations (1 sentence, <= 22 words) that an instructor can immediately understand: state specifically WHAT looks misaligned and WHY, or if aligned, confirm clearly why it passes. Never use vague jargon.
- Only include categories in "flaggedCategories" if status is "warning" or "mismatch" (empty [] when aligned).${anyRefs ? `
- For "topics", also check that in-app content is consistent with the matching chapters of the listed Course References (flag content that contradicts them or is clearly outside them).` : ''}

TOS ITEMS TO REVIEW:
${iloBlocks.join('\n')}

Return strictly valid JSON:
{
  "overallStatus": "aligned | warning | mismatch",
  "summary": "1 clear sentence summarizing overall alignment (<= 16 words).",
  "results": [
    {
      "co": "CO1",
      "ilo": "ILO1",
      "status": "aligned | warning | mismatch",
      "flaggedCategories": [],
      "note": "Clear, plain-English explanation (<= 22 words)."
    }
  ]
}`;

        const aiResp = await callGeminiJson([{ text: prompt }], { temperature: 0.25 });

        const persistTosCheckResults = async (finalResults, modelUsed) => {
            if (!pcOfferingId || !Array.isArray(finalResults)) return;
            for (const r of finalResults) {
                const matchedEntry = safeIlos.find(e => e.co === r.co && e.ilo === r.ilo);
                const numericIloId = Number(matchedEntry?.iloId);
                if (!Number.isInteger(numericIloId) || numericIloId <= 0) continue;
                const flaggedSet = new Set(Array.isArray(r.flaggedCategories) ? r.flaggedCategories : []);
                const categories = {};
                const categoryNotes = {};
                CATEGORIES.forEach(cat => {
                    categories[cat] = flaggedSet.has(cat) ? (r.status === 'mismatch' ? 'mismatch' : 'warning') : 'aligned';
                    categoryNotes[cat] = flaggedSet.has(cat)
                        ? (r.note || 'Flagged during pre-submission alignment check.')
                        : 'Passed pre-submission alignment check.';
                });
                const findings = r.status !== 'aligned'
                    ? [{
                        category: r.flaggedCategories?.[0] || 'ilo',
                        severity: r.status === 'mismatch' ? 'mismatch' : 'warning',
                        message: r.note || 'Review alignment note before approval.'
                    }]
                    : [];
                await upsertAlignmentResult({
                pcOfferingId,
                    examPeriod,
                    iloId: numericIloId,
                    scope: 'ilo',
                    contentHash: 'pre-submit',
                    result: {
                        model: modelUsed,
                        source: 'pre-submit',
                        overallStatus: r.status,
                        summary: r.note || (r.status === 'aligned' ? 'Aligned across all 6 categories.' : 'Advisory alignment note from pre-submission check.'),
                        categories,
                        categoryNotes,
                        findings
                    }
                }).catch(() => {});
            }
        };

        if (aiResp.ok && aiResp.data && Array.isArray(aiResp.data.results)) {
            const normalizedResults = aiResp.data.results.map(r => {
                const coVal = cleanText(r.co || '');
                const iloVal = cleanText(r.ilo || '');
                let status = normalizeStatus(r.status);
                const flagged = Array.isArray(r.flaggedCategories)
                    ? r.flaggedCategories.map(c => normalizeCategory(c)).filter((v, i, a) => a.indexOf(v) === i)
                    : [];
                let note = cleanText(r.note || '');

                const matchedEntry = safeIlos.find(e => e.co === coVal && e.ilo === iloVal);
                const builderList = (matchedEntry?.items || []).filter(i => i.source === 'builder');
                let bIdx = 0;
                for (const b of builderList) {
                    bIdx += 1;
                    const inc = detectIncompleteInstruction(b);
                    if (inc) {
                        const lbl = (b.itemType === 'non_objective_task' || b.itemType === 'rubric_criterion') ? `Task ${bIdx}` : `Q${bIdx}`;
                        status = 'mismatch';
                        if (!flagged.includes('ilo')) flagged.push('ilo');
                        note = `${lbl}: ${inc}`;
                        break;
                    }
                }
                return { co: coVal, ilo: iloVal, status, flaggedCategories: flagged, note };
            });
            const derivedOverall = worstStatus(
                normalizeStatus(aiResp.data.overallStatus),
                ...normalizedResults.map(r => r.status)
            );
            await persistTosCheckResults(normalizedResults, aiResp.model);
            return res.json({
                demoMode: false,
                model: aiResp.model,
                overallStatus: derivedOverall,
                summary: derivedOverall === 'aligned'
                    ? cleanText(aiResp.data.summary || 'Pre-submit alignment check complete.')
                    : 'One or more ILOs have alignment or completeness issues to review.',
                results: normalizedResults
            });
        }

        const results = safeIlos.map(entry => {
            const toolInfo = classifyAssessmentTool(entry.assessmentTool, entry.ilo);
            const r = runFallbackAlignmentCheck({
                ilo: entry.ilo,
                toolInfo,
                targetPoints: entry.targetPoints || 0,
                items: entry.items || [],
                files: (entry.attachmentIds || []).map(id => ({ id, filename: 'Uploaded file' }))
            });
            const flagged = CATEGORIES.filter(c => r.categories[c] !== 'aligned');
            return {
                co: entry.co,
                ilo: entry.ilo,
                status: r.overallStatus,
                flaggedCategories: flagged,
                note: r.findings[0]?.message || 'Aligned across all 6 categories.'
            };
        });
        await persistTosCheckResults(results, 'heuristic-fallback');
        const anyMismatch = results.some(r => r.status === 'mismatch');
        const anyWarn = results.some(r => r.status === 'warning');
        return res.json({
            demoMode: true,
            model: 'heuristic-fallback',
            overallStatus: anyMismatch ? 'mismatch' : anyWarn ? 'warning' : 'aligned',
            summary: anyMismatch || anyWarn
                ? 'Some ILOs have advisory alignment notes.'
                : 'All ILOs passed the 6-category alignment check.',
            results
        });
    } catch (err) {
        console.error('[TOS AI] check-tos-alignment error:', err);
        res.status(500).json({ error: 'Failed to run pre-submit alignment check' });
    }
});

module.exports = router;
