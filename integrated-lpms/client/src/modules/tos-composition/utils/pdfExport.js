// Download PDF for generated documents (ported from the v2 PDFViewerModal's handleExportPDF).
//
// Uses the server's headless Chrome endpoint (POST /api/export/pdf) when available for
// crisp vector PDFs with selectable text, and falls back to off-screen html2canvas + jsPDF
// rendering when offline or unavailable. Attached PDFs (`appendix_pdfs`) are merged with pdf-lib.
import { API_BASE, getStoredToken } from '../../../shared/api.js';

export const PAGE_W = 1247; // 330 mm at 96 dpi — the preview iframe's width
const PW = 330;
const PH = 216;
const PORTRAIT_W = 794; // ~210 mm at 96 dpi — portrait printable width
const LETTER_W = 215.9;
const LETTER_H = 279.4;
const PORTRAIT_MARGIN = 12;

let serverPdfUnavailable = false;

async function renderHtmlOnServer(html) {
  if (serverPdfUnavailable) {
    throw new Error('Server PDF export unavailable in this environment');
  }
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/api/export/pdf`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'text/html',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: html,
  });
  if (res.status === 503 || res.status === 501 || res.status === 404) {
    serverPdfUnavailable = true;
  }
  if (!res.ok) throw new Error(`Server PDF export failed (HTTP ${res.status})`);
  return await res.arrayBuffer();
}

const waitFor = (test, ms) => new Promise((resolve) => {
  const start = Date.now();
  const tick = () => (test() || Date.now() - start > ms ? resolve() : setTimeout(tick, 50));
  tick();
});

async function withLaidOutDocument(url, fn, widthPx = PAGE_W) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.title = 'PDF export';
  // Off screen but rendered (not visibility:hidden — html2canvas would draw nothing).
  frame.style.cssText = `position:fixed; left:-${widthPx + 4000}px; top:0; width:${widthPx}px; height:900px; border:0; pointer-events:none;`;
  const loaded = new Promise((resolve, reject) => {
    frame.onload = resolve;
    frame.onerror = () => reject(new Error('Could not load the document.'));
  });
  frame.src = url;
  document.body.appendChild(frame);
  try {
    await loaded;
    const doc = frame.contentDocument;
    if (!doc) throw new Error('The document could not be read.');
    await waitFor(() => doc.body && doc.body.getAttribute('data-paginated') === '1', 4000);
    if (doc.fonts && doc.fonts.ready) await doc.fonts.ready;
    return await fn(doc, frame);
  } finally {
    frame.remove();
  }
}

function collectSafeBreakOffsetsPx(doc, rootEl) {
  const rootRect = rootEl.getBoundingClientRect();
  const nodes = rootEl.querySelectorAll('.q-block, .q-item, .co-heading, .ilo-heading, .part-heading, .answer-key, .comp-header, table.comp-table tr');
  const set = new Set();
  nodes.forEach((el) => {
    const r = el.getBoundingClientRect();
    const top = Math.round(r.top - rootRect.top);
    if (top > 10) set.add(top);
  });
  return [...set].sort((a, b) => a - b);
}

async function renderFlowingPortraitPdf(doc, frame, jsPDF, html2canvas) {
  frame.style.width = `${PORTRAIT_W}px`;
  doc.documentElement.style.background = '#ffffff';
  doc.body.style.background = '#ffffff';
  doc.body.style.margin = '0';
  doc.body.style.padding = '0';

  const rootEl = doc.querySelector('.comp-root') || doc.body;
  rootEl.style.background = '#ffffff';
  rootEl.style.width = `${PORTRAIT_W}px`;
  rootEl.style.padding = '8px 16px 16px';
  rootEl.style.boxSizing = 'border-box';
  await new Promise((r) => setTimeout(r, 40));

  const fullHeight = Math.max(rootEl.scrollHeight, doc.body.scrollHeight, 200);
  frame.style.height = `${fullHeight + 40}px`;
  const breakDomOffsets = collectSafeBreakOffsetsPx(doc, rootEl);

  const canvas = await html2canvas(rootEl, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    logging: false,
    width: PORTRAIT_W,
    height: fullHeight,
    windowWidth: PORTRAIT_W,
    windowHeight: fullHeight,
  });

  const scaleRatio = canvas.height / fullHeight;
  const breakCanvasYs = breakDomOffsets.map((y) => Math.round(y * scaleRatio));

  const contentW = LETTER_W - PORTRAIT_MARGIN * 2;
  const contentH = LETTER_H - PORTRAIT_MARGIN * 2;
  const maxSlicePx = Math.floor((canvas.width * contentH) / contentW);

  const slices = [];
  let cursor = 0;
  while (cursor < canvas.height - 2) {
    let end = Math.min(cursor + maxSlicePx, canvas.height);
    if (end < canvas.height) {
      // Snap back to the nearest safe block boundary within the bottom 35% of the page
      const minSnap = cursor + Math.floor(maxSlicePx * 0.65);
      let best = -1;
      for (const by of breakCanvasYs) {
        if (by >= minSnap && by <= end) best = by;
      }
      if (best > cursor + 40) end = best;
    }
    slices.push({ y: cursor, h: Math.max(1, end - cursor) });
    cursor = end;
  }

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter', compress: true });
  const sliceCanvas = document.createElement('canvas');
  const sliceCtx = sliceCanvas.getContext('2d');
  sliceCanvas.width = canvas.width;

  for (let i = 0; i < slices.length; i++) {
    const { y, h } = slices[i];
    sliceCanvas.height = h;
    sliceCtx.fillStyle = '#ffffff';
    sliceCtx.fillRect(0, 0, canvas.width, h);
    sliceCtx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
    const drawnH_mm = (h * contentW) / canvas.width;
    if (i > 0) pdf.addPage('letter', 'portrait');
    pdf.addImage(sliceCanvas.toDataURL('image/png'), 'PNG', PORTRAIT_MARGIN, PORTRAIT_MARGIN, contentW, drawnH_mm, undefined, 'FAST');
  }

  return { bytes: pdf.output('arraybuffer'), pageCount: slices.length };
}

export async function renderDocumentToPdf(url) {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);
  return withLaidOutDocument(url, async (doc, frame) => {
    const pages = Array.from(doc.querySelectorAll('.page'));
    if (!pages.length) {
      return renderFlowingPortraitPdf(doc, frame, jsPDF, html2canvas);
    }
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [PW, PH], compress: true });
    for (let i = 0; i < pages.length; i++) {
      const el = pages[i];
      const canvas = await html2canvas(el, {
        scale: 3,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        windowWidth: el.scrollWidth,
        windowHeight: el.scrollHeight,
      });
      if (i > 0) pdf.addPage([PW, PH], 'landscape');
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, PW, PH, undefined, 'FAST');
    }
    return { bytes: pdf.output('arraybuffer'), pageCount: pages.length };
  });
}

export async function appendPdfs(baseBytes, urls) {
  if (!urls || !urls.length) return baseBytes;
  const { PDFDocument } = await import('pdf-lib');
  const out = await PDFDocument.load(baseBytes);
  for (const url of urls) {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error('An attached PDF could not be loaded (' + res.status + ').');
    const src = await PDFDocument.load(await res.arrayBuffer(), { ignoreEncryption: true });
    const copied = await out.copyPages(src, src.getPageIndices());
    copied.forEach((p) => out.addPage(p));
  }
  return out.save();
}

export function saveBytes(bytes, fileName) {
  const href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = href;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}

/** Render raw HTML directly to a downloaded PDF (server headless Chrome first, browser fallback). */
export async function downloadHtmlPdf(html, fileName = 'document.pdf', appendixPdfs = []) {
  let bytes;
  try {
    bytes = await renderHtmlOnServer(html);
  } catch (serverErr) {
    console.warn('[TOS PDF] Server PDF unavailable, using browser fallback:', serverErr?.message);
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    try {
      const rendered = await renderDocumentToPdf(url);
      bytes = rendered.bytes;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const joined = await appendPdfs(bytes, appendixPdfs);
  saveBytes(joined, fileName);
}

/**
 * VPAA Approved TOS: the approved TOS page → a real PDF made by the server (POST
 * /api/tos/courses/:pcOfferingId/:period/export-pdf: VPAA only, approved only). → { bytes, fileName }.
 * Throws an Error with .status and .code when the server cannot make it (403/404, or a PDF_* code); the caller
 * shows Try again / picture copy then. Never falls back silently.
 */
export async function exportApprovedTosPdf({ pcOfferingId, period, html, fileName }) {
  const [{ embedImages, pdfError }, { actingRole }] = await Promise.all([
    import('../../submissions/utils/serverPdf.js'),
    import('../../submissions/utils/session.js'),
  ]);
  const token = getStoredToken();
  const role = actingRole();
  const res = await fetch(`${API_BASE}/api/tos/courses/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/export-pdf`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'text/html',
      ...(role ? { 'X-LPMS-Role': role } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: await embedImages(html),
  });
  if (!res.ok) throw await pdfError(res);
  const named = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '');
  return { bytes: await res.arrayBuffer(), fileName: (named && named[1]) || fileName || 'TOS.pdf' };
}

/** One document of the viewer → a downloaded PDF named by its file_name. */
export async function downloadDocumentPdf(docEntry) {
  if (docEntry?.html) {
    return downloadHtmlPdf(docEntry.html, docEntry.file_name || 'document.pdf', docEntry.appendix_pdfs);
  }
  const { bytes } = await renderDocumentToPdf(docEntry.file_url);
  const joined = await appendPdfs(bytes, docEntry.appendix_pdfs);
  saveBytes(joined, docEntry.file_name || 'document.pdf');
}
