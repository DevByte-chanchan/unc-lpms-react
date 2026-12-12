'use strict';

/**
 * The one faculty-name matcher and the self-healing link rules
 * (services/facultyMatch.js). Pure — no database needed: these are the
 * decisions facultyLinkService.js and the Add / Edit handlers act on.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  nameMatches, findFaculty, resolvePerson, resolveContributors, planRowLinks, annotateRow,
} = require('../../services/facultyMatch.js');

const FACULTY = [
  { faculty_id: 2, name: 'Kristine San Lorenzo', status: 'Active' },
  { faculty_id: 3, name: 'Edrian Lait', status: 'Active' },
  { faculty_id: 7, name: 'Ana Reyes', status: 'Inactive' },
];

test('name formats of the same person all match the faculty "Edrian Lait"', () => {
  for (const n of ['Edrian Lait', 'LAIT, EDRIAN', 'edrian  lait', 'Edrian B. Lait', 'Dr. Edrian Lait', 'Edrian Lait Jr.', 'Edrian Lait, PhD', 'Engr. LAIT, Edrian B.']) {
    assert.ok(nameMatches('Edrian Lait', n), n);
    assert.equal(findFaculty(n, FACULTY, { activeOnly: true })?.faculty_id, 3, n);
  }
});

test('"Kristine San Lorenzo" matches "SAN LORENZO, KRISTINE"; the multi-word surname stays whole', () => {
  assert.ok(nameMatches('Kristine San Lorenzo', 'SAN LORENZO, KRISTINE'));
  assert.ok(nameMatches('Kristine San Lorenzo', 'kristine san lorenzo'));
  assert.equal(nameMatches('Kristine San Lorenzo', 'Kristine Lorenzo'), false);
  assert.equal(nameMatches('Juan Dela Cruz', 'Juan Cruz'), false);
});

test('accents, and initials that disagree', () => {
  assert.ok(nameMatches('José Peña', 'JOSE PENA'));
  assert.equal(nameMatches('Juan A. Cruz', 'Juan B. Cruz'), false);
  assert.ok(nameMatches('Danny B. Casimero', 'CASIMERO DANNY BOY'));
});

test('a name that two faculty rows could be is not guessed; an Active one wins over an inactive copy', () => {
  const twins = [{ faculty_id: 1, name: 'Mark Santos', status: 'Active' }, { faculty_id: 4, name: 'Mark A. Santos', status: 'Active' }, { faculty_id: 5, name: 'Mark B. Santos', status: 'Active' }];
  assert.equal(findFaculty('Mark Santos', twins.slice(1)), null);
  const copies = [{ faculty_id: 8, name: 'Lea Cruz', status: 'Inactive' }, { faculty_id: 9, name: 'Lea Cruz', status: 'Active' }];
  assert.equal(findFaculty('Lea Cruz', copies).faculty_id, 9);
});

test('an assignment saved with an unlinked name is linked once that person is on the Faculty list', () => {
  const row = { co_assign_id: 1, faculty_id: null, faculty_name: 'Mae Tan', status: 'Unassigned', contributors: [] };
  // Not on the list yet: nothing to link, and the page labels the Lead.
  assert.deepEqual(planRowLinks(row, FACULTY).changes, {});
  assert.equal(annotateRow(row, FACULTY).lead_in_faculty_list, false);
  // Added to the Faculty list (any name format): linked, Active, no label.
  const after = [...FACULTY, { faculty_id: 11, name: 'TAN, MAE', status: 'Active' }];
  const plan = planRowLinks(row, after);
  assert.equal(plan.leadLinked, true);
  assert.equal(plan.changes.faculty_id, 11);
  assert.equal(plan.changes.status, 'Active');
  assert.equal(annotateRow({ ...row, ...plan.changes }, after).lead_in_faculty_list, true);
});

test('the Edrian / Kristine row: Lead and plain-name Contributor both get linked', () => {
  const row = { faculty_id: null, faculty_name: 'Edrian Lait', status: 'Active', contributors: ['Kristine San Lorenzo'] };
  const { changes, leadLinked } = planRowLinks(row, FACULTY);
  assert.equal(leadLinked, true);
  assert.equal(changes.faculty_id, 3);
  assert.deepEqual(changes.contributors, [{ faculty_id: 2, faculty_name: 'Kristine San Lorenzo' }]);
  const shown = annotateRow({ ...row, ...changes }, FACULTY);
  assert.equal(shown.lead_in_faculty_list, true);
  assert.equal(shown.contributors[0].in_faculty_list, true);
});

test('Edit with the same name re-links it; Contributors get faculty_id', () => {
  // The Edit handler resolves the unchanged Lead and Contributors on every save.
  assert.deepEqual(resolvePerson({ faculty_id: null, faculty_name: 'Edrian Lait' }, FACULTY), { faculty_id: 3, faculty_name: 'Edrian Lait' });
  assert.deepEqual(
    resolveContributors(['Kristine San Lorenzo', { faculty_name: 'LAIT, EDRIAN' }, 'Kristine San Lorenzo'], FACULTY, null),
    [{ faculty_id: 2, faculty_name: 'Kristine San Lorenzo' }, { faculty_id: 3, faculty_name: 'Edrian Lait' }],
  );
  // The Lead is never also a Contributor.
  assert.deepEqual(resolveContributors(['Edrian Lait', 'Kristine San Lorenzo'], FACULTY, 3), [{ faculty_id: 2, faculty_name: 'Kristine San Lorenzo' }]);
  // A picked faculty_id wins over the name and is kept as is.
  assert.deepEqual(resolvePerson({ faculty_id: '2', faculty_name: 'Kristine San Lorenzo' }, FACULTY), { faculty_id: 2, faculty_name: 'Kristine San Lorenzo' });
});

test('a name not on the Faculty list keeps in_faculty_list: false', () => {
  const row = { faculty_id: null, faculty_name: 'Marquez Marvin C.', status: 'Unassigned', contributors: [{ faculty_id: null, faculty_name: 'Made Up Person' }] };
  assert.deepEqual(planRowLinks(row, FACULTY).changes, {});
  const shown = annotateRow(row, FACULTY);
  assert.equal(shown.lead_in_faculty_list, false);
  assert.equal(shown.contributors[0].in_faculty_list, false);
  assert.equal(resolvePerson('Made Up Person', FACULTY).faculty_id, null);
});

test('an inactive Lead goes to the "Previously: …" state, not "Not in faculty list"', () => {
  // Linked to someone who is no longer Active: flagged, so the link service
  // unassigns them the usual way (unassignLeadInCurrentTerm).
  const linked = { faculty_id: 7, faculty_name: 'Ana Reyes', status: 'Active', contributors: [] };
  assert.equal(planRowLinks(linked, FACULTY).inactiveLead.faculty_id, 7);
  // After that: no Lead, the old name kept as previous_lead_name, and no label.
  const unassigned = { faculty_id: null, faculty_name: null, previous_lead_name: 'Ana Reyes', status: 'Unassigned', contributors: [] };
  assert.equal(annotateRow(unassigned, FACULTY).lead_in_faculty_list, null);
  // An inactive person is never linked by name.
  assert.equal(planRowLinks({ faculty_id: null, faculty_name: 'Ana Reyes', status: 'Unassigned', contributors: [] }, FACULTY).leadLinked, false);
  // An inactive Contributor is reported with their status.
  const c = annotateRow({ faculty_id: 3, faculty_name: 'Edrian Lait', contributors: [{ faculty_id: 7, faculty_name: 'Ana Reyes' }] }, FACULTY).contributors[0];
  assert.equal(c.in_faculty_list, false);
  assert.equal(c.faculty_status, 'Inactive');
});
