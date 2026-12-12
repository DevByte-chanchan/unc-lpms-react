'use strict';

/**
 * Renders a picture like the registrar system's "Course" tab (No. | ID | Course |
 * Description), the way a Dean would screenshot it, for the OCR tests:
 *   node tests/m1/fixtures/makeRegistrarCoursesPng.js [out.png]
 */
const path = require('path');
const sharp = require('sharp');

const ROWS = [
  ['1', 'OA', 'ACT-4', 'Associate In Computer Technology'],
  ['2', 'KV', 'ACT-3', 'Associate In Computer Technology'],
  ['3', 'P7', 'BLIS-3', 'Bachelor Of Library And Information Science'],
  ['4', 'KU', 'BLIS-2', 'Bachelor Of Library And Information Science'],
  ['5', 'H6', 'BLIS-1', 'Bachelor Of Library And Information Science'],
  ['6', 'OC', 'BSCOMSC-6', 'Bachelor Of Science In Computer Science'],
  ['7', 'KR', 'BSCOMSC-5', 'Bachelor Of Science In Computer Science'],
  ['8', 'KS', 'BSIS-2', 'Bachelor Of Science In Information Systems'],
  ['9', 'FE', 'BSIS-1', 'Bachelor Of Science In Information Systems'],
  ['10', 'OB', 'BSIT-4', 'Bachelor Of Science In Information Technology'],
  ['11', 'KT', 'BSIT-3', 'Bachelor Of Science In Information Technology'],
  ['12', 'FD', 'BSIT-2', 'Bachelor Of Science In Information Technology'],
  ['13', 'C2', 'CTC-1', '2-Yr Computer Technician Course (Nc Ii)'],
];
const X = [12, 70, 140, 290];
const W = 720;
const ROW_H = 26;
const TOP = 40;

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
function svg() {
  const h = TOP + ROWS.length * ROW_H + 12;
  const cell = (x, y, t, weight = 400) => `<text x="${x}" y="${y}" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="${weight}" fill="#222">${esc(t)}</text>`;
  const parts = [`<rect width="${W}" height="${h}" fill="#ffffff"/>`, `<rect x="0" y="8" width="${W}" height="26" fill="#e9eef5"/>`];
  ['No.', 'ID', 'Course', 'Description'].forEach((t, i) => parts.push(cell(X[i], 26, t, 700)));
  ROWS.forEach((r, i) => {
    const y = TOP + i * ROW_H + 18;
    if (i % 2) parts.push(`<rect x="0" y="${y - 17}" width="${W}" height="${ROW_H}" fill="#f6f8fb"/>`);
    r.forEach((t, j) => parts.push(cell(X[j], y, t)));
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}">${parts.join('')}</svg>`;
}

async function makeRegistrarCoursesPng(out) {
  await sharp(Buffer.from(svg())).png().toFile(out);
  return out;
}

if (require.main === module) {
  const out = process.argv[2] || path.join(__dirname, 'registrar', 'registrar_courses.png');
  makeRegistrarCoursesPng(out).then(() => console.log('wrote', out));
}

module.exports = { makeRegistrarCoursesPng, ROWS };
