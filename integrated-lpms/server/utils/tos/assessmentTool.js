'use strict';

/**
 * Shared TOS item-type constants (post-Dean consultation: decoupled from COAEP assessment_tool).
 */

const WRITTEN_ITEM_TYPES = [
  { value: 'multiple_choice', label: 'Multiple Choice' },
  { value: 'true_false', label: 'True / False' },
  { value: 'identification', label: 'Identification' },
  { value: 'matching', label: 'Matching Type' },
  { value: 'enumeration', label: 'Enumeration' },
  { value: 'essay', label: 'Essay' },
  { value: 'non_objective_task', label: 'Task / Output' },
];

const ALL_OBJECTIVE_TYPES = new Set([
  'multiple_choice',
  'true_false',
  'identification',
  'matching',
  'enumeration',
]);

const OPEN_ENDED_TYPES = new Set([
  'essay',
  'non_objective_task',
  'rubric_criterion',
  'essay_open_ended',
  'task_output',
]);

function isObjectiveItemType(itemType) {
  return ALL_OBJECTIVE_TYPES.has(itemType);
}

function isOpenEndedItemType(itemType) {
  return OPEN_ENDED_TYPES.has(itemType);
}

module.exports = {
  WRITTEN_ITEM_TYPES,
  ALL_OBJECTIVE_TYPES,
  OPEN_ENDED_TYPES,
  isObjectiveItemType,
  isOpenEndedItemType,
};
