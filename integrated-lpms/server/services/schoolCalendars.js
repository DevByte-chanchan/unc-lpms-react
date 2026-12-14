'use strict';

/**
 * The official school calendar the VPAA uploads to fill the term form (ported
 * from the stand-alone module, services/schoolCalendars.js).
 *
 * The file is kept once by its SHA-256, in the database (school_calendar_chunks):
 * the host's disk is wiped on every redeploy. Older calendars kept only under
 * storage/calendars are copied into the database the first time they are read. It is read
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

// ─── the file's bytes, in the database ─────────────────────────────────────────

/** Each part stays far below TiDB's entry-size limit (6 MB by default) and max_allowed_packet. */
const CHUNK_BYTES = 512 * 1024;

// The table comes with migration 030; create it here too (IF NOT EXISTS, never altered)
// so a host that hasn't run the migration yet still keeps the file.
let tableReady = null;
function ensureChunkTable() {
  if (!tableReady) tableReady = db.SchoolCalendarChunk.sync().catch((err) => { tableReady = null; throw err; });
  return tableReady;
}

/** Keep `buf` as the file of calendar `id` (replacing any parts kept before). */
async function saveFileBytes(id, buf, { transaction } = {}) {
  await ensureChunkTable();
  const write = async (t) => {
    await db.SchoolCalendarChunk.destroy({ where: { school_calendar_id: id }, transaction: t });
    for (let i = 0, off = 0; off < buf.length; i += 1, off += CHUNK_BYTES) {
      // One row per insert keeps every statement small.
      await db.SchoolCalendarChunk.create({ school_calendar_id: id, chunk_index: i, data: buf.subarray(off, off + CHUNK_BYTES) }, { transaction: t });
    }
  };
  if (transaction) return write(transaction);
  return db.sequelize.transaction((t) => write(t));
}

const shaOf = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** The parts kept in the database, joined, or null when none are kept (or they don't match the row). */
async function dbBytes(row) {
  await ensureChunkTable();
  const parts = await db.SchoolCalendarChunk.findAll({
    where: { school_calendar_id: row.school_calendar_id },
    order: [['chunk_index', 'ASC']],
  });
  if (!parts.length) return null;
  const buf = Buffer.concat(parts.map((p) => Buffer.from(p.data)));
  return shaOf(buf) === row.sha256 ? buf : null;
}

/**
 * The calendar's file, or null when it is gone. From the database; else from this
 * server's disk (an older upload), which is then copied into the database.
 */
async function loadFileBytes(row) {
  if (!row) return null;
  const kept = await dbBytes(row);
  if (kept) return kept;
  const file = storedPath(row.sha256, row.mime);
  let buf = null;
  try { buf = file ? await fs.promises.readFile(file) : null; } catch { buf = null; }
  if (!buf || shaOf(buf) !== row.sha256) return null;
  try { await saveFileBytes(row.school_calendar_id, buf); } catch (_) { /* still serve it */ }
  return buf;
}

/** Read and keep an uploaded calendar (or reuse the same file uploaded before). `ai` lets tests inject a reader. */
async function storeCalendar({ file, schoolYear, actorId, ai }) {
  const buf = await fs.promises.readFile(file.path);
  const kind = sniffKind(buf);
  if (!kind) throw new UploadError('Upload a PNG, JPG or WEBP picture, or a PDF, of the school calendar.');
  const sha256 = shaOf(buf);
  const existing = await db.SchoolCalendar.findOne({ where: { sha256 } });
  if (existing) {
    // The same file again: put its bytes back if they were lost (e.g. kept only on a wiped disk).
    if (!(await dbBytes(existing))) await saveFileBytes(existing.school_calendar_id, buf);
    return { row: existing, reused: true };
  }
  const read = await readCalendar(buf, kind, { ai });
  const parsed = parseTranscript(read.transcript, { lenient: read.source === 'ocr' });
  if (!parsed.blocks.length) throw new CalendarReadError(UNREADABLE);
  await ensureChunkTable();
  try {
    const row = await db.sequelize.transaction(async (transaction) => {
      const created = await db.SchoolCalendar.create({
        school_year: cleanSchoolYear(parsed.schoolYear) || cleanSchoolYear(schoolYear),
        sha256,
        original_name: sanitizeName(file.originalname),
        mime: MIME_OF[kind],
        size_bytes: buf.length,
        extracted: { transcript: read.transcript, source: read.source, confidence: read.confidence, warnings: read.warnings },
        uploaded_by_account_id: actorId || null,
      }, { transaction });
      await saveFileBytes(created.school_calendar_id, buf, { transaction });
      return created;
    });
    return { row, reused: false };
  } catch (err) {
    if (err && err.name === 'SequelizeUniqueConstraintError') {
      const row = await db.SchoolCalendar.findOne({ where: { sha256 } });
      if (row) {
        if (!(await dbBytes(row))) await saveFileBytes(row.school_calendar_id, buf);
        return { row, reused: true };
      }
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
    const bytes = await loadFileBytes(row);
    if (!bytes) return row;
    const read = await readCalendar(bytes, sniffKind(bytes), { ai: reader });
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

module.exports = { UploadError, storedPath, loadFileBytes, saveFileBytes, CHUNK_BYTES, storeCalendar, latestForYear, ensureBoxes, presentCalendar, aiStatus, cleanSchoolYear, CalendarReadError };
