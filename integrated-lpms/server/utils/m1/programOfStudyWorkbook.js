'use strict';

/**
 * The registrar's Program of Study WORKBOOK (.xlsx, e.g. "Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx")
 * and the BLIS curriculum (.docx) → each course's classification and description.
 *
 * Every source is first turned into plain rows of cell strings (one array per
 * sheet row or Word table row), so the same three readers work on all of them:
 *
 *   (4)Course Grouping   group headers ("GENERAL EDUCATION" 36, "GE CORE COURSES" 24,
 *                        "PROFESSIONAL COURSES" 48 …), each followed by its course rows
 *                        "CODE | Title | Units". A header with no courses of its own
 *                        ("GENERAL EDUCATION") is the PARENT of the headers after it
 *                        until their units add up to its units (24 + 3 + 9 = 36).
 *   (6)Course Description a line per course: "CODE Title | description", or a code
 *                        line then "Title | description". NSTP has a title line only
 *                        ("National Service Training Program") and goes to the courses
 *                        whose title starts with it (NSTP1k, NSTP2k); "PE1" is PE1k.
 *   (3)Curriculum        "SUBJ ID | SUBJECT DESCRIPTION | units … | Pre-Requisite(s)":
 *                        the course titles (the description sheet's titles can differ,
 *                        e.g. BIT111L) and prerequisites.
 *
 * A workbook can hold several versions of a sheet ("(6)Course Description 1..5",
 * "(4)Course Grouping 1/2"): all are read. For a course found in several, the
 * description whose title matches the curriculum title wins, then the first sheet.
 *
 * Codes are matched case- and space-insensitively. No database access here.
 */

const XLSX = require('xlsx');

const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
/** Case/space/dash-insensitive key for a course code ("bit 313l" → "BIT313L"). */
const codeKey = (s) => norm(s).toUpperCase().replace(/[\s._-]+/g, '');
const titleKey = (s) => norm(s).toLowerCase().replace(/&amp;/g, '&').replace(/[^a-z0-9&]+/g, ' ').trim();

// A course code: letters then letters/digits, optional "-PART" pieces (GEE-LITE, BIT-SPE1, PE1k).
const CODE_RE = /^[A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*$/;
const isCode = (s) => {
  const t = norm(s);
  return t.length >= 2 && t.length <= 14 && CODE_RE.test(t) && /[A-Z]{2}/.test(t);
};
/** "3", "16", "(2)" (non-credit) → a units cell. */
const isUnits = (s) => /^\(?\d+(\.\d+)?\)?$/.test(norm(s));
const unitsValue = (s) => {
  const m = norm(s).match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};

/* ------------------------------------------------------------------ sources */

/** An .xlsx/.xls buffer or path → [{ name, rows: string[][] }] in workbook order. */
function readWorkbookSheets(input) {
  const wb = Buffer.isBuffer(input) ? XLSX.read(input, { type: 'buffer' }) : XLSX.readFile(input);
  return wb.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: false })
      .map((r) => r.map((c) => norm(c))),
  }));
}

const decodeXml = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&amp;/g, '&');

/** A .docx buffer → [{ name: 'docx', rows }]: every table row, each cell's text. */
async function readDocxTables(buffer) {
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file('word/document.xml');
  if (!file) throw new Error('This Word file has no document body.');
  const xml = await file.async('string');
  const rows = [];
  for (const tr of xml.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)) {
    const cells = [];
    for (const tc of tr[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)) {
      // Text runs in order; a tab or line break between runs is a space.
      const text = [...tc[0].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(?:tab|br)\/>/g)]
        .map((t) => (t[1] !== undefined ? t[1] : ' ')).join('');
      cells.push(norm(decodeXml(text)));
    }
    rows.push(cells);
  }
  return [{ name: 'docx', rows }];
}

/* ------------------------------------------------------------ group labels */

const ACRONYMS = new Set(['GE', 'NSTP', 'ICT', 'IT', 'PE', 'LIS', 'CS', 'IS', 'II', 'III', 'IV']);
const SMALL = new Set(['and', 'of', 'in', 'the', 'for', 'to', 'a', 'an', 'on']);

/** "ADDT'L PROFESSIONAL/DOMAIN COURSES" → "Additional Professional/Domain Courses"; "GE CORE COURSES" → "GE Core Courses". */
function groupLabel(raw) {
  let s = norm(raw)
    .replace(/\([^)]*\)/g, ' ')              // "(min 320 hours)", "(CMO No20 s2013)"
    .replace(/\bADD(?:T)?'?L\b\.?/gi, 'Additional');
  s = norm(s);
  return s.split(' ').map((word, i) => word.split('/').map((w) => {
    const up = w.toUpperCase();
    if (ACRONYMS.has(up)) return up;
    const low = w.toLowerCase();
    if (i > 0 && SMALL.has(low)) return low;
    return low.charAt(0).toUpperCase() + low.slice(1);
  }).join('/')).join(' ');
}

/* -------------------------------------------------------- course grouping */

/**
 * Course Grouping rows → [{ course_code, title, group, parent_group, units }].
 * Reads from the "COURSES GROUPING" header (or the top when there is none) to
 * "TOTAL NO. OF UNITS". Several groupings in one list of rows are all read.
 */
function parseCourseGrouping(rows) {
  const out = [];
  const hasStart = rows.some((r) => /^courses?\s+grouping$/i.test(norm(r.find((c) => norm(c)))));
  let active = !hasStart;
  let parent = null;          // { label, units, filled }
  let current = null;         // { label, parent, courses: 0 }
  let pendingHeader = null;   // a header not yet known to be a parent or a group

  const closeParentIfFull = () => {
    if (parent && parent.units != null && parent.filled >= parent.units) parent = null;
  };

  for (const row of rows) {
    const cells = row.map(norm).filter(Boolean);
    if (!cells.length) continue;
    const first = cells[0];
    if (/^courses?\s+grouping$/i.test(first)) { active = true; parent = null; current = null; pendingHeader = null; continue; }
    if (!active) continue;
    if (/^total\s+(no\.?|number)\s+of\s+units/i.test(first)) { active = !hasStart; parent = null; current = null; pendingHeader = null; continue; }

    const second = cells[1];
    const isCourseRow = isCode(first) && second && !isUnits(second);
    if (isCourseRow) {
      if (pendingHeader) {
        // The header right above a course row is a group (not a parent).
        current = { label: pendingHeader.label, parent: parent ? parent.label : null };
        if (parent) parent.filled += pendingHeader.units || 0;
        pendingHeader = null;
      }
      if (!current) continue;
      const unitsCell = cells.slice(2).find(isUnits);
      out.push({
        course_code: first,
        title: second,
        group: current.label,
        parent_group: current.parent,
        units: unitsCell != null ? unitsCell : null,
      });
      continue;
    }

    // A header: text, then nothing but numbers.
    const rest = cells.slice(1);
    const isHeader = /[A-Za-z]/.test(first) && rest.every(isUnits) && first.length <= 80 && !/:/.test(first);
    if (!isHeader) continue;
    const header = { label: groupLabel(first), units: rest.length ? unitsValue(rest[0]) : null };
    if (pendingHeader) {
      // Two headers in a row: the first one is a parent of what follows.
      parent = { label: pendingHeader.label, units: pendingHeader.units, filled: 0 };
    } else {
      closeParentIfFull();
    }
    current = null;
    pendingHeader = header;
  }
  return out;
}

/* ------------------------------------------------------ course descriptions */

/**
 * Course Description rows → [{ code, title, description, continuation }].
 * code is null for a title-only line (NSTP). continuation is true for
 * "continuation of UTS Understanding the Self" (the rest of a course cut by a page).
 */
function parseCourseDescriptions(rows) {
  const out = [];
  // Only what follows a "COURSE DESCRIPTIONS" title is read: a Word file's
  // curriculum tables have two-column rows too.
  let active = false;
  let pendingCode = null;
  for (const row of rows) {
    const cells = row.map(norm).filter(Boolean);
    if (!cells.length) continue;
    if (/^course\s+descriptions?$/i.test(cells[0])) { active = true; continue; }
    if (/^courses?\s+grouping$/i.test(cells[0]) || /^summary of changes$/i.test(cells[0])) { active = false; continue; }
    if (!active) continue;
    if (/^effectivity date/i.test(cells[0]) || /^page \d/i.test(cells[0])) continue;

    if (cells.length === 1) {
      // A code on its own line belongs to the next "Title | description" line;
      // anything else alone on a line is a section header.
      pendingCode = isCode(cells[0]) ? cells[0] : null;
      continue;
    }
    let head = cells[0];
    const description = norm(cells.slice(1).join(' '));
    let continuation = false;
    const cont = head.match(/^continuation\s+of\s+(.*)$/i);
    if (cont) { continuation = true; head = norm(cont[1]); }

    let code = null;
    let title = head;
    // "MATH 311L Statistics": a code typed with a space.
    const spaced = head.match(/^([A-Z]{2,6})\s+(\d{2,4}[A-Za-z]?)\s+(.+)$/);
    if (spaced) head = `${spaced[1]}${spaced[2]} ${spaced[3]}`;
    title = head;
    const m = head.match(/^(\S+)\s+(.+)$/);
    if (m && isCode(m[1]) && /\d|-/.test(m[1]) ) { code = m[1]; title = m[2]; }
    else if (m && isCode(m[1]) && m[1] === m[1].toUpperCase() && m[1].length <= 8) { code = m[1]; title = m[2]; }
    else if (isCode(head) && !/\s/.test(head)) { code = head; title = ''; }
    if (!code && pendingCode) { code = pendingCode; }
    pendingCode = null;
    out.push({ code, title: norm(title), description, continuation });
  }
  return out;
}

/* ---------------------------------------------------------------- curriculum */

/**
 * Curriculum rows → [{ course_code, title, units, prerequisites }]. Columns come
 * from each "SUBJ ID | SUBJECT DESCRIPTION | … | Pre-Requisite(s)" header row.
 */
function parseCurriculum(rows) {
  const out = [];
  let cols = null;
  for (const row of rows) {
    const cells = row.map(norm);
    const firstText = cells.find(Boolean) || '';
    if (/^courses?\s+grouping$/i.test(firstText) || /^course\s+descriptions?$/i.test(firstText)) { cols = null; continue; }
    const idIdx = cells.findIndex((c) => /^subj(ect)?\.?\s*id$/i.test(c) || /^course\s*(code|no\.?)$/i.test(c));
    if (idIdx >= 0) {
      const titleIdx = cells.findIndex((c, i) => i > idIdx && /description|title/i.test(c));
      const preIdx = cells.findIndex((c) => /^pre-?\s*requisite/i.test(c));
      cols = { id: idIdx, title: titleIdx >= 0 ? titleIdx : idIdx + 1, pre: preIdx };
      continue;
    }
    if (!cols) continue;
    const code = cells[cols.id];
    const title = cells[cols.title];
    if (!isCode(code) || !title || isUnits(title)) continue;
    const between = cells.slice(cols.title + 1, cols.pre >= 0 ? cols.pre : undefined).filter(isUnits);
    out.push({
      course_code: code,
      title,
      units: between.length ? between[between.length - 1] : null,
      prerequisites: cols.pre >= 0 && cells[cols.pre] && !/^none$/i.test(cells[cols.pre]) ? cells[cols.pre] : null,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ program */

/** "… Program Revision No. 04" → "04"; else "Rev_2__BSIT…" → "2"; else null. */
function revisionOf(sheets, filename) {
  for (const s of sheets) {
    for (const r of s.rows.slice(0, 15)) {
      const m = r.join(' ').match(/program\s+revision\s+no\.?\s*(\d+)/i);
      if (m) return m[1];
    }
  }
  const f = String(filename || '').match(/rev[\s_.-]*(\d+)/i);
  return f ? f[1] : null;
}

/** "Program of Study BS Information Technology" (or null). */
function programTitleOf(sheets) {
  for (const s of sheets) {
    for (const r of s.rows.slice(0, 10)) {
      for (const c of r) {
        const m = norm(c).match(/^program of study\s+(.+)$/i);
        if (m) return norm(m[1]);
      }
    }
  }
  return null;
}

/* --------------------------------------------------------- putting together */

const sheetOrder = (name) => {
  const m = String(name).match(/(\d+)\s*$/);
  return /\)\D*$/.test(name) || !m ? 0 : Number(m[1]);
};
const SHEET_KIND = [
  ['grouping', /course\s*grouping/i],
  ['description', /course\s*description/i],
  ['curriculum', /curriculum/i],
];
/** Which reader a sheet name is for (or null). */
function sheetKind(name) {
  for (const [kind, re] of SHEET_KIND) if (re.test(name)) return kind;
  return null;
}

/**
 * Description lines → one description per course code.
 *   known   Map(codeKey → { course_code, title }) from the grouping/curriculum.
 * → { byCode: Map(codeKey → { description, title, sheet }), unmatched: [{ code, title }] }
 */
function matchDescriptions(sheetsOfLines, known) {
  const knownList = [...known.values()];
  const resolve = (code, title) => {
    const tk = titleKey(title);
    if (code) {
      const k = codeKey(code);
      if (known.has(k)) return [k];
      if (known.has(k + 'K')) return [k + 'K'];
      // "NSTP" + "National Service Training Program" → NSTP1k, NSTP2k
      const longer = knownList.filter((c) => codeKey(c.course_code).startsWith(k) && codeKey(c.course_code) !== k);
      const byTitle = tk ? longer.filter((c) => titleKey(c.title).startsWith(tk)) : [];
      if (byTitle.length) return byTitle.map((c) => codeKey(c.course_code));
    }
    // "MMWMathematics in the Modern World", "GEE-LITELiving in the IT Era": the code glued to the title.
    const full = norm(code ? `${code} ${title}` : title);
    const glued = knownList.filter((c) => codeKey(full).startsWith(codeKey(c.course_code))
      && titleKey(full.slice(c.course_code.length)) === titleKey(c.title));
    if (glued.length) return glued.map((c) => codeKey(c.course_code));
    if (code) return [];
    if (tk.length < 8) return [];
    return knownList.filter((c) => titleKey(c.title).startsWith(tk)).map((c) => codeKey(c.course_code));
  };

  const candidates = new Map();   // codeKey → [{ description, title, sheetIdx }]
  const unmatched = [];
  const seenUnmatched = new Set();
  sheetsOfLines.forEach(({ lines }, sheetIdx) => {
    for (const line of lines) {
      const keys = resolve(line.code, line.title);
      if (!keys.length) {
        const label = `${line.code || ''} ${line.title}`.trim();
        if (!seenUnmatched.has(label) && !line.continuation) { seenUnmatched.add(label); unmatched.push({ code: line.code, title: line.title }); }
        continue;
      }
      for (const k of keys) {
        const list = candidates.get(k) || [];
        if (line.continuation) {
          // The rest of a description cut by the page before: join it to that page's text.
          const prev = list.filter((c) => c.sheetIdx === sheetIdx - 1).pop();
          if (prev) prev.description = norm(prev.description + ' ' + line.description);
          continue;
        }
        list.push({ description: line.description, title: line.title, sheetIdx });
        candidates.set(k, list);
      }
    }
  });

  const byCode = new Map();
  for (const [k, list] of candidates) {
    const want = titleKey((known.get(k) || {}).title);
    const score = (c) => {
      const t = titleKey(c.title);
      if (!want || !t) return 0;
      if (t === want) return 2;
      if (t.startsWith(want) || want.startsWith(t)) return 1;
      return 0;
    };
    const best = list.slice().sort((a, b) => score(b) - score(a) || a.sheetIdx - b.sheetIdx)[0];
    byCode.set(k, { description: best.description, title: best.title, sheet: sheetsOfLines[best.sheetIdx].name });
  }
  return { byCode, unmatched };
}

/**
 * One program's sheets → its courses with classification and description.
 *   sheets   [{ name, rows, kind?, priority? }]  kind is read from the name when missing
 *            ('grouping' | 'description' | 'curriculum'); a 'docx' sheet is
 *            read by all three readers.
 * → {
 *     program_title, revision,
 *     courses: [{ course_code, title, group, parent_group, units, description, prerequisites }],
 *     counts: { courses, byGroup: { [group]: n }, withDescription },
 *     noDescription: [code], noGroup: [code], unmatchedDescriptions: [{ code, title }],
 *   }
 */
function parseProgramOfStudy(sheets, { filename } = {}) {
  const typed = sheets.map((s) => ({ ...s, kind: s.kind || (s.name === 'docx' ? 'all' : sheetKind(s.name)) }));
  const of = (kind) => typed
    .filter((s) => s.kind === kind || s.kind === 'all')
    .sort((a, b) => (a.priority || 0) - (b.priority || 0) || sheetOrder(a.name) - sheetOrder(b.name));

  // Curriculum: the first sheet that has a course wins its title/prerequisites.
  const curriculum = new Map();
  for (const s of of('curriculum')) {
    for (const c of parseCurriculum(s.rows)) {
      const k = codeKey(c.course_code);
      if (!curriculum.has(k)) curriculum.set(k, c);
    }
  }

  // Grouping: the first grouping sheet that lists a course wins (the others are older pages/versions).
  const grouping = new Map();
  for (const s of of('grouping')) {
    for (const g of parseCourseGrouping(s.rows)) {
      const k = codeKey(g.course_code);
      if (!grouping.has(k)) grouping.set(k, g);
    }
  }

  // Every course either list names, titled from the curriculum.
  const known = new Map();
  for (const [k, g] of grouping) known.set(k, { course_code: g.course_code, title: (curriculum.get(k) || g).title });
  for (const [k, c] of curriculum) if (!known.has(k)) known.set(k, { course_code: c.course_code, title: c.title });

  const descSheets = of('description').map((s) => ({ name: s.name, lines: parseCourseDescriptions(s.rows) }));
  const { byCode, unmatched } = matchDescriptions(descSheets, known);

  const courses = [];
  for (const [k, info] of known) {
    const g = grouping.get(k);
    const c = curriculum.get(k);
    const d = byCode.get(k);
    courses.push({
      course_code: info.course_code,
      title: info.title,
      group: g ? g.group : null,
      parent_group: g ? g.parent_group : null,
      units: g ? g.units : (c ? c.units : null),
      description: d ? d.description : null,
      prerequisites: c ? c.prerequisites : null,
    });
  }
  const byGroup = {};
  for (const c of courses) if (c.group) byGroup[c.group] = (byGroup[c.group] || 0) + 1;
  return {
    program_title: programTitleOf(typed),
    revision: revisionOf(typed, filename),
    courses,
    counts: { courses: courses.length, byGroup, withDescription: courses.filter((c) => c.description).length },
    noDescription: courses.filter((c) => !c.description).map((c) => c.course_code),
    noGroup: courses.filter((c) => !c.group).map((c) => c.course_code),
    unmatchedDescriptions: unmatched,
  };
}

/** Convenience: a Rev Program of Study .xlsx (buffer or path) → parseProgramOfStudy(). */
function parseProgramOfStudyWorkbook(input, { filename } = {}) {
  const sheets = readWorkbookSheets(input).filter((s) => sheetKind(s.name));
  return parseProgramOfStudy(sheets, { filename });
}

module.exports = {
  codeKey,
  titleKey,
  groupLabel,
  isCode,
  readWorkbookSheets,
  readDocxTables,
  parseCourseGrouping,
  parseCourseDescriptions,
  parseCurriculum,
  matchDescriptions,
  parseProgramOfStudy,
  parseProgramOfStudyWorkbook,
  sheetKind,
};
