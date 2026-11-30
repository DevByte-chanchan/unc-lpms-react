'use strict';

// HTML -> PDF with headless Chrome (puppeteer): the exports' pages come out as real lines and text, sharp and
// small, the same from every browser (the browser-side download only had page pictures).
//
// The HTML is the signed-in user's own export page, but it is still untrusted input to a browser running on the
// server, so: no request leaves the page (only data: URLs load, so images must be embedded), its scripts run (the
// coverage pages are laid out by one) with no network and no file access, one page renders at a time, and a
// render that takes too long is stopped.
//
// LPMS_CHROME_PATH: the Chrome / Chromium / Edge to use. Integrated uses puppeteer-core (no browser of its own), so
// without it the usual install places of Chrome, Edge, Brave and Chromium are tried. Ported from the Submissions module.

const RENDER_TIMEOUT_MS = 60_000;
let browserPromise = null;
let queue = Promise.resolve();

const fs = require('fs');
const CANDIDATES = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/microsoft-edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const chromePath = () => process.env.LPMS_CHROME_PATH || CANDIDATES.find((p) => fs.existsSync(p));

const browser = () => {
    if (!browserPromise) {
        const executablePath = chromePath();
        if (!executablePath) return Promise.reject(new Error('No Chrome or Edge found; set LPMS_CHROME_PATH.'));
        const puppeteer = require('puppeteer-core');
        browserPromise = puppeteer.launch({
            headless: 'shell',
            executablePath,
            // --block-new-web-contents: window.open and pop-ups fail. A new window is a new page, and request
            // interception (below) covers only the page it is set on.
            args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--block-new-web-contents'],
        }).then((b) => {
            b.on('disconnected', () => { browserPromise = null; });
            return b;
        }).catch((err) => { browserPromise = null; throw err; });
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

const render = async (html) => {
    const page = await (await browser()).newPage();
    try {
        await page.setRequestInterception(true);
        page.on('request', (req) => (req.url().startsWith('data:') ? req.continue() : req.abort()));
        page.setDefaultTimeout(RENDER_TIMEOUT_MS);
        await page.setContent(withCsp(html), { waitUntil: 'load', timeout: RENDER_TIMEOUT_MS });
        // the coverage pages re-pack themselves after load (REPAG_SCRIPT in client/src/utils/syllabusPdfHtml.js)
        await new Promise((resolve) => setTimeout(resolve, 300));
        return await page.pdf({ preferCSSPageSize: true, printBackground: true, timeout: RENDER_TIMEOUT_MS });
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

module.exports = { htmlToPdf, closeBrowser, withCsp };
