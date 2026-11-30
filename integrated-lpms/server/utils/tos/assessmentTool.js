'use strict';

/**
 * Backend mirror of COAEP assessment tool classification.
 */

const OBJECTIVE_EXPLICIT = /\b(objective[\s-]*type|multiple[\s-]*choice|identification|true[\s/]*false|matching[\s-]*type|enumeration|quiz)\b/i;

const RUBRIC_KEYWORDS = /\b(rubric|essay|practical|practicum|lab|laboratory|diagram|prototype|wirefram\w*|project|report|defense|case[\s-]*study|presentation|simulation|portfolio|demo|demonstration|coding|configur\w*|troubleshoot\w*|design|modeling|modelling|document\w*|plan|review|tuning|dashboard|pipeline|playbook|task|persona|empathy|card[\s-]*sorting|heuristic|exercise|proof|workflow|architecture|analysis|system|module|application|integration|implementation|script|solution|deliverable|artifact|benchmark|framework|proposal|package|crud|software|code|refactor\w*|audit|evaluation|critique|capstone|activity)\b/i;

const OBJECTIVE_SECONDARY = /\b(written|exam|test|worksheet|problem[\s-]*set|query[\s-]*exam|assessment)\b/i;

const ALL_OBJECTIVE_TYPES = new Set(['multiple_choice', 'true_false', 'identification', 'matching', 'enumeration']);

function inferNonObjectiveSubtype(toolName = '') {
  const t = String(toolName || '').toLowerCase();
  if (/\bessay\b/.test(t)) return 'Essay';
  if (/\b(diagram|wirefram|prototype|design|model|persona|empathy|card[\s-]*sorting|flowchart|architecture)\b/.test(t)) return 'Diagram / Design';
  if (/\b(practical|practicum|lab|laboratory|coding|code|configur|troubleshoot|tuning|deployment|simulation|exercise|implementation|script|refactor)\b/.test(t)) return 'Practical / Lab Task';
  if (/\b(case[\s-]*study|report|heuristic|review|document|specification|plan|audit|evaluation|analysis|critique|benchmark|proposal)\b/.test(t)) return 'Case Study / Report';
  return 'Project / Performance';
}

function classifyAssessmentTool(toolName = '', iloLabel = '') {
  const clean = String(toolName || '').trim();
  const iloNorm = String(iloLabel || '').trim().toUpperCase();
  const isHigherOrderIlo = iloNorm === 'ILO2' || iloNorm === 'ILO3';

  if (!clean) {
    if (isHigherOrderIlo) {
      return {
        mode: 'rubric',
        toolName: 'Performance / Rubric-Based Assessment',
        shortLabel: 'Non-Objective',
        defaultSubtype: 'Project / Performance',
      };
    }
    return {
      mode: 'objective',
      toolName: 'Objective-Type Assessment',
      shortLabel: 'Objective',
      defaultSubtype: null,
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

  return {
    mode,
    toolName: clean,
    shortLabel: mode === 'mixed' ? 'Mixed' : mode === 'rubric' ? 'Non-Objective' : 'Objective',
    defaultSubtype: mode !== 'objective' ? inferNonObjectiveSubtype(clean) : null,
  };
}

module.exports = {
  ALL_OBJECTIVE_TYPES,
  inferNonObjectiveSubtype,
  classifyAssessmentTool,
};
