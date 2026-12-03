'use strict';

/**
 * After a Program of Study upload, a course's details are FIXED: they come from its
 * curriculum revision and change only with a new revision. The course description
 * is the one editable field (kept per term on the offering, with who/when).
 *
 *   fixedFieldChanges(current, incoming, names)  the fixed fields `incoming` would
 *       change (compared as text; a field not sent, or sent unchanged, is fine)
 *   describeEdit(actor)  the offering fields an edited description sets
 */

const FIXED_MESSAGE = 'Course code, title, units, hours, CMO, year level, term, prerequisites and classification come from the Program of Study and can\'t be edited. Upload a new revision to change them; only the description can be edited.';

const same = (a, b) => String(a == null ? '' : a).trim() === String(b == null ? '' : b).trim();

/** names: { incomingKey: currentKey } */
function fixedFieldChanges(current, incoming, names) {
  return Object.entries(names)
    .filter(([inKey, curKey]) => incoming[inKey] !== undefined && !same(incoming[inKey], current ? current[curKey] : null))
    .map(([inKey]) => inKey);
}

const describeEdit = (actor) => ({
  description_edited_by: actor ? actor.user_id || actor.id || null : null,
  description_edited_by_name: actor ? actor.name || null : null,
  description_edited_at: new Date(),
});

module.exports = { FIXED_MESSAGE, fixedFieldChanges, describeEdit };
