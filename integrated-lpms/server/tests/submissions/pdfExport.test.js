'use strict';

/**
 * POST /api/export/pdf (utils/pdfRenderer.js exportPdfHandler): the export page → application/pdf starting with
 * %PDF, with real, selectable text; a failure → 503 { error, code } with one of the four safe codes and nothing else
 * (no stack, no paths, no HTML) in the response or the log.
 *
 * The real renders need a browser (Chrome/Edge locally, the Docker image's Chromium, or @sparticuz/chromium on
 * Linux x64); without one they are skipped and the error-code tests still run.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { exportPdfHandler, htmlToPdf, closeBrowser, pdfStatus, PdfError, PDF_CODES } = require('../../utils/pdfRenderer');

const canRender = pdfStatus().ready;

async function serve(handler) {
  const app = express();
  app.post('/api/export/pdf', express.text({ type: () => true, limit: '15mb' }), handler);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}
const post = (base, body) => fetch(`${base}/api/export/pdf`, { method: 'POST', headers: { 'Content-Type': 'text/html' }, body });

// A small learning-plan-like page: two sheets, a table, a script that lays the page out (as the real exports do).
const PAGE = `<!doctype html><html><head><style>
@page { size: 330mm 216mm; margin: 0 } body { font-family: Arial, Helvetica, sans-serif; margin: 0 }
.page { width: 330mm; height: 216mm; padding: 12mm; box-sizing: border-box; page-break-after: always }
td { border: 1px solid #000; padding: 4px }
</style></head><body>
<div class="page"><h1>COURSE SYLLABUS</h1><table><tr><td>Course Code</td><td>BIT322L</td></tr></table></div>
<div class="page"><h2>Table of Specifications</h2><p id="laid">pending</p></div>
<script>document.getElementById('laid').textContent='Laid out by script';document.body.setAttribute('data-paginated','1');</script>
</body></html>`;

const pageCount = (buf) => (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;

test.after(() => closeBrowser());

test('the route mounts this handler', () => {
  const routes = fs.readFileSync(path.join(__dirname, '..', '..', 'routes', 'index.js'), 'utf8');
  assert.match(routes, /router\.post\('\/export\/pdf', requireAuth,[^\n]*exportPdfHandler\(\)/);
});

test('renders the export page to a real PDF', { skip: !canRender && 'no browser for PDF export here' }, async () => {
  const srv = await serve(exportPdfHandler());
  try {
    const res = await post(srv.base, PAGE);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
    assert.equal(pageCount(buf), 2);
    assert.match(buf.toString('latin1'), /\/FontFile2|\/BaseFont/, 'the text is real text with an embedded font');
  } finally { await srv.close(); }
});

test('three in a row and two at once all succeed', { skip: !canRender && 'no browser for PDF export here' }, async () => {
  for (let i = 0; i < 3; i++) assert.equal(Buffer.from(await htmlToPdf(PAGE)).subarray(0, 4).toString(), '%PDF');
  const both = await Promise.all([htmlToPdf(PAGE), htmlToPdf(PAGE)]);
  for (const pdf of both) assert.equal(Buffer.from(pdf).subarray(0, 4).toString(), '%PDF');
});

test('the page cannot reach the network', { skip: !canRender && 'no browser for PDF export here' }, async () => {
  const hit = [];
  const app = express();
  app.get('/beacon', (req, res) => { hit.push(req.url); res.end(); });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/beacon`;
    const pdf = await htmlToPdf(`<!doctype html><html><head></head><body><img src="${url}?img"><script>fetch('${url}?fetch').catch(()=>{})</script>x</body></html>`);
    assert.equal(Buffer.from(pdf).subarray(0, 4).toString(), '%PDF');
    assert.deepEqual(hit, []);
  } finally { await new Promise((r) => server.close(r)); }
});

test('not HTML → 400', async () => {
  const srv = await serve(exportPdfHandler(async () => { throw new Error('must not render'); }));
  try {
    const res = await post(srv.base, 'hello');
    assert.equal(res.status, 400);
  } finally { await srv.close(); }
});

test('each failure → 503 with its safe code, nothing else in the response or the log', async (t) => {
  const timeout = Object.assign(new Error('Navigation timeout of 90000 ms exceeded'), { name: 'TimeoutError' });
  const cases = [
    [new PdfError(PDF_CODES.BROWSER_MISSING, 'No browser for PDF export is installed on the server.'), 'PDF_BROWSER_MISSING'],
    [timeout, 'PDF_TIMEOUT'],
    [new Error('Protocol error (Page.printToPDF): Target closed'), 'PDF_OUT_OF_MEMORY'],
    [new Error('Page crashed!'), 'PDF_OUT_OF_MEMORY'],
    [new Error('Evaluation failed: /home/app/secret/path.js:1 SyntaxError'), 'PDF_RENDER_ERROR'],
  ];
  const logged = [];
  t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
  for (const [err, code] of cases) {
    const srv = await serve(exportPdfHandler(async () => { throw err; }));
    try {
      const res = await post(srv.base, '<!doctype html><html><body>SECRET-CONTENT</body></html>');
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.deepEqual(Object.keys(body).sort(), ['code', 'error']);
      assert.equal(body.code, code);
      assert.equal(body.error, 'The PDF could not be made on the server.');
    } finally { await srv.close(); }
  }
  assert.equal(logged.length, cases.length);
  for (const line of logged) {
    assert.match(line, /^\[pdf\] export failed code=PDF_[A-Z_]+ ms=\d+ htmlKB=\d+/);
    assert.doesNotMatch(line, /SECRET-CONTENT|\/home\/|secret|\n\s+at /);
  }
});
