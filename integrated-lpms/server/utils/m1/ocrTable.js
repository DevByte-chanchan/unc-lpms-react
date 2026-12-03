'use strict';

/**
 * A screenshot of a table (PNG/JPG) → its rows, by position.
 *
 * Used for the registrar system's lists the Dean screenshots: the Course tab
 * (No. | ID | Course | Description) and the faculty list (Faculty ID | Faculty Name).
 *
 *   1. The picture is prepared with sharp: greyscale, upscaled ×2, contrast
 *      stretched, then a threshold (pale row stripes go white, text black).
 *   2. tesseract.js (offline, English; the worker services/schoolCalendarReader.js
 *      already keeps) reads every word with its box and confidence.
 *   3. Words are grouped into lines by their vertical centre; the header line is
 *      found by its words ("No." "ID" "Course" "Description"), and each word of a
 *      row goes to the column whose header starts at or left of it.
 *
 * Every cell keeps its lowest word confidence, so the preview can highlight what
 * OCR wasn't sure of. Results are cached by the picture's hash for 10 minutes, so
 * the Confirm after a preview reads the same text without OCR-ing again.
 */

const crypto = require('crypto');
const sharp = require('sharp');

const LOW_CONFIDENCE = 80;   // below this (0–100) a cell is highlighted for review
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map();     // sha1 → { at, words, width, height }

const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

class OcrTableError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

/** Prepare the picture for OCR (sharp): greyscale, ×2, contrast stretch, threshold. */
async function prepare(buffer) {
  const img = sharp(buffer, { failOn: 'error' }).rotate();
  const meta = await img.metadata();
  const width = Math.min(6000, (meta.width || 1000) * 2);
  return img.greyscale().resize({ width, kernel: 'lanczos3' }).normalise().threshold(165).png().toBuffer();
}

/** OCR → words [{ text, conf, x0, y0, x1, y1 }] (in the prepared picture's pixels). */
async function readWords(buffer) {
  const key = crypto.createHash('sha1').update(buffer).digest('hex');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.words;
  const { ocrWorker, scheduleIdleClose } = require('../../services/schoolCalendarReader');
  let png;
  try {
    png = await prepare(buffer);
  } catch {
    throw new OcrTableError('This picture could not be opened. Upload a PNG or JPG screenshot.');
  }
  const worker = await ocrWorker();
  // PSM 6: one uniform block of text, which keeps a table's rows as lines.
  await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
  const { data } = await worker.recognize(png, {}, { blocks: true });
  scheduleIdleClose();
  const words = [];
  for (const block of data.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        for (const w of line.words || []) {
          const text = norm(w.text);
          if (!text) continue;
          words.push({ text, conf: Math.round(w.confidence), x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 });
        }
      }
    }
  }
  for (const [k, v] of cache) if (Date.now() - v.at > CACHE_MS) cache.delete(k);
  cache.set(key, { at: Date.now(), words });
  return words;
}

/** Words → lines (top to bottom), each a list of words left to right. */
function toLines(words) {
  const heights = words.map((w) => w.y1 - w.y0).filter((h) => h > 0).sort((a, b) => a - b);
  const median = heights.length ? heights[Math.floor(heights.length / 2)] : 20;
  const sorted = [...words].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
  const lines = [];
  for (const w of sorted) {
    const mid = (w.y0 + w.y1) / 2;
    const last = lines[lines.length - 1];
    if (last && Math.abs(mid - last.mid) <= median * 0.6) {
      last.words.push(w);
      last.mid = (last.mid * (last.words.length - 1) + mid) / last.words.length;
    } else {
      lines.push({ mid, words: [w] });
    }
  }
  for (const l of lines) l.words.sort((a, b) => a.x0 - b.x0);
  return lines;
}

/**
 * Find the header line and each column's left edge, in any column order.
 *   columns  [{ key, words: [RegExp, …] }]  the header's words for each column
 * → { index, cols: [{ key, x }] left to right } or null
 */
function findHeader(lines, columns) {
  for (let i = 0; i < lines.length; i += 1) {
    const ws = lines[i].words;
    const used = new Set();
    const cols = [];
    for (const col of columns) {
      let found = -1;
      for (let j = 0; j <= ws.length - col.words.length; j += 1) {
        if ([...Array(col.words.length).keys()].some((k) => used.has(j + k))) continue;
        if (col.words.every((re, k) => re.test(ws[j + k].text))) { found = j; break; }
      }
      if (found < 0) break;
      for (let k = 0; k < col.words.length; k += 1) used.add(found + k);
      cols.push({ key: col.key, x: ws[found].x0 });
    }
    if (cols.length === columns.length) return { index: i, cols: cols.sort((a, b) => a.x - b.x) };
  }
  return null;
}

/**
 * Lines → rows of cells by the header's column edges.
 * → [{ cells: { key: text }, conf: { key: lowest confidence } }]
 */
function rowsFromLines(lines, header, columns) {
  const starts = header.cols.map((c) => c.x);
  const keys = header.cols.map((c) => c.key);
  // A word that starts a little left of its column's header (centred text) still belongs to it.
  const gaps = starts.slice(1).map((x, i) => x - starts[i]);
  const slack = Math.max(6, Math.min(...gaps.map((g) => g * 0.25)));
  const rows = [];
  for (const line of lines.slice(header.index + 1)) {
    const cells = {};
    const conf = {};
    for (const col of columns) { cells[col.key] = []; conf[col.key] = 100; }
    for (const w of line.words) {
      let c = 0;
      for (let k = 0; k < starts.length; k += 1) if (w.x0 + slack >= starts[k]) c = k;
      const key = keys[c];
      cells[key].push(w.text);
      conf[key] = Math.min(conf[key], w.conf);
    }
    const out = {};
    for (const col of columns) out[col.key] = norm(cells[col.key].join(' '));
    if (!Object.values(out).some(Boolean)) continue;
    for (const col of columns) if (!out[col.key]) conf[col.key] = 0;
    rows.push({ cells: out, conf });
  }
  return rows;
}

/**
 * A screenshot → { rows: [{ cells, conf, low: [key] }], columns: [key] }.
 * Throws OcrTableError when the header isn't found.
 */
async function readTableImage(buffer, columns, { label = 'list' } = {}) {
  const words = await readWords(buffer);
  if (!words.length) throw new OcrTableError(`No text could be read from this picture. Upload a clearer screenshot of the ${label}.`);
  const lines = toLines(words);
  const header = findHeader(lines, columns);
  if (!header) {
    const want = columns.map((c) => c.ocrLabel || c.label || c.key).join(' | ');
    throw new OcrTableError(`The header row (${want}) wasn't found in this picture. Screenshot the whole ${label}, header included.`);
  }
  const rows = rowsFromLines(lines, header, columns).map((r) => ({
    ...r,
    low: columns.map((c) => c.key).filter((k) => r.conf[k] < LOW_CONFIDENCE),
  }));
  return { rows, columns: columns.map((c) => c.key) };
}

const isImageFile = (file) => /\.(png|jpe?g)$/i.test((file && file.originalname) || '');

module.exports = {
  LOW_CONFIDENCE,
  OcrTableError,
  readTableImage,
  readWords,
  toLines,
  findHeader,
  rowsFromLines,
  isImageFile,
};
