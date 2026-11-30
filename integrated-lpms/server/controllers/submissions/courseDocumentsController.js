'use strict';

// A Program Head's uploaded CO-PO or COAEP for one course offering (ported from the Submissions module, composition
// branch v2). An Excel file is read into the generated table's shape and shown in place of it on the COAEP / CO-PO
// page (utils/courseDocumentSheets.js, our own reader: no AI service); a PDF is kept as it is once it is checked to be
// this form; a picture or PDF can be scanned (utils/documentScan.js, offline OCR) and saved after the Program Head
// checks what was read. Rows saved as JSON by POST /course-documents (the Composition sync) keep working: their
// parsed_json is what is shown.
//   GET    /api/course-documents/template/:kind        the spreadsheet layout to fill in (co-po | coaep)
//   GET    /api/course-documents/:pcId                 { 'co-po': { fileName, contentType, updatedAt, parsed } | null, coaep: ... }
//   GET    /api/course-documents/:pcId/:kind/file      the file
//   PUT    /api/course-documents/:pcId/:kind           body: the file as raw bytes (PDF, XLSX or XLS); X-File-Name header
//   DELETE /api/course-documents/:pcId/:kind
//   POST   /api/course-documents/:pcId/:kind/scan      body: a picture or PDF   answers { data, source, warnings } (nothing saved)
//   PUT    /api/course-documents/:pcId/:kind/scanned   body: { data } as checked   stored as the course's spreadsheet
// Only the Program Head of the offering's program changes them; reading follows the offering access rules.

const db = require('../../models');
const { parseCourseSheet, templateBook, bookFromData } = require('../../utils/courseDocumentSheets');
const { scanDocument, courseDocumentProblem, ScanError } = require('../../utils/documentScan');
const { blankCoaepTemplate } = require('../../utils/coaepWorkbook');

const KINDS = ['co-po', 'coaep'];
const MAX_BYTES = 10 * 1024 * 1024;
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const asInt = (value) => (/^\d+$/.test(String(value ?? '')) ? Number(value) : null);
const sentFileName = (req) => { try { return decodeURIComponent(req.get('X-File-Name') || ''); } catch { return ''; } };

// What the bytes are, by their signature (never by the name the browser sent).
const sniff = (bytes) => {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return { type: 'application/pdf', ext: 'pdf' };
  if (bytes.subarray(0, 4).toString('hex') === '504b0304') return { type: XLSX_TYPE, ext: 'xlsx' };
  if (bytes.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1') return { type: 'application/vnd.ms-excel', ext: 'xls' };
  return null;
};

const params = (req, res) => {
  const pcId = asInt(req.params.pcId);
  const kind = String(req.params.kind || '');
  if (!pcId || !KINDS.includes(kind)) { res.status(400).json({ error: 'Unknown course document.' }); return null; }
  return { pcId, kind };
};

const headsOffering = async (req, res, pcId) => {
  const offering = await db.ProgramCourseOffering.findByPk(pcId, { include: [{ model: db.Program, as: 'program' }] });
  if (!offering) { res.status(404).json({ error: 'Course offering not found.' }); return false; }
  const head = offering.program?.program_head_id || offering.program?.stakeholder_id;
  if (String(head) !== String(req.user.user_id)) {
    res.status(403).json({ error: 'Only the Program Head of this course\'s program can change its documents.' });
    return false;
  }
  return true;
};

// Once the plan is assigned to an instructor, an uploaded COAEP / CO-PO stays as it is: it can no longer be replaced,
// rescanned over or removed (Program Head feedback, Nov 2026). The first upload is still allowed.
const assignedToInstructor = async (pcId) => Boolean(await db.CourseOfferingAssignment.findOne({ where: { pc_offering_id: pcId }, attributes: ['co_assign_id'] }));
const lockedProblem = async (p) => {
  const doc = await db.CourseDocument.findOne({ where: { pc_offering_id: p.pcId, kind: p.kind }, attributes: ['course_document_id'] });
  if (doc && await assignedToInstructor(p.pcId)) {
    return 'This learning plan is already assigned to its instructor, so the uploaded file can no longer be replaced or removed.';
  }
  return null;
};

const parsedOf = (row) => {
  if (row.parsed_json) { try { return JSON.parse(row.parsed_json); } catch { return null; } }
  if (row.content_type === 'application/pdf' || !row.data) return null;
  const parsed = parseCourseSheet(row.kind, Buffer.from(row.data));
  return parsed && !parsed.error ? parsed : null;
};

const store = (req, p, bytes, contentType, fileName) => db.sequelize.transaction(async (transaction) => {
  await db.CourseDocument.destroy({ where: { pc_offering_id: p.pcId, kind: p.kind }, transaction });
  await db.CourseDocument.create({
    pc_offering_id: p.pcId, kind: p.kind, file_name: fileName, content_type: contentType, data: bytes,
    parsed_json: null, uploaded_by: req.user.user_id, updatedAt: new Date(),
  }, { transaction });
});

exports.info = async (req, res, next) => {
  try {
    const rows = await db.CourseDocument.findAll({ where: { pc_offering_id: asInt(req.params.pcId) }, raw: true });
    const out = Object.fromEntries(KINDS.map((k) => [k, null]));
    // the bar hides Replace, Scan and Remove when this is true
    out.locked = await assignedToInstructor(asInt(req.params.pcId));
    for (const r of rows) {
      if (!KINDS.includes(r.kind)) continue;
      out[r.kind] = { fileName: r.file_name, contentType: r.content_type, updatedAt: r.updatedAt, parsed: parsedOf(r) };
    }
    return res.json(out);
  } catch (err) { return next(err); }
};

exports.download = async (req, res, next) => {
  try {
    const p = params(req, res);
    if (!p) return undefined;
    const row = await db.CourseDocument.findOne({ where: { pc_offering_id: p.pcId, kind: p.kind }, raw: true });
    if (!row) return res.status(404).json({ error: 'No file uploaded.' });
    res.set('Content-Type', row.content_type || 'application/octet-stream');
    res.set('Content-Disposition', `attachment; filename="${String(row.file_name || p.kind).replace(/[^\w.\- ]/g, '_')}"`);
    return res.send(Buffer.from(row.data || ''));
  } catch (err) { return next(err); }
};

exports.upload = async (req, res, next) => {
  try {
    const p = params(req, res);
    if (!p || !(await headsOffering(req, res, p.pcId))) return undefined;
    const locked = await lockedProblem(p);
    if (locked) return res.status(409).json({ error: locked });
    const bytes = req.body;
    if (!Buffer.isBuffer(bytes) || !bytes.length) return res.status(400).json({ error: 'Choose a file.' });
    if (bytes.length > MAX_BYTES) return res.status(400).json({ error: 'The file is larger than 10 MB.' });
    const type = sniff(bytes);
    if (!type) return res.status(400).json({ error: 'Upload a PDF or an Excel file (.xlsx or .xls).' });
    if (type.ext !== 'pdf') {
      // An Excel file has to be readable: it replaces the generated table on the page and in the export.
      const parsed = parseCourseSheet(p.kind, bytes);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
    } else {
      // A PDF is kept as it is, but it has to be this form, not any PDF.
      const problem = await courseDocumentProblem(bytes, p.kind);
      if (problem) return res.status(400).json({ error: problem });
    }
    const fileName = `${(sentFileName(req).replace(/\.[^.]*$/, '') || p.kind).slice(0, 180)}.${type.ext}`;
    await store(req, p, bytes, type.type, fileName);
    return res.status(201).json({ fileName, contentType: type.type });
  } catch (err) { return next(err); }
};

exports.remove = async (req, res, next) => {
  try {
    const p = params(req, res);
    if (!p || !(await headsOffering(req, res, p.pcId))) return undefined;
    const locked = await lockedProblem(p);
    if (locked) return res.status(409).json({ error: locked });
    await db.CourseDocument.destroy({ where: { pc_offering_id: p.pcId, kind: p.kind } });
    return res.json({ removed: true });
  } catch (err) { return next(err); }
};

exports.scan = async (req, res, next) => {
  try {
    const p = params(req, res);
    if (!p || !(await headsOffering(req, res, p.pcId))) return undefined;
    return res.json(await scanDocument(req.body, p.kind));
  } catch (err) {
    if (err instanceof ScanError) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
};

exports.saveScanned = async (req, res, next) => {
  try {
    const p = params(req, res);
    if (!p || !(await headsOffering(req, res, p.pcId))) return undefined;
    const locked = await lockedProblem(p);
    if (locked) return res.status(409).json({ error: locked });
    const built = bookFromData(p.kind, req.body?.data);
    if (built.error) return res.status(400).json({ error: built.error });
    const parsed = parseCourseSheet(p.kind, built.bytes);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const fileName = `${p.kind === 'coaep' ? 'COAEP' : 'CO-PO'}-scanned.xlsx`;
    await store(req, p, built.bytes, XLSX_TYPE, fileName);
    return res.status(201).json({ fileName, parsed });
  } catch (err) { return next(err); }
};

// The COAEP template is the university's official workbook (assets/coaep-template.xlsx), blank; the reader takes it back.
exports.template = async (req, res, next) => {
  try {
    const kind = String(req.params.kind || '').replace(/\.xlsx$/, '');
    if (!KINDS.includes(kind)) return res.status(404).json({ error: 'Unknown template.' });
    res.set('Content-Type', XLSX_TYPE);
    res.set('Content-Disposition', `attachment; filename="${kind === 'coaep' ? 'COAEP' : 'CO-PO'}-template.xlsx"`);
    return res.send(kind === 'coaep' ? await blankCoaepTemplate() : await require('../../utils/programFormTemplates').coPoTemplate());
  } catch (err) { return next(err); }
};
