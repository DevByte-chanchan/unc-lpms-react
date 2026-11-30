'use strict';

// The CO-PO and PO-PEO templates in the look of the university's syllabus forms (UNC-FM-VPAA-01): a title bar, grey
// header cells, borders, and on the PO sheet the PEOs / Program Outcomes / Graduate Attributes groups. The layouts
// stay the ones the readers take back (utils/courseDocumentSheets.js parseCoPo; programOutcomeFilesController
// parseProgramOutcomes), so a filled template uploads.

const ExcelJS = require('exceljs');

const FONT = 'Arial';
const thin = { style: 'thin', color: { argb: 'FF000000' } };
const box = { top: thin, left: thin, bottom: thin, right: thin };
const GREY = 'FFE5E7EB';
const LIGHT = 'FFF3F4F6';

const style = (cell, { bold = false, fill = null, center = false, size = 9, wrap = true } = {}) => {
  cell.font = { name: FONT, size, bold };
  cell.alignment = { vertical: 'middle', horizontal: center ? 'center' : 'left', wrapText: wrap };
  cell.border = box;
  if (fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
};
// The form's footer goes on the printed page, not in cells, so the readers never take it for a row.
const footer = (ws) => {
  // room above the table for the four-line form header
  ws.pageSetup.margins = { left: 0.5, right: 0.5, top: 1.15, bottom: 0.75, header: 0.3, footer: 0.3 };
  ws.headerFooter = {
    // the syllabus form's header on every printed page (UNC-FM-VPAA-01)
    oddHeader: '&C&"Arial,Bold"&10UNIVERSITY OF NUEVA CACERES\n&"Arial,Regular"&9COURSE SYLLABUS\nForm\nOFFICE OF THE VICE PRESIDENT OF ACADEMIC AFFAIRS&R&8Doc. Control No.:\n&"Arial,Bold"UNC-FM-VPAA-01',
    oddFooter: '&L&8Effectivity: 06/01/2024&C&8Revision No.: 0&R&8Page No.: &P of &N',
  };
};
// A note under the title, above the header (the readers start at the header row).
const note = (ws, row, lastCol, text) => {
  ws.mergeCells(row, 1, row, lastCol);
  ws.getCell(row, 1).value = text;
  ws.getCell(row, 1).font = { name: FONT, size: 8, italic: true };
  ws.getCell(row, 1).alignment = { wrapText: true, vertical: 'middle' };
  ws.getRow(row).height = 24;
};

// CO-PO: "COURSE OUTCOMES (COs) AND ITS RELATIONSHIP TO PROGRAM OUTCOMES (POs)", then the CO statement and PO1..PO10.
const coPoTemplate = async () => {
  const book = new ExcelJS.Workbook();
  const ws = book.addWorksheet('CO-PO', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const POS = 10;
  ws.columns = [{ width: 62 }, ...Array.from({ length: POS }, () => ({ width: 7 }))];
  ws.mergeCells(1, 1, 1, POS + 1);
  ws.getCell(1, 1).value = 'COURSE OUTCOMES (COs) AND ITS RELATIONSHIP TO PROGRAM OUTCOMES (POs)';
  style(ws.getCell(1, 1), { bold: true, fill: GREY });
  note(ws, 2, POS + 1, 'Legend: I – Introductory   E – Enabling   D – Demonstrative.  Write each CO as "CO1: statement" and mark each PO it serves I, E or D; add rows for more COs.');
  ws.getCell(3, 1).value = 'After completion of the course, the student should be able to:';
  style(ws.getCell(3, 1), { bold: true, fill: LIGHT });
  for (let p = 1; p <= POS; p++) {
    ws.getCell(3, p + 1).value = `PO${p}`;
    style(ws.getCell(3, p + 1), { bold: true, fill: LIGHT, center: true });
  }
  for (let r = 4; r <= 7; r++) {
    ws.getRow(r).height = 32;
    for (let c = 1; c <= POS + 1; c++) style(ws.getCell(r, c), { center: c > 1, bold: c > 1 });
  }
  footer(ws);
  return Buffer.from(await book.xlsx.writeBuffer());
};

// PO-PEO: a PEO sheet (PEO, Statement, UNC Mission) and the PO sheet of the form: PEOs 1-3 | PO | statement | EC CL ERC LL.
const poPeoTemplate = async () => {
  const book = new ExcelJS.Workbook();
  const page = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // as on the form: PROGRAM EDUCATIONAL OBJECTIVES (PEOs) | UNC MISSION STATEMENT, numbered "1. ..."
  const peo = book.addWorksheet('PEOs', { pageSetup: page });
  peo.columns = [{ width: 100 }, { width: 28 }];
  peo.mergeCells('A1:B1');
  peo.getCell('A1').value = 'PROGRAM EDUCATIONAL OBJECTIVES (PEOS) AND ITS RELATIONSHIP TO THE UNC MISSION STATEMENT';
  style(peo.getCell('A1'), { bold: true, fill: GREY });
  note(peo, 2, 2, 'Write each PEO as "1. statement"; put ✓ under UNC MISSION STATEMENT when it is aligned with the UNC mission. Add rows for more PEOs.');
  ['PROGRAM EDUCATIONAL OBJECTIVES (PEOs)', 'UNC MISSION STATEMENT'].forEach((h, i) => { peo.getCell(3, i + 1).value = h; style(peo.getCell(3, i + 1), { bold: true, fill: LIGHT, center: true }); });
  for (let r = 4; r <= 6; r++) {
    peo.getCell(r, 1).value = `${r - 3}. `;
    style(peo.getCell(r, 1)); style(peo.getCell(r, 2), { center: true });
    peo.getRow(r).height = 30;
  }
  footer(peo);

  const po = book.addWorksheet('POs', { pageSetup: page });
  po.columns = [{ width: 6 }, { width: 6 }, { width: 6 }, { width: 8 }, { width: 80 }, { width: 8 }, { width: 8 }, { width: 8 }, { width: 8 }];
  po.mergeCells('A1:I1');
  po.getCell('A1').value = 'PROGRAM OUTCOMES (POs) AND ITS RELATIONSHIP TO PROGRAM EDUCATIONAL OBJECTIVES (PEOs)';
  style(po.getCell('A1'), { bold: true, fill: GREY });
  note(po, 2, 9, 'Put ✓ under the PEOs each PO supports and under its graduate attributes. Leave unused PO rows empty.');
  // group row: the header is the row under it (it names PEO1, PEO2...)
  po.mergeCells('A3:C3'); po.mergeCells('D3:E3'); po.mergeCells('F3:I3');
  po.getCell('A3').value = 'PEOs';
  po.getCell('D3').value = 'PROGRAM OUTCOMES (POs)';
  po.getCell('F3').value = 'GRADUATE ATTRIBUTES';
  for (const ref of ['A3', 'D3', 'F3']) style(po.getCell(ref), { bold: true, fill: LIGHT, center: true });
  ['PEO1', 'PEO2', 'PEO3', 'PO', 'By the time of graduation, the students of the ________ program shall have the ability to:', 'EC', 'CL', 'ERC', 'LL']
    .forEach((h, i) => { po.getCell(4, i + 1).value = h; style(po.getCell(4, i + 1), { bold: true, fill: LIGHT, center: i !== 4 }); });
  for (let r = 5; r <= 14; r++) {
    po.getCell(r, 4).value = `PO${r - 4}`;
    for (let c = 1; c <= 9; c++) style(po.getCell(r, c), { center: c !== 5 });
    po.getRow(r).height = 28;
  }
  footer(po);
  return Buffer.from(await book.xlsx.writeBuffer());
};

module.exports = { coPoTemplate, poPeoTemplate };
