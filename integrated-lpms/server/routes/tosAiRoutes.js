'use strict';
const { Router } = require('express');
const path = require('path');
const crypto = require('crypto');
const { GoogleGenAI } = require('@google/genai');
const db = require('../models');
const { ALL_OBJECTIVE_TYPES, isOpenEndedItemType } = require('../utils/tos/assessmentTool');
const { parseUploadedFile } = require('../utils/tos/fileParser');
const { normalizeExamPeriod, loadOfferingTosRecord, canUserAccessOfferingTos } = require('../services/tos/tosService');
const {
    loadTosReferenceContext,
    hasReferences,
    buildSuggestReferenceBlock,
    buildAuditReferenceBlock,
    resolveItemSource,
    scrubSourceMentions
} = require('../services/tos/tosReferenceContext');
const { extractJsonObjectFromText, sanitizeLogMessage } = require('../services/aiProviderService');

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

const DEFAULT_GEMINI_MODELS = [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash'
];

function getTosGeminiModels() {
    const raw = [
        ...String(process.env.TOS_GEMINI_MODELS || '').split(','),
        ...DEFAULT_GEMINI_MODELS
    ]
        .map(m => String(m || '').trim())
        .filter(Boolean);
    return [...new Set(raw)];
}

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
    if (it.modeBucket === 'output' || it.itemType === 'output_criterion') return null;
    const d = it.details || {};
    const isTask = isOpenEndedItemType(it.itemType);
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

    if (/[,;\-–—/(\[{]$/.test(text) || /\.{2,}$/.test(text)) {
        return 'Instruction ends mid-sentence and appears cut off.';
    }

    const openParens = (text.match(/\(/g) || []).length;
    const closeParens = (text.match(/\)/g) || []).length;
    const dblQuotes = (text.match(/"/g) || []).length;
    if (openParens > closeParens || dblQuotes % 2 === 1) {
        return 'Instruction has unclosed quotes or parentheses and appears cut off.';
    }

    if (!/[.?!:]$/.test(text)) {
        const lastRaw = words[words.length - 1] || '';
        const lastClean = lastRaw.toLowerCase().replace(/[^a-z]/g, '');
        if (lastClean && DANGLING_END_WORDS.has(lastClean)) {
            return `Instruction ends abruptly with "${lastRaw}" and appears cut off.`;
        }
        if (lastRaw.length === 1 && /^[a-z]$/.test(lastRaw) && !/^(x|y|z|n|k|i|j|m|p|q|r|t|v)$/i.test(lastRaw)) {
            return `Instruction ends abruptly with "${lastRaw}" and appears cut off.`;
        }
    }

    return null;
}

const BLOOM_ORDER = ['Remembering', 'Understanding', 'Applying', 'Analyzing', 'Evaluating', 'Creating'];
const CATEGORIES = ['co', 'ilo', 'topics', 'bloom', 'scoring'];

const BLOOM_DEFINITIONS = {
    Remembering: 'Recall facts, terms, basic concepts, or definitions (verbs: define, list, identify, state, recall, name).',
    Understanding: 'Explain ideas, summarize, classify, compare, or interpret concepts (verbs: explain, describe, summarize, distinguish, classify).',
    Applying: 'Use learned procedures, rules, or concepts in a new or concrete scenario (verbs: apply, solve, compute, implement, trace, demonstrate, configure).',
    Analyzing: 'Break down information, debug, diagnose root causes, examine relationships, or contrast trade-offs (verbs: analyze, debug, diagnose, differentiate, examine).',
    Evaluating: 'Critique, justify decisions, audit against criteria, or defend a recommendation (verbs: evaluate, critique, justify, judge, assess, recommend).',
    Creating: 'Design, architect, formulate, prototype, or synthesize a new artifact or solution (verbs: design, create, develop, formulate, propose, architect).'
};

const BLOOM_VERBS = {
    Remembering: ['define', 'list', 'enumerate', 'name', 'identify', 'recall', 'state', 'label', 'match', 'memorize', 'recognize', 'recognise', 'recite', 'specify', 'cite', 'what is', 'who is', 'which of the following defines'],
    Understanding: ['explain', 'describe', 'summarize', 'summarise', 'classify', 'categorize', 'categorise', 'paraphrase', 'discuss', 'interpret', 'illustrate', 'compare', 'contrast', 'distinguish', 'differentiate', 'outline', 'restate'],
    Applying: ['apply', 'implement', 'solve', 'demonstrate', 'calculate', 'compute', 'execute', 'use', 'employ', 'utilize', 'construct', 'trace', 'configure', 'write a', 'build', 'adapt', 'modify', 'deploy'],
    Analyzing: ['analyze', 'analyse', 'differentiate', 'distinguish between', 'examine', 'debug', 'diagnose', 'deconstruct', 'compare and contrast', 'investigate', 'troubleshoot', 'deduce', 'infer', 'dissect'],
    Evaluating: ['evaluate', 'critique', 'criticize', 'justify', 'assess', 'judge', 'recommend', 'defend', 'prioritize', 'argue', 'appraise', 'validate', 'verify', 'audit', 'review'],
    Creating: ['create', 'design', 'develop', 'architect', 'formulate', 'propose', 'synthesize', 'synthesise', 'prototype', 'compose', 'invent', 'produce', 'engineer', 'assemble', 'wireframe']
};

const PURE_OBJECTIVE_TYPES = ['multiple_choice', 'true_false', 'identification', 'matching', 'enumeration'];

const BLOOM_AUTHORING_RULES = {
    Remembering: 'Test direct recall of terms, definitions, syntax, or core facts.',
    Understanding: 'Test conceptual comprehension (explain why/how, classify an example, interpret meaning, or distinguish concepts) — avoid verbatim textbook definition recall.',
    Applying: 'MUST include a concrete mini-scenario, sample input/data, or short 2–5 line code/config snippet where the student applies a procedure/rule to determine an output or solution. NEVER write pure recall stems ("What is...", "Which defines...", "Which term refers to...").',
    Analyzing: 'MUST present a concrete diagnostic scenario, buggy/failing snippet, error behavior, or contrasting design pair and ask the student to diagnose the root cause, spot a flaw/bottleneck, trace why it fails, or differentiate trade-offs. STRICTLY FORBID recall/definition stems ("What is...", "Which of the following defines/describes/refers to...", "Define...", "List...", "What does X stand for?").',
    Evaluating: 'MUST present a concrete technical decision, option set, or criteria-based case and ask the student to judge which choice is best justified, identify the strongest critique, or audit compliance against constraints. STRICTLY FORBID recall/definition stems.',
    Creating: 'MUST ask the student to propose, synthesize, compose, or choose the best original design/formulation for a stated set of constraints. STRICTLY FORBID recall/definition stems.'
};

function buildBloomAuthoringBlock(targetLevels, { isRubric = false, isEssay = false } = {}) {
    const lvls = Array.isArray(targetLevels) && targetLevels.length > 0 ? targetLevels : ['Understanding'];
    const lines = lvls.map(l => `  - ${l}: ${BLOOM_AUTHORING_RULES[l] || BLOOM_DEFINITIONS[l] || ''}`);
    const hasHigherOrder = lvls.some(l => BLOOM_ORDER.indexOf(l) >= 2);
    const higherNote = hasHigherOrder
        ? (isRubric
            ? (isEssay
                ? '\n  - HIGHER-ORDER ESSAY CHECK: Frame each prompt around reasoning/diagnosis/trade-offs/justification for the target Bloom level — NEVER simple "Define X" recall prompts, and NEVER coding/diagramming tasks.'
                : '\n  - HIGHER-ORDER TASK CHECK: Require the exact cognitive verb of the target Bloom level inside a compact exam-sized scenario — NEVER simple recall prompts.')
            : '\n  - HIGHER-ORDER OBJECTIVE CHECK (CRITICAL): Every Applying/Analyzing/Evaluating/Creating objective question MUST embed a brief concrete scenario, short snippet/case, or trade-off comparison so the student cannot answer by mere memorization. NEVER output "What is X?" or "Which of the following defines X?" and tag it Analyzing/Evaluating!')
        : '';
    return `${lines.join('\n')}${higherNote}`;
}

const RECALL_STEM_RE = /^(?:what\s+(?:is|are|does|do)\s+(?:a|an|the)\b|what\s+does\s+[a-z0-9_-]{2,}\s+stand\s+for|which\s+of\s+the\s+following\s+(?:best\s+)?(?:defines?|is\s+(?:a|the)\s+definition|refers?\s+to|stands?\s+for|is\s+known\s+as|is\s+used\s+to\s+define)|define\b|list\s+(?:the\s+)?\d*\s*(?:types?|kinds?|examples?|steps?|characteristics?)|name\s+(?:the|a|an)\b|state\s+the\s+definition|identify\s+the\s+term\b|who\s+(?:created|invented|developed)\b)/i;

const HIGHER_ORDER_SIGNAL_RE = /(?:\n|\b(?:scenario|given|suppose|assume|consider|imagine|debug|diagnos\w*|root\s+cause|flaw|bug|error|fail(?:s|ed|ing)?|bottleneck|trade-?off|compared?\s+(?:to|with)|contrast|instead\s+of|why\s+(?:does|did|would|is|are)|most\s+likely\s+cause|best\s+justif\w*|critique|evaluat\w*|audit|violat\w*|refactor|output\s+of|trace|when\s+(?:a|an|the|your|you)|if\s+(?:a|an|the|your|you)|snippet|following\s+(?:code|query|api|log|design|architecture|case|excerpt)|which\s+(?:change|fix|modification|approach|design|strategy)\s+(?:best|would|should))\b)/i;

const ESSAY_TASK_DRIFT_RE = /\b(?:write\s+(?:a|an|the)?\s*(?:code|function|method|script|program|class|component|sql|query|endpoint|route|pseudocode|html|css|jsx|react|flutter)|implement\s+(?:a|an|the)?\s*(?:function|method|component|endpoint|api|class|feature|module|widget)|draw\s+(?:a|an|the)?\s*(?:diagram|erd|flowchart|wireframe|schema|uml|architecture)|sketch\s+(?:a|an|the)?\s*(?:diagram|erd|flowchart|wireframe|schema|ui|layout)|create\s+(?:a|an|the)?\s*(?:wireframe|erd|flowchart|sql\s+table|database\s+schema|code\s+snippet)|debug\s+and\s+rewrite\s+the\s+code)\b/i;

function detectSuggestedItemIssues(item, { targetLevels = [], isRubric = false, isEssay = false, rawLevel = '', tfModified = false } = {}) {
    const issues = [];
    const inst = cleanMultiline(item?.instruction || '');
    const flatInst = cleanText(inst);

    const incompleteMsg = detectIncompleteInstruction({ ...item, source: 'builder' });
    if (incompleteMsg) issues.push(incompleteMsg);

    const cleanRawLvl = cleanText(rawLevel || '');
    if (cleanRawLvl && targetLevels.length > 0 && !targetLevels.includes(cleanRawLvl)) {
        issues.push(`Original model tagged this as "${cleanRawLvl}" instead of [${targetLevels.join(', ')}]; rewrite the stem so it genuinely requires ${item.cognitiveLevel}.`);
    }

    const lvlIdx = BLOOM_ORDER.indexOf(item?.cognitiveLevel || '');
    if (lvlIdx >= 2 && flatInst) {
        if (RECALL_STEM_RE.test(flatInst)) {
            issues.push(`Uses a Remembering-level recall stem despite being tagged ${item.cognitiveLevel}; rewrite with a concrete scenario/case/snippet that genuinely tests ${item.cognitiveLevel}.`);
        } else if (!isRubric && lvlIdx >= 3 && item?.itemType !== 'matching' && !HIGHER_ORDER_SIGNAL_RE.test(inst) && flatInst.length < 130) {
            issues.push(`Reads like a short recall/comprehension item instead of ${item.cognitiveLevel}; embed a brief concrete diagnostic scenario, error/code case, or trade-off comparison so the student genuinely performs ${item.cognitiveLevel}.`);
        }
    }

    if (isEssay && ESSAY_TASK_DRIFT_RE.test(flatInst)) {
        issues.push('This is an Essay question, not a coding/diagramming task; rewrite as a pure written-prose essay prompt (no coding, pseudocode, SQL, or drawing diagrams).');
    }

    if (
        item?.itemType === 'true_false' &&
        (item?.details?.tfModified || tfModified) &&
        String(item?.details?.answerKey || '').toLowerCase() === 'false' &&
        !cleanText(item?.details?.correction || '')
    ) {
        issues.push('Modified True/False item has answerKey "False" but is missing a concise "correction" stating the word/phrase that makes the statement true.');
    }

    return issues;
}

async function repairDriftedSuggestedItems({
    normalized,
    rawItems,
    targetLevels,
    isRubric,
    isEssay,
    safeScoringMethod,
    wantScale,
    scaleLabels,
    courseCode,
    courseName,
    co,
    ilo,
    iloDescription,
    topicLines,
    refBlock,
    tfModified,
    safePtsPerItem,
    perItemPts
}) {
    const flagged = [];
    normalized.forEach((item, idx) => {
        const rawLevel = rawItems?.[idx]?.cognitiveLevel || '';
        const issues = detectSuggestedItemIssues(item, { targetLevels, isRubric, isEssay, rawLevel, tfModified });
        if (issues.length > 0) {
            flagged.push({ index: idx, item, issues });
        }
    });

    if (flagged.length === 0) return normalized;

    const repairSpecLines = flagged.map(({ index, item, issues }) => {
        const summary = {
            index,
            itemType: item.itemType,
            targetCognitiveLevel: item.cognitiveLevel,
            points: item.points,
            currentInstruction: item.instruction,
            ...(item.details?.choices ? { currentChoices: item.details.choices, currentAnswerKey: item.details.answerKey } : {}),
            ...(item.details?.answerGuide ? { currentAnswerGuide: item.details.answerGuide } : {}),
            ...(item.details?.criteria ? { currentCriteriaCount: item.details.criteria.length } : {})
        };
        return `Item #${index}:\n  Current: ${JSON.stringify(summary)}\n  Problems to fix: ${issues.join(' | ')}`;
    }).join('\n\n');

    const formatRule = isEssay
        ? `ESSAY FORMAT (STRICT): Rewrite into pure written-prose essay question(s) answerable in ${perItemPts <= 5 ? '1 short paragraph (3–5 sentences)' : perItemPts <= 10 ? '1–2 concise paragraphs' : '2–3 structured paragraphs'}. NO coding, NO pseudocode, NO diagrams/ERDs/wireframes.`
        : isRubric
            ? `WRITTEN EXAM TASK FORMAT (STRICT): Keep proportional to ${perItemPts} pts (${perItemPts <= 10 ? '7–10 min max, 1 focused deliverable or at most 2 short steps' : '10–20 min, max 2 concise parts'}). Test ONE focused slice of the ILO.`
            : `OBJECTIVE ITEM FORMAT (STRICT): Keep each item's exact "itemType" and "points". For Applying/Analyzing/Evaluating/Creating, include a brief, self-contained 1–3 sentence concrete scenario, buggy snippet, or comparison case so the student genuinely applies/analyzes/evaluates — NEVER a "What is..." or "Which defines..." recall question! For multiple_choice, include 4 plausible choices and accurate "answerKey" (A/B/C/D).`;

    const repairPrompt = `You are a strict university assessment QA editor repairing specific TOS items so they pass an academic Bloom's alignment audit on the first try.

COURSE & ILO CONTEXT:
- Course: ${courseCode} - ${courseName || 'University Course'}
- ${co} / ${ilo}: "${iloDescription || 'Learning outcome'}"
- Relevant Topics: ${topicLines.slice(0, 5).join('; ') || 'Core course topics'}
${refBlock ? `\n${refBlock}\n` : ''}
BLOOM'S AUTHORING RULES:
${buildBloomAuthoringBlock(targetLevels, { isRubric, isEssay })}

${formatRule}

ITEMS TO REWRITE (keep each item's exact "index", "itemType", "points", and "cognitiveLevel"):
${repairSpecLines}

Return strictly valid JSON with ONLY the repaired items:
{
  "repairs": [
    {
      "index": ${flagged[0].index},
      "itemType": "${flagged[0].item.itemType}",
      "cognitiveLevel": "${flagged[0].item.cognitiveLevel}",
      "instruction": "Rewritten complete, self-contained item text",
      "details": {}
    }
  ]
}`;

    const repairResp = await callGeminiJson([{ text: repairPrompt }], { temperature: 0.3 });
    if (!repairResp.ok || !Array.isArray(repairResp.data?.repairs) || repairResp.data.repairs.length === 0) {
        return normalized;
    }

    const updated = [...normalized];
    for (const rep of repairResp.data.repairs) {
        const idx = Number(rep?.index);
        if (!Number.isInteger(idx) || idx < 0 || idx >= updated.length) continue;
        const orig = updated[idx];
        const nextInst = stripPlaceholderMultiline(rep.instruction || '');
        if (!nextInst || detectIncompleteInstruction({ ...orig, instruction: nextInst, source: 'builder' })) continue;

        const nextDetails = { ...(orig.details || {}) };
        if (orig.itemType === 'multiple_choice' && Array.isArray(rep.details?.choices) && rep.details.choices.length >= 2) {
            const choices = rep.details.choices.map(c => stripPlaceholder(c).replace(/^[A-F][.)]\s*/i, '')).filter(Boolean).slice(0, 6);
            if (choices.length >= 2) {
                nextDetails.choices = choices;
                nextDetails.answerKey = resolveMcAnswerKey(rep, choices);
            }
        } else if (orig.itemType === 'true_false' && rep.details?.answerKey) {
            const isFalse = /^false$/i.test(cleanText(rep.details.answerKey));
            nextDetails.choices = ['True', 'False'];
            nextDetails.answerKey = isFalse ? 'False' : 'True';
            if (tfModified || nextDetails.tfModified) {
                nextDetails.tfModified = true;
                nextDetails.correction = isFalse ? stripPlaceholder(rep.details?.correction || nextDetails.correction || '') : '';
            }
        } else if (orig.itemType === 'identification' && (rep.details?.answerKey || Array.isArray(rep.details?.acceptedAnswers))) {
            const primary = stripPlaceholder(rep.details?.answerKey || (Array.isArray(rep.details?.acceptedAnswers) ? rep.details.acceptedAnswers[0] : ''));
            if (primary) {
                const accepted = Array.isArray(rep.details?.acceptedAnswers)
                    ? rep.details.acceptedAnswers.map(a => stripPlaceholder(a)).filter(Boolean)
                    : [primary];
                if (!accepted.some(a => a.toLowerCase() === primary.toLowerCase())) accepted.unshift(primary);
                nextDetails.answerKey = primary;
                nextDetails.acceptedAnswers = accepted;
            }
        } else if (orig.itemType === 'enumeration' && Array.isArray(rep.details?.answers) && rep.details.answers.length >= 2) {
            const answers = rep.details.answers.map(x => stripPlaceholder(x)).filter(Boolean);
            if (answers.length >= 2) {
                nextDetails.answers = answers;
                const ppa = Math.max(1, Math.min(5, Number(nextDetails.pointsPerAnswer) || safePtsPerItem || 1));
                nextDetails.pointsPerAnswer = ppa;
            }
        } else if (isRubric) {
            if (isEssay) nextDetails.title = '';
            else if (rep.details?.title) nextDetails.title = stripPlaceholder(rep.details.title, nextDetails.title || '');
            if (safeScoringMethod === 'points_guide' && rep.details?.answerGuide) {
                nextDetails.answerGuide = stripPlaceholderMultiline(rep.details.answerGuide, nextDetails.answerGuide || '');
            } else if (safeScoringMethod === 'analytic' && Array.isArray(rep.details?.criteria) && rep.details.criteria.length > 0) {
                const rawCrit = rep.details.criteria;
                const cSum = rawCrit.reduce((s, c) => s + (Number(c.points) || 0), 0);
                const cPts = (cSum === orig.points && rawCrit.every(c => Number(c.points) > 0))
                    ? rawCrit.map(c => Number(c.points))
                    : distributePoints(rawCrit.length, orig.points, 2);
                nextDetails.criteria = rawCrit.map((c, ci) => ({
                    name: stripPlaceholder(c.name, `Criterion ${ci + 1}`),
                    description: stripPlaceholder(c.description || ''),
                    points: cPts[ci],
                    levels: wantScale
                        ? scaleLabels.map((lbl, li) => ({
                            label: lbl,
                            desc: stripPlaceholder(c.levels?.[li]?.desc || '')
                        }))
                        : []
                }));
            }
        }

        updated[idx] = {
            ...orig,
            instruction: nextInst,
            details: nextDetails
        };
    }

    return updated;
}

const POSITIONAL_CHOICE_RE = /\b(?:all\s+of\s+the\s+above|none\s+of\s+the\s+above|both\s+[a-f]\s+and\s+[a-f]|options?\s+[a-f]|choices?\s+[a-f])\b/i;

function balanceMcqAnswerKeys(items = []) {
    if (!Array.isArray(items) || items.length < 3) return items;
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    const rotatable = [];
    const counts = new Map();

    items.forEach((it, idx) => {
        if (it?.itemType !== 'multiple_choice') return;
        const choices = Array.isArray(it.details?.choices) ? it.details.choices : [];
        if (choices.length < 3 || choices.some(c => POSITIONAL_CHOICE_RE.test(String(c || '')))) return;
        const key = String(it.details?.answerKey || 'A').toUpperCase();
        const keyIdx = letters.indexOf(key);
        if (keyIdx < 0 || keyIdx >= choices.length) return;
        rotatable.push({ idx, choices, keyIdx });
        counts.set(key, (counts.get(key) || 0) + 1);
    });

    if (rotatable.length < 3) return items;
    const maxSingle = Math.max(...counts.values());
    if (maxSingle <= Math.ceil(rotatable.length / 2)) return items;

    const updated = [...items];
    rotatable.forEach((entry, rIdx) => {
        const targetIdx = (rIdx + 1) % entry.choices.length;
        const shift = targetIdx - entry.keyIdx;
        if (shift === 0) return;
        const rotated = rotateChoices(entry.choices, entry.keyIdx, shift);
        const orig = updated[entry.idx];
        updated[entry.idx] = {
            ...orig,
            details: {
                ...(orig.details || {}),
                choices: rotated.choices,
                answerKey: rotated.answerKey
            }
        };
    });
    return updated;
}

const OUTPUT_LOW_BLOOM_LEAK_RE = /\b(?:implement(?:s|ed|ing)?|cod(?:e|es|ed|ing)|build(?:s|ing)?\s+(?:a|an|the)?\s*(?:app|application|system|module|component|feature|prototype|backend|back-end|frontend|front-end|widget|service)|develop(?:s|ed|ing)?\s+(?:a|an|the)?\s*(?:app|application|system|module|feature|prototype|code)|deploy(?:s|ed|ing)?|connect(?:s|ed|ing)?\s+to\s+(?:a|an|the)?\s*(?:cloud|backend|back-end|api|database|server)|apply(?:ing)?\s+(?:the\s+)?(?:flutter|react|widget|code|framework|architecture)|write\s+(?:a|an|the)?\s*(?:code|function|program|script|query)|defend(?:s|ed|ing)?\s+(?:the\s+)?(?:prototype|architecture|feasibility)|construct(?:s|ed|ing)?\s+(?:a|an|the)?\s*(?:app|application|system|prototype|widget|module))\b/i;

function detectOutputCriterionBloomIssues(crit, iloEntry) {
    const issues = [];
    const lvl = crit?.cognitiveLevel || '';
    const lvlIdx = BLOOM_ORDER.indexOf(lvl);
    const fullText = [
        crit?.name || '',
        crit?.description || '',
        ...(Array.isArray(crit?.levels) ? crit.levels.map(l => l?.desc || '') : [])
    ].join(' ');

    if (lvlIdx >= 0 && lvlIdx <= 1 && OUTPUT_LOW_BLOOM_LEAK_RE.test(fullText)) {
        issues.push(`Criterion is tagged "${lvl}" for ${crit.co} ${crit.ilo}, but its wording asks students to code/build/implement/connect a system (Applying/Creating level). Rewrite the criterion name, description, and scale descriptors so they strictly assess "${lvl}" (explaining, distinguishing, comparing, or interpreting concepts — zero coding, building, or backend connection).`);
    }
    if (lvlIdx >= 3 && RECALL_STEM_RE.test(cleanText(crit?.description || ''))) {
        issues.push(`Criterion is tagged "${lvl}" but reads like simple recall; rewrite to genuinely assess "${lvl}" against "${truncateWords(iloEntry?.iloDescription || '', 120)}".`);
    }
    return issues;
}

async function repairDriftedOutputCriteria({
    finalCriteria,
    safeIlos,
    wantScale,
    scaleLabels,
    courseCode,
    courseName,
    cleanOutputType,
    refBlock,
    scrubOut
}) {
    if (!Array.isArray(finalCriteria) || finalCriteria.length === 0) return finalCriteria;
    const iloByKey = new Map(safeIlos.map(e => [`${cleanText(e.co)}|${cleanText(e.ilo)}`, e]));
    const flagged = [];

    finalCriteria.forEach((crit, idx) => {
        const iloEntry = iloByKey.get(`${cleanText(crit.co)}|${cleanText(crit.ilo)}`);
        const issues = detectOutputCriterionBloomIssues(crit, iloEntry);
        if (issues.length > 0) {
            flagged.push({ index: idx, crit, iloEntry, issues });
        }
    });

    if (flagged.length === 0) return finalCriteria;

    const repairBlocks = flagged.map(({ index, crit, iloEntry, issues }) => (
        `Criterion #${index} (${crit.co} · ${crit.ilo}, Target: ${crit.points} pts, Required Bloom's: ${crit.cognitiveLevel}):\n`
        + `  ILO statement: "${cleanText(iloEntry?.iloDescription || '')}"\n`
        + `  Current: ${JSON.stringify({ name: crit.name, description: crit.description, ...(wantScale ? { levels: crit.levels } : {}) })}\n`
        + `  Fix required: ${issues.join(' | ')}`
    )).join('\n\n');

    const prompt = `You are a strict university OBE assessment QA editor repairing specific Output Rubric criteria so each criterion's wording and performance levels strictly match its required Bloom's Taxonomy level and ILO statement.

COURSE: ${courseCode} - ${courseName || 'University Course'}
OUTPUT FORMAT: "${cleanOutputType}"
${refBlock ? `\n${refBlock}\n` : ''}
RULES:
- For Remembering / Understanding criteria: assess explaining, distinguishing, comparing, or interpreting concepts (e.g., in an architecture rationale or written documentation section) — STRICTLY FORBID coding, building widgets/apps, implementing features, or connecting to cloud/backend services!
- For Applying / Analyzing / Evaluating / Creating criteria: use observable action wording matching that exact cognitive level.
${wantScale ? `- Include EXACTLY ${scaleLabels.length} levels using these exact labels in order: ${scaleLabels.join(', ')}.` : '- Return "levels": [].'}
- Plain educator language (no developer jargon like JSON/null/string/mapping).

CRITERIA TO REWRITE (keep exact "index"):
${repairBlocks}

Return strictly valid JSON:
{
  "repairs": [
    {
      "index": ${flagged[0].index},
      "name": "Rewritten Criterion Name",
      "description": "Rewritten observable quality strictly matching the required Bloom's level",
      "levels": ${wantScale ? `[{ "label": "${scaleLabels[0]}", "desc": "Concrete observable mastery descriptor" }]` : '[]'}
    }
  ]
}`;

    const repairResp = await callGeminiJson([{ text: prompt }], { temperature: 0.3 });
    if (!repairResp.ok || !Array.isArray(repairResp.data?.repairs) || repairResp.data.repairs.length === 0) {
        return finalCriteria;
    }

    const updated = [...finalCriteria];
    for (const rep of repairResp.data.repairs) {
        const idx = Number(rep?.index);
        if (!Number.isInteger(idx) || idx < 0 || idx >= updated.length) continue;
        const orig = updated[idx];
        const nextName = scrubOut(stripPlaceholder(rep.name, orig.name));
        const nextDesc = scrubOut(stripPlaceholder(rep.description, orig.description));
        let nextLevels = orig.levels;
        if (wantScale && Array.isArray(rep.levels) && rep.levels.length > 0) {
            const rawMap = new Map();
            rep.levels.forEach(l => {
                if (l?.label) rawMap.set(String(l.label).toLowerCase(), stripPlaceholder(l.desc || ''));
            });
            nextLevels = scaleLabels.map((lbl, li) => ({
                label: lbl,
                desc: scrubOut(rawMap.get(lbl.toLowerCase()) || stripPlaceholder(rep.levels?.[li]?.desc || '') || orig.levels?.[li]?.desc || '')
            }));
        }
        updated[idx] = {
            ...orig,
            name: nextName,
            description: nextDesc,
            levels: nextLevels
        };
    }
    return updated;
}

function cleanText(str = '') {
    return String(str || '').replace(/\s+/g, ' ').trim();
}

function decodeDisplayFilename(raw = '') {
    const s = String(raw || '');
    if (!s) return s;
    if (/[ÃÂâ]/.test(s)) {
        try {
            const fixed = Buffer.from(s, 'latin1').toString('utf8');
            if (fixed && !fixed.includes('\uFFFD')) return fixed;
        } catch { /* ignore */ }
    }
    return s;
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

function resolveMcAnswerKey(it, choices) {
    const validKeys = ['A', 'B', 'C', 'D', 'E', 'F'].slice(0, Math.max(2, choices.length));
    const candidates = [
        it?.details?.answerKey,
        it?.details?.answer_key,
        it?.details?.correctAnswer,
        it?.details?.correct_answer,
        it?.details?.correctOption,
        it?.answerKey,
        it?.answer_key,
        it?.correctAnswer,
        it?.correct_answer,
    ];

    for (const raw of candidates) {
        if (raw === undefined || raw === null || raw === '') continue;

        // Numeric index (supports 0-based or 1-based when unambiguously within range)
        if (typeof raw === 'number' && Number.isInteger(raw)) {
            if (raw >= 0 && raw < validKeys.length) return validKeys[raw];
            if (raw >= 1 && raw <= validKeys.length) return validKeys[raw - 1];
        }

        const txt = cleanText(String(raw));
        if (!txt) continue;
        const upper = txt.toUpperCase();

        // Exact letter ("A".."F")
        if (validKeys.includes(upper)) return upper;

        // Leading option letter like "B.", "B)", "Option B", "Choice C:", "(D)"
        const letterMatch = upper.match(/^(?:(?:OPTION|CHOICE|LETTER|ANSWER)\s+)?\(?([A-F])\)?(?:\s*[.):\-–—]\s*|\s*$)/);
        if (letterMatch && validKeys.includes(letterMatch[1])) {
            return letterMatch[1];
        }

        // Match against actual choice text (exact or normalized)
        const normTxt = txt.replace(/^[A-F]\s*[.):\-–—]\s*/i, '').trim().toLowerCase();
        if (normTxt) {
            const exactIdx = choices.findIndex((c) => cleanText(c).toLowerCase() === normTxt);
            if (exactIdx >= 0 && validKeys[exactIdx]) return validKeys[exactIdx];

            const partialIdx = choices.findIndex((c) => {
                const lc = cleanText(c).toLowerCase();
                return lc.length >= 4 && (lc.includes(normTxt) || normTxt.includes(lc));
            });
            if (partialIdx >= 0 && validKeys[partialIdx]) return validKeys[partialIdx];
        }
    }

    return validKeys[0] || 'A';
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

const TOS_GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const TOS_MISTRAL_CHAT_URL = 'https://api.mistral.ai/v1/chat/completions';

const DEFAULT_GROQ_MODELS = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'];
const DEFAULT_MISTRAL_MODELS = ['mistral-medium-latest', 'ministral-14b-latest', 'ministral-8b-latest'];

function isValidKey(raw) {
    const key = String(raw || '').trim();
    if (key.length < 12) return '';
    if (/^(your_|replace_|placeholder|changeme|none|null|undefined)/i.test(key)) return '';
    return key;
}

// TOS AI uses its own dedicated keys (TOS_GEMINI_API_KEY, TOS_GROQ_API_KEY, TOS_MISTRAL_API_KEY)
// so TOS never consumes Learning Plan's quota; falls back to shared keys only when TOS keys are blank.
function getTosGeminiKey() {
    const raw = isValidKey(process.env.TOS_GEMINI_API_KEY) || isValidKey(process.env.GEMINI_API_KEY);
    return raw && (raw.startsWith('AIza') || raw.startsWith('AQ.')) ? raw : null;
}

function getTosGroqKey() {
    return isValidKey(process.env.TOS_GROQ_API_KEY) || isValidKey(process.env.GROQ_API_KEY) || null;
}

function getTosMistralKey() {
    return isValidKey(process.env.TOS_MISTRAL_API_KEY) || isValidKey(process.env.MISTRAL_API_KEY) || null;
}

function getTosGroqModels() {
    const raw = [
        ...String(process.env.TOS_GROQ_MODELS || '').split(','),
        ...DEFAULT_GROQ_MODELS
    ].map(m => String(m || '').trim()).filter(Boolean);
    return [...new Set(raw)];
}

function getTosMistralModels() {
    const raw = [
        ...String(process.env.TOS_MISTRAL_MODELS || '').split(','),
        ...DEFAULT_MISTRAL_MODELS
    ].map(m => String(m || '').trim()).filter(Boolean);
    return [...new Set(raw)];
}

async function callOpenAiCompatJson({ url, apiKey, providerLabel, models, prompt, temperature, timeoutMs }) {
    if (!apiKey || !prompt) return null;
    for (const model of models) {
        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${apiKey}`
                },
                signal: AbortSignal.timeout(timeoutMs),
                body: JSON.stringify({
                    model,
                    temperature,
                    max_tokens: 6144,
                    response_format: { type: 'json_object' },
                    messages: [
                        { role: 'system', content: 'You are a university assessment QA assistant. Always respond with strictly valid JSON matching the requested schema.' },
                        { role: 'user', content: prompt }
                    ]
                })
            });
            if (!response.ok) {
                console.warn(`[TOS AI] ${providerLabel}/${model} returned HTTP ${response.status}`);
                if (response.status === 401 || response.status === 402 || response.status === 403) break;
                continue;
            }
            const payload = await response.json();
            const content = payload?.choices?.[0]?.message?.content;
            const rawText = typeof content === 'string'
                ? content
                : Array.isArray(content)
                    ? content.map(p => (typeof p === 'string' ? p : (p?.text || ''))).join('\n')
                    : '';
            const parsed = extractJsonObjectFromText(rawText);
            if (parsed && typeof parsed === 'object') {
                return { ok: true, model: `${providerLabel}:${model}`, data: parsed };
            }
        } catch (err) {
            console.warn(`[TOS AI] ${providerLabel}/${model} failed:`, sanitizeLogMessage(err.message));
        }
    }
    return null;
}

async function callGeminiJson(parts, { temperature = 0.45, timeoutMs = 20000 } = {}) {
    const geminiKey = getTosGeminiKey();
    const safeParts = Array.isArray(parts) ? parts : [];
    const hasBinaryPart = safeParts.some(p => p && (p.inlineData || p.inline_data || p.fileData));

    // Provider 1: Google Gemini via @google/genai (supports both AIza... and AQ... Vertex Express keys + multimodal files)
    if (geminiKey) {
        const ai = new GoogleGenAI({ apiKey: geminiKey });
        const models = getTosGeminiModels();
        for (const model of models) {
            try {
                let timer = null;
                const response = await Promise.race([
                    ai.models.generateContent({
                        model,
                        contents: [{ role: 'user', parts: safeParts }],
                        config: {
                            responseMimeType: 'application/json',
                            temperature,
                            maxOutputTokens: 8192
                        }
                    }),
                    new Promise((_, reject) => {
                        timer = setTimeout(() => reject(new Error(`Timed out after ${timeoutMs}ms`)), timeoutMs);
                    })
                ]).finally(() => { if (timer) clearTimeout(timer); });

                const rawText = String(response?.text || '').trim();
                const parsed = extractJsonObjectFromText(rawText);
                if (parsed && typeof parsed === 'object') {
                    return { ok: true, model: `gemini:${model}`, data: parsed };
                }
            } catch (err) {
                const msg = sanitizeLogMessage(err?.message || '');
                const status = Number(err?.status ?? err?.statusCode ?? 0);
                console.warn(`[TOS AI] gemini/${model} failed:`, msg);
                if (status === 401 || status === 403 || /API_KEY_INVALID|invalid api key/i.test(msg)) break;
            }
        }
    }

    // For text-only JSON tasks, fail over to dedicated TOS Groq -> Mistral keys
    if (!hasBinaryPart) {
        const combinedPrompt = safeParts
            .map(p => (typeof p?.text === 'string' ? p.text : ''))
            .filter(Boolean)
            .join('\n\n');
        if (combinedPrompt) {
            const groqRes = await callOpenAiCompatJson({
                url: TOS_GROQ_CHAT_URL,
                apiKey: getTosGroqKey(),
                providerLabel: 'groq',
                models: getTosGroqModels(),
                prompt: combinedPrompt,
                temperature,
                timeoutMs
            });
            if (groqRes?.ok) return groqRes;

            const mistralRes = await callOpenAiCompatJson({
                url: TOS_MISTRAL_CHAT_URL,
                apiKey: getTosMistralKey(),
                providerLabel: 'mistral',
                models: getTosMistralModels(),
                prompt: combinedPrompt,
                temperature,
                timeoutMs
            });
            if (mistralRes?.ok) return mistralRes;
        }
    }

    const hasAnyKey = Boolean(geminiKey || (!hasBinaryPart && (getTosGroqKey() || getTosMistralKey())));
    return { ok: false, reason: hasAnyKey ? 'all_models_failed' : 'missing_key' };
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
    isRubric = false,
    openEndedType = 'non_objective_task',
    includeScale = false,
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
    const resolvedFallbackType = openEndedType === 'essay' ? 'essay' : 'non_objective_task';
    const isEssay = resolvedFallbackType === 'essay';
    const topicNames = normalizeTopicsText(topics).map(t => cleanText(t.split('(')[0])).filter(Boolean);
    const cleanIloText = cleanText(iloDescription || 'the learning outcome').replace(/\.+$/, '');
    const fallbackTopics = topicNames.length > 0
        ? topicNames
        : [cleanText(courseName || courseCode || 'Core Course Concepts')];

    const existingLower = new Set((existingItems || []).map(s => cleanText(s).toLowerCase()));
    const shortIlo = cleanIloText;
    const courseLabel = cleanText(courseName || courseCode || 'this course');

    if (isRubric) {
        const taskCount = Math.max(1, Math.min(5, Number(desiredCount) || 1));
        const critCount = Math.max(2, Math.min(5, Number(criteriaPerTask) || 3));
        const taskTotals = distributePoints(taskCount, targetPoints > 0 ? targetPoints : taskCount * 10, 10);

        const tasks = taskTotals.map((taskPts, tIdx) => {
            const topicRef = fallbackTopics[tIdx % fallbackTopics.length];
            const lvl = targetLevels[tIdx % targetLevels.length] || 'Applying';

            let promptText = isEssay
                ? `In a concise essay, explain and support your analysis of ${topicRef} in ${courseLabel}, directly addressing ${ilo}: ${shortIlo}.`
                : `Complete a performance task on ${topicRef} in ${courseLabel} that directly demonstrates ${ilo}: ${shortIlo}.`;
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
                            ? `Shows partial understanding of ${topicRef}; key elements missing.`
                            : `Meets core requirements for ${topicRef} with minor gaps.`
                }));
                return {
                    itemType: resolvedFallbackType,
                    instruction: promptText,
                    points: taskPts,
                    cognitiveLevel: lvl,
                    details: {
                        title: isEssay ? '' : `${topicRef} — Task`,
                        instructionMode: 'text',
                        scoringMethod: 'holistic',
                        scaleLevels: k,
                        scaleCount: k,
                        holisticLevels
                    }
                };
            }

            if (scoringMethod === 'points_guide') {
                return {
                    itemType: resolvedFallbackType,
                    instruction: promptText,
                    points: taskPts,
                    cognitiveLevel: lvl,
                    details: {
                        title: isEssay ? '' : `${topicRef} — Task`,
                        instructionMode: 'text',
                        scoringMethod: 'points_guide',
                        answerGuide: `Expected response should clearly address ${topicRef}, show sound reasoning/steps, and directly satisfy ${ilo}.`
                    }
                };
            }

            const critPts = distributePoints(critCount, taskPts, 3);
            const critDefs = [
                { name: 'Conceptual Accuracy', description: `Accurately addresses ${topicRef} aligned with ${ilo}.` },
                { name: 'Completeness & Execution', description: `Fully satisfies all required steps and concepts of ${ilo}.` },
                { name: 'Analysis & Justification', description: 'Clearly justifies reasoning, decisions, and trade-offs.' },
                { name: 'Clarity & Organization', description: 'Response is clearly structured and easy to follow.' },
                { name: 'Depth & Insight', description: 'Addresses edge cases thoughtfully beyond basic requirements.' }
            ];

            return {
                itemType: resolvedFallbackType,
                instruction: promptText,
                points: taskPts,
                cognitiveLevel: lvl,
                details: {
                    title: isEssay ? '' : `${topicRef} — Assessment Task`,
                    instructionMode: 'text',
                    scoringMethod: 'analytic',
                    scaleLevels: scaleLabels.length,
                    scaleCount: scaleLabels.length,
                    criteria: critPts.map((pts, cIdx) => ({
                        name: critDefs[cIdx % critDefs.length].name,
                        description: critDefs[cIdx % critDefs.length].description,
                        points: pts,
                        levels: includeScale
                            ? scaleLabels.map((lbl, li) => ({
                                label: lbl,
                                desc: li === 0
                                    ? 'Exceeds expectations with complete, accurate work.'
                                    : li === scaleLabels.length - 1
                                        ? 'Partially meets expectations; needs revision.'
                                        : 'Meets core requirements with minor gaps.'
                            }))
                            : []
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
    targetPoints,
    allowedLevels = [],
    items = []
}) {
    const findings = [];
    const categories = { co: 'warning', ilo: 'warning', topics: 'warning', bloom: 'aligned', scoring: 'aligned' };
    const safeAllowed = Array.isArray(allowedLevels) ? allowedLevels.filter(Boolean) : [];

    // Deterministic completeness & Bloom checks while AI is unavailable
    let bCount = 0;
    let fCount = 0;
    items.forEach((it) => {
        const isOutCrit = it.modeBucket === 'output' || it.itemType === 'output_criterion';
        let label;
        if (it.source === 'builder') {
            bCount += 1;
            label = isOutCrit ? `Criterion ${bCount}` : `Item ${bCount}`;
        } else {
            fCount += 1;
            label = `Section ${fCount}`;
        }
        const text = cleanText(
            isOutCrit
                ? `${it.details?.criterionName || it.instruction || ''} ${it.details?.description || ''}`
                : (it.instruction || '')
        );
        const incompleteReason = isOutCrit ? null : detectIncompleteInstruction(it);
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

        const tagged = it.cognitiveLevel;
        if (safeAllowed.length > 0 && tagged && !safeAllowed.includes(tagged)) {
            categories.bloom = 'mismatch';
            findings.push({
                category: 'bloom',
                target: label,
                severity: 'warning',
                taggedBloom: tagged,
                detectedBloom: safeAllowed[safeAllowed.length - 1] || null,
                message: `${label} uses ${tagged}, which is outside allowed levels (${safeAllowed.join(', ')}).`,
                suggestion: `Reclassify ${label} to one of: ${safeAllowed.join(', ')}.`
            });
            return;
        }

        const detected = detectVerbBloom(text);
        if (detected && tagged && detected !== tagged) {
            const detIdx = BLOOM_ORDER.indexOf(detected);
            const tagIdx = BLOOM_ORDER.indexOf(tagged);
            if (Math.abs(detIdx - tagIdx) >= 2) {
                categories.bloom = worstStatus(categories.bloom, 'warning');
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
    const overallStatus = catVals.includes('mismatch') ? 'mismatch' : 'warning';

    return {
        demoMode: true,
        model: 'heuristic-fallback',
        overallStatus,
        summary: findings.length > 0
            ? `AI unavailable — ${findings.length} basic check note(s) found for ${ilo}; verify content alignment manually.`
            : `AI unavailable — basic completeness and Bloom's checks passed; verify CO/ILO/topic alignment manually.`,
        categories,
        categoryNotes: {
            co: 'AI check temporarily unavailable — verify CO alignment manually.',
            ilo: categories.ilo === 'mismatch'
                ? (findings.find(f => f.category === 'ilo')?.message || 'Incomplete item detected.')
                : 'AI check temporarily unavailable — verify ILO alignment manually.',
            topics: 'AI check temporarily unavailable — verify syllabus topic fit manually.',
            bloom: categories.bloom === 'aligned'
                ? "Passed basic Bloom's tag and verb check."
                : (findings.find(f => f.category === 'bloom')?.message || "Review Bloom's level alignment."),
            scoring: 'Verify point weights match item effort manually.'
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
            sectionMode = 'objective',
            allowedCognitiveLevels = ['Remembering', 'Understanding'],
            bloomFocus = 'balanced',
            allowedTypes = ['multiple_choice'],
            openEndedType = 'non_objective_task',
            includeScale = false,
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
            pcOfferingId = null,
            examPeriod = 'Midterm'
        } = req.body || {};

        const access = await verifyTosAiAccess(req, pcOfferingId, examPeriod, { allowWrite: false });
        if (!access.ok) return res.status(access.status).json({ error: access.error });

        const refCtx = await loadTosReferenceContext({ iloId, pcOfferingId });
        const refBlock = buildSuggestReferenceBlock(refCtx);
        const referencesInfo = summarizeReferenceContext(refCtx);

        const allowedLevels = Array.isArray(allowedCognitiveLevels) && allowedCognitiveLevels.length > 0
            ? allowedCognitiveLevels
            : ['Remembering', 'Understanding'];
        const targetLevels = bloomFocus && bloomFocus !== 'balanced' && allowedLevels.includes(bloomFocus)
            ? [bloomFocus]
            : allowedLevels;

        const topicLines = normalizeTopicsText(topics);
        const existingList = (Array.isArray(existingItems) ? existingItems : []).map(cleanText).filter(Boolean);
        const cleanFocus = cleanText(focusNote);

        const isRubric = sectionMode === 'rubric' || (Array.isArray(allowedTypes) && allowedTypes.length === 1 && isOpenEndedItemType(allowedTypes[0]));
        const resolvedOpenEndedType = (openEndedType === 'essay' || (Array.isArray(allowedTypes) && allowedTypes[0] === 'essay'))
            ? 'essay'
            : 'non_objective_task';
        const wantScale = Boolean(includeScale);
        const safeScoringMethod = ['analytic', 'holistic', 'points_guide'].includes(scoringMethod) ? scoringMethod : (resolvedOpenEndedType === 'essay' ? 'points_guide' : 'analytic');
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

        const perBlockUnit = Math.max(1, safePtsPerItem || 1);
        const maxBlockEntries = effectiveTargetPts > 0
            ? Math.max(2, Math.min(5, Math.floor(effectiveTargetPts / perBlockUnit)))
            : 5;
        const minBlockEntries = Math.min(3, maxBlockEntries);

        const safeObjTypes = (Array.isArray(allowedTypes) && allowedTypes.length > 0 ? allowedTypes : ['multiple_choice'])
            .filter(t => PURE_OBJECTIVE_TYPES.includes(t));
        const finalObjTypes = safeObjTypes.length > 0 ? safeObjTypes : ['multiple_choice'];

        const bloomGuide = targetLevels.map(l => `  - ${l}: ${BLOOM_DEFINITIONS[l] || ''}`).join('\n');
        const bloomBalanceNote = targetLevels.length === 1
            ? `Every generated item MUST strictly target "${targetLevels[0]}".`
            : `Distribute items evenly across [${targetLevels.join(', ')}].`;

        const rubricScoringPromptBlock = safeScoringMethod === 'holistic'
            ? `7. Scoring Method: HOLISTIC RUBRIC (${safeScaleCount} fixed levels: ${scaleLabels.join(', ')}). Generate EXACTLY ${count} ${resolvedOpenEndedType === 'essay' ? 'essay prompt(s)' : 'task(s)'} totaling EXACTLY ${effectiveTargetPts} points. Each item has "scoringMethod": "holistic" and "holisticLevels" with ${safeScaleCount} entries from highest (equal to item points) down to lowest.
Return strictly valid JSON:
{
  "items": [
    {
      "itemType": "${resolvedOpenEndedType}",
      "instruction": "Complete, self-contained ${resolvedOpenEndedType === 'essay' ? 'essay prompt' : 'task instructions'} with any needed scenario or data included directly",
      "points": ${Math.max(1, Math.round(effectiveTargetPts / count))},
      "cognitiveLevel": "${targetLevels[0]}",
      "details": {
        "title": "${resolvedOpenEndedType === 'essay' ? '' : 'Concise Task Title'}",
        "scoringMethod": "holistic",
        "holisticLevels": [
          { "label": "${scaleLabels[0]}", "points": ${Math.max(1, Math.round(effectiveTargetPts / count))}, "desc": "Concrete, observable criteria for full mastery" }
        ]
      }
    }
  ]
}`
            : safeScoringMethod === 'points_guide'
                ? `7. Scoring Method: POINTS + ANSWER GUIDE (NO rubric required). Generate EXACTLY ${count} ${resolvedOpenEndedType === 'essay' ? 'essay prompt(s)' : 'task(s)'} totaling EXACTLY ${effectiveTargetPts} points. Each item has "scoringMethod": "points_guide" and a concise "answerGuide" outlining expected solution steps or key points.
Return strictly valid JSON:
{
  "items": [
    {
      "itemType": "${resolvedOpenEndedType}",
      "instruction": "Complete, self-contained ${resolvedOpenEndedType === 'essay' ? 'essay prompt' : 'task prompt or problem'} with all needed inputs/context included directly",
      "points": ${Math.max(1, Math.round(effectiveTargetPts / count))},
      "cognitiveLevel": "${targetLevels[0]}",
      "details": {
        "title": "${resolvedOpenEndedType === 'essay' ? '' : 'Concise Task Title'}",
        "scoringMethod": "points_guide",
        "answerGuide": "Expected solution steps, key criteria, or grading checklist"
      }
    }
  ]
}`
                : `7. Scoring Structure: EXACTLY ${count} complete ${resolvedOpenEndedType === 'essay' ? 'essay prompt(s)' : 'task(s)'} totaling EXACTLY ${effectiveTargetPts} points, with EXACTLY ${safeCriteriaCount} distinct rubric criteria per item.
STRICT RUBRIC RULES:
- Each item MUST include EXACTLY ${safeCriteriaCount} distinct, measurable rubric criteria whose integer points sum to that item's points, and all items sum to EXACTLY ${effectiveTargetPts}.
- Weight criteria fairly toward core CO/ILO mastery (do NOT over-weight minor formatting/neatness).
${wantScale ? `- Include EXACTLY ${safeScaleCount} concrete, observable performance level descriptors per criterion using these exact labels in order: ${scaleLabels.join(', ')}.` : '- Do NOT include performance scale level descriptors ("levels" should be []). Keep each criterion crisp with name, description, and points.'}

Return strictly valid JSON:
{
  "items": [
    {
      "itemType": "${resolvedOpenEndedType}",
      "instruction": "Complete, self-contained ${resolvedOpenEndedType === 'essay' ? 'essay prompt' : 'task instructions'} with any needed scenario or data included directly",
      "points": ${Math.max(1, Math.round(effectiveTargetPts / count))},
      "cognitiveLevel": "${targetLevels[0]}",
      "details": {
        "title": "${resolvedOpenEndedType === 'essay' ? '' : 'Concise Task Title'}",
        "scoringMethod": "analytic",
        "criteria": [
          {
            "name": "Criterion 1 Name",
            "description": "Specific observable quality assessed",
            "points": 4${wantScale ? `,
            "levels": [
              { "label": "${scaleLabels[0]}", "desc": "Concrete, observable description of full mastery" }
            ]` : ''}
          }
        ]
      }
    }
  ]
}`;

        const perItemPts = Math.max(1, Math.round(effectiveTargetPts / count));
        const isEssay = isRubric && resolvedOpenEndedType === 'essay';
        const bloomAuthoringBlock = buildBloomAuthoringBlock(targetLevels, { isRubric, isEssay });

        const timedExamRule = isEssay
            ? `ESSAY FORMAT RULE (CRITICAL — NEVER VIOLATE): You are writing a PURE WRITTEN-PROSE ESSAY QUESTION worth ${perItemPts} point(s) — NOT a coding/programming task, NOT a diagramming task, and NOT a lab/build deliverable. The student's answer MUST be written prose paragraphs (explaining, comparing, analyzing, evaluating, justifying, or defending a position). STRICTLY FORBID asking students to write code, pseudocode, SQL queries, HTML/JSX, draw ERDs/wireframes/flowcharts/diagrams, build schemas/tables, or submit files/demos. Even if the ILO verb says "develop", "create", "build", or "propose", frame it as a written analytical/evaluative/justification essay (e.g., justifying an architectural choice, evaluating trade-offs, or explaining how to address a concrete problem).`
            : `TIMED WRITTEN EXAM REALISM (CRITICAL): This is a classroom/written exam task worth ONLY ${perItemPts} point(s) — NOT a lab project or multi-day capstone. NEVER ask students to build/deploy a full software application, set up databases/servers, build multi-screen prototypes, conduct live interviews, run group projects, or deliver an oral presentation/demo. Test ONE focused, realistic slice of the ILO proportional to ${perItemPts} points — do NOT cram every clause of a broad ILO into one low-point task!`;

        const effortScopeGuidance = isEssay
            ? (perItemPts <= 5
                ? `STRICT ESSAY LENGTH-TO-POINTS SCOPE (${perItemPts} pts per essay): Very brief short-answer essay (3–5 minutes; 3–5 sentences / 1 short paragraph). Ask ONE single direct essay question — ZERO sub-parts.`
                : perItemPts <= 10
                    ? `STRICT ESSAY LENGTH-TO-POINTS SCOPE (${perItemPts} pts per essay): Concise short essay (7–10 minutes; 1–2 short paragraphs). Ask ONE focused essay question (or at most 2 closely linked short guiding points on a single narrow slice of the ILO). NEVER ask for a multi-section report or 3+ sub-questions for ${perItemPts} points.`
                    : perItemPts <= 15
                        ? `STRICT ESSAY LENGTH-TO-POINTS SCOPE (${perItemPts} pts per essay): Focused structured essay (10–15 minutes; 2 concise paragraphs). Ask at most 2 clear analytical/evaluative points.`
                        : `STRICT ESSAY LENGTH-TO-POINTS SCOPE (${perItemPts} pts per essay): Structured analytical essay (15–22 minutes; 2–3 concise paragraphs). Ask at most 2–3 focused points, comfortably finishable in a timed written exam.`)
            : (perItemPts <= 5
                ? `STRICT POINT-TO-EFFORT SCOPE (${perItemPts} pts per task): VERY brief, single-step exam task (3–5 minutes; e.g., fix 1–2 buggy lines, write a 3–5 line snippet/rule, or complete a tiny 2–3 item table). Ask for ONE single bite-sized deliverable — ZERO multi-part steps.`
                : perItemPts <= 10
                    ? `STRICT POINT-TO-EFFORT SCOPE (${perItemPts} pts per task): Compact, bite-sized exam task (7–10 minutes max). Ask for ONE focused deliverable (e.g., write ONE short 5–10 line function/query/component snippet, OR sketch ONE small 3–4 node diagram/schema, OR trace/fix ONE short buggy snippet). Strict max: 1 main deliverable (or at most 2 very brief steps). NEVER combine design + coding + essay or ask for 3+ requirements for ${perItemPts} points.`
                    : perItemPts <= 15
                        ? `STRICT POINT-TO-EFFORT SCOPE (${perItemPts} pts per task): Focused applied written exam problem (10–15 minutes; strict max 2 concise parts doable on paper/in-exam, such as a small schema/snippet plus a brief 2-sentence justification).`
                        : perItemPts <= 25
                            ? `STRICT POINT-TO-EFFORT SCOPE (${perItemPts} pts per task): Structured written exam problem (15–22 minutes; strict max 2–3 concise parts) that is 100% completable on paper in one sitting without multi-module builds or live presentations.`
                            : `STRICT POINT-TO-EFFORT SCOPE (${perItemPts} pts per task): Extended written exam synthesis problem (22–30 minutes; strict max 3 focused parts), self-contained and completable within a single exam sitting.`);

        const prompt = isRubric
            ? `You are a university assessment architect creating cohesive, realistic, ready-to-administer ${isEssay ? 'Written Essay Questions' : 'Written Exam Task'} assessment items for a Table of Specifications (TOS).

CONSTRUCTIVE ALIGNMENT CONTEXT (CO, ILO, TOPICS, BLOOM'S, SCORING):
1. Course: ${courseCode} - ${courseName || 'University Course'}
2. CO (${co}): "${coDescription || 'Core competency'}"
3. ILO (${ilo}): "${iloDescription || 'Learning outcome'}"
4. CO Syllabus Topics (select ONLY the 1–3 topics below that most directly match ${ilo}'s statement — ignore topics meant for other ILOs):
${topicLines.length ? topicLines.map((t, i) => `   ${i + 1}. ${t}`).join('\n') : '   - Core course topics'}
5. Target Bloom's Level(s) & Authoring Rules:
${bloomAuthoringBlock}
   ${bloomBalanceNote}
${cleanFocus ? `6. Instructor Focus: "${cleanFocus}"` : ''}
${existingList.length ? `\nDO NOT REPEAT OR RECYCLE THESE EXISTING ITEMS:\n${existingList.map(x => `- ${x}`).join('\n')}\n` : ''}
${refBlock ? `\n${refBlock}\n` : ''}

CRITICAL QUALITY, ILO-FIDELITY & POINT-PROPORTIONALITY RULES (NEVER VIOLATE):
- ALIGN TO THE ILO WITHOUT OVER-SCOPING: Ground the prompt directly in "${iloDescription || 'the learning outcome'}" and its matching syllabus topics, testing a focused slice proportional to ${perItemPts} point(s) rather than cramming every clause into one oversized item.
- ${timedExamRule}
- ${effortScopeGuidance}
- 100% SELF-CONTAINED & DOABLE: A student must be able to answer immediately using ONLY the text inside "instruction".
- NO PHANTOM ARTIFACTS: NEVER refer to an unprovided transcript, interview notes, case study, dataset, diagram, code snippet, wireframe, or attached file. If context is needed, write a brief, concrete 2–4 sentence scenario directly inside "instruction".
- NO TRUNCATION OR ELLIPSES: EVERY sentence, prompt, criterion, descriptor, and answer guide MUST be 100% complete and grammatical. NEVER truncate text or end any field with "..." or "…".
- NO "N/A" OR PLACEHOLDER TEXT: NEVER write "N/A", "Not applicable", "None", "TBD", or generic filler in ANY field.
- READABLE FORMATTING (MANDATORY): Format "instruction"${safeScoringMethod === 'points_guide' ? ' and "answerGuide"' : ''} cleanly using actual line breaks (\\n) — NEVER cram a scenario and numbered steps into a single run-on paragraph!
  * Put any scenario/context on its own paragraph, followed by a blank line (\\n\\n), then the ${isEssay ? 'essay question' : 'directions'}.
  * ${isEssay ? 'Keep essay prompts crisp and prose-focused (avoid long numbered checklists).' : 'Only use numbered steps when the point value justifies 2+ parts, and put each numbered step on its OWN new line (\\n).'}
  * Write clear, natural academic English (never shorthand like "ff.").${safeScoringMethod === 'points_guide' ? '\n  * In "answerGuide", list each expected answer point or grading check on its own numbered line (1. ..., 2. ...).' : ''}

${rubricScoringPromptBlock}`
            : `You are a university exam author writing original, ready-to-administer Written Exam Questions for a Table of Specifications (TOS) that must pass a strict Bloom's Taxonomy alignment audit on the first try.

CONSTRUCTIVE ALIGNMENT CONTEXT (CO, ILO, TOPICS, BLOOM'S, SCORING):
1. Course: ${courseCode} - ${courseName || 'University Course'}
2. CO (${co}): "${coDescription || 'Core competency'}"
3. ILO (${ilo}): "${iloDescription || 'Learning outcome'}"
4. CO Syllabus Topics (select ONLY the 1–3 topics below that most directly match ${ilo}'s statement — ignore topics meant for other ILOs):
${topicLines.length ? topicLines.map((t, i) => `   ${i + 1}. ${t}`).join('\n') : '   - Core course topics'}
5. Target Bloom's Level(s) & Strict Authoring Rules:
${bloomAuthoringBlock}
   ${bloomBalanceNote}
6. Allowed Question Types (USE ONLY THESE): ${finalObjTypes.join(', ')}
7. Target Count & Points: EXACTLY ${count} question block(s)${safePtsPerItem > 0 ? ` (${safePtsPerItem} pt(s) per item/pair)` : ''}, aiming for ${effectiveTargetPts} points total.
${cleanFocus ? `8. Instructor Focus: "${cleanFocus}"` : ''}
${existingList.length ? `\nDO NOT REPEAT OR RECYCLE THESE EXISTING QUESTIONS:\n${existingList.map(x => `- ${x}`).join('\n')}\n` : ''}
${refBlock ? `\n${refBlock}\n` : ''}

STRICT QUALITY, ILO-FIDELITY & BLOOM'S ALIGNMENT RULES (NEVER VIOLATE):
- GENUINE BLOOM'S COGNITIVE LEVEL (NON-NEGOTIABLE): Do NOT just copy a Bloom's label into "cognitiveLevel" — the question stem ITSELF must genuinely require that cognitive action!
  * If target is Applying, Analyzing, Evaluating, or Creating: EVERY item MUST include a brief, concrete 1–3 sentence scenario, short code/config/error snippet, or trade-off comparison so the student genuinely applies, diagnoses, analyzes, or evaluates. NEVER write recall stems like "What is X?", "Which of the following defines X?", or "Which term refers to X?" for higher-order levels!
  * If target is Understanding: ask conceptual why/how/distinction/classification questions, not raw verbatim definitions.
- HONOR WHAT THE ILO ACTUALLY SAYS: Read "${iloDescription || 'the learning outcome'}" word-for-word and ground every item in the 1–3 matching syllabus topics.
- 100% SELF-CONTAINED & SOLVABLE: Every question must be completely answerable using ONLY the text in "instruction" (and choices/pairs). NEVER reference an unprovided diagram, figure, table, transcript, passage, or code block.
- NO TRUNCATION OR ELLIPSES: EVERY question, choice, pair, and answer MUST be 100% complete. NEVER truncate text or end any field with "..." or "…".
- NO "N/A" OR PLACEHOLDER TEXT: NEVER output "N/A", "Not applicable", "TBD", or "Option 1". Every choice, prompt, pair, and answer must be substantive, accurate, and grounded in ${courseCode} / ${co} / ${ilo} and the relevant syllabus topics.
- BALANCED RIGOR FOR POINTS: Keep scenarios tight (1–3 sentences or 2–5 short lines of code/data) so 1–2 pt objective questions stay quick to read while STILL genuinely hitting the target Bloom's level!
- READABLE FORMATTING: Separate any scenario/code snippet from the question with a blank line (\\n\\n), and put numbered lines on separate lines (\\n). Write clean academic English.
- Use ONLY itemType values in [${finalObjTypes.join(', ')}].
- Every question's "cognitiveLevel" MUST be from [${targetLevels.join(', ')}] and genuinely test that cognitive level.
- For "multiple_choice": 4 plausible choices (no A./B. prefixes), vary "answerKey" across A/B/C/D.
- For "true_false": choices MUST be ["True", "False"], "answerKey" MUST be "True" or "False".${tfModified ? ' USE MODIFIED TRUE/FALSE: set "tfModified": true; for every False item, include a concise "correction" string stating the word/phrase that makes the statement true.' : ''}
- For "identification": choices MUST be [], "answerKey" MUST be a single concise term/value, and "acceptedAnswers" MUST list the primary answer plus 0–2 acceptable synonyms/abbreviations.
- For "matching": provide "pairs" (${minBlockEntries}–${maxBlockEntries} objects with { "prompt": "Column A term", "answer": "Column B match" }), optional "distractors" (1–2 extra Column B strings), and "pointsPerPair": ${safePtsPerItem || 1}. Set "points" = pairs.length * pointsPerPair.
- For "enumeration": provide "answers" (${minBlockEntries}–${maxBlockEntries} concise strings), "anyOrder": true, and "pointsPerAnswer": ${safePtsPerItem || 1}. Set "points" = answers.length * pointsPerAnswer.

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

        const aiResp = await callGeminiJson([{ text: prompt }], { temperature: 0.45 });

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
                            itemType: resolvedOpenEndedType,
                            instruction: stripPlaceholderMultiline(it.instruction || ''),
                            points: desiredTaskPts,
                            cognitiveLevel: lvl,
                            details: {
                                title: resolvedOpenEndedType === 'essay' ? stripPlaceholder(it.details?.title, '') : stripPlaceholder(it.details?.title, `Assessment Task #${idx + 1}`),
                                instructionMode: 'text',
                                scoringMethod: 'holistic',
                                scaleLevels: k,
                                scaleCount: k,
                                holisticLevels
                            }
                        };
                    }

                    if (safeScoringMethod === 'points_guide') {
                        return {
                            itemType: resolvedOpenEndedType,
                            instruction: stripPlaceholderMultiline(it.instruction || ''),
                            points: desiredTaskPts,
                            cognitiveLevel: lvl,
                            details: {
                                title: resolvedOpenEndedType === 'essay' ? stripPlaceholder(it.details?.title, '') : stripPlaceholder(it.details?.title, `Task #${idx + 1}`),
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
                        let levels = [];
                        if (wantScale) {
                            const rawMap = new Map();
                            if (Array.isArray(c.levels)) {
                                c.levels.forEach(l => {
                                    if (l?.label) rawMap.set(String(l.label).toLowerCase(), stripPlaceholder(l.desc || ''));
                                });
                            }
                            levels = scaleLabels.map((lbl, li) => ({
                                label: lbl,
                                desc: rawMap.get(lbl.toLowerCase()) || stripPlaceholder(c.levels?.[li]?.desc || '')
                            }));
                        }
                        return {
                            name: stripPlaceholder(c.name, `Criterion ${ci + 1}`),
                            description: stripPlaceholder(c.description || ''),
                            points: balancedCritPts[ci],
                            levels
                        };
                    });

                    return {
                        itemType: resolvedOpenEndedType,
                        instruction: stripPlaceholderMultiline(it.instruction || ''),
                        points: criteria.reduce((s, c) => s + c.points, 0),
                        cognitiveLevel: lvl,
                        details: {
                            title: resolvedOpenEndedType === 'essay' ? stripPlaceholder(it.details?.title, '') : stripPlaceholder(it.details?.title, `Assessment Task #${idx + 1}`),
                            instructionMode: 'text',
                            scoringMethod: 'analytic',
                            scaleLevels: safeScaleCount,
                            scaleCount: safeScaleCount,
                            criteria
                        }
                    };
                });

                const repaired = await repairDriftedSuggestedItems({
                    normalized,
                    rawItems,
                    targetLevels,
                    isRubric: true,
                    isEssay,
                    safeScoringMethod,
                    wantScale,
                    scaleLabels,
                    courseCode,
                    courseName,
                    co,
                    ilo,
                    iloDescription,
                    topicLines,
                    refBlock,
                    tfModified,
                    safePtsPerItem,
                    perItemPts
                });

                return res.json({ demoMode: false, model: aiResp.model, mode: 'rubric', items: applyReferenceGrounding(repaired, rawItems, refCtx), references: referencesInfo });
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
                    details = { choices, answerKey: resolveMcAnswerKey(it, choices) };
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
                    const parsedPairs = rawPairs
                        .map(p => ({ prompt: stripPlaceholder(p?.prompt || ''), answer: stripPlaceholder(p?.answer || '') }))
                        .filter(p => p.prompt && p.answer);
                    const pointsPerPair = Math.max(1, Math.min(5, Number(it.details?.pointsPerPair) || safePtsPerItem || 1));
                    const capPairs = count === 1 && effectiveTargetPts >= 2
                        ? Math.max(2, Math.min(5, Math.floor(effectiveTargetPts / pointsPerPair)))
                        : 5;
                    const pairs = parsedPairs.slice(0, capPairs);
                    const distractors = Array.isArray(it.details?.distractors)
                        ? it.details.distractors.map(x => stripPlaceholder(x)).filter(Boolean)
                        : [];
                    pts = Math.max(2, pairs.length) * pointsPerPair;
                    details = { pairs, distractors, pointsPerPair };
                } else if (itemType === 'enumeration') {
                    const parsedAnswers = Array.isArray(it.details?.answers)
                        ? it.details.answers.map(x => stripPlaceholder(x)).filter(Boolean)
                        : [];
                    const pointsPerAnswer = Math.max(1, Math.min(5, Number(it.details?.pointsPerAnswer) || safePtsPerItem || 1));
                    const capAnswers = count === 1 && effectiveTargetPts >= 2
                        ? Math.max(2, Math.min(5, Math.floor(effectiveTargetPts / pointsPerAnswer)))
                        : 5;
                    const answers = parsedAnswers.slice(0, capAnswers);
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

            const repaired = await repairDriftedSuggestedItems({
                normalized,
                rawItems,
                targetLevels,
                isRubric: false,
                isEssay: false,
                safeScoringMethod,
                wantScale,
                scaleLabels,
                courseCode,
                courseName,
                co,
                ilo,
                iloDescription,
                topicLines,
                refBlock,
                tfModified,
                safePtsPerItem,
                perItemPts
            });

            const balanced = balanceMcqAnswerKeys(repaired);

            return res.json({ demoMode: false, model: aiResp.model, mode: 'objective', items: applyReferenceGrounding(balanced, rawItems, refCtx), references: referencesInfo });
        }

        return res.status(503).json({
            error: aiResp.reason === 'missing_key'
                ? 'AI suggestions are not configured on the server right now. You can still add items manually.'
                : 'AI service is temporarily busy or unavailable. Please wait a moment and try again.',
            retryable: aiResp.reason !== 'missing_key'
        });
    } catch (err) {
        console.error('[TOS AI] suggest-items error:', err);
        res.status(500).json({ error: 'Failed to generate AI suggestions' });
    }
});

/**
 * POST /api/tos/ai/suggest-output-rubric
 * Generates ONE cohesive Finals Performance / Output assessment (title + instructions + ILO-mapped rubric criteria)
 * covering all selected Output ILOs across CO3 and/or CO4, honoring each ILO's exact statement, target points,
 * and allowed Bloom's levels.
 */
router.post('/suggest-output-rubric', async (req, res) => {
    try {
        const {
            pcOfferingId = null,
            examPeriod = 'Finals',
            courseCode = '',
            courseName = '',
            outputType = '',
            outputTypeHint = '',
            generateScope = 'both', // 'both' | 'guide_only' | 'rubric_only'
            includeScale = false,
            scaleLevels = 3,
            focusNote = '',
            coveredIlos = null,
            ilos = null
        } = req.body || {};

        const access = await verifyTosAiAccess(req, pcOfferingId, examPeriod, { allowWrite: false });
        if (!access.ok) return res.status(access.status).json({ error: access.error });

        const rawIlos = Array.isArray(coveredIlos) && coveredIlos.length > 0
            ? coveredIlos
            : (Array.isArray(ilos) ? ilos : []);
        const safeIlos = rawIlos.filter(x => x && x.co && x.ilo);
        if (safeIlos.length === 0) {
            return res.status(400).json({ error: 'Please select at least one learning outcome for this performance output first.' });
        }

        const safeScope = ['both', 'guide_only', 'rubric_only'].includes(generateScope) ? generateScope : 'both';
        const wantScale = Boolean(includeScale);
        const safeScaleCount = [3, 4, 5].includes(Number(scaleLevels)) ? Number(scaleLevels) : 3;
        const scaleLabelMap = {
            3: ['Exemplary', 'Proficient', 'Developing'],
            4: ['Exemplary', 'Proficient', 'Developing', 'Beginning'],
            5: ['Exemplary', 'Accomplished', 'Proficient', 'Developing', 'Beginning']
        };
        const scaleLabels = scaleLabelMap[safeScaleCount];
        const cleanOutputType = cleanText(outputType || outputTypeHint) || 'Final Project / Performance Output';
        const cleanFocus = cleanText(focusNote);

        const refCtx = await loadTosReferenceContext({ pcOfferingId });
        const refBlock = buildSuggestReferenceBlock(refCtx);
        const referencesInfo = summarizeReferenceContext(refCtx);

        const iloPromptLines = safeIlos.map((entry, idx) => {
            const allowed = Array.isArray(entry.allowedCognitiveLevels) && entry.allowedCognitiveLevels.length > 0
                ? entry.allowedCognitiveLevels
                : ['Applying', 'Analyzing'];
            const topicsTxt = normalizeTopicsText(entry.topics || []).slice(0, 5).join('; ');
            return `${idx + 1}. ${entry.co} · ${entry.ilo} (Target: ${Number(entry.targetPoints) || 5} pts | Allowed Bloom's: ${allowed.join(', ')})
   - CO: "${cleanText(entry.coDescription || '')}"
   - ILO: "${cleanText(entry.iloDescription || '')}"${topicsTxt ? `\n   - Topics: ${topicsTxt}` : ''}`;
        }).join('\n');

        const totalTargetPts = safeIlos.reduce((s, e) => s + (Number(e.targetPoints) || 0), 0);

        const outputScopeGuidance = totalTargetPts <= 15
            ? `STRICT POINT-TO-EFFORT SCOPE (${totalTargetPts} pts total): Keep the entire deliverable very compact and proportionate to a ${totalTargetPts}-point output (1 focused single artifact, short lab check, or brief 1-page analysis — NEVER a multi-week project, research paper, or live panel presentation).`
            : totalTargetPts <= 30
                ? `STRICT POINT-TO-EFFORT SCOPE (${totalTargetPts} pts total): Compact, tightly scoped practical output proportional to ${totalTargetPts} points (1 focused artifact with at most 2 concise deliverables — do NOT bolt on formal presentations, lengthy reports, or multiple subsystems for ${totalTargetPts} pts).`
                : totalTargetPts <= 50
                    ? `STRICT POINT-TO-EFFORT SCOPE (${totalTargetPts} pts total): Well-structured practical output (e.g., focused working prototype slice or applied report) with at most 2–3 focused deliverables proportional to ${totalTargetPts} points and each ILO's point budget.`
                    : `STRICT POINT-TO-EFFORT SCOPE (${totalTargetPts} pts total): Culminating Finals output appropriate for a major ${totalTargetPts}-point assessment, with each section scaled strictly to its allotted ILO points (avoid unnecessary busywork or redundant deliverables).`;

        const scopeDirective = safeScope === 'guide_only'
            ? `GENERATE ONLY THE OUTPUT GUIDE (title + clear student instructions). Return "criteria": [].`
            : safeScope === 'rubric_only'
                ? `GENERATE THE SCORING RUBRIC CRITERIA for the output "${cleanOutputType}". Keep "title" and "instructions" brief or empty.`
                : `GENERATE BOTH THE OUTPUT GUIDE (title + clear student instructions) AND THE SCORING RUBRIC CRITERIA.`;

        const scaleDirective = wantScale
            ? `6. OBSERVABLE SCALE DESCRIPTORS: Every criterion MUST include EXACTLY ${safeScaleCount} levels using these exact labels in order: ${scaleLabels.join(', ')}.`
            : `6. SIMPLE CRITERIA ONLY: Do NOT generate performance level scale matrices — return "levels": [] for every criterion and put clear grading expectations inside "description".`;

        const outputPersonaLabel = totalTargetPts <= 30
            ? 'a compact Performance / Output Assessment (focused practical deliverable)'
            : 'a Finals Performance / Output Assessment (such as a focused project, prototype demo, or applied report)';

        const prompt = `You are a university OBE assessment designer creating ${outputPersonaLabel} for a Table of Specifications (TOS).

COURSE CONTEXT:
- Course: ${courseCode} - ${courseName || 'University Course'}
- Deliverable / Output Format: "${cleanOutputType}"
- Total Points across covered learning outcomes: ${totalTargetPts} pts
- Scope: ${scopeDirective}
${wantScale ? `- Rubric Performance Scale (${safeScaleCount} levels, highest to lowest): ${scaleLabels.join(', ')}` : '- Rubric Format: Simple Criteria & Points (no performance scale matrix)'}
${cleanFocus ? `- Instructor Focus: "${cleanFocus}"` : ''}
${refBlock ? `\n${refBlock}\n` : ''}

COVERED LEARNING OUTCOMES (${safeScope === 'guide_only' ? 'Ensure the output brief genuinely addresses all outcomes below' : `Generate AT LEAST 1 dedicated rubric criterion for EACH learning outcome below so all ${safeIlos.length} outcomes are assessed and each outcome's criteria sum to its exact target points`}):
${iloPromptLines}

CRITICAL RULES:
1. HONOR WHAT EACH OUTCOME ACTUALLY SAYS: Read each outcome word-for-word and design authentic, subject-specific deliverables and criteria (never generic filler).
2. ${outputScopeGuidance} Also scale each outcome's deliverable/criterion depth to its individual Target points (a 4–6 pt outcome needs one concise, focused check — not a full subsystem or separate presentation).
3. PLAIN EDUCATOR LANGUAGE: Write naturally for students and professors — never use programming or software jargon like "string", "JSON", "mapping", or "null".
${safeScope === 'guide_only' ? '' : `4. EXACT POINT BUDGET: For every listed (co, ilo), the sum of "points" across its criterion/criteria MUST EQUAL its exact Target points above!
5. VALID & CONSISTENT BLOOM'S LEVEL: Each criterion's "cognitiveLevel" MUST be chosen from that specific outcome's Allowed Bloom's list, AND its "description" and performance "levels" MUST match THAT exact Bloom's level — do NOT mix higher-order implementation/coding/defense verbs into a Remembering/Understanding criterion!
${scaleDirective}`}

Return strictly valid JSON:
{
  "title": "Concise Deliverable Title",
  "instructions": "Clear student instructions with line breaks (\\n) and numbered deliverables",
  "criteria": ${safeScope === 'guide_only' ? '[]' : `[
    {
      "co": "${safeIlos[0].co}",
      "ilo": "${safeIlos[0].ilo}",
      "name": "Specific Criterion Name",
      "description": "Concrete observable quality assessed for this outcome",
      "points": ${Number(safeIlos[0].targetPoints) || 5},
      "cognitiveLevel": "${(safeIlos[0].allowedCognitiveLevels || ['Applying'])[0]}",
      "levels": ${wantScale ? `[
        { "label": "${scaleLabels[0]}", "desc": "Concrete observable mastery descriptor" }
      ]` : '[]'}
    }
  ]`}
}`;

        const aiResp = await callGeminiJson([{ text: prompt }], { temperature: 0.4 });

        if (aiResp.ok && aiResp.data && (safeScope === 'guide_only' || (Array.isArray(aiResp.data.criteria) && aiResp.data.criteria.length > 0))) {
            const normOutcomeKey = (c, i) => `${cleanText(c).replace(/\s+/g, '').toUpperCase()}|${cleanText(i).replace(/\s+/g, '').toUpperCase()}`;
            const scrubOut = (v) => (hasReferences(refCtx) ? scrubSourceMentions(v, refCtx) : v);
            const finalCriteria = [];
            if (safeScope !== 'guide_only') {
                const grouped = new Map(safeIlos.map(e => [normOutcomeKey(e.co, e.ilo), []]));

                for (const rawC of (aiResp.data.criteria || [])) {
                    const k = normOutcomeKey(rawC.co, rawC.ilo);
                    if (grouped.has(k)) grouped.get(k).push(rawC);
                }

                for (const entry of safeIlos) {
                    const k = normOutcomeKey(entry.co, entry.ilo);
                    const target = Math.max(1, Number(entry.targetPoints) || 5);
                    const allowed = Array.isArray(entry.allowedCognitiveLevels) && entry.allowedCognitiveLevels.length > 0
                        ? entry.allowedCognitiveLevels
                        : ['Applying'];
                    const rawList = grouped.get(k);
                    const list = rawList && rawList.length > 0
                        ? rawList
                        : [{
                            name: `${entry.co} · ${entry.ilo} Assessment`,
                            description: cleanText(entry.iloDescription || `Demonstrates ${entry.ilo}`),
                            points: target,
                            cognitiveLevel: allowed[allowed.length - 1],
                            levels: []
                        }];

                    const sumPts = list.reduce((s, c) => s + (Number(c.points) || 0), 0);
                    const balancedPts = (sumPts === target && list.every(c => Number(c.points) > 0))
                        ? list.map(c => Math.round(Number(c.points)))
                        : distributePoints(list.length, target, 1);

                    list.forEach((c, idx) => {
                        const lvl = allowed.includes(c.cognitiveLevel) ? c.cognitiveLevel : allowed[allowed.length - 1];
                        let levels = [];
                        if (wantScale) {
                            const rawMap = new Map();
                            if (Array.isArray(c.levels)) {
                                c.levels.forEach(l => {
                                    if (l?.label) rawMap.set(String(l.label).toLowerCase(), stripPlaceholder(l.desc || ''));
                                });
                            }
                            levels = scaleLabels.map((lbl, li) => ({
                                label: lbl,
                                desc: scrubOut(rawMap.get(lbl.toLowerCase()) || stripPlaceholder(c.levels?.[li]?.desc || '') || (
                                    li === 0
                                        ? `Demonstrates thorough mastery of ${entry.ilo} with complete accuracy.`
                                        : li === scaleLabels.length - 1
                                            ? `Partially addresses ${entry.ilo}; major gaps remain.`
                                            : `Satisfies core expectations for ${entry.ilo} with minor gaps.`
                                ))
                            }));
                        }
                        finalCriteria.push({
                            co: entry.co,
                            ilo: entry.ilo,
                            iloId: entry.iloId || entry.iloDbId || null,
                            name: scrubOut(stripPlaceholder(c.name, `${entry.co} ${entry.ilo} Criterion`)),
                            description: scrubOut(stripPlaceholder(c.description, cleanText(entry.iloDescription || ''))),
                            points: balancedPts[idx],
                            cognitiveLevel: lvl,
                            levels
                        });
                    });
                }
            }

            const repairedCriteria = safeScope === 'guide_only'
                ? finalCriteria
                : await repairDriftedOutputCriteria({
                    finalCriteria,
                    safeIlos,
                    wantScale,
                    scaleLabels,
                    courseCode,
                    courseName,
                    cleanOutputType,
                    refBlock,
                    scrubOut
                });

            return res.json({
                demoMode: false,
                model: aiResp.model,
                generateScope: safeScope,
                includeScale: wantScale,
                title: scrubOut(stripPlaceholder(aiResp.data.title, `${courseCode} ${cleanOutputType}`)),
                instructions: scrubOut(stripPlaceholderMultiline(
                    aiResp.data.instructions,
                    `Prepare and present your ${cleanOutputType} for ${courseCode} demonstrating all covered course outcomes.`
                )),
                scaleLevels: safeScaleCount,
                criteria: repairedCriteria,
                references: referencesInfo
            });
        }

        return res.status(503).json({
            error: aiResp.reason === 'missing_key'
                ? 'AI suggestions are not configured on the server right now. You can still build the output guide and rubric manually.'
                : 'AI service is temporarily busy or unavailable. Please wait a moment and try again.',
            retryable: aiResp.reason !== 'missing_key'
        });
    } catch (err) {
        console.error('[TOS AI] suggest-output-rubric error:', err);
        res.status(500).json({ error: 'Failed to generate Output suggestions' });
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

function computeFileHash(att, { co, ilo, iloDescription, targetPoints, topicLines, allowedLevels }) {
    return hashStr(JSON.stringify({
        co: co || '',
        ilo: ilo || '',
        desc: iloDescription || '',
        topics: Array.isArray(topicLines) ? topicLines : [],
        allowed: Array.isArray(allowedLevels) ? allowedLevels : [],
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

function normalizeCategoryNotes(rawNotes, categories, findings) {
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
            if (c === 'scoring') notes[c] = 'Point weights and scoring criteria are proportionate and clear.';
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
    allowedLevels,
    targetPoints
}) {
    const displayFilename = decodeDisplayFilename(att.filename);
    const diskPath = path.join(uploadDir, att.filepath);
    const parsed = parseUploadedFile(diskPath, displayFilename);
    const fileMeta = {
        id: att.id,
        filename: displayFilename,
        parsed: parsed.parsed,
        reason: parsed.reason || ''
    };

    if (!parsed.parsed) {
        const unparsedRes = {
            demoMode: false,
            model: 'file-guard',
            parsedFiles: [fileMeta],
            overallStatus: 'warning',
            summary: `${displayFilename} could not be parsed for AI inspection.`,
            categories: { co: 'warning', ilo: 'warning', topics: 'warning', bloom: 'warning', scoring: 'warning' },
            categoryNotes: {
                co: 'File unreadable; verify CO alignment manually.',
                ilo: 'File unreadable; verify ILO alignment manually.',
                topics: 'File unreadable; verify syllabus topic fit manually.',
                bloom: "File unreadable; verify Bloom's levels manually.",
                scoring: 'File unreadable; verify point distribution manually.'
            },
            findings: [{
                category: 'ilo',
                target: displayFilename,
                severity: 'warning',
                taggedBloom: null,
                detectedBloom: null,
                message: parsed.reason || 'File format or size cannot be read automatically.',
                suggestion: 'Upload a PDF/DOCX/XLSX/Image under 18 MB or review manually.'
            }]
        };
        return unparsedRes;
    }

    const roleHint = (att.role === 'task_rubric' || att.role === 'output_rubric')
        ? 'NOTE: This file is an attached SCORING RUBRIC (judge it as a rubric/criteria sheet, not a standalone exam).'
        : (att.role === 'task_instructions' || att.role === 'output_instructions')
            ? 'NOTE: This file contains TASK / OUTPUT INSTRUCTIONS (judge its instructions & alignment with the ILO).'
            : '';

    const prompt = `You are a STRICT university academic QA auditor inspecting a single uploaded assessment file for a Table of Specifications (TOS). Feedback is advisory and ultra-concise.

TARGET SPECIFICATION:
- Course: ${courseCode} - ${courseName || 'University Course'}
- CO (${co}): "${coDescription || 'N/A'}"
- ILO (${ilo}): "${iloDescription || 'N/A'}"
- CO Syllabus Topics (evaluate against ONLY the 1–3 topics most directly relevant to ${ilo}'s statement):
${topicLines.length ? topicLines.map((t, i) => `  ${i + 1}. ${t}`).join('\n') : '  - Not specified'}
${referenceBlock ? `${referenceBlock}\n` : ''}- Allowed Bloom's Levels: ${allowedLevels.join(', ')}

UPLOADED FILE TO INSPECT: ${displayFilename}
${roleHint}
${parsed.extractedText ? `\nEXTRACTED FILE TEXT:\n${parsed.extractedText}\n` : '(Binary document/image attached inline — inspect its actual pages/contents carefully.)'}

CRITICAL ANTI-RUBBER-STAMP RULES:
- Base your judgment strictly on the ACTUAL content inside ${displayFilename} — NEVER assume alignment from the filename alone.
- If ${displayFilename} is UNRELATED to ${courseCode} / ${courseName}, is NOT an assessment (e.g., engineering plan, syllabus, lecture slides, flyer, random report, wrong subject), or does not match ${co}/${ilo}, you MUST mark "co", "ilo", "topics", "bloom", and "scoring" as "mismatch"!

EVALUATE THESE 5 CATEGORIES ("aligned", "warning", or "mismatch") and provide a 1-line rationale (<= 12 words) in "categoryNotes" for EVERY category:
1. "co": Does the actual file content genuinely assess ${co}?
2. "ilo": Does it directly measure ${ilo}?
3. "topics": Does it cover the 1–3 CO topics relevant to ${ilo}?${referenceBlock ? ' Is its content consistent with the matching chapters of the course references (flag content that contradicts them or is outside them)?' : ''}
4. "bloom": Does the actual cognitive demand match [${allowedLevels.join(', ')}]?
5. "scoring": Does the file have a fair, clear scoring/rubric system (proportionate point weights, measurable criteria)? Do NOT flag total ILO point allocation or remaining/exceeded totals (handled separately by the UI).

CONCISENESS & TONE RULES:
- WRITE FOR TEACHERS, NOT DEVELOPERS: Use plain, natural academic language. NEVER use programming or technical jargon like "string", "strings", "JSON", "null", "array", "object", "field", or "mapping".
- "summary": max 12 words.
- "categoryNotes": 1 short sentence (<= 12 words) for EACH of the 5 categories.
- "findings": ONLY include categories that are "warning" or "mismatch" (max 4 findings). Each "target" MUST be "${displayFilename}".

Return strictly valid JSON:
{
  "overallStatus": "aligned | warning | mismatch",
  "summary": "Short summary (<= 12 words).",
  "categories": {
    "co": "aligned | warning | mismatch",
    "ilo": "aligned | warning | mismatch",
    "topics": "aligned | warning | mismatch",
    "bloom": "aligned | warning | mismatch",
    "scoring": "aligned | warning | mismatch"
  },
  "categoryNotes": {
    "co": "Short rationale.",
    "ilo": "Short rationale.",
    "topics": "Short rationale.",
    "bloom": "Short rationale.",
    "scoring": "Short rationale."
  },
  "findings": [
    {
      "category": "co | ilo | topics | bloom | scoring",
      "target": "${displayFilename}",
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
                target: cleanText(f.target || displayFilename),
                severity: f.severity === 'info' ? 'info' : 'warning',
                taggedBloom: tagged,
                detectedBloom: detected && detected !== tagged ? detected : null,
                message: cleanText(f.message || ''),
                suggestion: cleanText(f.suggestion || '')
            };
        }) : [];

        const categoryNotes = normalizeCategoryNotes(d.categoryNotes, categories, findings);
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
            findings
        };
    }

    return {
        demoMode: true,
        model: 'heuristic-fallback',
        parsedFiles: [fileMeta],
        overallStatus: 'warning',
        summary: `AI review is temporarily unavailable for "${displayFilename}". Please review the uploaded file manually.`,
        categories: { co: 'warning', ilo: 'warning', topics: 'warning', bloom: 'warning', scoring: 'warning' },
        categoryNotes: {
            co: 'File could not be automatically verified — review against the Course Outcome manually.',
            ilo: 'File could not be automatically verified — review against the learning outcome manually.',
            topics: 'File could not be automatically verified — check syllabus topic coverage manually.',
            bloom: 'File could not be automatically verified — check cognitive level alignment manually.',
            scoring: 'File could not be automatically verified — verify point totals manually.'
        },
        findings: [{
            category: 'ilo',
            target: displayFilename,
            severity: 'warning',
            message: 'Automated file inspection was temporarily unavailable.',
            suggestion: 'Click Re-check in a moment or verify the uploaded document manually.'
        }]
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
    allowedLevels,
    targetPoints,
    outputSpec = null
}) {
    const itemSummaryLines = builderItems.map((it, idx) => {
        const d = it.details || {};
        if (it.modeBucket === 'output' || it.itemType === 'output_criterion') {
            const critName = cleanText(d.criterionName || d.name || it.instruction);
            const critDesc = cleanText(d.description || it.instruction);
            const levelsTxt = Array.isArray(d.levels) && d.levels.length > 0
                ? ` | Levels: ${d.levels.map(l => `${l.label}: ${truncateWords(l.desc || '', 35)}`).join('; ')}`
                : '';
            return `Criterion ${idx + 1} (${critName}): "${critDesc}" — ${it.points || 0} pts, Tagged: ${it.cognitiveLevel || 'None'}${levelsTxt}`;
        }
        if (isOpenEndedItemType(it.itemType)) {
            const sm = d.scoringMethod || 'points_guide';
            const instTxt = d.instructionMode === 'file'
                ? `[Attached instructions file${it.instruction ? `: ${cleanText(it.instruction)}` : ''}]`
                : `"${cleanText(it.instruction)}"`;
            let scoringTxt = '';
            if (d.rubricRef) {
                scoringTxt = ' | Shared rubric from another item';
            } else if (sm === 'holistic' && Array.isArray(d.holisticLevels)) {
                scoringTxt = ` | Holistic rubric: ${d.holisticLevels.map(l => `${l.label} (${l.points} pts)`).join(', ')}`;
            } else if (sm === 'rubric_file') {
                scoringTxt = ' | Scoring: Attached rubric file';
            } else if (sm === 'points_guide') {
                scoringTxt = ` | Scoring: Points + guide${d.answerGuide ? ` (${truncateWords(d.answerGuide, 80)})` : ''}`;
            } else if (Array.isArray(d.criteria)) {
                scoringTxt = ` | Analytic rubric: ${d.criteria.map(c => `${c.name} (${c.points} pts)`).join(', ')}`;
            }
            return `Item ${idx + 1} [${(it.itemType === 'essay' || it.itemType === 'essay_open_ended') ? 'Essay' : 'Written Exam Task'}${d.title ? `: ${cleanText(d.title)}` : ''}]: ${instTxt} — ${it.points || 0} pts, Tagged: ${it.cognitiveLevel || 'None'}${scoringTxt}`;
        }
        if (it.itemType === 'matching') {
            const pairs = Array.isArray(d.pairs) ? d.pairs.map(p => `${p.prompt} -> ${p.answer}`).join('; ') : '';
            return `Item ${idx + 1} [matching]: "${cleanText(it.instruction)}" (${pairs}) — ${it.points || 0} pts, Tagged: ${it.cognitiveLevel || 'None'}`;
        }
        if (it.itemType === 'enumeration') {
            const ans = Array.isArray(d.answers) ? d.answers.join(', ') : '';
            return `Item ${idx + 1} [enumeration]: "${cleanText(it.instruction)}" [Answers: ${ans}] — ${it.points || 0} pts, Tagged: ${it.cognitiveLevel || 'None'}`;
        }
        if (it.itemType === 'multiple_choice') {
            const choices = Array.isArray(d.choices) ? d.choices.filter(Boolean).map((c, ci) => `${['A', 'B', 'C', 'D', 'E', 'F'][ci] || ci + 1}. ${truncateWords(c, 40)}`).join(' | ') : '';
            const keyTxt = d.answerKey ? ` [Key: ${d.answerKey}]` : '';
            return `Item ${idx + 1} [multiple_choice]: "${cleanText(it.instruction)}"${choices ? ` (${choices})` : ''}${keyTxt} — ${it.points || 0} pts, Tagged: ${it.cognitiveLevel || 'None'}`;
        }
        if (it.itemType === 'true_false') {
            const corrTxt = d.tfModified && d.answerKey === 'False' && d.correction ? `, Correction: ${cleanText(d.correction)}` : '';
            return `Item ${idx + 1} [${d.tfModified ? 'modified_true_false' : 'true_false'}]: "${cleanText(it.instruction)}" [Key: ${d.answerKey || 'None'}${corrTxt}] — ${it.points || 0} pts, Tagged: ${it.cognitiveLevel || 'None'}`;
        }
        if (it.itemType === 'identification') {
            const acc = Array.isArray(d.acceptedAnswers) && d.acceptedAnswers.length > 0 ? d.acceptedAnswers.join(' / ') : (d.answerKey || '');
            return `Item ${idx + 1} [identification]: "${cleanText(it.instruction)}"${acc ? ` [Accepted: ${acc}]` : ''} — ${it.points || 0} pts, Tagged: ${it.cognitiveLevel || 'None'}`;
        }
        return `Item ${idx + 1} [${it.itemType || 'objective'}]: "${cleanText(it.instruction)}" — ${it.points || 0} pts, Tagged: ${it.cognitiveLevel || 'None'}`;
    });

    const outputContextBlock = outputSpec && (outputSpec.title || outputSpec.instructions)
        ? `\nUNIFIED PERFORMANCE / OUTPUT CONTEXT (these criteria grade this student deliverable):\n- Output Title: "${cleanText(outputSpec.title || '')}"\n- Student Instructions: "${cleanText(outputSpec.instructions || '(attached instructions file)')}"\n`
        : '';

    const prompt = `You are a STRICT university academic QA auditor checking in-app authored assessment items (written exam items or output rubric criteria) for a Table of Specifications (TOS). Feedback is advisory and ultra-concise.

TARGET SPECIFICATION:
- Course: ${courseCode} - ${courseName || 'University Course'}
- CO (${co}): "${coDescription || 'N/A'}"
- ILO (${ilo}): "${iloDescription || 'N/A'}"
- CO Syllabus Topics (evaluate against ONLY the 1–3 topics most directly relevant to ${ilo}'s statement):
${topicLines.length ? topicLines.map((t, i) => `  ${i + 1}. ${t}`).join('\n') : '  - Not specified'}
${referenceBlock ? `${referenceBlock}\n` : ''}- Allowed Bloom's Levels: ${allowedLevels.join(', ')}${outputContextBlock}

AUTHORED ITEMS FOR ${ilo}:
${itemSummaryLines.join('\n')}

EVALUATE THESE 5 CATEGORIES ("aligned", "warning", or "mismatch") and provide a 1-line rationale (<= 12 words) in "categoryNotes" for EVERY category:
1. "co": Do the items genuinely assess ${co}?
2. "ilo": Do they directly measure ${ilo} with complete, unambiguous, student-ready prompts/criteria (and accurate answer keys/choices where shown)?
3. "topics": Are they grounded in the 1–3 CO topics most relevant to ${ilo}?${referenceBlock ? ' Is their content consistent with the matching chapters of the course references (flag content that contradicts them or is outside them)?' : ''}
4. "bloom": Does each item's actual phrasing match its tagged Bloom's level and [${allowedLevels.join(', ')}]? (If flagging a bloom mismatch, detectedBloom MUST differ from taggedBloom.)
5. "scoring": Check BOTH (a) clear, fair rubric/point structure AND (b) realistic effort-to-points proportionality — flag if a low-point written exam item (e.g., 5–10 pts) demands 3+ heavy deliverables, project-scale work, or takes far more than ~1 min/pt, OR if high points are given for a trivial 1-line recall question. Do NOT comment on total ILO point allocation sums (handled separately by the UI).

CRITICAL COMPLETENESS & ANTI-RUBBER-STAMP RULES:
- Inspect EVERY question, task, answer key, and rubric criterion word-for-word for truncation, cut-off sentences, grammar breaks, placeholder/gibberish text, or missing requirements.
- If ANY item instruction is cut off mid-sentence or mid-word, incomplete, or too vague for a student to answer, you MUST mark "ilo" as "mismatch" (and "bloom" as "warning" if the cognitive action is unclear) and include a finding naming that exact item (e.g., Item 1 or Criterion 1).

CONCISENESS & TONE RULES:
- WRITE FOR TEACHERS, NOT DEVELOPERS: Use plain, natural academic language. NEVER use programming or technical jargon like "string", "strings", "JSON", "null", "array", "object", "field", or "mapping".
- "summary": max 12 words.
- "categoryNotes": 1 short sentence (<= 12 words) for EACH of the 5 categories.
- "findings": ONLY include categories that are "warning" or "mismatch" (max 4 findings).

Return strictly valid JSON:
{
  "overallStatus": "aligned | warning | mismatch",
  "summary": "Short summary (<= 12 words).",
  "categories": {
    "co": "aligned | warning | mismatch",
    "ilo": "aligned | warning | mismatch",
    "topics": "aligned | warning | mismatch",
    "bloom": "aligned | warning | mismatch",
    "scoring": "aligned | warning | mismatch"
  },
  "categoryNotes": {
    "co": "Short rationale.",
    "ilo": "Short rationale.",
    "topics": "Short rationale.",
    "bloom": "Short rationale.",
    "scoring": "Short rationale."
  },
  "findings": [
    {
      "category": "co | ilo | topics | bloom | scoring",
      "target": "Item 1 or Criterion 1",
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

        const categoryNotes = normalizeCategoryNotes(d.categoryNotes, categories, findings);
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
            findings
        };
    }

    const fallback = runFallbackAlignmentCheck({ ilo, targetPoints, allowedLevels, items: builderItems });
    return {
        ...fallback,
        parsedFiles: [],
        categoryNotes: normalizeCategoryNotes(fallback.categoryNotes, fallback.categories, fallback.findings)
    };
}

function applyDeterministicGuards({ result, allItems, allowedLevels = [] }) {
    const categories = { ...result.categories };
    const categoryNotes = { ...(result.categoryNotes || {}) };
    const findings = [...(result.findings || [])];
    const safeAllowed = Array.isArray(allowedLevels) ? allowedLevels.filter(Boolean) : [];

    const builderItems = allItems.filter(i => i.source === 'builder');

    // Guard against truncated/incomplete instructions AND disallowed Bloom's tags even if AI was overly lenient.
    let builderIdx = 0;
    for (const item of builderItems) {
        builderIdx += 1;
        const isOutCrit = item.modeBucket === 'output' || item.itemType === 'output_criterion';
        const label = isOutCrit ? `Criterion ${builderIdx}` : `Item ${builderIdx}`;
        if (!isOutCrit) {
            const incompleteReason = detectIncompleteInstruction(item);
            if (incompleteReason) {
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
        if (safeAllowed.length > 0 && item.cognitiveLevel && !safeAllowed.includes(item.cognitiveLevel)) {
            categories.bloom = 'mismatch';
            categoryNotes.bloom = `${label} uses ${item.cognitiveLevel} (allowed: ${safeAllowed.join(', ')}).`;
            if (!findings.some(f => f.category === 'bloom' && f.target === label)) {
                findings.unshift({
                    category: 'bloom',
                    target: label,
                    severity: 'warning',
                    taggedBloom: item.cognitiveLevel,
                    detectedBloom: safeAllowed[safeAllowed.length - 1] || null,
                    message: `${label} is tagged ${item.cognitiveLevel}, outside allowed levels (${safeAllowed.join(', ')}).`,
                    suggestion: `Change ${label} to one of: ${safeAllowed.join(', ')}.`
                });
            }
        }
    }

    const overallStatus = worstStatus(result.overallStatus, ...Object.values(categories));
    const upgradedToMismatch = overallStatus === 'mismatch' && result.overallStatus !== 'mismatch';
    const nextSummary = upgradedToMismatch
        ? (findings[0]?.message || 'Alignment issue detected — review the flagged items below.')
        : result.summary;
    return {
        ...result,
        overallStatus,
        summary: nextSummary,
        categories,
        categoryNotes,
        findings: findings.slice(0, 6)
    };
}

async function verifyTosAiAccess(req, pcOfferingId, examPeriod, { allowWrite = false } = {}) {
    const id = Number(pcOfferingId);
    if (!Number.isInteger(id) || id <= 0) {
        return { ok: true, record: null, canPersist: false };
    }
    const record = await loadOfferingTosRecord(id);
    if (!record) return { ok: false, status: 404, error: 'Course offering not found' };
    if (!(await canUserAccessOfferingTos(req.user, record))) {
        return { ok: false, status: 403, error: 'Access denied to this course TOS.' };
    }
    const period = normalizeExamPeriod(examPeriod || 'Midterm');
    const tosRow = period === 'Finals' ? record.finalsTos : record.midtermTos;
    const isOwner = Boolean(
        (record.instructorUserId && Number(record.instructorUserId) === Number(req.user?.user_id)) ||
        (record.instructorFacultyId && req.user?.facultyId && Number(record.instructorFacultyId) === Number(req.user.facultyId))
    );
    const canPersist = Boolean(
        allowWrite &&
        isOwner &&
        !record.isPastTerm &&
        tosRow?.status !== 'approved' &&
        tosRow?.status !== 'pending'
    );
    return { ok: true, record, canPersist };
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
        const access = await verifyTosAiAccess(req, pcOfferingId, examPeriod);
        if (!access.ok) return res.status(access.status).json({ error: access.error });
        const rows = await db.TosAlignmentResult.findAll({
            where: { pc_offering_id: pcOfferingId, exam_period: examPeriod },
            order: [['updatedAt', 'ASC'], ['id', 'ASC']]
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
            allowedCognitiveLevels = ['Remembering', 'Understanding'],
            targetPoints = 0,
            items = [],
            attachmentIds = [],
            fileOnly = false,
            contentHash = '',
            forceRefresh = false,
            outputSpec = null
        } = req.body || {};

        const access = await verifyTosAiAccess(req, pcOfferingId, examPeriod, { allowWrite: true });
        if (!access.ok) return res.status(access.status).json({ error: access.error });
        const canPersist = access.canPersist;

        const allowedLevels = Array.isArray(allowedCognitiveLevels) && allowedCognitiveLevels.length > 0
            ? allowedCognitiveLevels
            : ['Remembering', 'Understanding'];
        const topicLines = normalizeTopicsText(topics);
        const safeItems = Array.isArray(items) ? items : [];
        const numericIds = Array.isArray(attachmentIds)
            ? attachmentIds.map(Number).filter(n => Number.isInteger(n) && n > 0)
            : [];
        const attWhere = { id: numericIds };
        if (Number.isInteger(Number(pcOfferingId)) && Number(pcOfferingId) > 0) {
            attWhere.pc_offering_id = Number(pcOfferingId);
        }
        const atts = numericIds.length > 0
            ? await db.TosIloAttachment.findAll({ where: attWhere })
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
            allowedLevels,
            targetPoints,
            outputSpec
        };

        // --- SINGLE-FILE CHECK MODE ---
        if (fileOnly && atts.length > 0) {
            const att = atts[0];
            const fHash = contentHash || computeFileHash(att, { ilo, iloDescription, targetPoints, co, topicLines, allowedLevels });
            const fileResult = await evaluateSingleFileWithAi({ ...evalCtx, att });
            const checkedAt = new Date().toISOString();
            const enriched = { ...fileResult, contentHash: fHash, checkedAt };

            if (canPersist) {
                await upsertAlignmentResult({
                    pcOfferingId,
                    examPeriod,
                    iloId: iloId || (att.ilo_id || att.iloId),
                    scope: 'file',
                    attachmentId: att.id,
                    contentHash: fHash,
                    result: enriched
                }).catch(e => console.error('[TOS AI] save file alignment failed:', e.message));
            }

            return res.json(enriched);
        }

        // --- AGGREGATE ILO-WIDE CHECK MODE ---
        const builderItems = safeItems.filter(i => i.source === 'builder');
        const subResults = [];
        const fileResultsById = {};

        if (builderItems.length > 0) {
            const bRes = await evaluateBuiltItemsWithAi({ ...evalCtx, builderItems });
            subResults.push({ label: 'Built items', result: bRes });
        }

        for (const att of atts) {
            const fHash = computeFileHash(att, { ilo, iloDescription, targetPoints, co, topicLines, allowedLevels });
            let fRes = null;
            if (!forceRefresh && pcOfferingId) {
                const cached = await db.TosAlignmentResult.findOne({
                    where: {
                        pc_offering_id: Number(pcOfferingId),
                        exam_period: normalizeExamPeriod(examPeriod || 'Midterm'),
                        scope: 'file',
                        attachment_id: att.id
                    },
                    order: [['updatedAt', 'DESC'], ['id', 'DESC']]
                });
                if (cached && cached.content_hash === fHash) {
                    try { fRes = JSON.parse(cached.result_json); } catch { fRes = null; }
                }
            }
            if (!fRes) {
                fRes = await evaluateSingleFileWithAi({ ...evalCtx, att });
                const enrichedFile = { ...fRes, contentHash: fHash, checkedAt: new Date().toISOString() };
                fRes = enrichedFile;
                if (canPersist) {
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
            }
            fileResultsById[att.id] = fRes;
            subResults.push({ label: decodeDisplayFilename(att.filename), result: fRes });
        }

        if (subResults.length === 0) {
            const emptyRes = {
                demoMode: false,
                model: 'local-check',
                parsedFiles: [],
                overallStatus: 'warning',
                summary: 'No questions, tasks, or files added yet.',
                categories: { co: 'warning', ilo: 'warning', topics: 'warning', bloom: 'aligned', scoring: 'warning' },
                categoryNotes: {
                    co: 'Add items or upload a file to evaluate CO alignment.',
                    ilo: 'Add items or upload a file to evaluate ILO alignment.',
                    topics: 'No content to verify against syllabus topics yet.',
                    bloom: `Allowed levels: ${allowedLevels.join(', ')}.`,
                    scoring: `0 / ${targetPoints} pts allocated.`
                },
                findings: [],
                checkedAt: new Date().toISOString(),
                contentHash
            };
            return res.json(emptyRes);
        }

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
            categoryNotes: normalizeCategoryNotes(aggNotes, aggCategories, aggFindings),
            findings: aggFindings.slice(0, 6),
            fileResults: fileResultsById
        };

        const guarded = applyDeterministicGuards({
            result: baseAgg,
            allItems: safeItems,
            allowedLevels
        });

        const finalResult = {
            ...guarded,
            contentHash,
            checkedAt: new Date().toISOString()
        };

        if (canPersist) {
            await upsertAlignmentResult({
                pcOfferingId,
                examPeriod,
                iloId: iloId || (atts[0]?.ilo_id || atts[0]?.iloId),
                scope: 'ilo',
                attachmentId: null,
                contentHash,
                result: finalResult
            }).catch(e => console.error('[TOS AI] save ilo alignment failed:', e.message));
        }

        return res.json(finalResult);
    } catch (err) {
        console.error('[TOS AI] check-alignment error:', err);
        res.status(500).json({ error: 'Failed to analyze alignment' });
    }
});

/**
 * POST /api/tos/ai/check-tos-alignment
 * Single-call pre-submit advisory alignment check across all ILOs in a TOS using the 5 categories.
 */
router.post('/check-tos-alignment', async (req, res) => {
    try {
        const {
            pcOfferingId = null,
            courseCode = '',
            courseName = '',
            examPeriod = 'Midterm',
            assessmentFormat = 'written',
            outputSpec = null,
            outputAttachmentIds = [],
            ilos = []
        } = req.body || {};

        const normalizedPeriod = normalizeExamPeriod(examPeriod || 'Midterm');
        const access = await verifyTosAiAccess(req, pcOfferingId, normalizedPeriod, { allowWrite: true });
        if (!access.ok) return res.status(access.status).json({ error: access.error });
        const canPersist = access.canPersist;
        const numericOfferingId = Number(pcOfferingId);
        const hasOfferingScope = Number.isInteger(numericOfferingId) && numericOfferingId > 0;

        const safeIlos = Array.isArray(ilos) ? ilos : [];
        if (safeIlos.length === 0) {
            return res.json({ demoMode: false, overallStatus: 'aligned', summary: 'No ILOs to check.', results: [] });
        }

        const iloBlocks = [];
        const refBlockCache = new Map();
        const extraGeminiParts = [];
        const seenAttIds = new Set();
        let anyRefs = false;

        // Include Finals Performance / Output guide & attached brief/rubric files if present
        let outputGuideBlock = '';
        if (normalizedPeriod === 'Finals' && (assessmentFormat === 'output' || assessmentFormat === 'mixed') && outputSpec && typeof outputSpec === 'object') {
            const specLines = [];
            if (outputSpec.title) specLines.push(`  Output Title: "${truncateWords(outputSpec.title, 80)}"`);
            if (outputSpec.instructions) specLines.push(`  Instructions: "${truncateWords(outputSpec.instructions, 260)}"`);
            const outAttIdSet = new Set([
                ...(Array.isArray(outputAttachmentIds) ? outputAttachmentIds : []),
                outputSpec.instructionAttachmentId,
                outputSpec.rubricAttachmentId
            ].map(Number).filter(n => Number.isInteger(n) && n > 0));
            if (outAttIdSet.size > 0) {
                const outWhere = { id: [...outAttIdSet] };
                if (hasOfferingScope) outWhere.pc_offering_id = numericOfferingId;
                const outAtts = await db.TosIloAttachment.findAll({ where: outWhere });
                for (const att of outAtts) {
                    seenAttIds.add(Number(att.id));
                    const dispName = decodeDisplayFilename(att.filename);
                    const parsed = parseUploadedFile(path.join(uploadDir, att.filepath), dispName);
                    if (parsed.extractedText) {
                        specLines.push(`  Attached ${att.role === 'output_rubric' ? 'Rubric' : 'Instructions'} File (${dispName}): "${truncateWords(parsed.extractedText, 240)}"`);
                    } else if (parsed.geminiPart && extraGeminiParts.length < 8) {
                        extraGeminiParts.push({ text: `[Finals Output File: ${dispName}]` }, parsed.geminiPart);
                        specLines.push(`  Attached ${att.role === 'output_rubric' ? 'Rubric' : 'Instructions'} File: ${dispName} (attached visually for inspection)`);
                    } else {
                        specLines.push(`  Attached ${att.role === 'output_rubric' ? 'Rubric' : 'Instructions'} File: ${dispName}`);
                    }
                }
            }
            if (specLines.length > 0) {
                outputGuideBlock = `FINALS PERFORMANCE / OUTPUT OVERVIEW (${assessmentFormat === 'mixed' ? 'Part II of Mixed Exam' : 'Unified Performance / Output'}):\n${specLines.join('\n')}\n\n`;
            }
        }

        for (const entry of safeIlos) {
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
                    if (it.modeBucket === 'output' || it.itemType === 'output_criterion') {
                        const critTitle = d.criterionName || d.name || it.instruction || '';
                        return `  - [Output Rubric Criterion: ${truncateWords(critTitle, 80)}] "${truncateWords(d.description || it.instruction || '', 300)}" (${it.points || 0} pts, ${it.cognitiveLevel || 'None'})`;
                    }
                    if (isOpenEndedItemType(it.itemType)) {
                        const sm = d.scoringMethod || 'points_guide';
                        const scoringInfo = d.rubricRef
                            ? 'shared rubric'
                            : sm === 'holistic'
                                ? `holistic rubric (${(d.holisticLevels || []).length} levels)`
                                : sm === 'rubric_file'
                                    ? 'rubric file attached'
                                    : sm === 'points_guide'
                                        ? (d.answerGuide ? 'points + answer guide' : 'points only')
                                        : `analytic rubric (${(d.criteria || []).map(c => `${c.name} ${c.points}pts`).join(', ')})`;
                        const typeTag = (it.itemType === 'essay' || it.itemType === 'essay_open_ended') ? 'Essay' : 'Task / Output';
                        return `  - [${typeTag}${d.title ? `: ${truncateWords(d.title, 70)}` : ''}] "${truncateWords(it.instruction || '(file instructions)', 420)}" (${it.points || 0} pts, ${it.cognitiveLevel || 'None'}, ${scoringInfo})`;
                    }
                    if (it.itemType === 'matching') {
                        const pSummary = (d.pairs || []).slice(0, 5).map(p => `${p.prompt} -> ${p.answer}`).join('; ');
                        return `  - [Matching] "${truncateWords(it.instruction || '', 160)}" [${truncateWords(pSummary, 220)}] (${it.points || 0} pts, ${it.cognitiveLevel || 'None'})`;
                    }
                    if (it.itemType === 'enumeration') {
                        return `  - [Enumeration] "${truncateWords(it.instruction || '', 220)}" [Answers: ${truncateWords((d.answers || []).join(', '), 160)}] (${it.points || 0} pts, ${it.cognitiveLevel || 'None'})`;
                    }
                    if (it.itemType === 'multiple_choice') {
                        const choices = Array.isArray(d.choices)
                            ? d.choices.filter(Boolean).map((c, ci) => `${['A', 'B', 'C', 'D', 'E', 'F'][ci] || ci + 1}. ${truncateWords(c, 55)}`).join(' | ')
                            : '';
                        const keyTxt = d.answerKey ? ` [Key: ${d.answerKey}]` : '';
                        return `  - [multiple_choice] "${truncateWords(it.instruction || '', 420)}"${choices ? ` (${choices})` : ''}${keyTxt} (${it.points || 0} pts, ${it.cognitiveLevel || 'None'})`;
                    }
                    if (it.itemType === 'true_false') {
                        const corrTxt = d.tfModified && d.answerKey === 'False' && d.correction ? `, Correction: ${cleanText(d.correction)}` : '';
                        return `  - [${d.tfModified ? 'modified_true_false' : 'true_false'}] "${truncateWords(it.instruction || '', 360)}" [Key: ${d.answerKey || 'None'}${corrTxt}] (${it.points || 0} pts, ${it.cognitiveLevel || 'None'})`;
                    }
                    if (it.itemType === 'identification') {
                        const acc = Array.isArray(d.acceptedAnswers) && d.acceptedAnswers.length > 0 ? d.acceptedAnswers.join(' / ') : (d.answerKey || '');
                        return `  - [identification] "${truncateWords(it.instruction || '', 360)}"${acc ? ` [Accepted: ${truncateWords(acc, 90)}]` : ''} (${it.points || 0} pts, ${it.cognitiveLevel || 'None'})`;
                    }
                    return `  - [${it.itemType || 'question'}] "${truncateWords(it.instruction || '', 360)}" (${it.points || 0} pts, ${it.cognitiveLevel || 'None'})`;
                }
                return `  - [Uploaded File Section Summary] "${truncateWords(it.instruction || '', 120)}" (${it.points || 0} pts, tagged ${it.cognitiveLevel || 'None'})`;
            });
            const fileLines = [];
            if (Array.isArray(entry.attachmentIds) && entry.attachmentIds.length > 0) {
                const numericIds = entry.attachmentIds.map(Number).filter(n => Number.isInteger(n) && n > 0 && !seenAttIds.has(n));
                if (numericIds.length > 0) {
                    const attWhere = { id: numericIds };
                    if (hasOfferingScope) attWhere.pc_offering_id = numericOfferingId;
                    const atts = await db.TosIloAttachment.findAll({ where: attWhere });
                    for (const att of atts) {
                        seenAttIds.add(Number(att.id));
                        const dispName = decodeDisplayFilename(att.filename);
                        const parsed = parseUploadedFile(path.join(uploadDir, att.filepath), dispName);
                        if (parsed.extractedText) {
                            fileLines.push(`  - File (${att.role || 'assessment'}): ${dispName} — "${truncateWords(parsed.extractedText, 220)}"`);
                        } else if (parsed.geminiPart && extraGeminiParts.length < 8) {
                            extraGeminiParts.push({ text: `[${entry.co} ${entry.ilo} File: ${dispName}]` }, parsed.geminiPart);
                            fileLines.push(`  - File (${att.role || 'assessment'}): ${dispName} (attached visually for inspection)`);
                        } else {
                            fileLines.push(`  - File (${att.role || 'assessment'}): ${dispName} (attached PDF/document)`);
                        }
                    }
                }
            }
            iloBlocks.push(
                `${entry.co} · ${entry.ilo} (Allowed Bloom's: ${(entry.allowedCognitiveLevels || []).join(', ')})\n`
                + (entry.coDescription ? `  CO: "${truncateWords(entry.coDescription, 130)}"\n` : '')
                + `  ILO: "${truncateWords(entry.iloDescription || '', 140)}"\n`
                + (topicText ? `  CO Topics: ${truncateWords(topicText, 180)}\n` : '')
                + (refLines ? `${refLines}\n` : '')
                + (itemLines.length ? itemLines.join('\n') + '\n' : '')
                + (fileLines.length ? fileLines.join('\n') + '\n' : '')
            );
        }

        const prompt = `You are reviewing a ${examPeriod} Table of Specifications (TOS) for ${courseCode} - ${courseName || 'University Course'} before submission. Evaluate each ILO across 5 pillars: co, ilo, topics, bloom, scoring.

IMPORTANT FAIRNESS & CLARITY RULES:
- [Uploaded File Section Summary] lines are brief labels summarizing sections inside an attached exam/rubric PDF. Do NOT flag a section summary just because it is brief — ONLY flag it if the section's topic or Bloom's tag clearly contradicts the ILO or CO.
- CRITICAL COMPLETENESS RULE: For in-app questions and tasks, inspect instructions carefully. If ANY instruction is genuinely incomplete, placeholder/gibberish, or too vague for a student to answer, mark that ILO as "mismatch", include "ilo" in "flaggedCategories", and explain which item is incomplete. (Note: a trailing "…" on a long excerpt above is only a display summary cap — do NOT treat a trailing "…" alone as a cut-off question.)
- Do NOT flag or comment on total ILO point allocation sums (already verified before submit). For "scoring", check BOTH fair rubric/point structure AND realistic effort-to-points proportionality (e.g., flag if a 5–10 pt written exam task demands 3+ heavy deliverables, full software builds, or live presentations, or if high points are given for a trivial 1-line recall item).
- Write clear, plain-English "note" explanations for college teachers (1 sentence, <= 22 words). NEVER use developer or programming jargon such as "string", "strings", "JSON", "null", "array", "object", "field", "mapping", or "mapped".
- Only include categories in "flaggedCategories" if status is "warning" or "mismatch" (empty [] when aligned).${anyRefs ? `
- For "topics", also check that in-app content is consistent with the matching chapters of the listed Course References.` : ''}

${outputGuideBlock}TOS ITEMS TO REVIEW:
${iloBlocks.join('\n')}

Return strictly valid JSON with one entry in "results" for EVERY listed (co, ilo):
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

        const aiParts = [{ text: prompt }, ...extraGeminiParts];
        const aiResp = await callGeminiJson(aiParts, { temperature: 0.25 });

        const persistTosCheckResults = async (finalResults, modelUsed) => {
            if (!pcOfferingId || !Array.isArray(finalResults)) return;
            if (!canPersist || !hasOfferingScope || modelUsed === 'heuristic-fallback') return;
            for (const r of finalResults) {
                const matchedEntry = safeIlos.find(e => e.co === r.co && e.ilo === r.ilo);
                const numericIloId = Number(matchedEntry?.iloId);
                if (!Number.isInteger(numericIloId) || numericIloId <= 0) continue;
                const entryHash = matchedEntry?.contentHash ? String(matchedEntry.contentHash) : '';
                // Keep a fresh detailed per-ILO check whose hash still matches; overwrite if stale or only pre-submit
                const existingDetailed = await db.TosAlignmentResult.findOne({
                    where: {
                        pc_offering_id: numericOfferingId,
                        exam_period: normalizedPeriod,
                        ilo_id: numericIloId,
                        scope: 'ilo'
                    },
                    attributes: ['id', 'content_hash']
                }).catch(() => null);
                if (
                    existingDetailed &&
                    existingDetailed.content_hash &&
                    existingDetailed.content_hash !== 'pre-submit' &&
                    (!entryHash || existingDetailed.content_hash === entryHash)
                ) {
                    continue;
                }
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
                    examPeriod: normalizedPeriod,
                    iloId: numericIloId,
                    scope: 'ilo',
                    contentHash: entryHash || 'pre-submit',
                    result: {
                        model: modelUsed,
                        source: 'pre-submit',
                        overallStatus: r.status,
                        summary: r.note || (r.status === 'aligned' ? 'Aligned across all 5 categories.' : 'Advisory alignment note from pre-submission check.'),
                        categories,
                        categoryNotes,
                        findings
                    }
                }).catch(() => {});
            }
        };

        if (aiResp.ok && aiResp.data && Array.isArray(aiResp.data.results)) {
            const byKey = new Map();
            aiResp.data.results.forEach(r => {
                const k = `${cleanText(r.co || '')}|${cleanText(r.ilo || '')}`;
                if (k !== '|') byKey.set(k, r);
            });
            const normalizedResults = safeIlos.map(entry => {
                const coVal = cleanText(entry.co || '');
                const iloVal = cleanText(entry.ilo || '');
                const r = byKey.get(`${coVal}|${iloVal}`) || {};
                let status = normalizeStatus(r.status);
                const flagged = Array.isArray(r.flaggedCategories)
                    ? r.flaggedCategories.map(c => normalizeCategory(c)).filter((v, i, a) => a.indexOf(v) === i)
                    : [];
                let note = cleanText(r.note || (status === 'aligned' ? 'Aligned across all 5 categories.' : ''));
                const entryAllowed = Array.isArray(entry.allowedCognitiveLevels) ? entry.allowedCognitiveLevels.filter(Boolean) : [];

                const builderList = (entry.items || []).filter(i => i.source === 'builder');
                let bIdx = 0;
                const detNotes = [];
                for (const b of builderList) {
                    bIdx += 1;
                    const isOutCrit = b.modeBucket === 'output' || b.itemType === 'output_criterion';
                    const lbl = isOutCrit ? `Criterion ${bIdx}` : `Item ${bIdx}`;
                    if (!isOutCrit) {
                        const inc = detectIncompleteInstruction(b);
                        if (inc) {
                            status = 'mismatch';
                            if (!flagged.includes('ilo')) flagged.push('ilo');
                            detNotes.push(`${lbl}: ${inc}`);
                        }
                    }
                    if (entryAllowed.length > 0 && b.cognitiveLevel && !entryAllowed.includes(b.cognitiveLevel)) {
                        status = 'mismatch';
                        if (!flagged.includes('bloom')) flagged.push('bloom');
                        detNotes.push(`${lbl} uses ${b.cognitiveLevel}, outside allowed levels (${entryAllowed.join(', ')}).`);
                    }
                }
                if (detNotes.length > 0) {
                    note = detNotes.slice(0, 2).join(' ');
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
            const r = runFallbackAlignmentCheck({
                ilo: entry.ilo,
                targetPoints: entry.targetPoints || 0,
                allowedLevels: entry.allowedCognitiveLevels || [],
                items: entry.items || []
            });
            const flagged = CATEGORIES.filter(c => r.categories[c] !== 'aligned');
            return {
                co: entry.co,
                ilo: entry.ilo,
                status: r.overallStatus,
                flaggedCategories: flagged,
                note: r.findings[0]?.message || 'AI check unavailable — verify CO/ILO/topic alignment manually.'
            };
        });
        const anyMismatch = results.some(r => r.status === 'mismatch');
        return res.json({
            demoMode: true,
            model: 'heuristic-fallback',
            overallStatus: anyMismatch ? 'mismatch' : 'warning',
            summary: anyMismatch
                ? 'AI check unavailable — deterministic completeness or Bloom issues found.'
                : 'AI check temporarily unavailable — basic completeness and Bloom checks passed; verify content alignment manually.',
            results
        });
    } catch (err) {
        console.error('[TOS AI] check-tos-alignment error:', err);
        res.status(500).json({ error: 'Failed to run pre-submit alignment check' });
    }
});

module.exports = router;
