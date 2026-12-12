'use strict';

/**
 * The official school calendar the VPAA uploads to fill the term form (ported
 * from the stand-alone module, services/schoolCalendars.js).
 *
 * The file is kept once by its SHA-256 under storage/calendars. It is read
 * (services/schoolCalendarReader.js: a PDF's text layer; a picture with the AI
 * reader when a key is set up, otherwise offline OCR), and the transcript is
 * kept with it, so the dates for any semester can be offered again later.
 * Nothing here saves a term: the form's own Save does that, after review.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../models');
const { readCalendar, sniffKind, MIME_OF, EXT_OF, CalendarReadError, UNREADABLE, configuredAiReader } = require('./schoolCalendarReader');
const { parseTranscript, fieldsFor, SEMESTER_LABELS, semesterKey, FIELD_LABELS } = require('../utils/m1/schoolCalendarParse');

const DEFAULT_STORAGE_DIR = path.resolve(__dirname, '..', 'storage', 'calendars');
const storageDir = () => process.env.SCHOOL_CALENDAR_STORAGE_DIR || DEFAULT_STORAGE_DIR;
const SHA_RE = /^[a-f0-9]{64}$/;
const KIND_OF_MIME = Object.fromEntries(Object.entries(MIME_OF).map(([k, v]) => [v, k]));

class UploadError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

function storedPath(sha256, mime, dir = storageDir()) {
  const sha = String(sha256 || '');
  const kind = KIND_OF_MIME[mime];
  if (!SHA_RE.test(sha) || !kind) return null;
  const base = path.resolve(dir);
  const full = path.resolve(base, `${sha}.${EXT_OF[kind]}`);
  return path.dirname(full) === base ? full : null;
}

function sanitizeName(name, fallback = 'school-calendar') {
  const base = String(name || fallback).split(/[\\/]/).pop();
  const cleaned = base.replace(/[\u0000-\u001f\u007f"<>|*?:]/g, '_').replace(/\s+/g, ' ').trim() || fallback;
  if (cleaned.length <= 150) return cleaned;
  const ext = path.extname(cleaned).slice(0, 10);
  return cleaned.slice(0, 150 - ext.length) + ext;
}

const YEAR_RE = /^(\d{4})-(\d{4})$/;
function cleanSchoolYear(v) {
  const m = YEAR_RE.exec(String(v || '').trim());
  return m && Number(m[2]) === Number(m[1]) + 1 ? m[0] : null;
}

async function copyIn(srcPath, dest) {
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  if (fs.existsSync(dest)) return;
  const tmp = `${dest}.${process.pid}.tmp`;
  await fs.promises.copyFile(srcPath, tmp);
  await fs.promises.rename(tmp, dest);
}

/** Read and keep an uploaded calendar (or reuse the same file uploaded before). `ai` lets tests inject a reader. */
async function storeCalendar({ file, schoolYear, actorId, ai }) {
  const buf = await fs.promises.readFile(file.path);
  const kind = sniffKind(buf);
  if (!kind) throw new UploadError('Upload a PNG, JPG or WEBP picture, or a PDF, of the school calendar.');
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const existing = await db.SchoolCalendar.findOne({ where: { sha256 } });
  if (existing) {
    const dest = storedPath(existing.sha256, existing.mime);
    if (dest && !fs.existsSync(dest)) await copyIn(file.path, dest);
    return { row: existing, reused: true };
  }
  const read = await readCalendar(buf, kind, { ai });
  const parsed = parseTranscript(read.transcript, { lenient: read.source === 'ocr' });
  if (!parsed.blocks.length) throw new CalendarReadError(UNREADABLE);
  const dest = storedPath(sha256, MIME_OF[kind]);
  await copyIn(file.path, dest);
  try {
    const row = await db.SchoolCalendar.create({
      school_year: cleanSchoolYear(parsed.schoolYear) || cleanSchoolYear(schoolYear),
      sha256,
      original_name: sanitizeName(file.originalname),
      mime: MIME_OF[kind],
      size_bytes: buf.length,
      extracted: { transcript: read.transcript, source: read.source, confidence: read.confidence, warnings: read.warnings },
      uploaded_by_account_id: actorId || null,
    });
    return { row, reused: false };
  } catch (err) {
    if (err && err.name === 'SequelizeUniqueConstraintError') {
      const row = await db.SchoolCalendar.findOne({ where: { sha256 } });
      if (row) return { row, reused: true };
    }
    throw err;
  }
}

/**
 * Calendars read by the AI before it returned box positions have no outline for
 * the scanned semester. Read such a picture again once (AI only) and keep the
 * boxes; any failure leaves the row as it was.
 */
async function ensureBoxes(row, { ai } = {}) {
  try {
    if (!row) return row;
    const ex = row.extracted || {};
    const blocks = (ex.transcript && ex.transcript.blocks) || [];
    if (ex.source !== 'ai' || !blocks.length || blocks.some((b) => b && b.bbox)) return row;
    if (!String(row.mime || '').startsWith('image/')) return row;
    const reader = ai === undefined ? configuredAiReader() : ai;
    if (!reader) return row;
    const dest = storedPath(row.sha256, row.mime);
    if (!dest || !fs.existsSync(dest)) return row;
    const read = await readCalendar(await fs.promises.readFile(dest), sniffKind(await fs.promises.readFile(dest)), { ai: reader });
    if (read.source !== 'ai' || !read.transcript.blocks.some((b) => b.bbox)) return row;
    row.extracted = { ...ex, transcript: read.transcript, warnings: read.warnings };
    if (typeof row.save === 'function') await row.save();
  } catch (_) { /* keep the stored reading */ }
  return row;
}

async function latestForYear(schoolYear) {
  const sy = cleanSchoolYear(schoolYear);
  const where = sy ? { school_year: sy } : {};
  return db.SchoolCalendar.findOne({ where, order: [['created_at', 'DESC'], ['school_calendar_id', 'DESC']] });
}

/** Whether the AI reader can be used for pictures here, and if not, why (shown to the VPAA). */
function aiStatus() {
  const available = Boolean(configuredAiReader());
  return available
    ? { available: true }
    : { available: false, message: 'The AI reader is not set up on this server (no GEMINI_API_KEY), so a picture is read with OCR, which can misread dates. Check every date, or type them.' };
}

/** The calendar for the client, with the fields for `semester` to fill the term form. */
function presentCalendar(row, { semester, schoolYear, purpose } = {}) {
  const plain = typeof row.get === 'function' ? row.get({ plain: true }) : row;
  const ex = plain.extracted || {};
  const source = ex.source || 'pdf';
  const parsed = parseTranscript(ex.transcript || { blocks: [] }, { lenient: source === 'ocr' });
  const id = plain.school_calendar_id;
  const out = {
    id,
    school_calendar_id: id,
    school_year: plain.school_year,
    original_name: plain.original_name,
    mime: plain.mime,
    size_bytes: plain.size_bytes,
    source,
    created_at: plain.createdAt || plain.created_at,
    url: `/api/school-calendars/${id}/file`,
    blocksFound: parsed.blocks.map((b) => b.key),
    ai: source === 'ocr' ? aiStatus() : { available: source === 'ai' || aiStatus().available },
  };
  // Terms here say '1st Semester'; the reader's keys are '1st' / '2nd' / 'Summer'.
  const key = semesterKey(semester) || semesterKey(String(semester || '').replace(/(semester|sem)/gi, '').trim());
  if (!key) return out;
  const r = fieldsFor(parsed, key, { schoolYear: cleanSchoolYear(schoolYear), purpose, source, strict: source === 'ocr' });
  const readerWarnings = Array.isArray(ex.warnings) ? ex.warnings : [];
  out.semester = key;
  out.block = r.block;
  out.fields = r.fields;
  out.sources = r.sources;
  out.alternatives = r.alternatives;
  out.events = source === 'ocr' ? r.events.filter((e) => e.date) : r.events;
  out.missing = r.missing.filter((f) => !(r.optionalMissing || []).includes(f));
  out.notInCalendar = r.optionalMissing || [];
  out.labels = FIELD_LABELS;
  if (!r.block) {
    out.message = `This calendar has no ${SEMESTER_LABELS[key]} block.`;
    out.warnings = [];
  } else {
    out.warnings = [...readerWarnings, ...r.warnings];
    if (source === 'ocr' && out.ai && out.ai.available === false) out.warnings.unshift(out.ai.message);
  }
  return out;
}

module.exports = { UploadError, storedPath, storeCalendar, latestForYear, ensureBoxes, presentCalendar, aiStatus, cleanSchoolYear, CalendarReadError };
