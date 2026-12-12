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

/**
 * A .docx buffer → [{ name: 'docx', rows }]: the page header's lines first (program name,
 * CMO, effectivity, revision live there), then every table row, each cell's text.
 */
async function readDocxTables(buffer) {
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file('word/document.xml');
  if (!file) throw new Error('This Word file has no document body.');
  const xml = await file.async('string');
  const rows = [];
  const runText = (part) => [...part.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(?:tab|br)\/>/g)]
    .map((t) => (t[1] !== undefined ? t[1] : ' ')).join('');
  for (const name of Object.keys(zip.files).filter((f) => /^word\/header\d*\.xml$/.test(f)).sort()) {
    const head = await zip.file(name).async('string');
    for (const para of head.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
      const text = norm(decodeXml(runText(para[0])));
      if (text) rows.push([text]);
    }
  }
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
      // Case- and space-insensitive: "bit 111l" is BIT111L.
      const compact = cells[0].replace(/\s+/g, '');
      pendingCode = isCode(cells[0]) ? cells[0] : (/^[A-Za-z]{2,}\d+[A-Za-z]*$/.test(compact) ? compact.toUpperCase() : null);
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

const YEAR_WORDS = { FIRST: 1, SECOND: 2, THIRD: 3, FOURTH: 4, FIFTH: 5 };
const yearOfText = (t) => { const m = norm(t).match(/^(FIRST|SECOND|THIRD|FOURTH|FIFTH)\s+YEAR$/i); return m ? YEAR_WORDS[m[1].toUpperCase()] : null; };
const semesterOfText = (t) => {
  const s = norm(t);
  if (/^SUMMER$/i.test(s)) return 3;
  const m = s.match(/^(FIRST|SECOND)\s+SEMESTER$/i);
  return m ? (m[1].toUpperCase() === 'SECOND' ? 2 : 1) : null;
};
/** "(2)" → { value: 2, nonCredit: true }; "3" → { value: 3 }; "" → null. */
const unitCell = (s) => {
  const t = norm(s);
  const m = t.match(/^\(?\s*(\d+(?:\.\d+)?)\s*\)?$/);
  return m ? { value: Number(m[1]), nonCredit: t.startsWith('(') } : null;
};
/** "BIT111L, BIT112L" → ['BIT111L', 'BIT112L']; "None" / "" → []; "3rd Year Standing" kept as it is. */
const splitList = (s) => norm(s).split(/\s*[,;/]\s*|\s+and\s+/i).map(norm).filter((x) => x && !/^(none|n\/?a|-+)$/i.test(x));
const isTotalRow = (t) => /^total$/i.test(norm(t));

/**
 * Curriculum rows ((3)Curriculum, or the .docx's tables) → [{ course_code, title, year_level,
 * semester, lec_units, lab_units, total_units, non_credit, hrs_per_week, prerequisites_text,
 * units }] in order. Year ("FIRST YEAR") and semester ("FIRST SEMESTER" / "SECOND SEMESTER" /
 * "SUMMER") lines say where the courses below go. Columns come from each
 * "SUBJ ID | SUBJECT DESCRIPTION | UNITS | Pre-Requisite(s) | Hrs/Week" header and the
 * "LEC | LAB | TOTAL" row under it. "Total" rows are skipped. A prerequisite list
 * (PRE-REQUISITES / CO-REQUISITES, no units) is not a curriculum table.
 * → also .totals: { 'year|semester': { lec, lab, total, hrs } } from the Total rows.
 */
function parseCurriculum(rows) {
  const out = [];
  const totals = {};
  let cols = null;
  let pendingHead = null;
  let year = null;
  let semester = null;
  for (const row of rows) {
    const cells = row.map(norm);
    const nonEmpty = cells.filter(Boolean);
    const firstText = nonEmpty[0] || '';
    if (/^courses?\s+grouping$/i.test(firstText) || /^course\s+descriptions?$/i.test(firstText) || /^list of pre-?requisites$/i.test(firstText)) { cols = null; pendingHead = null; continue; }
    if (nonEmpty.length === 1 && yearOfText(firstText)) { year = yearOfText(firstText); semester = null; continue; }
    if (nonEmpty.length === 1 && semesterOfText(firstText)) { semester = semesterOfText(firstText); continue; }
    const idIdx = cells.findIndex((c) => /^subj(ect)?\.?\s*id$/i.test(c) || /^course\s*(code|no\.?)$/i.test(c));
    if (idIdx >= 0) {
      cols = null;
      if (!cells.some((c) => /hrs?\s*\/?\s*week|^units$|^lec$/i.test(c))) { pendingHead = null; continue; }   // a prerequisite list
      const titleIdx = cells.findIndex((c, i) => i > idIdx && /description|title/i.test(c));
      pendingHead = { id: idIdx, title: titleIdx >= 0 ? titleIdx : idIdx + 1, pre: cells.findIndex((c) => /^pre-?\s*requisite/i.test(c)), hrs: cells.findIndex((c) => /hrs?\s*\/?\s*week/i.test(c)) };
      if (cells.some((c) => /^lec$/i.test(c))) {
        cols = { ...pendingHead, lec: cells.findIndex((c) => /^lec$/i.test(c)), lab: cells.findIndex((c) => /^lab$/i.test(c)), total: cells.findIndex((c) => /^(total|t\.?u\.?)$/i.test(c)) };
        pendingHead = null;
      }
      continue;
    }
    if (pendingHead && cells.some((c) => /^lec$/i.test(c))) {
      const lec = cells.findIndex((c) => /^lec$/i.test(c));
      const lab = cells.findIndex((c) => /^lab$/i.test(c));
      const total = cells.findIndex((c) => /^total$/i.test(c));
      // A Word table merges "UNITS" into one cell: Pre-Requisite(s) and Hrs/Week then come after TOTAL.
      const shifted = pendingHead.pre >= 0 && pendingHead.pre <= total;
      cols = { ...pendingHead, lec, lab, total, pre: shifted ? total + 1 : pendingHead.pre, hrs: shifted ? total + 2 : pendingHead.hrs };
      pendingHead = null;
      continue;
    }
    if (!cols) continue;
    const code = cells[cols.id];
    const title = cells[cols.title];
    if (isTotalRow(code) || isTotalRow(title)) {
      if (year && semester) {
        const u = (i) => (i >= 0 && unitCell(cells[i]) ? unitCell(cells[i]).value : null);
        totals[`${year}|${semester}`] = { lec: u(cols.lec), lab: u(cols.lab), total: u(cols.total), hrs: u(cols.hrs) };
      }
      continue;
    }
    if (!isCode(code) || !title || isUnits(title)) continue;
    const lec = cols.lec >= 0 ? unitCell(cells[cols.lec]) : null;
    const lab = cols.lab >= 0 ? unitCell(cells[cols.lab]) : null;
    const total = cols.total >= 0 ? unitCell(cells[cols.total]) : null;
    const hrs = cols.hrs >= 0 ? unitCell(cells[cols.hrs]) : null;
    const pre = cols.pre >= 0 ? cells[cols.pre] : '';
    out.push({
      course_code: code,
      title,
      year_level: year,
      semester,
      lec_units: lec ? lec.value : null,
      lab_units: lab ? lab.value : 0,
      total_units: total ? total.value : (lec ? lec.value + (lab ? lab.value : 0) : null),
      non_credit: Boolean((lec && lec.nonCredit) || (total && total.nonCredit)),
      hrs_per_week: hrs ? hrs.value : null,
      prerequisites_text: pre && !/^none$/i.test(pre) ? pre : null,
      units: total ? cells[cols.total] : null,
    });
  }
  out.totals = totals;
  return out;
}

/**
 * (1)Prospectus Front: the 1st and 2nd semester SIDE BY SIDE per year
 * (FG | SUBJ ID | SUBJECT DESCRIPTION | LEC | LAB | T.U., twice per row).
 * → [{ course_code, title, year_level, semester, lec_units, lab_units, total_units, non_credit }]
 */
function parseProspectusFront(rows) {
  const out = [];
  let year = null;
  let semCols = [];   // [{ col, semester }] from the "FIRST SEMESTER | SECOND SEMESTER" row
  let groups = null;  // [{ semester, id, title, lec, lab, tu }]
  for (const row of rows) {
    const cells = row.map(norm);
    const nonEmpty = cells.filter(Boolean);
    if (!nonEmpty.length) continue;
    if (nonEmpty.length === 1 && yearOfText(nonEmpty[0])) { year = yearOfText(nonEmpty[0]); groups = null; semCols = []; continue; }
    const sems = cells.map((c, i) => ({ col: i, semester: semesterOfText(c) })).filter((x) => x.semester);
    if (sems.length && sems.length === nonEmpty.length) { semCols = sems; continue; }
    const ids = cells.map((c, i) => (/^subj(ect)?\.?\s*id$/i.test(c) ? i : -1)).filter((i) => i >= 0);
    if (ids.length) {
      groups = ids.map((id, n) => {
        const end = ids[n + 1] ?? cells.length;
        const find = (re) => { for (let i = id + 1; i < end; i += 1) if (re.test(cells[i])) return i; return -1; };
        const sem = [...semCols].reverse().find((s) => s.col <= id);
        return {
          semester: sem ? sem.semester : n + 1,
          id, title: find(/description|title/i), lec: find(/^lec$/i), lab: find(/^lab$/i), tu: find(/^(t\.?\s*u\.?|total)$/i),
        };
      });
      continue;
    }
    if (!groups || !year) continue;
    for (const g of groups) {
      const code = cells[g.id];
      const title = g.title >= 0 ? cells[g.title] : '';
      if (!isCode(code) || isTotalRow(code) || !title) continue;
      const lec = g.lec >= 0 ? unitCell(cells[g.lec]) : null;
      const lab = g.lab >= 0 ? unitCell(cells[g.lab]) : null;
      const tu = g.tu >= 0 ? unitCell(cells[g.tu]) : null;
      out.push({
        course_code: code, title, year_level: year, semester: g.semester,
        lec_units: lec ? lec.value : null, lab_units: lab ? lab.value : 0,
        total_units: tu ? tu.value : null, non_credit: Boolean((lec && lec.nonCredit) || (tu && tu.nonCredit)),
      });
    }
  }
  return out;
}

/**
 * (2)Prospectus Back "LIST OF PRE-REQUISITES" (also in the BLIS .docx):
 * SUBJ ID | description | PRE-REQUISITES | CO-REQUISITES.
 * → Map(codeKey → { prerequisites: [], corequisites: [], text })
 */
function parsePrerequisiteList(rows) {
  const out = new Map();
  let cols = null;
  for (const row of rows) {
    const cells = row.map(norm);
    const id = cells.findIndex((c) => /^subj(ect)?\.?\s*id$/i.test(c));
    if (id >= 0) {
      const pre = cells.findIndex((c) => /^pre-?\s*requisites?$/i.test(c));
      const co = cells.findIndex((c) => /^co-?\s*requisites?$/i.test(c));
      // Only the prerequisite list: it has CO-REQUISITES, a curriculum table doesn't.
      cols = co >= 0 && pre >= 0 ? { id, pre, co } : null;
      continue;
    }
    if (!cols) continue;
    const code = cells[cols.id];
    if (!isCode(code)) continue;
    out.set(codeKey(code), { prerequisites: splitList(cells[cols.pre]), corequisites: splitList(cells[cols.co]), text: cells[cols.pre] || '' });
  }
  return out;
}

/**
 * (5)Summary of Changes: units per group, "CMO Minimum Requirements", the old and the new
 * curriculum. → { columns: [label], rows: [{ group, values: { label: text } }], notes: [line] }
 */
function parseSummaryOfChanges(rows) {
  let columns = null;
  const table = [];
  const notes = [];
  let afterTotal = false;
  for (const row of rows) {
    const cells = row.map(norm);
    const nonEmpty = cells.map((c, i) => ({ c, i })).filter((x) => x.c);
    if (!nonEmpty.length) continue;
    if (!columns) {
      if (/^courses?$/i.test(nonEmpty[0].c) && nonEmpty.some((x) => /cmo/i.test(x.c))) columns = nonEmpty.slice(1);
      continue;
    }
    if (/^effectivity date/i.test(nonEmpty[0].c) || /^page \d/i.test(nonEmpty[0].c)) continue;
    if (!afterTotal) {
      const values = {};
      for (const col of columns) values[col.c] = cells[col.i] || '';
      table.push({ group: nonEmpty[0].c, values });
      if (/^total$/i.test(nonEmpty[0].c)) afterTotal = true;
    } else {
      notes.push(nonEmpty.map((x) => x.c).join(' · '));
    }
  }
  return columns ? { columns: columns.map((c) => c.c), rows: table, notes } : null;
}

/**
 * (7A)/(7B) Course Mapping: each course's I / E / D… under PO1…PO13, in
 * "1st SEM, 1st YEAR" blocks. → Map(codeKey → { course_code, mapping: { PO1: 'I', … } })
 */
function parseCourseMapping(rows) {
  const out = new Map();
  let poCols = null;   // [{ col, po }]
  for (const row of rows) {
    const cells = row.map(norm);
    const pos = cells.map((c, i) => ({ col: i, po: /^PO\s*\d+$/i.test(c) ? c.toUpperCase().replace(/\s+/g, '') : null })).filter((x) => x.po);
    if (pos.length >= 2) { poCols = pos; continue; }
    if (!poCols) continue;
    const code = cells[0];
    if (!isCode(code) || !cells[1]) continue;
    const mapping = {};
    for (const { col, po } of poCols) if (cells[col]) mapping[po] = cells[col].toUpperCase();
    const k = codeKey(code);
    out.set(k, { course_code: code, mapping: { ...((out.get(k) || {}).mapping || {}), ...mapping } });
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
    const top = s.rows.slice(0, 12);
    for (let i = 0; i < top.length; i += 1) {
      const cells = top[i].map(norm);
      for (let j = 0; j < cells.length; j += 1) {
        // Anywhere in the cell: a Word header can glue its text boxes ("…CACERESProgram of StudyBachelor of…").
        const m = cells[j].match(/program of study\s*(.*)$/i);
        if (!m) continue;
        if (m[1]) return norm(m[1]);
        // "Program of Study" on its own: the name is the next cell, or the next line.
        const next = cells.slice(j + 1).find(Boolean) || (top[i + 1] || []).map(norm).find(Boolean);
        if (next && !/reference guide/i.test(next)) return next;
      }
    }
  }
  return null;
}

/**
 * The header and footer every sheet has: Doc. Control No., "Per CMO No. 25 Series of
 * 2015", "Effectivity Date: 1st Semester SY 2022-2023", "Program Revision No. 04".
 * CMO is written the way the Program of Study PDF reader writes it ("CMO No. 25 S. 2015").
 */
function headerInfo(sheets) {
  const text = sheets.flatMap((s) => s.rows.slice(0, 15).map((r) => r.map(norm).filter(Boolean).join(' '))).join('\n');
  const cmo = text.match(/CMO\s*No\.?\s*(\d+)\s*,?\s*(?:Series\s+of|S\.?)\s*(\d{4})/i);
  const eff = text.match(/Effectivity\s+Date:\s*(.+?)(?=\s+Program\s+Revision|\n|$)/i);
  const doc = text.match(/Doc\.?\s*Control\s*No\.?\s*([A-Z0-9-]+)/i);
  return {
    cmo: cmo ? `CMO No. ${cmo[1]} S. ${cmo[2]}` : null,
    effectivity: eff ? norm(eff[1]) : null,
    doc_control_no: doc ? doc[1] : null,
  };
}

/* --------------------------------------------------------- putting together */

const sheetOrder = (name) => {
  const m = String(name).match(/(\d+)\s*$/);
  return /\)\D*$/.test(name) || !m ? 0 : Number(m[1]);
};
// "(3)Curriculum 1", "(6)Course Description 3", "(1)Prospectus Front (For Release)": by number and kind.
const SHEET_KIND = [
  ['prospectus_front', /^\(\s*1\s*\)|prospectus\s*front/i],
  ['prospectus_back', /^\(\s*2\s*\)|prospectus\s*back/i],
  ['curriculum', /^\(\s*3\s*\)|curriculum/i],
  ['grouping', /^\(\s*4\s*\)|course\s*grouping/i],
  ['summary', /^\(\s*5\s*\)|summary\s*of\s*changes/i],
  ['description', /^\(\s*6\s*\)|course\s*description/i],
  ['mapping', /^\(\s*7\s*[AB]?\s*\)|course\s*mapping/i],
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

const LAB_HOURS_PER_UNIT = 3;
const YEAR_LABEL = ['', '1st Year', '2nd Year', '3rd Year', '4th Year', '5th Year'];
const SEM_LABEL = ['', '1st Sem', '2nd Sem', 'Summer'];

/**
 * One program's sheets → everything the system needs from its Program of Study.
 *   sheets   [{ name, rows, kind?, priority? }]  kind is read from the name when missing; a
 *            'docx' sheet (the BLIS curriculum) is read by every reader.
 *
 * Merged by course code: (3)Curriculum first (titles, year, semester, units, hours,
 * prerequisites), then (1)Prospectus Front only for courses the curriculum lacks;
 * (2) prerequisites and co-requisites; (4) classification; (6) description; (7) PO mapping.
 * Where a (1)Prospectus Front version disagrees with the curriculum, the curriculum
 * wins and the difference is a warning.
 *
 * → {
 *     program_name, program_title, doc_control_no, cmo, revision, effectivity,
 *     courses: [{ course_code, title, year_level, semester, lec_units, lab_units, total_units,
 *       non_credit, hrs_per_week, prerequisites: [], corequisites: [], prerequisites_text,
 *       classification, classification_group, description, po_mapping,
 *       group, parent_group, units }],          (group/parent_group: the catalog's names)
 *     summary_of_changes, semester_totals, warnings: [text],
 *     counts: { courses, byGroup, withDescription, curriculum }, noDescription, noGroup,
 *     unmatchedDescriptions, has: { curriculum, prospectus_front, … },
 *   }
 */
function parseProgramOfStudy(sheets, { filename } = {}) {
  const typed = sheets.map((s) => ({ ...s, kind: s.kind || (s.name === 'docx' ? 'all' : sheetKind(s.name)) }));
  const of = (kind) => typed
    .filter((s) => s.kind === kind || s.kind === 'all')
    .sort((a, b) => (a.priority || 0) - (b.priority || 0) || sheetOrder(a.name) - sheetOrder(b.name));
  const warnings = [];

  // (3) Curriculum: the first sheet that has a course wins it ("(3)Curriculum 1/2" are its pages).
  const curriculum = new Map();
  const semesterTotals = {};
  for (const s of of('curriculum')) {
    const list = parseCurriculum(s.rows);
    Object.assign(semesterTotals, list.totals);
    for (const c of list) {
      const k = codeKey(c.course_code);
      if (!curriculum.has(k)) curriculum.set(k, { ...c, sheet: s.name });
    }
  }

  // (1) Prospectus Front: only for courses (3) doesn't have; its versions are compared with (3).
  const front = new Map();
  for (const s of of('prospectus_front')) {
    if (s.kind === 'all') continue;
    const list = parseProspectusFront(s.rows);
    if (curriculum.size && list.length) {
      const here = new Map(list.map((c) => [codeKey(c.course_code), c]));
      const onlyHere = list.filter((c) => !curriculum.has(codeKey(c.course_code)));
      const missing = [...curriculum.values()].filter((c) => !here.has(codeKey(c.course_code)));
      if (onlyHere.length || missing.length) {
        const where = (c) => `${YEAR_LABEL[c.year_level] || ''}${c.semester ? ' · ' + SEM_LABEL[c.semester] : ''}`;
        warnings.push(`"${s.name}" differs from the curriculum sheet${onlyHere.length ? `: it lists ${onlyHere.map((c) => `${c.course_code} "${c.title}" (${where(c)})`).join(', ')}` : ''}`
          + `${missing.length ? `${onlyHere.length ? ', and' : ':'} it doesn't list ${missing.map((c) => `${c.course_code} "${c.title}"`).join(', ')}` : ''}. The curriculum sheet is used.`);
      }
    }
    for (const c of list) {
      const k = codeKey(c.course_code);
      if (!front.has(k)) front.set(k, { ...c, sheet: s.name });
    }
  }
  if (!curriculum.size) {
    for (const [k, c] of front) curriculum.set(k, { ...c, hrs_per_week: null, prerequisites_text: null });
  }

  // (2) Prerequisites and co-requisites.
  const prereqs = new Map();
  for (const s of of('prospectus_back')) {
    for (const [k, v] of parsePrerequisiteList(s.rows)) if (!prereqs.has(k)) prereqs.set(k, v);
  }

  // (4) Grouping: the first grouping sheet that lists a course wins (the others are older pages/versions).
  const grouping = new Map();
  for (const s of of('grouping')) {
    for (const g of parseCourseGrouping(s.rows)) {
      const k = codeKey(g.course_code);
      if (!grouping.has(k)) grouping.set(k, g);
    }
  }

  // (7) Course → PO mapping.
  const mapping = new Map();
  for (const s of of('mapping')) {
    if (s.kind === 'all') continue;
    for (const [k, v] of parseCourseMapping(s.rows)) mapping.set(k, { ...(mapping.get(k) || {}), ...v });
  }

  // (5) Summary of changes.
  let summary = null;
  for (const s of of('summary')) {
    if (s.kind === 'all') continue;
    summary = summary || parseSummaryOfChanges(s.rows);
  }

  // Every course: the curriculum's, then the grouping's (catalog-only courses: shared GE etc.).
  const known = new Map();
  for (const [k, c] of curriculum) known.set(k, { course_code: c.course_code, title: c.title });
  for (const [k, g] of grouping) if (!known.has(k)) known.set(k, { course_code: g.course_code, title: g.title });

  const descSheets = of('description').map((s) => ({ name: s.name, lines: parseCourseDescriptions(s.rows) }));
  const { byCode, unmatched } = matchDescriptions(descSheets, known);

  const courses = [];
  for (const [k, info] of known) {
    const c = curriculum.get(k) || null;
    const g = grouping.get(k);
    const d = byCode.get(k);
    const p = prereqs.get(k);
    const lec = c ? c.lec_units : null;
    const lab = c ? (c.lab_units || 0) : 0;
    const prereqList = c && c.prerequisites_text ? splitList(c.prerequisites_text) : (p ? p.prerequisites : []);
    courses.push({
      course_code: info.course_code,
      title: info.title,
      year_level: c ? c.year_level : null,
      semester: c ? c.semester : null,
      lec_units: lec,
      lab_units: c ? lab : null,
      total_units: c ? c.total_units : null,
      non_credit: Boolean(c && c.non_credit),
      // Hours/week from the sheet; otherwise the hours rule: lec + lab × 3.
      hrs_per_week: c ? (c.hrs_per_week ?? (lec !== null ? lec + lab * LAB_HOURS_PER_UNIT : null)) : null,
      hrs_from_rule: Boolean(c && c.hrs_per_week == null && lec !== null),
      prerequisites: prereqList,
      corequisites: p ? p.corequisites : [],
      prerequisites_text: prereqList.length ? prereqList.join(', ') : null,
      classification: g ? g.group : null,
      classification_group: g ? g.parent_group : null,
      description: d ? d.description : null,
      po_mapping: mapping.has(k) ? mapping.get(k).mapping : null,
      in_curriculum: Boolean(c),
      // the catalog's names (services/courseCatalog.js)
      group: g ? g.group : null,
      parent_group: g ? g.parent_group : null,
      units: g ? g.units : (c ? c.units : null),
    });
  }
  const byGroup = {};
  for (const c of courses) if (c.group) byGroup[c.group] = (byGroup[c.group] || 0) + 1;
  const head = headerInfo(typed);
  return {
    program_name: programTitleOf(typed),
    program_title: programTitleOf(typed),
    doc_control_no: head.doc_control_no,
    cmo: head.cmo,
    revision: revisionOf(typed, filename),
    effectivity: head.effectivity,
    courses,
    summary_of_changes: summary,
    semester_totals: semesterTotals,
    warnings,
    counts: { courses: courses.length, curriculum: courses.filter((c) => c.in_curriculum).length, byGroup, withDescription: courses.filter((c) => c.description).length },
    noDescription: courses.filter((c) => !c.description).map((c) => c.course_code),
    noGroup: courses.filter((c) => !c.group).map((c) => c.course_code),
    unmatchedDescriptions: unmatched,
    has: Object.fromEntries(SHEET_KIND.map(([kind]) => [kind, of(kind).length > 0])),
  };
}

/** Convenience: a Rev Program of Study .xlsx (buffer or path) → parseProgramOfStudy(). */
function parseProgramOfStudyWorkbook(input, { filename } = {}) {
  const sheets = readWorkbookSheets(input).filter((s) => sheetKind(s.name));
  return parseProgramOfStudy(sheets, { filename });
}

/**
 * Is this the registrar's Program of Study workbook? Its sheet names ("(3)Curriculum",
 * "(1)Prospectus Front", …) or a "Program of Study" header on the first sheet.
 */
function looksLikeProgramOfStudyWorkbook(input) {
  let sheets;
  try { sheets = readWorkbookSheets(input); } catch { return false; }
  const kinds = new Set(sheets.map((s) => sheetKind(s.name)).filter(Boolean));
  if (kinds.has('curriculum') || kinds.has('prospectus_front')) return true;
  const top = sheets.slice(0, 2).flatMap((s) => s.rows.slice(0, 10).flat().map(norm));
  return top.some((c) => /^program of study\b/i.test(c));
}

/** The workbook's sheets and what was found, for a clear "this isn't a Program of Study" message. */
function workbookKinds(input) {
  try { return readWorkbookSheets(input).map((s) => ({ name: s.name, kind: sheetKind(s.name) })); } catch { return []; }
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
  parseProspectusFront,
  parsePrerequisiteList,
  parseSummaryOfChanges,
  parseCourseMapping,
  headerInfo,
  matchDescriptions,
  parseProgramOfStudy,
  parseProgramOfStudyWorkbook,
  looksLikeProgramOfStudyWorkbook,
  workbookKinds,
  sheetKind,
};
