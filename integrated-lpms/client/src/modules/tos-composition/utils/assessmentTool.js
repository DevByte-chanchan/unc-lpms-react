/**
 * Unified Written Exam & Finals Output item types and helpers.
 * COAEP assessment_tool classification has been removed from TOS per Dean guidelines.
 */

import {
    BLOOM_ORDER,
    extractBloomTag,
    getAllowedCognitiveLevels as getAllowedCognitiveLevelsFromBloom
} from './bloomUtils.js';

export { BLOOM_ORDER, extractBloomTag };

export const OBJECTIVE_ITEM_TYPES = [
    { value: 'multiple_choice', label: 'Multiple Choice' },
    { value: 'true_false', label: 'True / False' },
    { value: 'identification', label: 'Identification' },
    { value: 'matching', label: 'Matching Type' },
    { value: 'enumeration', label: 'Enumeration' }
];

export const ESSAY_ITEM_TYPE = {
    value: 'essay',
    label: 'Essay'
};

export const TASK_OUTPUT_ITEM_TYPE = {
    value: 'non_objective_task',
    label: 'Task / Output'
};

export const WRITTEN_ITEM_TYPES = [
    ...OBJECTIVE_ITEM_TYPES,
    ESSAY_ITEM_TYPE,
    TASK_OUTPUT_ITEM_TYPE
];

export const ALL_OBJECTIVE_TYPES = new Set(OBJECTIVE_ITEM_TYPES.map(t => t.value));
export const OPEN_ENDED_TYPES = new Set(['essay', 'non_objective_task', 'rubric_criterion', 'essay_open_ended', 'task_output']);

export const TASK_SCORING_METHODS = [
    { value: 'analytic', label: 'Analytic rubric' },
    { value: 'holistic', label: 'Holistic rubric' },
    { value: 'rubric_file', label: 'Rubric file' },
    { value: 'points_guide', label: 'Points + guide' }
];

export const DEFAULT_PART_DIRECTIONS = {
    multiple_choice: 'Encircle the letter of the best answer.',
    true_false: 'Write True if the statement is correct; otherwise write False.',
    true_false_modified: 'Write True if the statement is correct. If False, write the correct word or phrase.',
    identification: 'Write the correct term or answer on the space provided.',
    matching: 'Match each item in Column A with the corresponding option in Column B.',
    enumeration: 'List the required answers for each item.'
};

export function getAllowedCognitiveLevels(iloOrLabel, rawDescription = '') {
    if (iloOrLabel && typeof iloOrLabel === 'object') {
        if (Array.isArray(iloOrLabel.allowedCognitiveLevels) && iloOrLabel.allowedCognitiveLevels.length > 0) {
            return iloOrLabel.allowedCognitiveLevels;
        }
        return getAllowedCognitiveLevelsFromBloom({
            bloomLevel: iloOrLabel.bloomLevel || iloOrLabel.bloom_level || null,
            description: iloOrLabel.rawDescription || iloOrLabel.description || '',
            id: iloOrLabel.id || iloOrLabel.iloLabel || ''
        });
    }
    return getAllowedCognitiveLevelsFromBloom({
        description: rawDescription || '',
        id: typeof iloOrLabel === 'string' ? iloOrLabel : ''
    });
}

export function sumRubricCriteriaPoints(criteria = []) {
    if (!Array.isArray(criteria)) return 0;
    return criteria.reduce((sum, c) => sum + (Number(c?.points) || 0), 0);
}

export function isObjectiveItemType(itemType) {
    return ALL_OBJECTIVE_TYPES.has(itemType);
}

export function isOpenEndedItemType(itemType) {
    return OPEN_ENDED_TYPES.has(itemType);
}

export function isEssayItemType(itemType) {
    return itemType === 'essay' || itemType === 'essay_open_ended';
}

export function getItemTypeLabel(itemType) {
    if (itemType === 'output_criterion') return 'Output Rubric Criterion';
    if (isEssayItemType(itemType)) return ESSAY_ITEM_TYPE.label;
    if (OPEN_ENDED_TYPES.has(itemType)) return TASK_OUTPUT_ITEM_TYPE.label;
    const found = OBJECTIVE_ITEM_TYPES.find(t => t.value === itemType);
    return found ? found.label : 'Multiple Choice';
}

const LEAD_BOILERPLATE_RE = /^(?:(?:at the end of (?:the |this )?(?:course|module|unit|lesson|topic|semester)[,\s]+)?(?:the )?(?:students?|learners?)?\s*(?:will|shall|should|can|must)?\s*(?:be able to\s+)?)/i;

const CREATE_TASK_VERBS = new Set([
    'create', 'design', 'develop', 'build', 'construct', 'implement', 'produce',
    'prototype', 'architect', 'engineer', 'deploy', 'configure', 'assemble',
    'integrate', 'code', 'program', 'simulate', 'perform', 'present', 'compose',
    'craft', 'fabricate', 'author', 'pitch', 'execute', 'demonstrate', 'wireframe',
    'sketch', 'draft', 'model'
]);

const OBJECTIVE_VERBS = new Set([
    'define', 'list', 'enumerate', 'identify', 'name', 'state', 'recall', 'label',
    'match', 'recognize', 'recognise', 'distinguish', 'differentiate', 'classify',
    'categorize', 'categorise', 'describe', 'outline', 'summarize', 'summarise',
    'paraphrase', 'illustrate', 'locate', 'select', 'tell', 'recite', 'memorize',
    'memorise', 'specify', 'cite', 'quote', 'pinpoint', 'trace', 'convert',
    'translate', 'restate', 'tabulate', 'associate', 'group', 'sort', 'order',
    'sequence', 'express', 'recognize'
]);

const STRICT_RECALL_VERBS = new Set([
    'define', 'list', 'enumerate', 'identify', 'name', 'state', 'recall', 'label',
    'match', 'recognize', 'recognise', 'memorize', 'memorise', 'recite', 'cite', 'quote'
]);

const ESSAY_REASONING_VERBS = new Set([
    'explain', 'discuss', 'compare', 'contrast', 'analyze', 'analyse', 'examine',
    'evaluate', 'justify', 'defend', 'critique', 'criticize', 'criticise', 'assess',
    'appraise', 'judge', 'argue', 'debate', 'reflect', 'recommend', 'prioritize',
    'prioritise', 'propose', 'diagnose', 'investigate', 'troubleshoot', 'interpret',
    'infer', 'deduce', 'conclude', 'relate', 'verify', 'validate', 'audit', 'review',
    'synthesize', 'synthesise', 'formulate', 'apply', 'solve', 'compute', 'calculate',
    'derive', 'employ', 'utilize', 'utilise', 'use', 'adapt', 'modify', 'predict',
    'estimate', 'determine', 'plan', 'distinguish', 'differentiate'
]);

const INFINITIVE_BUILD_RE = /\bto\s+(create|develop|build|construct|implement|produce|prototype|architect|deploy|configure|assemble|integrate|perform|present|simulate|wireframe)\b|\bto\s+design\s+(?:a|an|the)\b/i;

function extractLeadActionVerbs(cleanDescription = '') {
    const stripped = String(cleanDescription || '').trim().replace(LEAD_BOILERPLATE_RE, '').trim();
    const verbs = [];
    // Only capture contiguous opening action verbs (e.g., "Design and create...", "Design, develop, and test...")
    // so nouns later in the sentence ("...and code quality standards", "...software design models") never false-trigger!
    const openingChainRe = /^([a-z]+)(?:(?:\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or|then)\s+)([a-z]+)){0,3}\b/i;
    const chainMatch = stripped.match(openingChainRe);
    if (chainMatch) {
        const tokens = chainMatch[0]
            .toLowerCase()
            .split(/\s*,\s*|\s+/)
            .filter(t => t && !['and', 'or', 'then'].includes(t));
        for (const tok of tokens) {
            if (!verbs.includes(tok)) verbs.push(tok);
        }
    }
    // Also capture explicit infinitive deliverable clauses like "Apply OOP principles to build a..."
    const infMatch = stripped.match(INFINITIVE_BUILD_RE);
    if (infMatch) {
        const infVerb = (infMatch[1] || 'design').toLowerCase();
        if (!verbs.includes(infVerb)) verbs.push(infVerb);
    }
    return { stripped, leadVerb: verbs[0] || '', leadVerbs: verbs };
}

function isExplicitTaskLeadVerb(verb, strippedText) {
    if (!CREATE_TASK_VERBS.has(verb)) return false;
    // "Demonstrate understanding/knowledge/awareness..." is comprehension, not a hands-on deliverable
    if (verb === 'demonstrate' && /\bdemonstrate\s+(?:an?\s+)?(?:understanding|knowledge|awareness|comprehension|familiarity|grasp)\b/i.test(strippedText)) {
        return false;
    }
    // "Compose an essay / reflection / argument..." is an essay
    if (verb === 'compose' && /\bcompose\s+(?:an?\s+)?(?:essay|paper|reflection|argument|critique|response|paragraph)\b/i.test(strippedText)) {
        return false;
    }
    return true;
}

/**
 * Recommends default AI Suggest item type(s) grounded to what the ILO's
 * opening action verb actually asks students to do, its Bloom's level, and ILO position.
 */
export function recommendTypesForIlo(iloDescription = '', bloomLevel = '', iloLabel = '') {
    const { cleanDescription } = extractBloomTag(iloDescription || '');
    const { stripped, leadVerb, leadVerbs } = extractLeadActionVerbs(cleanDescription);
    const level = String(bloomLevel || '').toLowerCase();
    const isIlo1 = /^ILO\s*1$/i.test(String(iloLabel || '').trim());

    const hasTaskLeadVerb = leadVerbs.some(v => isExplicitTaskLeadVerb(v, stripped));
    const hasObjectiveLeadVerb = leadVerbs.some(v => OBJECTIVE_VERBS.has(v));
    const hasEssayLeadVerb = leadVerbs.some(v => ESSAY_REASONING_VERBS.has(v));
    const isEnumVerb = leadVerbs.includes('enumerate') || leadVerbs.includes('list');
    const isMatchClassifyVerb = leadVerbs.some(v => ['match', 'classify', 'categorize', 'categorise', 'distinguish', 'differentiate'].includes(v));

    // 1. Explicit hands-on creation / build / performance action verb always suggests Task / Output
    if (hasTaskLeadVerb) {
        return {
            defaultTypes: ['non_objective_task'],
            reason: 'This outcome asks students to create, build, or perform a hands-on output — Task / Output fits well, or choose any format you prefer.'
        };
    }

    // 2. Assume ILO1 is Objective by default unless it explicitly asks to design/create/build
    if (isIlo1) {
        if (isEnumVerb) {
            return {
                defaultTypes: ['multiple_choice', 'enumeration'],
                reason: 'ILO1 focuses on foundational recall — Multiple Choice or Enumeration fit well, or choose any format you prefer.'
            };
        }
        if (isMatchClassifyVerb) {
            return {
                defaultTypes: ['multiple_choice', 'matching'],
                reason: 'ILO1 focuses on distinguishing or classifying concepts — Multiple Choice or Matching Type fit well, or choose any format you prefer.'
            };
        }
        return {
            defaultTypes: ['multiple_choice', 'identification'],
            reason: 'ILO1 focuses on foundational concepts — objective item types fit well, or choose any format you prefer.'
        };
    }

    // 3. Creating level without an explicit recall verb suggests Task / Output
    if (level === 'creating' && !STRICT_RECALL_VERBS.has(leadVerb)) {
        return {
            defaultTypes: ['non_objective_task'],
            reason: 'This outcome is at the Creating level — Task / Output fits well, or choose Essay or any other format.'
        };
    }

    // 4. Applying / Analyzing / Evaluating: written reasoning, case application, or analysis fits Essay well
    if (['applying', 'analyzing', 'evaluating'].includes(level)) {
        if (STRICT_RECALL_VERBS.has(leadVerb)) {
            return {
                defaultTypes: isEnumVerb ? ['multiple_choice', 'enumeration'] : ['multiple_choice', 'identification'],
                reason: 'This outcome asks students to identify or recall key concepts — objective items fit well, or choose Essay.'
            };
        }
        return {
            defaultTypes: ['essay'],
            reason: level === 'applying'
                ? 'This outcome focuses on applying concepts or solving scenarios — Essay fits well, or choose Objective or Task / Output.'
                : 'This outcome focuses on analyzing or evaluating ideas — Essay fits well, or choose any other item type.'
        };
    }

    // 5. Remembering / Understanding (non-ILO1)
    if (isEnumVerb) {
        return {
            defaultTypes: ['multiple_choice', 'enumeration'],
            reason: 'This outcome asks students to list or enumerate concepts — Multiple Choice or Enumeration fit well.'
        };
    }
    if (isMatchClassifyVerb) {
        return {
            defaultTypes: ['multiple_choice', 'matching'],
            reason: 'This outcome asks students to distinguish or classify concepts — Multiple Choice or Matching Type fit well.'
        };
    }
    if (hasObjectiveLeadVerb) {
        return {
            defaultTypes: ['multiple_choice', 'identification'],
            reason: 'This outcome focuses on identifying or describing key concepts — objective items fit well, or choose any format you prefer.'
        };
    }
    if (hasEssayLeadVerb) {
        return {
            defaultTypes: ['multiple_choice'],
            reason: 'This outcome asks students to explain or compare ideas — Multiple Choice or Essay both work well.'
        };
    }

    return {
        defaultTypes: ['multiple_choice'],
        reason: 'Select one or more item types below to match how you want to assess this outcome.'
    };
}
