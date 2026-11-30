/**
 * Classifies a COAEP assessment tool name into its primary authoring mode:
 *  - 'objective': Closed-ended Objective Test Questionnaire (MC, True/False, Identification, Matching, Enumeration)
 *  - 'rubric':    Open-ended / Performance Non-Objective Assessment (Task + Analytic/Holistic/File Rubric or Points + Guide)
 *  - 'mixed':     Explicitly combines both Objective and Non-Objective components (e.g., "Written Exam: Objective & Essay")
 */

const OBJECTIVE_EXPLICIT = /\b(objective[\s-]*type|multiple[\s-]*choice|identification|true[\s/]*false|matching[\s-]*type|enumeration|quiz)\b/i;

const RUBRIC_KEYWORDS = /\b(rubric|essay|practical|practicum|lab|laboratory|diagram|prototype|wirefram\w*|project|report|defense|case[\s-]*study|presentation|simulation|portfolio|demo|demonstration|coding|configur\w*|troubleshoot\w*|design|modeling|modelling|document\w*|plan|review|tuning|dashboard|pipeline|playbook|task|persona|empathy|card[\s-]*sorting|heuristic|exercise|proof|workflow|architecture|analysis|system|module|application|integration|implementation|script|solution|deliverable|artifact|benchmark|framework|proposal|package|crud|software|code|refactor\w*|audit|evaluation|critique|capstone|activity)\b/i;

const OBJECTIVE_SECONDARY = /\b(written|exam|test|worksheet|problem[\s-]*set|query[\s-]*exam|assessment)\b/i;

export const OBJECTIVE_ITEM_TYPES = [
    { value: 'multiple_choice', label: 'Multiple Choice' },
    { value: 'true_false', label: 'True / False' },
    { value: 'identification', label: 'Identification' },
    { value: 'matching', label: 'Matching Type' },
    { value: 'enumeration', label: 'Enumeration' }
];

export const ALL_OBJECTIVE_TYPES = new Set(OBJECTIVE_ITEM_TYPES.map(t => t.value));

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

export const NON_OBJECTIVE_SUBTYPES = [
    'Essay',
    'Practical / Lab Task',
    'Diagram / Design',
    'Case Study / Report',
    'Project / Performance'
];

export function inferNonObjectiveSubtype(toolName = '') {
    const t = String(toolName || '').toLowerCase();
    if (/\bessay\b/.test(t)) return 'Essay';
    if (/\b(diagram|wirefram|prototype|design|model|persona|empathy|card[\s-]*sorting|flowchart|architecture)\b/.test(t)) return 'Diagram / Design';
    if (/\b(practical|practicum|lab|laboratory|coding|code|configur|troubleshoot|tuning|deployment|simulation|exercise|implementation|script|refactor)\b/.test(t)) return 'Practical / Lab Task';
    if (/\b(case[\s-]*study|report|heuristic|review|document|specification|plan|audit|evaluation|analysis|critique|benchmark|proposal)\b/.test(t)) return 'Case Study / Report';
    return 'Project / Performance';
}

export function classifyAssessmentTool(toolName = '', iloLabel = '') {
    const clean = String(toolName || '').trim();
    const iloNorm = String(iloLabel || '').trim().toUpperCase();
    const isHigherOrderIlo = iloNorm === 'ILO2' || iloNorm === 'ILO3';

    if (!clean) {
        if (isHigherOrderIlo) {
            return {
                mode: 'rubric',
                toolName: 'Performance / Rubric-Based Assessment',
                shortLabel: 'Non-Objective',
                badgeLabel: 'Non-Objective · Project / Performance',
                defaultSubtype: 'Project / Performance',
                expectedHint: 'Task prompt(s) with rubric or scoring guide aligned to the ILO.'
            };
        }
        return {
            mode: 'objective',
            toolName: 'Objective-Type Assessment',
            shortLabel: 'Objective',
            badgeLabel: 'Objective · Test Questions',
            defaultSubtype: null,
            expectedHint: 'Closed-ended objective questions (Multiple Choice, True/False, Identification, Matching, Enumeration).'
        };
    }

    const hasExplicitObj = OBJECTIVE_EXPLICIT.test(clean);
    const hasRubric = RUBRIC_KEYWORDS.test(clean);
    const hasSecondaryObj = OBJECTIVE_SECONDARY.test(clean);
    const hasMixedJoiner = /(\+|&|\band\b|\bwith\b|\/)/i.test(clean);

    let mode = isHigherOrderIlo ? 'rubric' : 'objective';
    if (hasExplicitObj && hasRubric && hasMixedJoiner) {
        mode = 'mixed';
    } else if (hasExplicitObj) {
        mode = 'objective';
    } else if (hasRubric) {
        mode = 'rubric';
    } else if (hasSecondaryObj) {
        mode = 'objective';
    }

    if (mode === 'mixed') {
        const subtype = inferNonObjectiveSubtype(clean);
        return {
            mode: 'mixed',
            toolName: clean,
            shortLabel: 'Mixed',
            badgeLabel: 'Mixed · Questions & Tasks',
            defaultSubtype: subtype,
            expectedHint: `Combines objective questions and non-objective tasks aligned to "${clean}".`
        };
    }

    if (mode === 'rubric') {
        const subtype = inferNonObjectiveSubtype(clean);
        return {
            mode: 'rubric',
            toolName: clean,
            shortLabel: 'Non-Objective',
            badgeLabel: `Non-Objective · ${subtype}`,
            defaultSubtype: subtype,
            expectedHint: `Task prompt(s) with rubric or scoring guide aligned to "${clean}".`
        };
    }

    return {
        mode: 'objective',
        toolName: clean,
        shortLabel: 'Objective',
        badgeLabel: 'Objective · Test Questions',
        defaultSubtype: null,
        expectedHint: `Closed-ended objective items aligned to "${clean}".`
    };
}

export function getAllowedCognitiveLevels(iloId) {
    if (iloId === 'ILO1') return ['Remembering', 'Understanding'];
    if (iloId === 'ILO2') return ['Applying', 'Analyzing'];
    if (iloId === 'ILO3') return ['Evaluating', 'Creating'];
    return ['Remembering', 'Understanding', 'Applying', 'Analyzing', 'Evaluating', 'Creating'];
}

export function sumRubricCriteriaPoints(criteria = []) {
    if (!Array.isArray(criteria)) return 0;
    return criteria.reduce((sum, c) => sum + (Number(c?.points) || 0), 0);
}

export function isObjectiveItemType(itemType) {
    return OBJECTIVE_ITEM_TYPES.some(t => t.value === itemType);
}
