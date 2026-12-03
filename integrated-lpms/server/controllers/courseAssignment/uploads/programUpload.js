'use strict';

/**
 * POST /api/programs/upload[?preview=1]   (Dean)
 *
 * Two kinds of file:
 *
 *   The registrar system's "Course" list (No. | ID | Course | Description): a
 *   screenshot (PNG/JPG, read with OCR), or the same list as .xlsx/.csv/.pdf.
 *   One PROGRAM per distinct program (utils/m1/registrarCourseList.js): the code
 *   is the Course before the dash (BSIT-4 → BSIT), or the system's own code for
 *   the same program (BSCOMSC → BSCS); the name is the Description in title case.
 *   Each row's ID (OB) and Course (BSIT-4) are kept as the program's registrar
 *   codes (program_registrar_codes): section codes start with the ID.
 *
 *   The program template (Code, Name, optional Status).
 *
 * Either way: new programs are added to the Dean's department (status Active),
 * existing ones get the file's name; nothing is deleted. No upload assigns a
 * Program Head: a Program Head column is ignored with a warning, and the Dean
 * uses "Assign Program Head" (one per program). OCR mistakes are fixed in the
 * preview (edits are sent back with the Confirm); low-confidence cells are flagged.
 */

const db = require('../../../models');
const { removeUploads } = require('../../../middleware/upload');
const { canonicalize } = require('../../../utils/m1/excelParser');
const { isPreviewRequest, PreviewRows, previewResponse } = require('../../../utils/m1/importPreview');
const { displayName } = require('../../../utils/m1/nameCase');
const { handleUploadError, text, lower } = require('../../../utils/m1/listUpload');
const { readListRows, parseEdits, sheetHasColumns, ListSourceError } = require('../../../utils/m1/listSource');
const { OcrTableError } = require('../../../utils/m1/ocrTable');
const { groupPrograms, titleCase, normalizeId, splitCourse } = require('../../../utils/m1/registrarCourseList');
const { uploadTerm, deanDepartmentId } = require('../../../utils/m1/uploadScope');
const { beginImportBatch, completeImportBatch } = require('../importController');

const STATUSES = { active: 'Active', inactive: 'Inactive', archived: 'Archived', unlisted: 'Unlisted' };

const REGISTRAR_COLUMNS = [
  { key: 'no', label: 'No.', aliases: ['no', 'number', 'num'], words: [/^no\.?$/i], optional: true },
  { key: 'id', label: 'ID', aliases: ['id', 'curriculumid', 'blockid', 'code'], words: [/^id$/i] },
  { key: 'course', label: 'Course', aliases: ['course', 'coursecode', 'curriculum'], words: [/^course$/i] },
  { key: 'description', label: 'Description', aliases: ['description', 'coursedescription', 'programname', 'name'], words: [/^description$/i] },
];
const TEMPLATE_COLUMNS = [
  { key: 'code', label: 'Code', aliases: ['code', 'programcode'] },
  { key: 'name', label: 'Name', aliases: ['name', 'programname'] },
  { key: 'status', label: 'Status', aliases: ['status'], optional: true },
  { key: 'head', label: 'Program Head', aliases: ['programhead', 'head', 'facultyname', 'faculty'], optional: true },
];
const HEAD_WARNING = 'Program Heads are not assigned by an upload: this column is ignored. Use "Assign Program Head" on the program (one Program Head per program).';
const OCR_LOW = (labels) => `OCR wasn't sure of ${labels.join(', ')}: check ${labels.length > 1 ? 'them' : 'it'} against the screenshot and correct ${labels.length > 1 ? 'them' : 'it'} here.`;

const MAPPING_NOTE = {
  name: (p) => `"${p.file_code}" in the file is ${p.code} here (same program name).`,
  alias: (p) => `"${p.file_code}" in the file is ${p.code} here.`,
};

/** The Dean's department, or null after answering 403. */
async function deanDepartment(req, res) {
  const deptId = deanDepartmentId(req);
  const dept = deptId ? await db.Department.findByPk(deptId) : null;
  if (!dept) res.status(403).json({ error: 'Your account is not linked to a department, so you cannot upload a program list yet.' });
  return dept;
}

/* --------------------------------------------- the registrar's Course list */

async function registrarUpload(req, res, { period, dept, edits }) {
  const { rows, source } = await readListRows(req.file, REGISTRAR_COLUMNS, { label: 'Course list', edits });
  const programs = await db.Program.findAll();
  const { programs: found, problems } = groupPrograms(rows, programs);
  const existingCodes = await db.ProgramRegistrarCode.findAll({ raw: true });

  // Each program: new / its name changes / unchanged; another department's program is not touched.
  const plan = found.map((p) => {
    const ex = p.existing;
    let action = 'new';
    let reason = null;
    if (ex && Number(ex.dept_id) !== Number(dept.dept_id)) { action = 'skip'; reason = `${ex.code} is a program of another department: it is not changed.`; }
    else if (ex) action = ex.name === p.name ? 'unchanged' : 'rename';
    return { ...p, action, reason, old_name: ex ? ex.name : null, note: p.mapping && MAPPING_NOTE[p.mapping] ? MAPPING_NOTE[p.mapping](p) : null };
  });
  const programOfRow = new Map();
  for (const p of plan) for (const n of p.rows) programOfRow.set(n, p);

  const preview = new PreviewRows();
  const flags = {};
  const LABEL = Object.fromEntries(REGISTRAR_COLUMNS.map((c) => [c.key, c.label]));
  for (const r of rows) {
    const p = programOfRow.get(r.rowNum);
    const cells = {
      // As stored: "oB" → OB, "bsit 4" → BSIT-4.
      'No.': r.cells.no, ID: normalizeId(r.cells.id), Course: r.cells.course ? splitCourse(r.cells.course).course : '', Description: r.cells.description,
      Program: p ? p.code : '', 'Program Name': p ? p.name : '',
      Result: !p ? '' : ({ new: 'New program', rename: 'Name updated', unchanged: 'No change', skip: 'Not changed' }[p.action]),
    };
    flags[r.rowNum] = {
      ...Object.fromEntries((r.low || []).map((k) => [LABEL[k], 'low'])),
      ...Object.fromEntries((r.edited || []).map((k) => [LABEL[k], 'edited'])),
    };
    const rowProblems = problems.filter((x) => x.rowNum === r.rowNum);
    const errors = rowProblems.filter((x) => !x.warning).map((x) => ({ field: x.field, message: x.message }));
    const warnings = rowProblems.filter((x) => x.warning).map((x) => ({ field: x.field, message: x.message }));
    if (r.low && r.low.length) warnings.push({ field: LABEL[r.low[0]], message: OCR_LOW(r.low.map((k) => LABEL[k])) });
    if (p && p.action === 'skip') warnings.push({ field: 'Program', message: p.reason });
    if (p && p.note && p.rows[0] === r.rowNum) warnings.push({ field: 'Program', message: p.note });
    if (errors.length) preview.error(r.rowNum, cells, errors);
    else if (warnings.length) preview.warning(r.rowNum, cells, warnings);
    else preview.ok(r.rowNum, cells);
  }

  if (isPreviewRequest(req)) {
    return previewResponse(res, {
      filename: req.file.originalname,
      headers: REGISTRAR_COLUMNS.map((c) => c.label),
      preview,
      extra: {
        format: 'registrar',
        source,
        editableColumns: ['ID', 'Course', 'Description'],
        cellFlags: flags,
        programs: plan.map((p) => ({
          code: p.code, file_code: p.file_code, name: p.name, action: p.action, old_name: p.old_name, note: p.note || p.reason,
          registrar: p.registrar.map((x) => ({ id: x.registrar_id, course: x.registrar_course })),
        })),
      },
    });
  }

  const toWrite = plan.filter((p) => p.action !== 'skip');
  if (!toWrite.length) return res.status(400).json({ error: 'No programs to add or update.' });
  const batch = await beginImportBatch('programs', period.academic_period_id, req.file.originalname, req.user);
  let inserted = 0;
  let updated = 0;
  let codesSaved = 0;
  await db.sequelize.transaction(async (transaction) => {
    const byCourse = new Map(existingCodes.map((c) => [String(c.registrar_course).toUpperCase(), c]));
    for (const p of toWrite) {
      let program = p.existing;
      if (!program) {
        program = await db.Program.create({
          code: p.code, name: p.name, dept_id: dept.dept_id, status: 'Active',
          program_head: null, program_head_id: null, stakeholder_id: null, academic_period_id: period.academic_period_id,
        }, { transaction });
        inserted += 1;
      } else if (p.action === 'rename') {
        await program.update({ name: p.name }, { transaction });
        updated += 1;
      }
      for (const x of p.registrar) {
        const had = byCourse.get(String(x.registrar_course).toUpperCase());
        const fields = { program_id: program.program_id, registrar_id: x.registrar_id, registrar_course: x.registrar_course, description: p.name };
        if (had) await db.ProgramRegistrarCode.update(fields, { where: { program_registrar_code_id: had.program_registrar_code_id }, transaction });
        else await db.ProgramRegistrarCode.create(fields, { transaction });
        codesSaved += 1;
      }
    }
  });
  await completeImportBatch(batch, { inserted, updated });
  return res.status(201).json({
    inserted, updated, registrarCodes: codesSaved,
    unchanged: plan.filter((p) => p.action === 'unchanged').length,
    skipped: plan.filter((p) => p.action === 'skip').length,
    programs: plan.map((p) => ({ code: p.code, name: p.name, action: p.action, registrar: p.registrar.map((x) => `${x.registrar_id || '—'} ${x.registrar_course}`) })),
    batch_id: batch ? batch.import_batch_id : null,
  });
}

/* ------------------------------------------------------- the program template */

async function templateUpload(req, res, { period, dept, edits }) {
  const { rows, headers } = await readListRows(req.file, TEMPLATE_COLUMNS, { label: 'program list', edits });
  const programs = await db.Program.findAll();
  const byCode = new Map(programs.filter((p) => p.code).map((p) => [lower(p.code), p]));
  const hasHeadColumn = headers.map(canonicalize).some((h) => TEMPLATE_COLUMNS[3].aliases.includes(h));

  const preview = new PreviewRows();
  const records = [];
  const errors = [];
  const seen = new Map();
  for (const r of rows) {
    const code = text(r.cells.code).toUpperCase();
    const rawName = text(r.cells.name);
    const name = rawName && rawName === rawName.toUpperCase() ? titleCase(rawName) : rawName;
    const statusRaw = text(r.cells.status);
    const head = displayName(text(r.cells.head));
    const cells = { Code: code, Name: name, Status: statusRaw || 'Active' };
    if (hasHeadColumn) cells['Program Head'] = head;
    const problems = [];
    if (!code) problems.push({ field: 'Code', message: 'Missing Code: this row is skipped.' });
    if (!name) problems.push({ field: 'Name', message: 'Missing Name: this row is skipped.' });
    if (code && seen.has(code)) problems.push({ field: 'Code', message: `Code ${code} is already on row ${seen.get(code)}.` });
    const status = statusRaw ? STATUSES[lower(statusRaw)] : 'Active';
    if (!status) problems.push({ field: 'Status', message: `Status "${statusRaw}" is not one of Active, Inactive.` });
    const existing = code ? byCode.get(lower(code)) : null;
    if (existing && Number(existing.dept_id) !== Number(dept.dept_id)) {
      problems.push({ field: 'Code', message: `${code} is a program of another department: you can only upload programs for ${dept.name}.` });
    }
    if (problems.length) {
      errors.push({ row: r.rowNum, message: problems.map((p) => p.message).join(' ') });
      preview.error(r.rowNum, cells, problems);
      continue;
    }
    seen.set(code, r.rowNum);
    const warnings = head ? [{ field: 'Program Head', message: HEAD_WARNING }] : [];
    if (warnings.length) preview.warning(r.rowNum, cells, warnings); else preview.ok(r.rowNum, cells);
    records.push({ existing, code, name, status });
  }

  if (isPreviewRequest(req)) return previewResponse(res, { filename: req.file.originalname, headers, preview, extra: { format: 'template' } });
  if (!records.length) return res.status(400).json({ error: 'No valid rows found.', headers, errors });

  const batch = await beginImportBatch('programs', period.academic_period_id, req.file.originalname, req.user);
  let inserted = 0;
  let updated = 0;
  await db.sequelize.transaction(async (transaction) => {
    for (const r of records) {
      if (r.existing) {
        // The Program Head stays as assigned: an upload never changes it.
        await r.existing.update({ code: r.code, name: r.name, status: r.status }, { transaction });
        updated += 1;
      } else {
        await db.Program.create({
          code: r.code, name: r.name, status: r.status, dept_id: dept.dept_id, academic_period_id: period.academic_period_id,
          program_head: null, program_head_id: null, stakeholder_id: null,
        }, { transaction });
        inserted += 1;
      }
    }
  });
  const seenCodes = new Set(records.map((r) => lower(r.code)));
  const missing = programs
    .filter((p) => Number(p.dept_id) === Number(dept.dept_id) && p.status === 'Active' && !seenCodes.has(lower(p.code)))
    .map((p) => ({ id: p.program_id, code: p.code, name: p.name, status: p.status }));
  await completeImportBatch(batch, { inserted, updated });
  return res.status(201).json({
    inserted, updated, skipped: errors.length, errors, headers, missing,
    warnings: hasHeadColumn ? [{ message: HEAD_WARNING }] : [],
    batch_id: batch ? batch.import_batch_id : null,
  });
}

exports.uploadPrograms = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
    const period = await uploadTerm(req, res);
    if (!period) return undefined;
    const dept = await deanDepartment(req, res);
    if (!dept) return undefined;
    const edits = parseEdits(req.body && req.body.edits);
    const isTemplate = sheetHasColumns(req.file, TEMPLATE_COLUMNS) && !sheetHasColumns(req.file, REGISTRAR_COLUMNS.filter((c) => c.key === 'course'));
    if (isTemplate) return await templateUpload(req, res, { period, dept, edits });
    return await registrarUpload(req, res, { period, dept, edits });
  } catch (err) {
    if (err instanceof ListSourceError || err instanceof OcrTableError) return res.status(400).json({ error: err.message, headers: err.headers });
    return handleUploadError(err, res, next);
  } finally {
    removeUploads(req);
  }
};

exports._test = { REGISTRAR_COLUMNS, TEMPLATE_COLUMNS };
