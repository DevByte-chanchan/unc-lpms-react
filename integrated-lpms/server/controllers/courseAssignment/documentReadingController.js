'use strict';

/**
 * Reading documents (ported from the stand-alone module: routes/schoolCalendars.js,
 * universityStatementController.extractStatements,
 * departmentStatementController.extractStatements).
 *
 *   POST /api/school-calendars                (VPAA) picture or PDF → the dates to fill the term form
 *   GET  /api/school-calendars?school_year=&semester=   the latest kept calendar for a school year
 *   GET  /api/school-calendars/:id/file       the kept file
 *   POST /api/university-statements/extract   (VPAA) PDF → vision, mission, policy, values, attributes
 *   POST /api/department-statements/extract   (Dean, own department) PDF → vision, mission (+ goals…)
 *
 * Nothing here saves: the forms show the values beside the current version for
 * review, and their Save keeps a new version. The PDF readers work offline. When
 * they can't find a section, the AI (aiProviderService: Gemini, then Groq, then
 * Mistral) is asked to read it from the PDF's text — only when a key is set up.
 * When no AI is available, or every provider fails, the response says so and
 * the user types the values. Values are never made up: an AI answer is used only
 * for text it found in the document, and is marked for review.
 */

const fs = require('fs');
const db = require('../../models');
const { hasPdfMagic, removeUploads } = require('../../middleware/upload');
const { generateJsonWithFallback, getProviderCapabilities } = require('../../services/aiProviderService');
const {
  parseUniversityStatementsPdf, parseDepartmentStatementsPdf, readPdfItems, ExtractionError,
} = require('../../utils/m1/universityStatementParser');
const { storeCalendar, latestForYear, ensureBoxes, presentCalendar, storedPath, UploadError, CalendarReadError } = require('../../services/schoolCalendars');

const MISSING = 'This calendar file is no longer on the server.';
const purposeOf = (v) => (String(v || '').toLowerCase() === 'edit' ? 'edit' : 'create');
const headerName = (name) => String(name || 'school-calendar').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');

const AI_UNAVAILABLE = 'No AI reader is set up on this server (GEMINI_API_KEY, GROQ_API_KEY or MISTRAL_API_KEY), so the missing parts were not read. Type them in.';
const aiAvailable = () => getProviderCapabilities().hasAnyGenerationProvider;

/* ─── school calendar ────────────────────────────────────────────────────── */

exports.uploadCalendar = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Upload a PNG, JPG or WEBP picture, or a PDF, of the school calendar.' });
    const { row, reused } = await storeCalendar({
      file: req.file, schoolYear: req.body.school_year, actorId: req.user.user_id, ai: req.app.locals.calendarAiReader,
    });
    if (reused) await ensureBoxes(row, { ai: req.app.locals.calendarAiReader });
    return res.status(reused ? 200 : 201).json({
      ...presentCalendar(row, { semester: req.body.semester, schoolYear: req.body.school_year, purpose: purposeOf(req.body.purpose) }),
      reused,
    });
  } catch (err) {
    if (err instanceof UploadError || err instanceof CalendarReadError || err.status === 422) {
      return res.status(err.status || 422).json({ error: err.message, ai: aiAvailable() ? undefined : { available: false, message: AI_UNAVAILABLE } });
    }
    return next(err);
  } finally {
    removeUploads(req);
  }
};

exports.latestCalendar = async (req, res, next) => {
  try {
    const row = await latestForYear(req.query.school_year);
    if (!row) return res.json({ calendar: null });
    await ensureBoxes(row, { ai: req.app.locals.calendarAiReader });
    return res.json({ calendar: presentCalendar(row, { semester: req.query.semester, schoolYear: req.query.school_year, purpose: purposeOf(req.query.purpose) }) });
  } catch (err) {
    return next(err);
  }
};

exports.calendarFile = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const row = Number.isInteger(id) && id > 0 ? await db.SchoolCalendar.findByPk(id) : null;
    if (!row) return res.status(404).json({ error: MISSING });
    const file = storedPath(row.sha256, row.mime);
    let stat = null;
    try { stat = file ? await fs.promises.stat(file) : null; } catch { stat = null; }
    if (!stat) return res.status(404).json({ error: MISSING });
    const name = headerName(row.original_name);
    res.set({
      'Content-Type': row.mime,
      'Content-Length': String(stat.size),
      'Content-Disposition': `inline; filename="${name}"; filename*=UTF-8''${encodeURIComponent(row.original_name || name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=300',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    });
    const stream = fs.createReadStream(file);
    stream.on('error', (err) => next(err));
    return stream.pipe(res);
  } catch (err) {
    return next(err);
  }
};

/* ─── statements (VMGO, vision and mission) ──────────────────────────────── */

/** The PDF's text, in reading order, for the AI (empty for a scan). */
async function pdfText(buffer) {
  try {
    const read = await readPdfItems(buffer);
    const pages = read.pages || [];
    return pages.map((page) => [...(page.items || [])].sort((a, b) => (b.y - a.y) || (a.x - b.x)).map((i) => i.str).join(' ')).join('\n\n').replace(/\s+/g, ' ').trim();
  } catch {
    return '';
  }
}

const LIST_SCHEMA = 'an array of { "title": string, "description": string }';

/**
 * Ask the AI for `keys` from the document text. Returns { fields, provider } or
 * { unavailable: message }. Text the model returns that is not in the document is
 * dropped (no made-up values).
 */
async function aiRead({ text, keys, listKeys, what }) {
  if (!aiAvailable()) return { unavailable: AI_UNAVAILABLE };
  if (!text) return { unavailable: 'This PDF has no text layer (a scan), so the AI could not read it either. Type the values.' };
  const shape = keys.map((k) => `"${k}": ${listKeys.includes(k) ? LIST_SCHEMA : 'string'}`).join(', ');
  const r = await generateJsonWithFallback({
    taskLabel: 'statement-extract',
    temperature: 0,
    systemPrompt: 'You copy text out of a university document. Copy the exact wording from the document. Never invent, summarize or complete anything. If a part is not in the document, return an empty string or an empty array for it.',
    prompt: `From this ${what}, copy these parts word for word as JSON: { ${shape} }.\n\nDOCUMENT TEXT:\n${text.slice(0, 24000)}`,
  });
  if (!r.ok || !r.data) return { unavailable: 'The AI reader could not be reached (every provider failed), so the missing parts were not read. Type them in.' };
  const inDoc = (s) => {
    const words = String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 3);
    if (!words.length) return false;
    const doc = text.toLowerCase();
    return words.filter((w) => doc.includes(w)).length / words.length >= 0.8;
  };
  const fields = {};
  for (const k of keys) {
    const v = r.data[k];
    if (listKeys.includes(k)) {
      const items = (Array.isArray(v) ? v : []).filter((it) => it && inDoc(`${it.title || ''} ${it.description || ''}`))
        .map((it, i) => ({ order: i + 1, title: String(it.title || '').trim(), description: String(it.description || '').trim() }));
      if (items.length) fields[k] = items;
    } else if (typeof v === 'string' && v.trim() && inDoc(v)) {
      fields[k] = v.trim();
    }
  }
  return { fields, provider: r.provider };
}

const missingKeysOf = (warnings) => warnings.filter((w) => /^No .* section found/.test(w.message || '')).map((w) => w.field);

/** Fill the parts the parser missed with the AI (when it can), and say what happened. */
async function fillWithAi(result, { buffer, what, listKeys }) {
  const missing = missingKeysOf(result.warnings || []);
  if (!missing.length) return { ...result, ai: { used: false } };
  const ai = await aiRead({ text: await pdfText(buffer), keys: missing, listKeys, what });
  if (ai.unavailable) {
    return { ...result, ai: { used: false, available: false, message: ai.unavailable }, warnings: [...result.warnings, { field: null, message: ai.unavailable }] };
  }
  const filled = Object.keys(ai.fields);
  return {
    ...result,
    fields: { ...result.fields, ...ai.fields },
    warnings: [
      ...result.warnings.filter((w) => !filled.includes(w.field)),
      ...filled.map((k) => ({ field: k, message: `Read by the AI (${ai.provider}) because the label wasn't found: check it against the PDF.` })),
    ],
    ai: { used: filled.length > 0, available: true, provider: ai.provider, fields: filled },
  };
}

async function readUpload(req) {
  if (!req.file) throw Object.assign(new Error('No file uploaded (field "file").'), { status: 400 });
  if (!hasPdfMagic(req.file.path)) throw Object.assign(new Error('That file is not a PDF (it does not start with %PDF-).'), { status: 400 });
  return fs.promises.readFile(req.file.path);
}

exports.extractUniversityStatements = async (req, res, next) => {
  try {
    const buffer = await readUpload(req);
    const listKeys = ['core_values', 'graduate_attributes'];
    let result;
    try {
      result = await fillWithAi(await parseUniversityStatementsPdf(buffer), { buffer, what: 'University VMGO document', listKeys });
    } catch (err) {
      if (!(err instanceof ExtractionError)) throw err;
      if (err.code !== 'NO_LABELS') return res.status(422).json({ error: err.message, code: err.code });
      const keys = ['vision', 'mission', 'educational_policy', 'core_values', 'graduate_attributes'];
      const ai = await aiRead({ text: await pdfText(buffer), keys, listKeys, what: 'University VMGO document' });
      if (ai.unavailable || !Object.keys(ai.fields).length) {
        return res.status(422).json({ error: `${err.message} ${ai.unavailable || 'The AI could not find them either.'}`, code: err.code, ai: { available: !ai.unavailable } });
      }
      result = { fields: { vision: '', mission: '', educational_policy: '', core_values: [], graduate_attributes: [], ...ai.fields }, warnings: keys.map((k) => ({ field: k, message: ai.fields[k] ? `Read by the AI (${ai.provider}): check it against the PDF.` : 'Not found: fill it in by hand.' })), ai: { used: true, provider: ai.provider } };
    }
    return res.json({ ...result, filename: req.file.originalname });
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    removeUploads(req);
  }
};

exports.extractDepartmentStatements = async (req, res, next) => {
  try {
    const asked = String((req.body && req.body.department_code) || '').trim().toUpperCase();
    const code = req.user.activeRole === 'Dean' ? String(req.user.departmentCode || '').toUpperCase() : asked;
    if (req.user.activeRole === 'Dean' && asked && asked !== code) {
      return res.status(403).json({ error: 'You can only read the vision and mission of your own department.', code: 'NOT_YOUR_DEPARTMENT' });
    }
    const dept = code ? await db.Department.findOne({ where: { code } }) : null;
    if (!dept) return res.status(400).json({ error: `No department with the code "${code || asked}".` });
    const buffer = await readUpload(req);
    const listKeys = ['goals', 'objectives', 'core_values'];
    let result;
    try {
      result = await fillWithAi(await parseDepartmentStatementsPdf(buffer, { departmentName: dept.name, departmentCode: code }), { buffer, what: `${dept.name} vision and mission document`, listKeys });
    } catch (err) {
      if (!(err instanceof ExtractionError)) throw err;
      if (!['NO_LABELS', 'NO_DEPARTMENT_BLOCK'].includes(err.code)) return res.status(422).json({ error: err.message, code: err.code });
      const ai = await aiRead({ text: await pdfText(buffer), keys: ['vision', 'mission'], listKeys, what: `${dept.name} vision and mission document` });
      if (ai.unavailable || !Object.keys(ai.fields).length) {
        return res.status(422).json({ error: `${err.message} ${ai.unavailable || 'The AI could not find them either.'}`, code: err.code, ai: { available: !ai.unavailable } });
      }
      result = { fields: { vision: '', mission: '', ...ai.fields }, warnings: [{ field: null, message: `Read by the AI (${ai.provider}): check it against the PDF.` }], ai: { used: true, provider: ai.provider } };
    }
    return res.json({ ...result, department_code: code, department_name: dept.name, filename: req.file.originalname });
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    removeUploads(req);
  }
};
