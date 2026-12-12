'use strict';

// Ported from the stand-alone Course Assignment module (server/tests/universityStatementParser.test.js).
/**
 * University VMGO extraction — the PDF parser and the /extract endpoint.
 *
 * The oracle assertions run against every source available: always the
 * synthetic PDF from fixtures/makeVmgoPdf.js (same layout and traps as the
 * real document), and also the real one when it is present at
 * sample-uploads/university-vmgo.pdf.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const express = require('express');
const {
  parseUniversityStatementsPdf,
  extractStatementsFromPages,
  cleanText,
  MESSAGES,
} = require('../../utils/m1/universityStatementParser.js');
const { makeVmgoPdf, makeScannedPdf, makeUnrelatedPdf } = require('./fixtures/makeVmgoPdf.js');

const REAL_PDF = path.resolve(__dirname, '..', '..', 'sample-uploads', 'university-vmgo.pdf');

const SOURCES = [{ name: 'synthetic fixture', load: () => makeVmgoPdf() }];
if (fs.existsSync(REAL_PDF)) SOURCES.push({ name: 'sample-uploads/university-vmgo.pdf', load: () => fs.readFileSync(REAL_PDF) });

const CORE_VALUES = [
  'We Champion Excellence',
  'We Nurture Dreams',
  'We Do The Right Things Right',
  'We Are Dynamic and Creative',
  'We Respect Each Other and Work As A Team',
];
const GRADUATE_ATTRIBUTES = [
  'Excellent Communicator',
  'Creative Leader',
  'Ethically Responsible Citizen',
  'Lifelong Learner',
];

for (const src of SOURCES) {
  test(`[${src.name}] extracts the five sections`, async (t) => {
    const { fields, warnings } = await parseUniversityStatementsPdf(src.load());

    await t.test('vision', () => {
      assert.match(fields.vision, /^Our vision is to be the top university of choice for Bicolanos everywhere/);
      assert.match(fields.vision, /better tomorrows for all\.$/);
    });

    await t.test('no label words leak into the content (column interleaving)', () => {
      const texts = [
        fields.vision, fields.mission, fields.educational_policy,
        ...fields.core_values.flatMap((v) => [v.title, v.description]),
        ...fields.graduate_attributes.flatMap((v) => [v.title, v.description]),
      ];
      for (const text of texts) {
        for (const word of ['STATEMENT', 'POLICY', 'VALUES', 'ATTRIBUTES']) {
          assert.ok(!text.includes(word), `"${word}" leaked into: ${text}`);
        }
      }
    });

    await t.test('educational policy — missing space after the period restored', () => {
      assert.ok(fields.educational_policy.includes('objectives. UNC shall'), fields.educational_policy);
      assert.ok(fields.educational_policy.includes('standards. UNC pledges'), fields.educational_policy);
    });

    await t.test('core values — five, titled from the bold run', () => {
      assert.deepEqual(fields.core_values.map((v) => v.title), CORE_VALUES);
      assert.deepEqual(fields.core_values.map((v) => v.order), [1, 2, 3, 4, 5]);
      // No period after this title — only the font tells where it ends.
      assert.equal(fields.core_values[3].title, 'We Are Dynamic and Creative');
      assert.match(fields.core_values[3].description, /^We anticipate the forces of change/);
      for (const v of fields.core_values) assert.ok(v.description, `empty description for ${v.title}`);
    });

    await t.test('graduate attributes — four, no space before punctuation', () => {
      assert.deepEqual(fields.graduate_attributes.map((v) => v.title), GRADUATE_ATTRIBUTES);
      const lifelong = fields.graduate_attributes.find((v) => v.title === 'Lifelong Learner');
      assert.ok(lifelong.description.includes('learn independently, reflect'), lifelong.description);
    });

    await t.test('no per-field warnings', () => {
      assert.deepEqual(warnings.filter((w) => w.field), []);
    });
  });
}

test('synthetic: hyphenation, multi-page and the SCHOOL block', async () => {
  const { fields, warnings, pages } = await parseUniversityStatementsPdf(makeVmgoPdf());
  assert.equal(pages, 2);
  assert.ok(fields.mission.includes('wider community through'), fields.mission);
  // Graduate attributes start on page 1 and finish on page 2.
  assert.equal(fields.graduate_attributes.length, 4);
  // The SCHOOL block's own VISION must not replace or extend the university's.
  assert.ok(!fields.vision.includes('center of excellence in computing'));
  assert.ok(!fields.graduate_attributes.some((a) => a.description.includes('computing')));
  assert.deepEqual(warnings.map((w) => w.message), ['Also found a SCHOOL block — not imported.']);
});

test('cleanText', () => {
  assert.equal(cleanText('objectives.UNC shall'), 'objectives. UNC shall');
  assert.equal(cleanText('independently , reflect'), 'independently, reflect');
  assert.equal(cleanText('  a   b \n c '), 'a b c');
  assert.equal(cleanText('the U.S. and 3.5 units'), 'the U.S. and 3.5 units');
  assert.equal(cleanText('in the U.S.Army'), 'in the U.S.Army');
});

// ---- layout-level cases, driven with hand-placed items (no PDF) ----------

const item = (str, x, y, bold = false) => ({ str, x, y, width: str.length * 5, height: 10, fontName: bold ? 'Arial-BoldMT' : 'ArialMT', bold });

test('no bold signal: title falls back to the first period, else a warning', () => {
  const page = {
    height: 800,
    items: [
      item('CORE', 50, 700, true), item('VALUES', 50, 686, true),
      item('1.', 200, 700), item('Excellence. We strive for excellence.', 216, 700),
      item('2.', 200, 686), item('We help every member of our community realize their dreams always', 216, 686),
    ],
  };
  const { fields, warnings } = extractStatementsFromPages([page]);
  assert.deepEqual(fields.core_values[0], { order: 1, title: 'Excellence', description: 'We strive for excellence.' });
  assert.equal(fields.core_values[1].title, '');
  assert.match(fields.core_values[1].description, /^We help every member/);
  assert.ok(warnings.some((w) => w.field === 'core_values[1].title'));
  // The four sections that aren't there are reported, not fatal.
  for (const key of ['vision', 'mission', 'educational_policy', 'graduate_attributes']) {
    assert.ok(warnings.some((w) => w.field === key), `no missing-section warning for ${key}`);
  }
});

test('a bold title that wraps onto a second line stays one item', () => {
  const page = {
    height: 800,
    items: [
      item('GRADUATE', 50, 700, true), item('ATTRIBUTES', 50, 686, true),
      item('Ethically Responsible', 200, 700, true),
      item('Citizen.', 200, 686, true), item('Acts with integrity.', 245, 686),
      item('Lifelong Learner.', 200, 672, true), item('Keeps learning.', 290, 672),
    ],
  };
  const { fields } = extractStatementsFromPages([page]);
  assert.deepEqual(fields.graduate_attributes.map((a) => a.title), ['Ethically Responsible Citizen', 'Lifelong Learner']);
  assert.equal(fields.graduate_attributes[0].description, 'Acts with integrity.');
});

// ---- the /extract endpoint ------------------------------------------------

// The POST /extract endpoint tests run against the integrated routes in
// scripts/uploadsTest.js (part 9).

module.exports = {};
