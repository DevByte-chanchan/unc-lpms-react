// Avatar initials: the first letter of the given name, then the first letter of
// each word of the surname. A surname can be more than one word: "San Lorenzo",
// "dela Cruz", "De los Santos". So "Kristine San Lorenzo" is KSL, "Juan dela
// Cruz" is JDC, and "Edrian Lait" is EL. "LAST, FIRST" names work too
// ("San Lorenzo, Kristine" is KSL). At most 3 letters ("Maria de los Santos" is MDS);
// suffixes (Jr., III) are skipped.
const PARTICLES = new Set([
  'san', 'santa', 'santo', 'sta', 'sto', 'de', 'del', 'dela', 'delos', 'della', 'di', 'da', 'do', 'dos', 'das',
  'du', 'la', 'las', 'los', 'le', 'van', 'von', 'der', 'den', 'ter', 'y',
]);
const SUFFIX = /^(jr|sr|ii|iii|iv|v)\.?$/i;
const clean = (w) => w.replace(/[^\p{L}]/gu, '');
const words = (s) => String(s || '').trim().split(/\s+/).map((w) => w.trim()).filter((w) => w && !SUFFIX.test(w) && clean(w));
const isParticle = (w) => PARTICLES.has(clean(w).toLowerCase());

export function initialsOf(name) {
  const raw = String(name || '').trim();
  if (!raw) return '?';
  let given;
  let surname;
  if (raw.includes(',')) {
    const [family = '', rest = ''] = raw.split(',').map((p) => p.trim());
    given = words(rest);
    surname = words(family);
  } else {
    const all = words(raw);
    if (all.length === 0) return '?';
    if (all.length === 1) return clean(all[0]).slice(0, 2).toUpperCase();
    // The surname is the last word plus any particles right before it.
    let start = all.length - 1;
    while (start > 1 && isParticle(all[start - 1])) start -= 1;
    given = all.slice(0, start);
    surname = all.slice(start);
  }
  const first = given.length ? clean(given[0])[0] || '' : '';
  // Long surnames keep their first and last word: "de los Santos" is DS.
  const keep = surname.length > 2 ? [surname[0], surname[surname.length - 1]] : surname;
  const sur = keep.map((w) => clean(w)[0] || '').join('');
  return (first + sur).toUpperCase() || '?';
}

export default initialsOf;
