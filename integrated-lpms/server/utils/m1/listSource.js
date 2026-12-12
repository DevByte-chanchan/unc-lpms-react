'use strict';

/**
 * One list, whatever the Dean uploads: a spreadsheet (.xlsx/.xls/.csv), a text PDF,
 * or a screenshot (PNG/JPG, read with OCR: utils/m1/ocrTable.js).
 *
 *   readListRows(file, columns, { label, edits })
 *     columns  [{ key, label, aliases: ['facultyid', …], words: [/^faculty$/i, /^id$/i] }]
 *              aliases: canonical spreadsheet/PDF headers; words: the header's words in a picture
 *     edits    { [rowNum]: { [label]: value } }  cells the Dean corrected in the preview
 *   → { rows: [{ rowNum, cells: { key: text }, low: [key], edited: [key] }], headers, source: 'sheet' | 'pdf' | 'ocr' }
 *
 * The preview shows each row by its rowNum (the sheet row, or the line in the picture),
 * and the Confirm sends the same file back with the Dean's edits, which land on the
 * same rows: the picture's OCR is cached, so it reads the same both times.
 */

const fs = require('fs');
const { parseSheet, canonicalize } = require('./excelParser');
const { readTableImage, isImageFile } = require('./ocrTable');

const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

class ListSourceError extends Error {
  constructor(message, extra = {}) { super(message); this.status = 400; Object.assign(this, extra); }
}

const isPdfFile = (file) => /\.pdf$/i.test((file && file.originalname) || '');

/** Parse the edits a preview sent ({ rowNum: { Label: value } }), from a JSON string or object. */
function parseEdits(raw) {
  if (!raw) return {};
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function applyEdits(rows, columns, edits) {
  const byLabel = new Map(columns.map((c) => [c.label, c.key]));
  for (const r of rows) {
    const e = edits[r.rowNum] || edits[String(r.rowNum)];
    r.edited = [];
    if (!e) continue;
    for (const [label, value] of Object.entries(e)) {
      const key = byLabel.get(label) || (columns.some((c) => c.key === label) ? label : null);
      if (!key) continue;
      r.cells[key] = norm(value);
      r.edited.push(key);
      r.low = (r.low || []).filter((k) => k !== key);
    }
  }
  return rows;
}

/** A matrix (PDF rows) → rows by the header row's columns. */
function rowsFromMatrix(matrix, columns) {
  const headerIdx = matrix.findIndex((r) => {
    const canon = r.map((c) => canonicalize(c));
    return columns.filter((c) => !c.optional).every((c) => c.aliases.some((a) => canon.includes(a)));
  });
  if (headerIdx < 0) return null;
  const canon = matrix[headerIdx].map((c) => canonicalize(c));
  const idx = Object.fromEntries(columns.map((c) => [c.key, canon.findIndex((h) => c.aliases.includes(h))]));
  return matrix.slice(headerIdx + 1)
    .map((r, i) => ({ rowNum: i + 1, cells: Object.fromEntries(columns.map((c) => [c.key, idx[c.key] >= 0 ? norm(r[idx[c.key]]) : ''])), low: [] }))
    .filter((r) => Object.values(r.cells).some(Boolean));
}

async function readListRows(file, columns, { label = 'list', edits = {} } = {}) {
  let rows;
  let headers;
  let source;
  if (isImageFile(file)) {
    // A picture has the columns it shows; optional ones with no header words (Email, Role) stay empty.
    const shown = columns.filter((c) => c.words);
    const read = await readTableImage(fs.readFileSync(file.path), shown, { label });
    rows = read.rows.map((r, i) => ({
      rowNum: i + 1,
      cells: Object.fromEntries(columns.map((c) => [c.key, r.cells[c.key] || ''])),
      low: r.low,
    }));
    headers = columns.map((c) => c.label);
    source = 'ocr';
  } else if (isPdfFile(file)) {
    const { readPdfTable } = require('./pdfTable');
    const isHeader = (canonCells) => columns.filter((c) => !c.optional).every((c) => c.aliases.some((a) => canonCells.includes(a)));
    let matrix;
    try {
      matrix = await readPdfTable(file.path, isHeader, { labels: new Set(columns.flatMap((c) => c.aliases)) });
    } catch (err) {
      throw new ListSourceError(err.code === 'scanned'
        ? `This PDF is a scanned image. Upload a screenshot (PNG/JPG) of the ${label} instead.`
        : `The ${label} table wasn't found in this PDF.`);
    }
    rows = rowsFromMatrix(matrix, columns);
    if (!rows) throw new ListSourceError(`The ${label} table (${columns.map((c) => c.label).join(' | ')}) wasn't found in this PDF.`);
    headers = columns.map((c) => c.label);
    source = 'pdf';
  } else {
    let parsed;
    try {
      parsed = parseSheet(file.path);
    } catch {
      throw new ListSourceError(`Could not read "${file.originalname}" as a spreadsheet. Save it as .xlsx, .xls or .csv and try again.`);
    }
    headers = parsed.headers;
    const have = new Set(headers.map(canonicalize));
    const missing = columns.filter((c) => !c.optional && !c.aliases.some((a) => have.has(a)));
    if (missing.length) {
      throw new ListSourceError(`This doesn't look like the ${label}: it has no ${missing.map((c) => c.label).join(', ')} column${missing.length > 1 ? 's' : ''}. Columns found: ${headers.filter(Boolean).join(', ') || 'none'}.`, { headers });
    }
    rows = parsed.rows.map((row, i) => {
      const cells = {};
      for (const c of columns) {
        const k = c.aliases.find((a) => row[a] !== undefined && row[a] !== null && String(row[a]).trim() !== '');
        cells[c.key] = k ? norm(row[k]) : '';
      }
      return { rowNum: i + 2, cells, low: [], raw: row };
    });
    source = 'sheet';
  }
  if (!rows.length) throw new ListSourceError(`No ${label} rows were found.`, { headers });
  return { rows: applyEdits(rows, columns, edits), headers, source };
}

/** True when a spreadsheet's header row has every non-optional column (to choose between templates). */
function sheetHasColumns(file, columns) {
  if (isImageFile(file) || isPdfFile(file)) return false;
  try {
    const have = new Set(parseSheet(file.path).headers.map(canonicalize));
    return columns.filter((c) => !c.optional).every((c) => c.aliases.some((a) => have.has(a)));
  } catch {
    return false;
  }
}

module.exports = { ListSourceError, readListRows, parseEdits, applyEdits, sheetHasColumns, isPdfFile, isImageFile };
