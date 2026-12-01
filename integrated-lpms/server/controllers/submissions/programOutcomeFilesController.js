'use strict';

// The program's PO / PEO table from a file, and its front pages checked (ported from the Submissions module,
// composition branch v2). Import and scan only read: they answer { peos, outcomes } for the editor to show, and the
// Program Head saves with PUT /program-outcomes as before.
//   GET  /api/program-outcomes/template.xlsx                the spreadsheet layout to fill in
//   POST /api/program-outcomes/:programId/import            body: the spreadsheet (raw bytes)
//   POST /api/program-outcomes/:programId/scan              body: a picture or PDF of the tables (offline OCR)
//   GET  /api/program-outcomes/:programId/front-pages       the uploaded front pages PDF, or 204 when there are none
//   POST /api/program-outcomes/:programId/front-pages/check whether the vision, mission, PEOs and POs are in them

const xlsx = require('xlsx');
const db = require('../../models');
const { scanDocument, frontPageCheck, ScanError } = require('../../utils/documentScan');
const { currentTerm } = require('../../services/termGuard');

const GRADUATE_ATTRIBUTES = ['EC', 'CL', 'ERC', 'LL'];
const asInt = (value) => (/^\d+$/.test(String(value ?? '')) ? Number(value) : null);
const select = (sql, r = []) => db.sequelize.query(sql, { replacements: r, type: db.Sequelize.QueryTypes.SELECT });

// The program, when the signed-in Program Head heads it; otherwise the error answer is already sent.
const ownProgram = async (req, res) => {
  const programId = asInt(req.params.programId);
  const program = programId && await db.Program.findByPk(programId);
  if (!program) { res.status(404).json({ error: 'Program not found.' }); return null; }
  if (String(program.program_head_id || program.stakeholder_id) !== String(req.user.user_id)) {
    res.status(403).json({ error: 'Only the Program Head of this program can change it.' });
    return null;
  }
  return program;
};

const canonical = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = (v) => String(v ?? '').trim();
// A tick in the form: any mark at all (a check, x, 1, yes) except "no" / "0".
const ticked = (v) => { const t = clean(v).toLowerCase(); return t !== '' && t !== '0' && t !== 'no' && t !== 'false'; };

// The workbook's PEO and PO sheets: { peos, outcomes } or { error }.
const parseProgramOutcomes = (matrices) => {
  const headerIn = (matrix, test) => {
    for (let i = 0; i < Math.min(matrix.length, 20); i++) {
      const cells = (matrix[i] || []).map(canonical);
      if (test(cells)) return { index: i, cells };
    }
    return null;
  };
  let peoSheet = null;
  let poSheet = null;
  for (const matrix of matrices) {
    if (!peoSheet) {
      // a header has several cells (a title bar above it is one merged cell)
      const h = headerIn(matrix, (cells) => cells.filter(Boolean).length > 1 && (cells.includes('statement') || cells.some((c) => c.startsWith('programeducationalobjective'))));
      if (h) { peoSheet = { matrix, ...h }; continue; }
    }
    if (!poSheet) {
      // the PO header names the PEO columns (PEO1, PEO2...), which tells it from the title and group rows above it
      const h = headerIn(matrix, (cells) => cells.some((c) => /^peo\d+$/.test(c))
        && (cells.includes('description') || cells.some((c) => c.startsWith('programoutcome') || c.startsWith('bythetimeofgraduation'))));
      if (h) poSheet = { matrix, ...h };
    }
  }
  if (!peoSheet || !poSheet) return { error: 'Use the template: a PEO sheet (Statement, UNC Mission) and a PO sheet (Description, PEO1..., EC, CL, ERC, LL).' };
  const col = (cells, test) => cells.findIndex(test);
  const statementCol = col(peoSheet.cells, (c) => c === 'statement' || c.startsWith('programeducationalobjective'));
  const missionCol = col(peoSheet.cells, (c) => c.includes('mission'));
  const peos = peoSheet.matrix.slice(peoSheet.index + 1)
    // "1. statement" on the form: the number is not part of the statement (a row with only "2." is empty)
    .map((r) => ({ statement: clean((r || [])[statementCol]).replace(/^\d+[.)]\s*/, ''), missionAligned: missionCol < 0 ? true : ticked((r || [])[missionCol]) }))
    .filter((p) => p.statement);
  const descCol = col(poSheet.cells, (c) => c === 'description' || c.startsWith('programoutcome') || c.startsWith('bythetimeofgraduation'));
  const peoCols = poSheet.cells.map((c, i) => ({ i, n: Number((c.match(/^peo(\d+)$/) || [])[1]) })).filter((x) => x.n);
  const gaCols = GRADUATE_ATTRIBUTES.map((ga, k) => ({ i: poSheet.cells.indexOf(ga.toLowerCase()), n: k + 1 })).filter((x) => x.i >= 0);
  const outcomes = poSheet.matrix.slice(poSheet.index + 1)
    .map((r) => ({
      text: clean((r || [])[descCol]),
      peos: peoCols.filter((x) => x.n <= peos.length && ticked((r || [])[x.i])).map((x) => x.n),
      gas: gaCols.filter((x) => ticked((r || [])[x.i])).map((x) => x.n),
    }))
    .filter((o) => o.text);
  if (!peos.length || !outcomes.length) return { error: 'The sheets have no PEOs or no program outcomes.' };
  return { peos, outcomes };
};

const allSheets = (bytes) => {
  const workbook = xlsx.read(bytes, { type: 'buffer' });
  return workbook.SheetNames.map((name) => xlsx.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '', blankrows: false }));
};

exports.template = async (_req, res, next) => {
  try {
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', 'attachment; filename="PO-PEO-template.xlsx"');
    return res.send(await require('../../utils/programFormTemplates').poPeoTemplate());
  } catch (err) { return next(err); }
};

// (the plain two-sheet layout, kept for reference; the download above is the form-styled one)
exports.plainTemplate = (_req, res) => {
  const book = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([
    ['PEO', 'Statement', 'UNC Mission'],
    [1, 'Utilize competently the acquired technical and non-technical skills in practicing a career in Information Technology.', '✓'],
  ]), 'PEOs');
  xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([
    ['PO', 'Description', 'PEO1', 'PEO2', 'PEO3', ...GRADUATE_ATTRIBUTES],
    ['PO1', 'Apply knowledge in computing, science, and mathematics in developing IT solutions.', '✓', '✓', '', '', '✓', '✓', '✓'],
  ]), 'POs');
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', 'attachment; filename="PO-PEO-template.xlsx"');
  return res.send(xlsx.write(book, { type: 'buffer', bookType: 'xlsx' }));
};

exports.importProgramOutcomes = async (req, res, next) => {
  try {
    if (!(await ownProgram(req, res))) return undefined;
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Choose the PO / PEO spreadsheet.' });
    let parsed;
    try { parsed = parseProgramOutcomes(allSheets(req.body)); } catch { parsed = { error: 'This file could not be read as a spreadsheet.' }; }
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    return res.json(parsed);
  } catch (err) { return next(err); }
};

exports.scanProgramOutcomes = async (req, res, next) => {
  try {
    if (!(await ownProgram(req, res))) return undefined;
    const { data, source, warnings } = await scanDocument(req.body, 'po-peo');
    return res.json({ ...data, source, warnings });
  } catch (err) {
    if (err instanceof ScanError && /^Nothing could be read/.test(err.message)) {
      return res.status(err.status).json({ error: 'This does not look like the PO and PEO table: no PEOs or program outcomes were found. Upload that table, or use the Excel template.' });
    }
    if (err instanceof ScanError) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
};

exports.getFrontPages = async (req, res, next) => {
  try {
    const [row] = await select('SELECT pdf, file_name, updatedAt FROM ProgramFrontPages WHERE program_id = ?', [asInt(req.params.programId)]);
    // None uploaded is a normal answer: 204, so the export uses the generated pages.
    if (!row) return res.status(204).end();
    res.set('Content-Type', 'application/pdf');
    res.set('X-File-Name', encodeURIComponent(row.file_name || 'front-pages.pdf'));
    res.set('Last-Modified', new Date(row.updatedAt).toUTCString());
    return res.send(Buffer.from(row.pdf));
  } catch (err) { return next(err); }
};

exports.checkFrontPages = async (req, res, next) => {
  try {
    const program = await ownProgram(req, res);
    if (!program) return undefined;
    const [row] = await select('SELECT pdf FROM ProgramFrontPages WHERE program_id = ?', [program.program_id]);
    if (!row) return res.status(404).json({ error: 'No front pages are uploaded.' });
    const { data, source, warnings } = await scanDocument(Buffer.from(row.pdf), 'front');
    const [peos, outcomes] = await Promise.all([
      select('SELECT statement FROM ProgramEducationalObjectives WHERE program_id = ? ORDER BY peo_id', [program.program_id]),
      select('SELECT description AS text FROM ProgramOutcomes WHERE program_id = ? ORDER BY po_id', [program.program_id]),
    ]);
    return res.json({ ...frontPageCheck(data.text, { peos, outcomes }), source, warnings });
  } catch (err) {
    if (err instanceof ScanError) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
};

exports.parseProgramOutcomes = parseProgramOutcomes;

// Locked once the Program Head has assigned an instructor to any of the program's course offerings in the current
// term: the front pages and the PO / PEO table then stay as they are for the term (as the COAEP and CO-PO do).
const programLocked = async (programId) => {
  const term = await currentTerm();
  if (!term) return false;
  const [row] = await select(`SELECT 1 AS x FROM CourseOfferingAssignments a
    JOIN ProgramCourseOfferings o ON o.pc_offering_id = a.pc_offering_id
    WHERE o.program_id = ? AND o.academic_period_id = ? AND (a.stakeholder_id IS NOT NULL OR a.faculty_id IS NOT NULL) LIMIT 1`,
  [programId, term.academic_period_id]);
  return Boolean(row);
};
const LOCKED = 'An instructor is already assigned to a course of this program this term, so its front pages and PO / PEO table can no longer be changed.';
exports.programLocked = programLocked;
// For the older save routes (PUT /program-outcomes, /programs/:programId/front-page), which would write past the lock.
exports.refuseWhenProgramLocked = async (req, res, next) => {
  try {
    const programId = asInt(req.params?.programId || req.body?.program_id || req.query?.program_id);
    return programId && await programLocked(programId) ? res.status(409).json({ error: LOCKED }) : next();
  } catch (err) { return next(err); }
};
