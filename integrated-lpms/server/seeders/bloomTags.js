'use strict';

// Bloom's level in front of a seeded CO / ILO, as the university's COAEP writes it: "[APPLYING] Apply …". Taken from
// the statement's first verb, the way the university's COAEP tags them (BIT213L, Danila): Explain / Describe /
// Illustrate are UNDERSTANDING, Apply / Implement / Develop / Construct are APPLYING, Analyze is ANALYZING, Create /
// Build are CREATING. Only for the seed data; an uploaded COAEP keeps the tags it was written with.
const LEVELS = [
  ['REMEMBERING', /^(cite|define|list|recall|identify|name|state|recognize)\b/i],
  ['UNDERSTANDING', /^(explain|describe|discuss|summarize|classify|interpret|illustrate)\b/i],
  ['APPLYING', /^(apply|develop|implement|construct|use|demonstrate|execute|solve|perform|integrate)\b/i],
  ['ANALYZING', /^(analyze|distinguish|differentiate|compare|examine|determine|investigate|organize)\b/i],
  ['EVALUATING', /^(evaluate|assess|justify|critique|validate|defend|test|verify)\b/i],
  ['CREATING', /^(create|build|design|propose|formulate|plan|produce|compose|devise)\b/i],
];

// The six levels, exactly as the COAEP writes them.
const TAGGED = /^\[(REMEMBERING|UNDERSTANDING|APPLYING|ANALYZING|EVALUATING|CREATING)\]\s/;

// "CO1: Apply …" -> "CO1: [APPLYING] Apply …"; text already tagged, or with no known verb, is left as it is.
const tag = (text) => {
  const s = String(text || '');
  const m = /^(CO\s*\d+\s*:\s*)?([\s\S]*)$/i.exec(s);
  const head = m[1] || '';
  const body = m[2];
  if (TAGGED.test(body)) return s;
  const level = LEVELS.find(([, re]) => re.test(body));
  return level ? `${head}[${level[0]}] ${body}` : s;
};

// The course's COs and ILO statements, tagged in place; returns the data.
const withBloomTags = (data) => {
  if (Array.isArray(data.courseOutcomes)) data.courseOutcomes = data.courseOutcomes.map(tag);
  if (Array.isArray(data.iloTemplates)) data.iloTemplates.forEach((ilo) => { ilo.description = tag(ilo.description); });
  return data;
};

module.exports = { withBloomTags, tagBloom: tag };
