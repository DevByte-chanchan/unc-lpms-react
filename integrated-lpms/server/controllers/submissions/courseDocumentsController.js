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
const { parseCourseSheet, templateBook, bookFromData, sheetsOf } = require('../../utils/courseDocumentSheets');
const { scanDocument, readPdfText, courseDocumentProblem, ScanError } = require('../../utils/documentScan');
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

// Locked by itself once the Program Head assigns an instructor (a lead) to the offering in Course Assignment: from then
// on the COAEP / CO-PO cannot be uploaded, replaced, rescanned or removed. Before that (the course added with no
// lead yet) the Program Head uploads and checks it.
const { Op } = db.Sequelize;
const assignedToInstructor = async (pcId) => Boolean(await db.CourseOfferingAssignment.findOne({
  where: {
    pc_offering_id: pcId,
    [Op.and]: [
      { [Op.or]: [{ stakeholder_id: { [Op.ne]: null } }, { faculty_id: { [Op.ne]: null } }] },
      { [Op.or]: [{ carried_over: false }, { carried_over: null }, { carry_confirmed_at: { [Op.ne]: null } }] },
    ],
  },
  attributes: ['co_assign_id'],
}));
const lockedProblem = async (p) => (await assignedToInstructor(p.pcId)
  ? 'An instructor is already assigned to this course offering, so its documents can no longer be changed.'
  : null);

// Rows saved as JSON (the seed, or POST /course-documents from the Composition sync) hold the sync's own shape
// ({ course_outcomes } / { alignments }); the page and the exports read the uploaded-sheet shape, so turn one into
// the other. COAEP: { cos: [{ statement, ilos: [{ outcome, assessments, performanceTarget }] }] }, without the
// orientation ILO. CO-PO: { cos: [{ description, poMappings }] }, PO columns in the program's PO order.
const stripCo = (text) => String(text || '').replace(/^(CO\s*\d+\s*:\s*)+/i, '').trim();
const fromSyncJson = async (row, json) => {
  if (row.kind === 'coaep') {
    const cos = (json.course_outcomes || json.courseOutcomes || json.cos || []).map((co) => ({
      statement: stripCo(co.description || co.statement || co.co_description),
      ilos: (co.ilos || []).filter((i) => !i.is_orientation).map((i) => ({
        outcome: String(i.description || i.outcome || '').trim(),
        assessments: i.assessment_tool ? String(i.assessment_tool).split(/[\n;]+/).map((name) => ({ name: name.trim() })).filter((a) => a.name) : (i.assessments || []),
        performanceTarget: i.performanceTarget || '',
      })),
    })).filter((co) => co.statement || co.ilos.length);
    return cos.length ? { cos } : null;
  }
  // CO-PO: the course outcomes come from the plan, the PO numbers from the program's outcomes in order
  const offering = await db.ProgramCourseOffering.findByPk(row.pc_offering_id, { attributes: ['program_id'], raw: true });
  const [planCos, pos] = await Promise.all([
    db.CourseOutcome.findAll({ where: { pc_offering_id: row.pc_offering_id }, order: [['co_id', 'ASC']], raw: true }),
    db.ProgramOutcome.findAll({ where: { program_id: offering?.program_id || 0 }, order: [['po_id', 'ASC']], attributes: ['po_id'], raw: true }),
  ]);
  const poNumber = new Map(pos.map((po, i) => [Number(po.po_id), i + 1]));
  const width = Math.max(pos.length, 1);
  const marks = planCos.map(() => Array(width).fill(''));
  const put = (coIdx, poId, level) => {
    const n = poNumber.get(Number(poId)) || Number(poId);
    const lvl = String(level || '').trim().toUpperCase().charAt(0);
    if (marks[coIdx] && n >= 1 && n <= width && ['I', 'E', 'D'].includes(lvl)) marks[coIdx][n - 1] = lvl;
  };
  for (const [i, item] of (json.alignments || []).entries()) {
    if (Array.isArray(item)) item.forEach((cell) => put(i, cell.po_id, cell.level || cell.attainment_level));
    else put(Number(item.coIdx ?? item.co_index ?? 0), item.po_id, item.attainment_level || item.level);
  }
  const cos = planCos.map((co, i) => ({ description: `CO${i + 1}: ${stripCo(co.co_description)}`, poMappings: marks[i] }));
  return cos.length ? { cos } : null;
};

const parsedOf = async (row) => {
  if (row.parsed_json) {
    let json;
    try { json = JSON.parse(row.parsed_json); } catch { return null; }
    return Array.isArray(json?.cos) ? json : fromSyncJson(row, json);
  }
  if (row.content_type === 'application/pdf' || !row.data) return null;
  const parsed = parseCourseSheet(row.kind, Buffer.from(row.data));
  return parsed && !parsed.error ? parsed : null;
};

// The Excel file for a JSON row: the official COAEP workbook, or the CO-PO template filled in.
const jsonRowWorkbook = async (p, parsed) => {
  if (p.kind === 'coaep') {
    const { buildCoaepWorkbook } = require('../../utils/coaepWorkbook');
    const offering = await db.ProgramCourseOffering.findByPk(p.pcId, { include: [{ model: db.Course, as: 'course' }] });
    return buildCoaepWorkbook({
      header: { course: [offering?.course?.course_no, offering?.course?.course_title].filter(Boolean).join(' - '), schoolYear: offering?.school_year || '', semester: offering?.semester || '' },
      cos: parsed.cos, approved: true,
    });
  }
  const ExcelJS = require('exceljs');
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await require('../../utils/programFormTemplates').coPoTemplate());
  const ws = book.getWorksheet('CO-PO');
  parsed.cos.forEach((co, i) => {
    ws.getCell(4 + i, 1).value = co.description;
    co.poMappings.slice(0, 10).forEach((mark, j) => { ws.getCell(4 + i, 2 + j).value = mark || null; });
  });
  return Buffer.from(await book.xlsx.writeBuffer());
};

const store = (req, p, bytes, contentType, fileName, parsedJson = null) => db.sequelize.transaction(async (transaction) => {
  await db.CourseDocument.destroy({ where: { pc_offering_id: p.pcId, kind: p.kind }, transaction });
  await db.CourseDocument.create({
    pc_offering_id: p.pcId, kind: p.kind, file_name: fileName, content_type: contentType, data: bytes,
    parsed_json: parsedJson, uploaded_by: req.user.user_id, updatedAt: new Date(),
  }, { transaction });
});

exports.info = async (req, res, next) => {
  try {
    const rows = await db.CourseDocument.findAll({ where: { pc_offering_id: asInt(req.params.pcId) }, raw: true });
    const out = Object.fromEntries(KINDS.map((k) => [k, null]));
    // { coaep, 'co-po' }: true once an instructor is assigned; the bar then hides Upload, Replace, Scan and Remove
    const assigned = await assignedToInstructor(asInt(req.params.pcId));
    out.locks = Object.fromEntries(KINDS.map((k) => [k, assigned]));
    for (const r of rows) {
      if (!KINDS.includes(r.kind)) continue;
      const json = r.content_type === 'application/json';
      // a JSON row is shown and downloaded as the form's Excel file
      out[r.kind] = { fileName: json ? String(r.file_name || r.kind).replace(/\.json$/i, '.xlsx') : r.file_name, contentType: json ? XLSX_TYPE : r.content_type, updatedAt: r.updatedAt, parsed: await parsedOf(r) };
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
    // A JSON row is not a file anyone uploaded: build the form's Excel from it (the COAEP in the official workbook).
    if (row.content_type === 'application/json') {
      const parsed = await parsedOf(row);
      if (!parsed) return res.status(404).json({ error: 'This document has no content to download.' });
      const name = String(row.file_name || p.kind).replace(/\.json$/i, '').replace(/[^\w.\- ]/g, '_');
      res.set('Content-Type', XLSX_TYPE);
      res.set('Content-Disposition', `attachment; filename="${name}.xlsx"`);
      return res.send(await jsonRowWorkbook(p, parsed));
    }
    res.set('Content-Type', row.content_type || 'application/octet-stream');
    res.set('Content-Disposition', `attachment; filename="${String(row.file_name || p.kind).replace(/[^\w.\- ]/g, '_')}"`);
    return res.send(Buffer.from(row.data || ''));
  } catch (err) { return next(err); }
};

// Whether a read file belongs to this plan: it names no other course, it has the plan's number of COs, its PO
// marks stay inside the program's POs, and in a COAEP every CO has an ILO. Answers the problem, or null.
const codeOf = (text) => String(text || '').toUpperCase().replace(/[\s-]/g, '');
const planProblem = async (p, parsed, texts = []) => {
  const offering = await db.ProgramCourseOffering.findByPk(p.pcId, { include: [{ model: db.Course, as: 'course' }] });
  const own = codeOf(offering?.course?.course_no);
  if (own) {
    const named = new Set();
    for (const t of texts) for (const m of String(t || '').toUpperCase().matchAll(/(?<![A-Z0-9])([A-Z]{2,5})\s?-?(\d{3}[A-Z]?)(?![A-Z0-9])/g)) named.add(m[1] + m[2]);
    if (named.size && !named.has(own)) return `This file is for ${[...named].slice(0, 2).join(', ')}, not ${offering.course.course_no}. Check that it is the right course.`;
  }
  // No check against the plan's number of COs: the COAEP / CO-PO comes before the learning plan and sets it.
  if (p.kind === 'co-po') {
    const programPos = await db.ProgramOutcome.count({ where: { program_id: offering?.program_id || 0 } });
    const highest = Math.max(0, ...parsed.cos.map((co) => co.poMappings.reduce((top, mark, i) => (mark ? i + 1 : top), 0)));
    if (programPos && highest > programPos) return `PO${highest} is marked, but the program has only ${programPos} program outcomes.`;
    if (!parsed.cos.some((co) => co.poMappings.some(Boolean))) return 'No PO is marked. Mark each CO with I, E or D under the POs it serves.';
  } else {
    const bare = parsed.cos.findIndex((co) => !co.ilos.length);
    if (bare >= 0) return `CO${bare + 1} has no intended learning outcome under it.`;
  }
  return null;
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
    let pdfParsed = null;
    if (type.ext !== 'pdf') {
      // An Excel file has to be readable: it replaces the generated table on the page and in the export.
      const parsed = parseCourseSheet(p.kind, bytes);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      let texts = [sentFileName(req)];
      try { texts = texts.concat(sheetsOf(bytes).flat(2)); } catch { /* already read once above */ }
      const problem = await planProblem(p, parsed, texts);
      if (problem) return res.status(400).json({ error: problem });
    } else {
      // A PDF is kept as it is, but it has to be this form, not any PDF.
      const problem = await courseDocumentProblem(bytes, p.kind);
      if (problem) return res.status(400).json({ error: problem });
      // A PDF with text (a COAEP / CO-PO exported from here, last term's for example) is also read, so the table
      // shows it and it is checked like an Excel file (right course, marks, ILOs). A scanned PDF stays a file.
      const read = await readPdfText(bytes, p.kind);
      const built = read && bookFromData(p.kind, read.data);
      const parsed = built && !built.error ? parseCourseSheet(p.kind, built.bytes) : null;
      if (parsed && !parsed.error) {
        const wrong = await planProblem(p, parsed, [sentFileName(req), read.text]);
        if (wrong) return res.status(400).json({ error: wrong });
        pdfParsed = JSON.stringify(parsed);
      }
    }
    const fileName = `${(sentFileName(req).replace(/\.[^.]*$/, '') || p.kind).slice(0, 180)}.${type.ext}`;
    await store(req, p, bytes, type.type, fileName, pdfParsed);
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
    const problem = await planProblem(p, parsed);
    if (problem) return res.status(400).json({ error: problem });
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

// for the COAEP status of the course picker (coaepController.coaepStatus)
exports.parsedOfRow = parsedOf;

// The same lock on the older save routes (POST /course-documents, POST /course-documents/:pcId/coaep), which
// otherwise write a document straight past it.
exports.refuseWhenLocked = async (req, res, next) => {
  try {
    const pcId = asInt(req.params?.pcId || req.body?.pc_offering_id);
    const kind = String(req.body?.kind || 'coaep').toLowerCase();
    const problem = pcId ? await lockedProblem({ pcId, kind }) : null;
    return problem ? res.status(409).json({ error: problem }) : next();
  } catch (err) {
    return next(err);
  }
};
