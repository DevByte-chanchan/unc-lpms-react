// The UNC email for a name: "firstname.surname@unc.edu.ph".
//   "Kristine San Lorenzo"  → kristine.sanlorenzo@unc.edu.ph
//   "Juan dela Cruz"        → juan.delacruz@unc.edu.ph
//   "Edrian Lait"           → edrian.lait@unc.edu.ph
//   "Dr. Maria Peña, Jr."   → maria.pena@unc.edu.ph
//   "Danila, June Arreb"    → june.danila@unc.edu.ph
//   "Ma. Teresa Sta. Ana"   → maria.staana@unc.edu.ph
// First name = the first given name; surname = the last word plus any surname
// particles before it (San, Sta., de, dela, del, los…), joined with no space.
// Titles (Dr., Engr., Atty., Prof.) and suffixes (Jr., III) are dropped,
// accents are removed (ñ → n). Returns '' when there isn't a first name and a surname.
const DOMAIN = String(import.meta.env?.VITE_ALLOWED_EMAIL_DOMAIN || 'unc.edu.ph').toLowerCase();
const PARTICLES = new Set(['san', 'santa', 'santo', 'sta', 'sto', 'de', 'del', 'dela', 'delos', 'della', 'di', 'da', 'do', 'dos', 'das', 'du', 'la', 'las', 'los', 'le', 'van', 'von', 'der', 'den', 'ter', 'y']);
const TITLE = /^(dr|engr|atty|prof|mr|mrs|ms|sir|fr|rev|arch)\.?$/i;
const SUFFIX = /^(jr|sr|ii|iii|iv|v)\.?$/i;
// Degrees and licences after a name ("Ana Reyes, PhD", "Juan Cruz, Ph.D., MIT") are dropped like Jr.
const DEGREE = /^(phd|edd|dit|dba|dpa|mit|msit|mscs|mba|mpa|maed|lpt|cpa|rn|md)$/i;
const isSuffix = (w) => SUFFIX.test(String(w).replace(/,$/, '')) || DEGREE.test(String(w).replace(/[.,]/g, ''));

const plain = (w) => w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

export function emailFromName(name, domain = DOMAIN) {
  const raw = String(name || '').trim();
  if (!raw) return '';
  const words = (s) => s.split(/\s+/).filter((w) => w && !TITLE.test(w) && !isSuffix(w) && plain(w));
  let given;
  let surname;
  if (raw.includes(',')) {
    // Comma parts that are only suffixes / degrees ("Jr.", "PhD", "Ph.D.") are not a first name.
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

export default emailFromName;
