'use strict';

/**
 * The UNC email for a name: "firstname.surname@unc.edu.ph". THE server-side rule;
 * it matches client/src/shared/emailFromName.js word for word
 * (tests/m1/emailFromName.test.js runs both on the same names).
 *
 *   "Kristine San Lorenzo"  → kristine.sanlorenzo@unc.edu.ph
 *   "DELA CRUZ, JUAN P."    → juan.delacruz@unc.edu.ph   (registrar "SURNAME, FIRST M.")
 *   "Peña, Maria Santos"    → maria.pena@unc.edu.ph
 *   "Ibañez, Jose Jr."      → jose.ibanez@unc.edu.ph
 *   "Ma. Teresa Sta. Ana"   → maria.staana@unc.edu.ph
 *
 * First name = the first given name; surname = the last word plus any surname
 * particles before it (San, Sta., Sto., de, del, dela, delos, de la, de los…),
 * joined with no space. Titles (Dr., Engr., Atty., Prof.) and suffixes (Jr., Sr.,
 * II, III) and degrees (PhD, MIT) are dropped; accents are removed (ñ → n);
 * lowercase, letters only. "Ma." → maria. Returns '' when there isn't both a
 * first name and a surname.
 */

const DOMAIN = String(process.env.ALLOWED_EMAIL_DOMAIN || 'unc.edu.ph').trim().toLowerCase();
const PARTICLES = new Set(['san', 'santa', 'santo', 'sta', 'sto', 'de', 'del', 'dela', 'delos', 'della', 'di', 'da', 'do', 'dos', 'das', 'du', 'la', 'las', 'los', 'le', 'van', 'von', 'der', 'den', 'ter', 'y']);
const TITLE = /^(dr|engr|atty|prof|mr|mrs|ms|sir|fr|rev|arch)\.?$/i;
const SUFFIX = /^(jr|sr|ii|iii|iv|v)\.?$/i;
const DEGREE = /^(phd|edd|dit|dba|dpa|mit|msit|mscs|mba|mpa|maed|lpt|cpa|rn|md)$/i;
const isSuffix = (w) => SUFFIX.test(String(w).replace(/,$/, '')) || DEGREE.test(String(w).replace(/[.,]/g, ''));

const plain = (w) => w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

function emailFromName(name, domain = DOMAIN) {
  const raw = String(name || '').trim();
  if (!raw) return '';
  const words = (s) => s.split(/\s+/).filter((w) => w && !TITLE.test(w) && !isSuffix(w) && plain(w));
  let given;
  let surname;
  if (raw.includes(',')) {
    const [family, ...restParts] = raw.split(',').map((p) => p.trim());
    const rest = restParts.filter((p) => p && !p.split(/\s+/).every(isSuffix)).join(' ');
    // "Juan Dela Cruz, Jr." is a suffix, not "Surname, First".
    if (!rest || SUFFIX.test(rest.replace(/\.$/, '') + '.') || SUFFIX.test(rest)) {
      const all = words(family);
      let start = all.length - 1;
      while (start > 1 && PARTICLES.has(plain(all[start - 1]))) start -= 1;
      given = all.slice(0, start);
      surname = all.slice(start);
    } else {
      given = words(rest);
      surname = words(family);
    }
  } else {
    const all = words(raw);
    let start = all.length - 1;
    while (start > 1 && PARTICLES.has(plain(all[start - 1]))) start -= 1;
    given = all.slice(0, start);
    surname = all.slice(start);
  }
  // "Ma." is short for Maria in Filipino names.
  const first = given.length ? (/^ma\.?$/i.test(given[0]) && given.length > 1 ? 'maria' : plain(given[0])) : '';
  const last = surname.map(plain).join('');
  return first && last ? `${first}.${last}@${domain}` : '';
}

/**
 * "DELA CRUZ, JUAN P." → "Juan P. Dela Cruz": a registrar "SURNAME, FIRST M." name in
 * the system's "First M. Surname" order, proper case. Suffixes stay at the end
 * ("Ibañez, Jose Jr." → "Jose Ibañez Jr."). A name without a comma keeps its order.
 */
function nameFirstLast(name) {
  const { displayName } = require('./m1/nameCase');
  const raw = String(name || '').replace(/\s+/g, ' ').trim();
  if (!raw.includes(',')) return displayName(raw);
  const [family, ...restParts] = raw.split(',').map((p) => p.trim()).filter(Boolean);
  const restWords = restParts.join(' ').split(' ').filter(Boolean);
  if (!restWords.length || restWords.every(isSuffix)) return displayName(raw);   // "Juan Dela Cruz, Jr."
  const suffixes = restWords.filter((w) => SUFFIX.test(w.replace(/,$/, '')));
  const given = restWords.filter((w) => !SUFFIX.test(w.replace(/,$/, '')) && !DEGREE.test(w.replace(/[.,]/g, '')));
  return displayName([...given, family, ...suffixes].join(' '));
}

module.exports = { emailFromName, nameFirstLast, DOMAIN };
