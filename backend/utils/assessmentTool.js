/**
 * Backend mirror of COAEP assessment tool classification.
 */

const OBJECTIVE_EXPLICIT = /\b(objective[\s-]*type|multiple[\s-]*choice|identification|true[\s/]*false|matching[\s-]*type|enumeration|quiz)\b/i;

const RUBRIC_KEYWORDS = /\b(rubric|essay|practical|lab|laboratory|diagram|prototype|wirefram\w*|project|report|defense|case[\s-]*study|presentation|simulation|portfolio|demo|demonstration|coding|configur\w*|troubleshoot\w*|design|modeling|modelling|document\w*|plan|review|tuning|dashboard|pipeline|playbook|task|persona|empathy|card[\s-]*sorting|heuristic|exercise|proof|workflow)\b/i;

const OBJECTIVE_SECONDARY = /\b(written|exam|test|worksheet|problem[\s-]*set|query[\s-]*exam|assessment)\b/i;

export const ALL_OBJECTIVE_TYPES = new Set(['multiple_choice', 'true_false', 'identification', 'matching', 'enumeration']);

export function inferNonObjectiveSubtype(toolName = '') {
    const t = String(toolName || '').toLowerCase();
    if (/\bessay\b/.test(t)) return 'Essay';
    if (/\b(diagram|wirefram|prototype|design|model|persona|empathy|card[\s-]*sorting|flowchart)\b/.test(t)) return 'Diagram / Design';
    if (/\b(practical|lab|laboratory|coding|configur|troubleshoot|tuning|deployment|simulation|exercise)\b/.test(t)) return 'Practical / Lab Task';
    if (/\b(case[\s-]*study|report|heuristic|review|document|specification|plan|audit|evaluation)\b/.test(t)) return 'Case Study / Report';
    return 'Project / Performance';
}

export function classifyAssessmentTool(toolName = '') {
    const clean = String(toolName || '').trim();
    if (!clean) {
        return {
            mode: 'objective',
            toolName: 'Objective-Type Assessment',
            shortLabel: 'Objective',
            defaultSubtype: null
        };
    }

    const hasExplicitObj = OBJECTIVE_EXPLICIT.test(clean);
    const hasRubric = RUBRIC_KEYWORDS.test(clean);
    const hasSecondaryObj = OBJECTIVE_SECONDARY.test(clean);
    const hasMixedJoiner = /(\+|&|\band\b|\bwith\b|\/)/i.test(clean);

    let mode = 'objective';
    if (hasExplicitObj && hasRubric && hasMixedJoiner) {
        mode = 'mixed';
    } else if (hasExplicitObj) {
        mode = 'objective';
    } else if (hasRubric) {
        mode = 'rubric';
    } else if (hasSecondaryObj) {
        mode = 'objective';
    }

    return {
        mode,
        toolName: clean,
        shortLabel: mode === 'mixed' ? 'Mixed' : mode === 'rubric' ? 'Non-Objective' : 'Objective',
        defaultSubtype: mode !== 'objective' ? inferNonObjectiveSubtype(clean) : null
    };
}
