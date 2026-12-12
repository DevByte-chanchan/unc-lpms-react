'use strict';

/**
 * The ONE way a name is matched to a faculty member, used by Course Assignment
 * everywhere: Add / Edit, the Teaching Assignment and Subject Offerings uploads,
 * Re-validate, read-time linking, linking after a Faculty change, the carry-over,
 * notifications, the official-list compare and the Industry Consultant names.
 * Pure (no database), so it is unit-tested on its own (tests/m1/facultyMatch.test.js).
 *
 * Two names are the same person when, after cleaning each word (case, accents
 * like ñ → n, dots, commas) and dropping titles (Dr., Engr., Atty., Prof.…),
 * suffixes (Jr., III…) and degrees (PhD, MIT…):
 *   - they are equal word for word, or
 *   - they have the same full words in any order ("LAIT, EDRIAN" = "Edrian Lait",
 *     "SAN LORENZO, KRISTINE" = "Kristine San Lorenzo"), and their middle
 *     initials don't disagree, or
 *   - one side spells out a middle name the other gives as an initial
 *     ("Danny B. Casimero" = "CASIMERO DANNY BOY").
 * Every full word must agree, so a multi-word surname stays whole:
 * "Kristine Lorenzo" is NOT "Kristine San Lorenzo".
 *
 * A name resolves to a faculty row only when exactly one row matches (an
 * Active one wins over inactive copies of the same person).
 */

const TITLES = new Set(['dr', 'engr', 'engineer', 'atty', 'prof', 'professor', 'mr', 'mrs', 'ms', 'sir', 'maam', 'fr', 'rev', 'arch']);
const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv']);
const DEGREES = new Set(['phd', 'edd', 'dit', 'dba', 'dpa', 'mit', 'msit', 'mscs', 'mba', 'mpa', 'maed', 'lpt', 'cpa', 'rn', 'md']);

const cleanWord = (w) => String(w).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

/** The name's words, cleaned, without titles, suffixes and degrees. */
function nameWords(name) {
  return String(name || '').trim().split(/[\s,]+/).map(cleanWord)
    .filter((w) => w && !TITLES.has(w) && !SUFFIXES.has(w) && !DEGREES.has(w));
}

function parts(name) {
  const ws = nameWords(name);
  return { all: ws, full: ws.filter((w) => w.length > 1), initials: ws.filter((w) => w.length === 1) };
}

/** `a`'s full words all appear in `b`, and each extra word of `b` matches one of `a`'s initials. */
function coveredWithInitials(a, b) {
  if (a.full.length < 2) return false;
  const bSet = new Set(b.full);
  if (!a.full.every((w) => bSet.has(w))) return false;
  const aSet = new Set(a.full);
  const extra = b.full.filter((w) => !aSet.has(w));
  if (extra.length === 0 || extra.length > a.initials.length) return false;
  const pool = [...a.initials];
  return extra.every((w) => {
    const i = pool.indexOf(w[0]);
    if (i === -1) return false;
    pool.splice(i, 1);
    return true;
  });
}

/** Middle initials that contradict each other ("Juan A. Cruz" vs "Juan B. Cruz"). */
function initialsDisagree(a, b) {
  if (!a.initials.length || !b.initials.length) return false;
  return [...a.initials].sort().join('') !== [...b.initials].sort().join('');
}

/** Same person, whatever the case, spacing, word order, titles, suffixes or middle-initial style. */
function nameMatches(a, b) {
  if (!a || !b) return false;
  const pa = parts(a);
  const pb = parts(b);
  if (!pa.all.length || !pb.all.length) return false;
  if (pa.all.join(' ') === pb.all.join(' ')) return true;
  if (pa.full.length < 2 || pb.full.length < 2) return false;
  const sa = [...pa.full].sort().join(' ');
  const sb = [...pb.full].sort().join(' ');
  if (sa === sb) return !initialsDisagree(pa, pb);
  return coveredWithInitials(pa, pb) || coveredWithInitials(pb, pa);
}

/** A stable key for a name (same key = same words in any order), for diffs and de-duplication. */
const nameKey = (name) => [...parts(name).full].sort().join(' ');

const isActive = (f) => !f.status || f.status === 'Active';

/**
 * The one faculty row `name` means, or null.
 *   rows        faculty rows ({ faculty_id, name, status }) or ({ id, name })
 *   activeOnly  only Active faculty can be picked (linking a course to someone)
 */
function findFaculty(name, rows, { activeOnly = false } = {}) {
  if (!name) return null;
  const pool = (rows || []).filter((f) => f && f.name && (!activeOnly || isActive(f)));
  const hits = pool.filter((f) => nameMatches(f.name, name));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) {
    const active = hits.filter(isActive);
    if (active.length === 1) return active[0];
    const exact = (active.length ? active : hits).filter((f) => parts(f.name).all.join(' ') === parts(name).all.join(' '));
    if (exact.length === 1) return exact[0];
  }
  return null;
}

/** The one row of `list` ({ id, name }) a registrar name means, or null (officialMatch's API). */
const matchFacultyName = (name, list) => findFaculty(name, list);

const idOf = (f) => Number(f.faculty_id ?? f.id);

/**
 * A Lead or Contributor ({ faculty_id, faculty_name } or a plain name) resolved
 * against the faculty rows:
 *   - linked (faculty_id set): kept as it is, matched by id only;
 *   - not linked: linked to the one Active faculty member with that name, if any.
 * → { faculty_id, faculty_name } (faculty_id null when nobody matches), or null for an empty entry.
 */
function resolvePerson(person, rows) {
  if (person == null) return null;
  const p = typeof person === 'string' ? { faculty_name: person } : { ...person };
  delete p.not_listed;
  delete p.in_faculty_list;
  delete p.faculty_status;
  const name = String(p.faculty_name ?? p.name ?? '').trim();
  delete p.name;
  const id = p.faculty_id != null && p.faculty_id !== '' ? Number(p.faculty_id) : null;
  if (id) {
    const byId = (rows || []).find((f) => idOf(f) === id);
    return { ...p, faculty_id: id, faculty_name: name || (byId ? byId.name : null) };
  }
  if (!name) return null;
  const f = findFaculty(name, rows, { activeOnly: true });
  return f ? { ...p, faculty_id: idOf(f), faculty_name: f.name } : { ...p, faculty_id: null, faculty_name: name };
}

const personKey = (p) => (p.faculty_id ? `id:${p.faculty_id}` : `n:${nameKey(p.faculty_name)}`);

/** Contributors resolved, de-duplicated, and without the Lead. */
function resolveContributors(list, rows, leadId = null) {
  const out = [];
  const seen = new Set();
  for (const c of Array.isArray(list) ? list : []) {
    const p = resolvePerson(c, rows);
    if (!p) continue;
    if (leadId && p.faculty_id && Number(p.faculty_id) === Number(leadId)) continue;
    const k = personKey(p);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}

/** Same people, same links (order-insensitive): nothing to save. */
function samePeopleList(a, b) {
  const key = (list) => JSON.stringify((list || []).map((c) => (typeof c === 'string' ? { faculty_id: null, faculty_name: c } : c))
    .map((c) => `${c.faculty_id || ''}|${c.faculty_name || ''}`).sort());
  return key(a) === key(b);
}

/**
 * What a course assignment row needs so its people point at the faculty list
 * (pure: the caller saves it). Only unlinked people are matched by name;
 * linked people are matched by id.
 * → { changes, leadLinked, inactiveLead } — changes is {} when nothing changes;
 *   inactiveLead is the Lead's faculty row when it is no longer Active.
 */
function planRowLinks(row, rows) {
  const changes = {};
  let leadLinked = false;
  let inactiveLead = null;
  let leadId = row.faculty_id ? Number(row.faculty_id) : null;
  if (!leadId && row.faculty_name) {
    const f = findFaculty(row.faculty_name, rows, { activeOnly: true });
    if (f) {
      leadId = idOf(f);
      leadLinked = true;
      changes.faculty_id = leadId;
      changes.faculty_name = f.name;
      if (row.status === 'Unassigned') {
        changes.status = 'Active';
        changes.previous_lead_name = null;
      }
    }
  } else if (leadId) {
    const f = (rows || []).find((x) => idOf(x) === leadId);
    if (f && !isActive(f)) inactiveLead = f;
  }
  const contributors = resolveContributors(row.contributors, rows, leadId);
  if (!samePeopleList(contributors, row.contributors)) changes.contributors = contributors;
  return { changes, leadLinked, inactiveLead };
}

/** Is this person on the Faculty page's main list (an existing, Active record)? */
function facultyStateOf(person, rows) {
  if (!person || (!person.faculty_id && !person.faculty_name)) return { in_faculty_list: null, faculty_status: null };
  const id = person.faculty_id ? Number(person.faculty_id) : null;
  const f = id ? (rows || []).find((x) => idOf(x) === id) : null;
  if (!f) return { in_faculty_list: false, faculty_status: null };
  return { in_faculty_list: isActive(f), faculty_status: f.status || 'Active' };
}

/**
 * The computed fields the Course Assignment page shows the label from:
 *   lead_in_faculty_list / lead_faculty_status for the Lead (null: no Lead),
 *   in_faculty_list / faculty_status on every Contributor.
 */
function annotateRow(json, rows) {
  const lead = facultyStateOf({ faculty_id: json.faculty_id, faculty_name: json.faculty_name }, rows);
  return {
    ...json,
    lead_in_faculty_list: lead.in_faculty_list,
    lead_faculty_status: lead.faculty_status,
    contributors: (Array.isArray(json.contributors) ? json.contributors : []).filter(Boolean).map((c) => {
      const p = typeof c === 'string' ? { faculty_id: null, faculty_name: c } : c;
      return { ...p, ...facultyStateOf(p, rows) };
    }),
  };
}

module.exports = {
  nameWords,
  nameKey,
  nameMatches,
  findFaculty,
  matchFacultyName,
  resolvePerson,
  resolveContributors,
  samePeopleList,
  planRowLinks,
  facultyStateOf,
  annotateRow,
};
