'use strict';

// Ported from the stand-alone Course Assignment module (server/utils/schoolEmail.js).
/**
 * People's names → UNC emails, and "is this the same person?".
 *
 * schoolEmail("Dr. Kristine L. San Lorenzo") → "kristine.sanlorenzo@unc.edu.ph"
 *   (utils/emailFromName.js, the same rule as the client's shared/emailFromName.js).
 *   Returns null when no email can be formed (no first name and surname).
 *
 * samePerson(a, b) compares names with honorifics and single-letter initials
 * dropped, so "Danny B. Casimero" = "danny casimero", but "Maria Elena Santos"
 * ≠ "Maria Santos".
 */
const { emailFromName } = require('../emailFromName');

const HONORIFICS = new Set(['dr', 'engr', 'mr', 'ms', 'mrs', 'prof', 'atty']);

const clean = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

const nameWords = (fullName) =>
  String(fullName || '').trim().split(/\s+/).filter((w) => w && clean(w) && !HONORIFICS.has(clean(w)));

/** The one name → email rule (utils/emailFromName.js), or null when no email can be formed. */
function schoolEmail(fullName) {
  return emailFromName(fullName) || null;
}

const personKey = (fullName) => nameWords(fullName).map(clean).filter((w) => w.length > 1).join(' ');

const samePerson = (a, b) => {
  const ka = personKey(a);
  return !!ka && ka === personKey(b);
};

module.exports = {
  schoolEmail,
  samePerson,
};
