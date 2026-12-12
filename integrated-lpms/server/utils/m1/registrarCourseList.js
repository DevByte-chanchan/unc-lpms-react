'use strict';

/**
 * The registrar system's "Course" list → programs (no database).
 *
 *   No. | ID | Course    | Description
 *   10  | OB | BSIT-4    | Bachelor Of Science In Information Technology
 *   11  | KT | BSIT-3    | Bachelor Of Science In Information Technology
 *   13  | C2 | CTC-1     | 2-Yr Computer Technician Course (Nc Ii)
 *
 * One PROGRAM per distinct program, not per row:
 *   code   the Course value before the dash (BSIT-4 → BSIT), or the system's own code for
 *          the same program when it has one (BSCOMSC → BSCS: matched by name first, then
 *          by the alias list below);
 *   name   the Description in title case ("Bachelor of Science in Information Technology",
 *          "2-Yr Computer Technician Course (NC II)").
 * Each row's ID (OB) and Course (BSIT-4) are the registrar's curriculum/block codes,
 * kept per program (program_registrar_codes). Section codes start with the ID
 * (BIT213L-OBa → OB → BSIT).
 */

const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

/** Registrar program codes that are another name for a program the system already has. */
const CODE_ALIASES = Object.freeze({
  BSCOMSC: 'BSCS',
  BSCOMPSCI: 'BSCS',
  BSINFOTECH: 'BSIT',
  BSINFOSYS: 'BSIS',
  ABLIS: 'BLIS',
});

const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
const ACRONYMS = new Set(['NC', 'IT', 'ICT', 'IS', 'CS', 'BS', 'AB', 'TESDA', 'HRM', 'STEM', 'UNC']);
const ROMAN = /^(i|ii|iii|iv|v|vi|vii|viii|ix|x)$/i;

/** "Nc li" / "NC Il" (OCR of "NC II") → "NC II". */
const fixNcLevel = (s) => s.replace(/\b(nc)\s+([il1|]{1,3})\b/gi, (_, nc, lvl) => `${nc} ${'I'.repeat(lvl.length)}`);

/**
 * Proper title case: small words lower case (except first), acronyms and Roman
 * numerals upper case. "Bachelor Of Science In Information Technology" →
 * "Bachelor of Science in Information Technology"; "2-Yr Computer Technician
 * Course (Nc Ii)" → "2-Yr Computer Technician Course (NC II)".
 */
function titleCase(raw) {
  const s = fixNcLevel(norm(raw));
  let first = true;
  return s.split(' ').map((token) => {
    const m = token.match(/^([(["']*)(.*?)([)\]"'.,:;]*)$/);
    const [, open, word, close] = m || ['', '', token, ''];
    if (!word) return token;
    const up = word.toUpperCase();
    let out;
    if (ACRONYMS.has(up) || ROMAN.test(word)) out = up;
    else if (!first && !open && SMALL_WORDS.has(word.toLowerCase())) out = word.toLowerCase();
    else {
      // "2-yr" → "2-Yr", "self-paced" → "Self-Paced"
      out = word.toLowerCase().replace(/(^|[-/])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase());
    }
    first = false;
    return open + out + close;
  }).join(' ');
}

/** "oB" / "0B" → "OB": two letters/digits, upper case. */
function normalizeId(raw) {
  return norm(raw).toUpperCase().replace(/\s+/g, '');
}

/**
 * "BSIT-4", "bsit 4", "BS1T-4" → { course: "BSIT-4", code: "BSIT", level: "4" }.
 * In the letters, 0 → O and 1 → I; in the number, O → 0 and I/l → 1.
 */
function splitCourse(raw) {
  const s = norm(raw).toUpperCase().replace(/\s*[-–—]\s*|\s+(?=\d+$)/, '-');
  const m = s.match(/^([A-Z0-9]+?)-([0-9OIL]+)$/);
  if (!m) {
    const letters = s.replace(/[^A-Z0-9]/g, '');
    return { course: s, code: letters ? letters.replace(/0/g, 'O').replace(/1/g, 'I') : '', level: null };
  }
  const code = m[1].replace(/0/g, 'O').replace(/1/g, 'I');
  const level = m[2].replace(/O/g, '0').replace(/[IL]/g, '1');
  return { course: `${code}-${level}`, code, level };
}

const nameKey = (s) => norm(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Rows → programs.
 *   rows       [{ rowNum, cells: { no, id, course, description } }]
 *   existing   [{ program_id, code, name, dept_id }] the system's programs
 * → { programs: [{ code, file_code, name, existing, registrar: [{ registrar_id, registrar_course, rowNum }],
 *                  rows: [rowNum], mapping: 'code' | 'name' | 'alias' | null }],
 *     problems: [{ rowNum, field, message }] }
 */
function groupPrograms(rows, existing = []) {
  const problems = [];
  const groups = new Map();
  const seenId = new Map();
  for (const r of rows) {
    const id = normalizeId(r.cells.id);
    const { course, code } = splitCourse(r.cells.course);
    const description = norm(r.cells.description);
    if (!code) { problems.push({ rowNum: r.rowNum, field: 'Course', message: 'Missing Course (e.g. BSIT-4): this row is skipped.' }); continue; }
    if (!description) { problems.push({ rowNum: r.rowNum, field: 'Description', message: 'Missing Description (the program name): this row is skipped.' }); continue; }
    if (id && !/^[A-Z0-9]{2}$/.test(id)) problems.push({ rowNum: r.rowNum, field: 'ID', message: `ID "${id}" isn't two letters/digits (like OB): check it.`, warning: true });
    if (id && seenId.has(id)) problems.push({ rowNum: r.rowNum, field: 'ID', message: `ID ${id} is already on row ${seenId.get(id)}.`, warning: true });
    if (id) seenId.set(id, r.rowNum);
    const g = groups.get(code) || { file_code: code, names: new Map(), registrar: [], rows: [] };
    const name = titleCase(description);
    g.names.set(name, (g.names.get(name) || 0) + 1);
    g.registrar.push({ registrar_id: id || null, registrar_course: course, rowNum: r.rowNum });
    g.rows.push(r.rowNum);
    groups.set(code, g);
  }

  const byCode = new Map(existing.filter((p) => p.code).map((p) => [String(p.code).toUpperCase(), p]));
  const byName = new Map(existing.map((p) => [nameKey(p.name), p]));
  const programs = [];
  for (const g of groups.values()) {
    const name = [...g.names.entries()].sort((a, b) => b[1] - a[1])[0][0];
    if (g.names.size > 1) {
      for (const [other] of g.names) {
        if (other !== name) problems.push({ rowNum: g.rows[0], field: 'Description', message: `${g.file_code} rows have different descriptions ("${other}"); "${name}" is used.`, warning: true });
      }
    }
    let match = byCode.get(g.file_code) || null;
    let mapping = match ? 'code' : null;
    if (!match && byName.has(nameKey(name))) { match = byName.get(nameKey(name)); mapping = 'name'; }
    if (!match && CODE_ALIASES[g.file_code] && byCode.has(CODE_ALIASES[g.file_code])) { match = byCode.get(CODE_ALIASES[g.file_code]); mapping = 'alias'; }
    programs.push({
      code: match ? match.code : g.file_code,
      file_code: g.file_code,
      name,
      existing: match,
      mapping,
      registrar: g.registrar,
      rows: g.rows,
    });
  }
  programs.sort((a, b) => a.code.localeCompare(b.code));
  return { programs, problems };
}

module.exports = {
  CODE_ALIASES,
  titleCase,
  normalizeId,
  splitCourse,
  groupPrograms,
};
