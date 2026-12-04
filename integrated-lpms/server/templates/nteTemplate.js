'use strict';

/**
 * NOTICE TO EXPLAIN: the PDF attached to the email an NTE sends
 * (services/complianceService.js issueNte).
 *
 * The university's form UNC-FM-HR 45 (sent by the Program Head, Dec 2026), as a page
 * filled from the fields below; the paper form's other blanks stay for HR. The page is rendered by utils/pdfRenderer.js (Chromium),
 * which only loads data: URLs, so the logo is embedded.
 *
 *   ntePdfHtml({ facultyName, courseCode, courseTitle, itemLabel, dueDate, issuedAt,
 *                programHeadName, programName, termLabel })
 */

const fs = require('fs');
const path = require('path');

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const fmtDate = (d) => {
  if (!d) return '—';
  const date = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00+08:00`) : new Date(d);
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila' });
};

let logo = null;
function logoDataUrl() {
  if (logo !== null) return logo;
  try {
    logo = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, '..', 'assets', 'unclogo.png')).toString('base64')}`;
  } catch {
    logo = '';
  }
  return logo;
}

// The university's form UNC-FM-HR 45 "Notice to Explain" (Human Resource Department), filled with what the system
// knows: the faculty member, the date, the Program Head as immediate supervisor, the program, and the late item as the
// specific infraction. Employee #, date hired, employment status, offense against and possible level are left for HR
// and the Program Head to complete, as on the paper form.
function ntePdfHtml(f) {
  const blank = '&nbsp;';
  const field = (label, value) => `<td class="l">${esc(label)}</td><td class="v">${value ? esc(value) : blank}</td>`;
  const course = [f.courseCode, f.courseTitle].filter(Boolean).join(' — ');
  const due = f.dueDate ? fmtDate(f.dueDate) : '';
  const infraction = `Late submission of the ${String(f.itemLabel || 'required item').toLowerCase()} for ${course}${due ? ` (due ${due})` : ''}.`;
  const facts = `The ${String(f.itemLabel || 'item').toLowerCase()} for ${course}${f.termLabel ? `, ${f.termLabel}` : ''}, was due on ${due || 'its due date'} and was not submitted by then, as recorded in the UNC Learning Plan Management System.`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Notice to Explain</title><style>
  @page { size: A4; margin: 14mm 16mm 16mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; font-size: 10.5pt; }
  .head { display: flex; align-items: center; gap: 12px; border: 1px solid #000; padding: 6px 10px; }
  .head img { width: 54px; height: 54px; }
  .head .t { flex: 1; text-align: center; }
  .head .u { font-size: 12pt; font-weight: bold; }
  .head .n { font-size: 14pt; font-weight: bold; margin-top: 2px; }
  .head .d { font-size: 10pt; }
  .head .ctl { font-size: 9pt; text-align: right; white-space: nowrap; }
  table.info { width: 100%; border-collapse: collapse; margin: 12px 0 10px; }
  table.info td { padding: 5px 6px; vertical-align: bottom; }
  table.info td.l { width: 17%; font-weight: bold; white-space: nowrap; }
  table.info td.v { width: 33%; border-bottom: 1px solid #000; }
  p { line-height: 1.45; margin: 8px 0; text-align: justify; }
  .k { font-weight: bold; }
  .ln { border-bottom: 1px solid #000; min-height: 18px; padding: 2px 4px; margin: 2px 0 8px; }
  .facts { border: 1px solid #000; min-height: 90px; padding: 6px 8px; margin: 4px 0 10px; }
  .sigs { display: flex; justify-content: space-between; gap: 30px; margin-top: 18px; }
  .sig { flex: 1; }
  .sig .line { border-top: 1px solid #000; margin-top: 34px; padding-top: 3px; text-align: center; }
  .rcv { border: 1px solid #000; padding: 8px 10px; margin-top: 18px; }
  .small { font-size: 8.5pt; }
</style></head><body>
  <div class="head">
    ${logoDataUrl() ? `<img src="${logoDataUrl()}" alt="">` : ''}
    <div class="t"><div class="u">UNIVERSITY OF NUEVA CACERES</div><div class="n">Notice to Explain</div><div class="d">Human Resource Department</div></div>
    <div class="ctl">Form<br><strong>UNC-FM-HR 45</strong></div>
  </div>

  <table class="info">
    <tr>${field('Employee', f.facultyName)}${field('Date', fmtDate(f.issuedAt))}</tr>
    <tr>${field('Position', 'Faculty')}${field('Immediate Supervisor', f.programHeadName ? `${f.programHeadName}, Program Head` : '')}</tr>
    <tr>${field('Employee #', '')}${field('Department', f.programName)}</tr>
    <tr>${field('Date Hired', '')}${field('Employment Status', '')}</tr>
  </table>

  <p>We observed/received a report that you allegedly committed an infraction of our Code of Discipline. Details are below:</p>
  <div><span class="k">Offense Against:</span><div class="ln">${blank}</div></div>
  <div><span class="k">Possible Level:</span><div class="ln">${blank}</div></div>
  <div><span class="k">Specific Infraction:</span><div class="ln">${esc(infraction)}</div></div>
  <div><span class="k">Date &amp; Time Committed:</span><div class="ln">${due ? `${esc(due)} (due date)` : blank}</div></div>
  <div class="k">Summary of Facts (What, Where, When, Why &amp; How of the Incident):</div>
  <div class="facts">${esc(facts)}</div>

  <p>You are hereby given 48 hours upon receipt of this Notice to respond or present your side to these alleged
  violation(s) of the University’s Code of Discipline and as to why no disciplinary action should be taken against you.
  Your failure to submit your written explanation within the prescribed period will be deemed as a waiver of your
  rights, and this case will be submitted for resolution.</p>

  <div class="sigs">
    <div class="sig"><span class="k">Prepared By:</span><div class="line">${esc(f.programHeadName || '')}<br><span class="small">Immediate Supervisor or Dept Head</span></div></div>
    <div class="sig"><span class="k">Noted by:</span><div class="line">${blank}<br><span class="small">HR Office</span></div></div>
  </div>

  <div class="rcv">
    <div>Please sign below as an acknowledgment of receipt.</div>
    <div class="sigs" style="margin-top:6px">
      <div class="sig"><span class="k">Received:</span><div class="line">${esc(f.facultyName || '')}</div></div>
      <div class="sig"><span class="k">Date/Time:</span><div class="line">${blank}</div></div>
    </div>
  </div>
  <p class="small" style="margin-top:10px">Distribution: Original to employee; 1 copy each to Dept Head and HR (201 file)</p>
</body></html>`;
}

const nteFilename = (f) => `NTE-${String(f.courseCode || 'course').replace(/[^A-Za-z0-9-]+/g, '')}-${String(f.itemKey || 'item')}.pdf`;

module.exports = { ntePdfHtml, nteFilename };
