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

/**
 * Recommends default AI Suggest item type(s) grounded to what the ILO
 * statement actually asks students to do and its Bloom's level.
 */
export function recommendTypesForIlo(iloDescription = '', bloomLevel = '') {
    const text = String(iloDescription || '').toLowerCase();
    const level = String(bloomLevel || '').toLowerCase();

    const taskOutputVerb = /\b(develop|build|create|design|construct|implement|produce|code|program|prototype|model|architect|integrate|demonstrate|present|perform|simulate|configure)\b/i.test(text);
    const essayVerb = /\b(explain|discuss|compare|contrast|evaluate|justify|defend|critique|analyze|analyse|diagnose|interpret|argue|reflect|propose)\b/i.test(text);
    const recallVerb = /\b(define|list|enumerate|identify|name|state|recall|label|match|recognize|distinguish|describe)\b/i.test(text);

    if (taskOutputVerb || level === 'creating') {
        return {
            defaultTypes: ['non_objective_task'],
            reason: 'This outcome asks students to create or apply a hands-on output — Task / Output fits well, or choose any format you prefer.'
        };
    }

    if (essayVerb && ['analyzing', 'evaluating'].includes(level)) {
        return {
            defaultTypes: ['essay'],
            reason: 'This outcome asks students to analyze or evaluate — Essay fits well, or pick any other item type.'
        };
    }

    if (essayVerb) {
        return {
            defaultTypes: ['multiple_choice', 'essay'],
            reason: 'This outcome asks students to explain or compare ideas — Multiple Choice or Essay both work well.'
        };
    }

    if (recallVerb) {
        return {
            defaultTypes: ['multiple_choice', 'identification'],
            reason: 'This outcome focuses on identifying or describing key concepts — select any item type(s) you want.'
        };
    }

    return {
        defaultTypes: ['multiple_choice'],
        reason: 'Select one or more item types below to match how you want to assess this outcome.'
    };
}
