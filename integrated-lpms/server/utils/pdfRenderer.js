'use strict';

// HTML -> PDF with headless Chrome (puppeteer-core): the exports' pages come out as real lines and selectable text,
// sharp and small, the same from every browser (the browser-side download only had page pictures).
//
// The HTML is the signed-in user's own export page, but it is still untrusted input to a browser running on the
// server, so: no request leaves the page (only data: URLs load, so images must be embedded), its scripts run (the
// coverage pages are laid out by one) with no network and no file access, and a render that takes too long is stopped.
//
// Memory (the deployed backend has 512 MB): ONE browser is started on first use and kept; each job gets its own page,
// closed afterwards; jobs run one at a time (a queue), so two exports at once never mean two renders at once.
//
// Which browser (first found):
//   1. LPMS_CHROME_PATH                       (the Docker image sets /usr/bin/chromium)
//   2. an installed Chrome / Edge / Chromium (local development)
//   3. @sparticuz/chromium (Linux x64): a Chromium that comes with npm install, with its own system libraries, for
//      hosts that have no browser and no Chrome libraries, e.g. a native Node runtime. Unpacked to the temp folder
//      on first use (~1.5 s).

const fs = require('fs');
const os = require('os');
const path = require('path');

const RENDER_TIMEOUT_MS = Number(process.env.LPMS_PDF_TIMEOUT_MS) || 90_000; // under the proxy's ~100 s limit
const LAUNCH_TIMEOUT_MS = 45_000;

let browserPromise = null;
let queue = Promise.resolve();

const CANDIDATES = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/microsoft-edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

/** A safe, typed error: `code` goes to the client and the log; the message has no paths or secrets. */
class PdfError extends Error {
    constructor(code, message) { super(message); this.code = code; }
}
const PDF_CODES = {
    BROWSER_MISSING: 'PDF_BROWSER_MISSING',
    TIMEOUT: 'PDF_TIMEOUT',
    OUT_OF_MEMORY: 'PDF_OUT_OF_MEMORY',
    RENDER_ERROR: 'PDF_RENDER_ERROR',
};

/** @sparticuz/chromium can run here (Linux x64, package installed). */
const bundledAvailable = () => {
    if (process.platform !== 'linux' || process.arch !== 'x64') return false;
    try { require.resolve('@sparticuz/chromium'); return true; } catch (_) { return false; }
};

// The fonts the bundled browser uses: assets/pdf-fonts (Liberation Sans, metric-compatible with Arial, and DejaVu
// Sans for symbols), the same faces the Docker image's Chromium uses, so a page lays out the same on every host.
const FONT_DIR = path.resolve(__dirname, '..', 'assets', 'pdf-fonts');
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const writeFontConfig = () => {
    const dir = path.join(os.tmpdir(), 'lpms-pdf-fontconfig');
    fs.mkdirSync(dir, { recursive: true });
    const alias = (family, prefer) => `<alias binding="same"><family>${family}</family><prefer>${prefer.map((f) => `<family>${f}</family>`).join('')}</prefer></alias>`;
    const file = path.join(dir, 'fonts.conf');
    fs.writeFileSync(file, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>
<dir>${xml(FONT_DIR)}</dir><cachedir>${xml(path.join(dir, 'cache'))}</cachedir>
${['Arial', 'Helvetica', 'sans-serif', 'Calibri', 'Verdana', 'Tahoma'].map((f) => alias(f, ['Liberation Sans', 'DejaVu Sans'])).join('\n')}
${['serif', 'Times New Roman', 'monospace'].map((f) => alias(f, ['DejaVu Sans', 'Liberation Sans'])).join('\n')}
</fontconfig>`);
    return file;
};

/**
 * Unpack @sparticuz/chromium and its own libraries (NSS and others a bare Node image lacks).
 * AWS_LAMBDA_JS_RUNTIME is the package's documented switch for unpacking those libraries; it is set only for this
 * call and restored, and the library folder is given to the browser process alone (launch env), never to this one.
 * → { path, env }
 */
const unpackBundled = async () => {
    const chromium = require('@sparticuz/chromium');
    const prev = process.env.AWS_LAMBDA_JS_RUNTIME;
    process.env.AWS_LAMBDA_JS_RUNTIME = 'nodejs22.x';
    let exe;
    try {
        exe = await chromium.executablePath();
    } finally {
        if (prev === undefined) delete process.env.AWS_LAMBDA_JS_RUNTIME; else process.env.AWS_LAMBDA_JS_RUNTIME = prev;
    }
    const lib = path.join(os.tmpdir(), 'al2023', 'lib');
    return {
        path: exe,
        // its libraries, and our fonts (without a font config the pages print with no text at all)
        env: {
            ...process.env,
            LD_LIBRARY_PATH: [lib, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':'),
            FONTCONFIG_FILE: writeFontConfig(),
            HOME: process.env.HOME || os.tmpdir(),
        },
        args: Array.isArray(chromium.args) ? chromium.args : [],
    };
};

/** → { path, source: 'env' | 'system' } or { source: 'bundled' } (unpacked at launch), or null. Never launches. */
const findBrowser = () => {
    if (process.env.LPMS_CHROME_PATH && fs.existsSync(process.env.LPMS_CHROME_PATH)) return { path: process.env.LPMS_CHROME_PATH, source: 'env' };
    const system = CANDIDATES.find((p) => fs.existsSync(p));
    if (system) return { path: system, source: 'system' };
    return bundledAvailable() ? { source: 'bundled' } : null;
};

/** For /api/health: is a browser there (no launch, no paths). */
const pdfStatus = () => {
    const found = findBrowser();
    return { ready: Boolean(found), browser: found ? found.source : 'missing' };
};

// Lean flags for a small container: no GPU, no zygote, no /dev/shm (often 64 MB in containers), no sandbox (the
// container is the sandbox; the page itself has no network or file access).
const ARGS = [
    '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-zygote',
    '--disable-extensions', '--disable-background-networking', '--disable-default-apps', '--disable-sync',
    '--mute-audio', '--no-first-run', '--hide-scrollbars', '--font-render-hinting=none',
    // window.open and pop-ups fail: a new window is a new page, and request interception covers only its own page.
    '--block-new-web-contents',
];

const browser = () => {
    if (!browserPromise) {
        const found = findBrowser();
        if (!found) {
            return Promise.reject(new PdfError(PDF_CODES.BROWSER_MISSING, 'No browser for PDF export is installed on the server.'));
        }
        const puppeteer = require('puppeteer-core');
        browserPromise = (found.source === 'bundled' ? unpackBundled() : Promise.resolve({ path: found.path, args: [] }))
            .then((exe) => puppeteer.launch({
                headless: 'shell',
                executablePath: exe.path,
                // its own flags first (they are tuned for small machines), then ours; no duplicates
                args: [...new Set([...(exe.args || []).filter((a) => !/^--(headless|single-process)/.test(a)), ...ARGS])],
                ...(exe.env ? { env: exe.env } : {}),
                timeout: LAUNCH_TIMEOUT_MS,
                protocolTimeout: RENDER_TIMEOUT_MS + 30_000,
            })).then((b) => {
            b.on('disconnected', () => { browserPromise = null; });
            return b;
        }).catch((err) => {
            browserPromise = null;
            // The executable is there but won't start (missing system libraries, no memory to start it).
            const e = new PdfError(PDF_CODES.BROWSER_MISSING, 'The PDF browser on the server could not start.');
            e.cause = err;
            throw e;
        });
    }
    return browserPromise;
};

// Put first in <head>: only data: images, styles and fonts and the page's own inline script and styles; no fetch,
// XHR or WebSocket (request interception does not see WebSockets), no frames, forms or <base>.
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline' data:; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`;
const withCsp = (html) => (/<head[^>]*>/i.test(html)
    ? html.replace(/<head[^>]*>/i, (head) => `${head}${CSP}`)
    : /<html[^>]*>/i.test(html) ? html.replace(/<html[^>]*>/i, (tag) => `${tag}<head>${CSP}</head>`)
        : html.replace(/^\s*(<!doctype[^>]*>)?/i, (start) => `${start}${CSP}`));

/** The error as one of the four codes (a crash in a small container is nearly always memory). */
const classify = (err) => {
    if (err instanceof PdfError) return err;
    const msg = String((err && err.message) || '');
    const name = String((err && err.name) || '');
    let code = PDF_CODES.RENDER_ERROR;
    if (name === 'TimeoutError' || /timed? ?out|timeout/i.test(msg)) code = PDF_CODES.TIMEOUT;
    else if (/crash|out of memory|oom|Target closed|Session closed|browser has disconnected|Connection closed|detached/i.test(msg)) code = PDF_CODES.OUT_OF_MEMORY;
    const e = new PdfError(code, {
        [PDF_CODES.TIMEOUT]: 'The PDF took too long to make.',
        [PDF_CODES.OUT_OF_MEMORY]: 'The server ran out of memory making the PDF.',
        [PDF_CODES.RENDER_ERROR]: 'The PDF could not be made from this page.',
    }[code]);
    e.cause = err;
    return e;
};

// The page is ready when its fonts are in, its layout script has run (the learning plan re-paginates on
// DOMContentLoaded; the TOS and other document pages also set data-paginated="1") and a frame has been painted.
const waitUntilReady = async (page, html) => {
    await page.evaluate(async () => {
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
        await new Promise((r) => setTimeout(r, 0));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    if (html.includes('data-paginated')) {
        await page.waitForFunction(() => document.body && document.body.getAttribute('data-paginated') === '1', { timeout: 15_000 })
            .catch(() => { /* a page that never marks itself is still printed */ });
    }
};

const render = async (html) => {
    const page = await (await browser()).newPage();
    let crashed = null;
    page.once('error', (err) => { crashed = err; }); // the renderer process died (usually memory)
    try {
        page.setDefaultTimeout(RENDER_TIMEOUT_MS);
        await page.setRequestInterception(true);
        page.on('request', (req) => (req.url().startsWith('data:') ? req.continue() : req.abort()));
        await page.setContent(withCsp(html), { waitUntil: 'load', timeout: RENDER_TIMEOUT_MS });
        await waitUntilReady(page, html);
        return await page.pdf({ preferCSSPageSize: true, printBackground: true, timeout: RENDER_TIMEOUT_MS });
    } catch (err) {
        throw classify(crashed ? Object.assign(new Error(`Page crashed: ${crashed.message}`), { cause: err }) : err);
    } finally {
        await page.close().catch(() => {});
    }
};

// One render at a time; a failed one does not block the next.
const htmlToPdf = (html) => {
    const run = queue.then(() => render(html));
    queue = run.catch(() => {});
    return run;
};

const closeBrowser = async () => {
    if (!browserPromise) return;
    const b = await browserPromise.catch(() => null);
    browserPromise = null;
    if (b) await b.close().catch(() => {});
};

/**
 * POST /api/export/pdf (routes/index.js): the export page (HTML) → application/pdf.
 * A failure → 503 { error, code } with one of PDF_CODES; the log line has the code and timing, never the HTML.
 */
const exportPdfHandler = (renderFn = htmlToPdf, { fileName } = {}) => async (req, res) => {
    const html = typeof req.body === 'string' ? req.body : '';
    if (!/^\s*<!doctype html|^\s*<html/i.test(html)) return res.status(400).json({ error: 'Send the export page as HTML.' });
    const started = Date.now();
    try {
        const pdf = Buffer.from(await renderFn(html));
        res.set('Content-Type', 'application/pdf');
        res.set('Cache-Control', 'no-store');
        // fileName(req, res): the download's name (ASCII letters, digits, . _ -), e.g. set by an earlier check.
        const name = fileName ? String(fileName(req, res) || '').replace(/[^A-Za-z0-9._-]+/g, '-') : '';
        if (name) res.set('Content-Disposition', `attachment; filename="${name}"`);
        return res.send(pdf);
    } catch (err) {
        const e = classify(err);
        // Code, timing and size only: no HTML, no stack, no paths.
        console.error(`[pdf] export failed code=${e.code} ms=${Date.now() - started} htmlKB=${Math.round(html.length / 1024)}`
            + (e.cause && e.cause.name ? ` cause=${String(e.cause.name).slice(0, 40)}` : ''));
        return res.status(503).json({ error: 'The PDF could not be made on the server.', code: e.code });
    }
};

module.exports = { htmlToPdf, closeBrowser, withCsp, exportPdfHandler, pdfStatus, findBrowser, classify, PdfError, PDF_CODES };
