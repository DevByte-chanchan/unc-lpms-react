// The generated TOS Report, copied from the Registrar's TOS form
// ([TOS] ACT222L FINAL(CASIMERO).docx): same page, header, footer and typography
// as the Learning Plan export (docPageHtml.js), with the TOS form's own header.
//
//   buildTosReportHtml     — the details lines, the TOS table and the signatures,
//                            element by element as on the form.
//
// All numbers come from tosMath.js, so the document and the on-screen TOS
// tables agree. Zero, empty or missing values are empty cells — never "—" or "0".
// Every value is escaped: typed text is shown as text, never as markup.
import { escapeHtml, escapeMultiline } from './sanitize.js';
import { DEFAULT_FORM_INFO } from './formInfo.js';
import { pageHeader, pageFooter, docHead, docFoot, FORM_HEADERS } from './docPageHtml.js';
import { aggregateTos, COGNITIVE_LEVELS, blankIfZero } from './tosMath.js';
import { OBJECTIVE_ITEM_TYPES, isOpenEndedItemType } from './assessmentTool.js';
import { getIloEffectiveMode } from './bloomUtils.js';
import { resolveScaleHeaders, normalizeCriteriaLevels, getRubricPointBandList } from './localAlignment.js';

const text = (v) => escapeHtml(String(blankIfZero(v)));

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// "2025-05-11" → "MAY 11, 2025" (the form's style); '' when missing.
export const fmtFormDate = (s) => {
  if (!s) return '';
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return String(s).toUpperCase();
  return (MONTHS[m - 1] + ' ' + d + ', ' + y).toUpperCase();
};

export const fmtSize = (bytes) => {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
};

const formFor = (formInfo) => ({
  ...FORM_HEADERS.tos,
  ...DEFAULT_FORM_INFO.tos,
  ...((formInfo || {}).tos || {}),
});

// "2nd Semester SY 2024-2025" → { semester: "2ND SEMESTER", schoolYear: "2024 - 2025" }
export function splitTerm(tos) {
  const label = String(tos.periodLabel || '');
  const semester = tos.semester || (label.match(/^(.*?(?:Semester|Summer))/i) || [])[1] || '';
  const sy = tos.schoolYear || (label.match(/(\d{4}\s*-\s*\d{4})/) || [])[1] || '';
  return {
    semester: semester.trim().toUpperCase(),
    schoolYear: sy.replace(/\s*-\s*/, ' - '),
  };
}

// The value of a details line: underlined like the form; an empty underline when missing.
const detail = (v) => `<span class="val${v ? '' : ' empty'}">${escapeHtml(v || '')}</span>`;

// Course / Semester on the left, the exam period and School Year on the right.
function detailsLines(tos) {
  const { semester, schoolYear } = splitTerm(tos);
  const course = [tos.courseCode, tos.courseName ? String(tos.courseName).toUpperCase() : ''].filter(Boolean).join(' - ');
  const period = String(tos.examPeriod || '').toLowerCase();
  const mark = (on) => `<span class="mark">${on ? '&#x2713;' : ''}</span>`;
  return `<div class="tos-details first-only">
    <div class="drow">
      <div class="dleft"><span class="lbl">Course:</span>${detail(course)}</div>
      <div class="dright">${mark(period.startsWith('mid'))} Midterm ${mark(period.startsWith('fin'))} Final</div>
    </div>
    <div class="drow">
      <div class="dleft"><span class="lbl">Semester:</span>${detail(semester)}</div>
      <div class="dright"><span class="lbl">School Year:</span>${detail(schoolYear)}</div>
    </div>
  </div>`;
}

// One sheet holding everything; REPAG_SCRIPT spreads the rows over as many sheets as needed.
const flowPage = (logo, form, { firstOnly, table, tail }) => `<div class="page flow-pg unpaged">
  ${pageHeader(logo, form)}
  ${firstOnly}
  ${table}
  ${tail ? `<div class="flow-tail">${tail}</div>` : ''}
  ${pageFooter(1, 1, form)}
</div>`;

const docTitle = (tos, what) => `${what} — ${tos.courseCode || ''} ${tos.examPeriod || ''}`.trim();

const FORM_CSS = `
  body { font-size: 10pt; }
  .tos-details { font-size: 10pt; margin: 1mm 0 3mm; }
  .tos-details .drow { display: flex; justify-content: space-between; gap: 12mm; margin-bottom: 1.5mm; }
  .tos-details .dleft { flex: 1; min-width: 0; }
  .tos-details .dright { flex: 0 0 auto; min-width: 70mm; }
  .tos-details .lbl { display: inline-block; min-width: 18mm; }
  .tos-details .dright .lbl { min-width: 24mm; }
  .tos-details .val { text-decoration: underline; text-underline-offset: 2px; }
  .tos-details .val.empty { display: inline-block; min-width: 45mm; border-bottom: 1px solid #000; height: 1.1em; vertical-align: bottom; text-decoration: none; }
  .tos-details .mark { display: inline-block; min-width: 9mm; border-bottom: 1px solid #000; text-align: center; font-weight: bold; height: 1.15em; vertical-align: bottom; line-height: 1.15; }
  table.form-table { font-size: 10pt; table-layout: fixed; }
  table.form-table th, table.form-table td { border: 1px solid #000; padding: 0.6mm 1.2mm; vertical-align: top; background: #fff; color: #000; line-height: 1.25; }
  /* Header words never break mid-word ("Understanding" fits its column, as on the form). */
  table.form-table th { font-weight: normal; text-align: center; vertical-align: middle; font-size: 10pt; padding: 0.8mm 0.4mm; overflow-wrap: normal; word-break: keep-all; }
  table.form-table th.bold { font-weight: bold; }
  table.form-table td.c { text-align: center; vertical-align: middle; }
  table.form-table td.r { text-align: right; }
  table.form-table td.b { font-weight: bold; }
`;

// ─────────────────────────────── TOS Report ───────────────────────────────

// Column widths balanced so long ILO descriptions wrap cleanly in 2-3 lines while keeping every
// cognitive level header ("Understanding") comfortably on a single line so 2-CO reports fit on 1 page.
const REPORT_COLS = [4650, 1320, 920, 1140, 1304, 1304, 1304, 1304, 1304, 1304];
const colgroup = (cols) => {
  const sum = cols.reduce((s, w) => s + w, 0);
  return '<colgroup>' + cols.map((w) => `<col style="width:${((w / sum) * 100).toFixed(3)}%">`).join('') + '</colgroup>';
};

const REPORT_CSS = FORM_CSS + `
  @media screen {
    .page { padding: 26px 72px 24px 72px; }
  }
  @media print {
    .page { padding: 26px 72px 24px 72px; }
  }
  .page > table:first-child { margin-bottom: 5px !important; }
  .doc-footer { left: 72px !important; right: 72px !important; bottom: 18px !important; }
  .tos-details { font-size: 9.5pt; margin: 0.5mm 0 2mm; }
  .tos-details .drow { margin-bottom: 1mm; }
  table.tos-table { font-size: 9pt; }
  table.tos-table th { font-size: 9pt; padding: 0.55mm 0.4mm; line-height: 1.15; }
  table.tos-table td { padding: 0.38mm 1mm; line-height: 1.15; }
  table.tos-table tr.co-row td { background: #DEEAF6; }
  .sig-block { display: flex; gap: 20mm; margin-top: 2mm; font-size: 9pt; page-break-inside: avoid; break-inside: avoid; }
  .sig { flex: 1; }
  .sig .name { font-weight: bold; text-transform: uppercase; margin-top: 2mm; min-height: 1.2em; }
  .sig .name.empty { border-bottom: 1px solid #000; width: 70mm; }
  .sig .caption { font-size: 8.5pt; }
  .sig .date { margin-top: 1mm; }
  .sig .date .dv { font-weight: bold; }
  .sig .date .dv.empty { display: inline-block; min-width: 40mm; border-bottom: 1px solid #000; height: 1.1em; vertical-align: bottom; }
`;

function signatureBlock(sig = {}) {
  const prepared = sig.preparedBy || {};
  const approved = sig.approvedBy || {};
  const name = (n) => (n ? `<div class="name">${escapeHtml(String(n).toUpperCase())}</div>` : '<div class="name empty"></div>');
  const date = (d) => {
    const v = fmtFormDate(d);
    return `<div class="date">Date: <span class="dv${v ? '' : ' empty'}">${escapeHtml(v)}</span></div>`;
  };
  return `<div class="sig-block">
    <div class="sig">
      <div>Prepared by:</div>
      ${name(prepared.name)}
      ${date(prepared.date)}
    </div>
    <div class="sig">
      <div>Approved by:</div>
      ${name(approved.name)}
      ${approved.name ? '' : '<div class="caption">Program Head/Dean</div>'}
      ${date(approved.date)}
    </div>
  </div>`;
}

export function buildTosReportHtml(tos, logoDataUrl, { formInfo } = {}) {
  const form = formFor(formInfo);
  const { cos, totals } = aggregateTos(tos.outcomes, tos.questions || tos.items);

  const thead = `<thead>
    <tr>
      <th rowspan="2">COs &amp; ILOs</th>
      <th rowspan="2">No of Hours or Class sessions</th>
      <th rowspan="2">%</th>
      <th rowspan="2">Points</th>
      <th colspan="6" class="bold">Cognitive Levels</th>
    </tr>
    <tr>${COGNITIVE_LEVELS.map((l) => `<th>${l}</th>`).join('')}</tr>
  </thead>`;

  let body = '';
  for (const co of cos) {
    body += `<tr class="co-row keep-next">
      <td class="b">${text(co.co)}</td>
      <td class="b c">${text(co.totalHours)}</td>
      <td class="b c">${text(co.percentage)}</td>
      <td class="b c">${text(co.points)}</td>
      ${'<td></td>'.repeat(6)}
    </tr>`;
    for (const ilo of co.ilos) {
      const label = `<b>${text(ilo.id)}:</b>${ilo.description ? '&nbsp; ' + escapeMultiline(ilo.description) : ''}`;
      body += `<tr class="ilo-row">
        <td>${label}</td>
        <td class="c">${text(ilo.hours)}</td>
        <td class="c">${text(ilo.percentage)}</td>
        <td class="c">${text(ilo.points)}</td>
        ${ilo.cells.map((c) => `<td class="c">${escapeHtml(c.text)}</td>`).join('')}
      </tr>`;
    }
  }
  body += `<tr class="total-row">
    <td class="r">Total</td>
    <td class="c b">${text(totals.hours)}</td>
    <td class="c b">${text(totals.percentage)}</td>
    <td class="c b">${text(totals.formPoints)}</td>
    ${totals.levels.map((p) => `<td class="c b">${text(p)}</td>`).join('')}
  </tr>`;

  return docHead(docTitle(tos, 'TOS Report'), REPORT_CSS)
    + flowPage(logoDataUrl, form, {
      firstOnly: detailsLines(tos),
      table: `<table class="flow-table form-table tos-table">${colgroup(REPORT_COLS)}${thead}<tbody>${body}</tbody></table>`,
      tail: signatureBlock(tos.signatories),
    })
    + docFoot;
}

// ─────────────────────── Assessment Compilation (Clean Printable) ───────────────────────

const INSTRUMENT_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

const COMPILATION_CSS = `
  @page { size: letter portrait; margin: 16mm 18mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 16mm 18mm;
    font-family: Arial, Helvetica, sans-serif;
    font-size: 10pt;
    color: #111;
    line-height: 1.45;
    background: #fff;
  }
  @media print {
    body { padding: 0; }
  }
  .comp-header {
    border-bottom: 1.5px solid #111;
    padding-bottom: 8px;
    margin-bottom: 14px;
  }
  .comp-title {
    font-size: 13pt;
    font-weight: 700;
    margin: 0 0 3px;
    color: #111;
  }
  .comp-sub {
    font-size: 9.5pt;
    color: #333;
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
  }
  .part-heading {
    font-size: 11pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    margin: 16px 0 8px;
    padding-bottom: 3px;
    border-bottom: 1px solid #333;
  }
  .co-heading {
    font-size: 10.5pt;
    font-weight: 700;
    margin: 14px 0 4px;
    color: #111;
    page-break-after: avoid;
    break-after: avoid;
  }
  .ilo-heading {
    font-size: 9.8pt;
    font-weight: 700;
    margin: 10px 0 6px;
    padding: 3px 8px;
    background: #F3F4F6;
    border-left: 3px solid #19282C;
    display: flex;
    justify-content: space-between;
    page-break-after: avoid;
    break-after: avoid;
  }
  .q-block {
    margin: 0 0 10px;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .q-stem {
    margin: 0 0 4px;
  }
  .q-pts {
    color: #444;
    font-size: 8.8pt;
    font-weight: 600;
    margin-left: 4px;
  }
  .q-choices {
    margin: 3px 0 0 18px;
    padding: 0;
    list-style: none;
  }
  .q-choices li {
    margin: 1.5px 0;
  }
  .q-meta {
    font-size: 8.8pt;
    color: #444;
    margin: 2px 0 0 18px;
  }
  .q-task-title {
    font-weight: 700;
    margin-bottom: 3px;
  }
  .q-instructions {
    white-space: pre-wrap;
    margin: 4px 0 8px;
  }
  table.comp-table {
    width: 100%;
    border-collapse: collapse;
    margin: 6px 0 10px;
    font-size: 8.8pt;
    line-height: 1.3;
  }
  table.comp-table th, table.comp-table td {
    border: 1px solid #888;
    padding: 4px 6px;
    vertical-align: top;
    text-align: left;
  }
  table.comp-table th {
    background: #F3F4F6;
    font-weight: 700;
  }
  table.comp-table td.c, table.comp-table th.c {
    text-align: center;
  }
  table.comp-table tr {
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .answer-key {
    margin-top: 18px;
    padding-top: 10px;
    border-top: 1.5px solid #111;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .answer-key-title {
    font-size: 10pt;
    font-weight: 700;
    text-transform: uppercase;
    margin: 0 0 6px;
  }
  .answer-key-list {
    margin: 0;
    padding-left: 18px;
    font-size: 9pt;
    line-height: 1.4;
  }
  .answer-key-list li {
    margin: 2px 0;
  }
`;

export function buildAssessmentInstrumentHtml(tos) {
  const outcomes = Array.isArray(tos.outcomes) ? tos.outcomes : [];
  const allItems = Array.isArray(tos.questions || tos.items) ? (tos.questions || tos.items) : [];
  const builderItems = allItems.filter((q) => q && q.source === 'builder');
  const attById = {};
  (Array.isArray(tos.attachments) ? tos.attachments : []).forEach((a) => {
    if (a?.id) attById[Number(a.id)] = a;
  });

  const period = String(tos.examPeriod || 'Midterm').trim();
  const effectiveFormat = (period === 'Finals' && ['written', 'output', 'mixed'].includes(tos.assessmentFormat))
    ? tos.assessmentFormat
    : 'written';
  const iloModes = tos.iloModes && typeof tos.iloModes === 'object' ? tos.iloModes : {};
  const outputSpec = tos.outputSpec && typeof tos.outputSpec === 'object' ? tos.outputSpec : {};
  const { semester, schoolYear } = splitTerm(tos);

  const writtenItemsAll = builderItems.filter((q) => (q.modeBucket || 'written') !== 'output' && q.itemType !== 'output_criterion');
  const outputCriteria = builderItems.filter((q) => q.modeBucket === 'output' || q.itemType === 'output_criterion');

  const grandTotal = builderItems.reduce((s, q) => s + (Number(q.points) || 0), 0);
  const answerKeyEntries = [];
  let qCounter = 0;

  let writtenHtml = '';
  if (effectiveFormat !== 'output') {
    for (const co of outcomes) {
      const coIlos = (co.ilos || []).filter((ilo) => getIloEffectiveMode(effectiveFormat, iloModes, ilo) === 'written');
      let coBodyHtml = '';

      for (const ilo of coIlos) {
        const iloItems = writtenItemsAll.filter((q) =>
          (q.co === co.co && q.ilo === ilo.id) ||
          (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId))
        );
        if (iloItems.length === 0) continue;

        const iloPts = iloItems.reduce((s, q) => s + (Number(q.points) || 0), 0);
        coBodyHtml += `<div class="ilo-heading"><span>${escapeHtml(ilo.id)}</span><span>${text(iloPts)} ${iloPts === 1 ? 'pt' : 'pts'}</span></div>`;

        const iloStartNum = qCounter;
        const itemNumById = new Map();
        iloItems.forEach((it, idx) => { itemNumById.set(String(it.id), iloStartNum + idx + 1); });

        iloItems.forEach((item) => {
          qCounter += 1;
          const d = item.details || {};
          const ptsNum = Number(item.points) || 0;
          const ptsTag = `<span class="q-pts">(${ptsNum} ${ptsNum === 1 ? 'pt' : 'pts'})</span>`;
          const keyLabel = `${qCounter}. (${co.co} ${ilo.id})`;

          if (isOpenEndedItemType(item.itemType)) {
            const scoringMethod = d.scoringMethod || 'analytic';
            const criteria = Array.isArray(d.criteria) ? d.criteria : [];
            const holisticLevels = Array.isArray(d.holisticLevels) ? d.holisticLevels : [];
            const instAtt = d.instructionAttachmentId ? attById[Number(d.instructionAttachmentId)] : null;
            const rubricAtt = d.rubricAttachmentId ? attById[Number(d.rubricAttachmentId)] : null;
            const refItemNum = d.rubricRef ? (itemNumById.get(String(d.rubricRef)) || null) : null;

            let block = `<div class="q-block">`;
            block += `<div class="q-stem"><b>${qCounter}.</b> ${d.title ? `<b>${escapeHtml(d.title)}</b> ` : ''}${ptsTag}</div>`;
            if (d.instructionMode === 'file') {
              block += `<div class="q-meta"><b>Instructions File:</b> ${escapeHtml(instAtt?.filename || 'Attached file')}</div>`;
              if (item.instruction) block += `<div class="q-instructions">${escapeMultiline(item.instruction)}</div>`;
            } else if (item.instruction) {
              block += `<div class="q-instructions">${escapeMultiline(item.instruction)}</div>`;
            }

            if (refItemNum) {
              block += `<div class="q-meta"><i>Scoring Rubric: Same as Item ${refItemNum}</i></div>`;
            } else if (scoringMethod === 'analytic' && criteria.length > 0) {
              const hasDescriptors = criteria.some((c) => Array.isArray(c.levels) && c.levels.some((l) => (l?.desc || '').trim()));
              if (hasDescriptors) {
                const rawSc = Number(d.scaleLevels) || Number(d.scaleCount) || criteria.find((c) => Array.isArray(c.levels) && c.levels.length)?.levels.length || 3;
                const sc = [3, 4, 5].includes(rawSc) ? rawSc : 3;
                const headers = resolveScaleHeaders(criteria, sc, d.scaleHeaderLabels);
                block += `<table class="comp-table"><thead><tr><th>Criterion</th><th class="c">Pts</th>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>`;
                criteria.forEach((c) => {
                  const lvls = normalizeCriteriaLevels(c.levels, sc, headers);
                  const bands = getRubricPointBandList(c.points, sc);
                  block += `<tr><td><b>${escapeHtml(c.name || '')}</b>${c.description ? `<br/>${escapeHtml(c.description)}` : ''}</td><td class="c">${text(c.points)}</td>${lvls.map((lv, hi) => `<td>${bands[hi] ? `<div><b>${escapeHtml(bands[hi])}</b></div>` : ''}${escapeHtml(lv?.desc || '')}</td>`).join('')}</tr>`;
                });
                block += `</tbody></table>`;
              } else {
                block += `<table class="comp-table"><thead><tr><th style="width:30%">Criterion</th><th>Description</th><th class="c" style="width:12%">Pts</th></tr></thead><tbody>`;
                criteria.forEach((c) => {
                  block += `<tr><td><b>${escapeHtml(c.name || '')}</b></td><td>${escapeHtml(c.description || '')}</td><td class="c">${text(c.points)}</td></tr>`;
                });
                block += `</tbody></table>`;
              }
            } else if (scoringMethod === 'holistic' && holisticLevels.length > 0) {
              block += `<table class="comp-table"><thead><tr><th style="width:22%">Level</th><th class="c" style="width:12%">Pts</th><th>Description</th></tr></thead><tbody>`;
              holisticLevels.forEach((lv) => {
                block += `<tr><td><b>${escapeHtml(lv.label || '')}</b></td><td class="c">${text(lv.points)}</td><td>${escapeHtml(lv.desc || '')}</td></tr>`;
              });
              block += `</tbody></table>`;
            } else if (scoringMethod === 'rubric_file') {
              block += `<div class="q-meta"><b>Rubric File:</b> ${escapeHtml(rubricAtt?.filename || 'Attached rubric file')}</div>`;
            } else if (scoringMethod === 'points_guide' && d.answerGuide) {
              answerKeyEntries.push(`<b>${escapeHtml(keyLabel)} Guide:</b> ${escapeMultiline(d.answerGuide)}`);
            }
            block += `</div>`;
            coBodyHtml += block;
            return;
          }

          const iType = OBJECTIVE_ITEM_TYPES.some((t) => t.value === item.itemType) ? item.itemType : 'multiple_choice';
          let block = `<div class="q-block">`;

          if (iType === 'multiple_choice') {
            const rawChoices = Array.isArray(d.choices) ? d.choices : [];
            const origKey = String(d.answerKey || '').toUpperCase();
            const origKeyIdx = INSTRUMENT_LETTERS.indexOf(origKey);
            const choices = [];
            let remappedKey = '';
            rawChoices.forEach((ch, idx) => {
              if (String(ch || '').trim()) {
                const newIdx = choices.length;
                choices.push(ch);
                if (idx === origKeyIdx) remappedKey = INSTRUMENT_LETTERS[newIdx] || String(newIdx + 1);
              }
            });
            const finalKey = remappedKey || (origKeyIdx === -1 ? origKey : '');
            block += `<div class="q-stem"><b>${qCounter}.</b> ${escapeMultiline(item.instruction || '')} ${ptsTag}</div>`;
            if (choices.length > 0) {
              block += `<ul class="q-choices">${choices.map((c, ci) => `<li><b>${INSTRUMENT_LETTERS[ci] || (ci + 1)}.</b> ${escapeHtml(c)}</li>`).join('')}</ul>`;
            }
            if (finalKey) answerKeyEntries.push(`<b>${escapeHtml(keyLabel)}:</b> ${escapeHtml(finalKey)}`);
          } else if (iType === 'true_false') {
            block += `<div class="q-stem"><b>${qCounter}.</b> ________ ${escapeMultiline(item.instruction || '')} ${ptsTag}</div>`;
            if (d.answerKey) {
              const corr = d.tfModified && d.answerKey === 'False' && d.correction ? ` (Correction: ${escapeHtml(d.correction)})` : '';
              answerKeyEntries.push(`<b>${escapeHtml(keyLabel)}:</b> ${escapeHtml(d.answerKey)}${corr}`);
            }
          } else if (iType === 'identification') {
            block += `<div class="q-stem"><b>${qCounter}.</b> ${escapeMultiline(item.instruction || '')} ${ptsTag}</div>`;
            const acc = Array.isArray(d.acceptedAnswers) ? d.acceptedAnswers.filter(Boolean) : [];
            const ansTxt = acc.length > 0 ? acc.join(' / ') : (d.answerKey || '');
            if (ansTxt) answerKeyEntries.push(`<b>${escapeHtml(keyLabel)}:</b> ${escapeHtml(ansTxt)}`);
          } else if (iType === 'matching') {
            const pairs = Array.isArray(d.pairs) ? d.pairs.filter((p) => p?.prompt || p?.answer) : [];
            const distractors = Array.isArray(d.distractors) ? d.distractors.filter(Boolean) : [];
            const taggedColB = [
              ...pairs.map((p, idx) => ({ text: p.answer || '', pairIdx: idx })),
              ...distractors.map((txt) => ({ text: txt, pairIdx: -1 }))
            ];
            // Deterministically shuffle Column B so printable exams aren't trivially 1-A, 2-B, 3-C...
            if (taggedColB.length >= 2) {
              let seed = 2166136261;
              const seedStr = `${item.id || ''}|${item.instruction || ''}|${taggedColB.map((x) => x.text).join('|')}`;
              for (let si = 0; si < seedStr.length; si++) {
                seed ^= seedStr.charCodeAt(si);
                seed = Math.imul(seed, 16777619);
              }
              for (let si = taggedColB.length - 1; si > 0; si--) {
                seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
                const sj = seed % (si + 1);
                const tmp = taggedColB[si];
                taggedColB[si] = taggedColB[sj];
                taggedColB[sj] = tmp;
              }
              // Guarantee it isn't left in exact identity order when >= 2 pairs exist
              const stillIdentity = pairs.length >= 2 && pairs.every((_, pi) => taggedColB[pi]?.pairIdx === pi);
              if (stillIdentity) {
                const first = taggedColB.shift();
                taggedColB.push(first);
              }
            }
            block += `<div class="q-stem"><b>${qCounter}.</b> ${escapeMultiline(item.instruction || 'Match Column A with Column B.')} ${ptsTag}</div>`;
            const maxRows = Math.max(pairs.length, taggedColB.length);
            block += `<table class="comp-table"><thead><tr><th style="width:50%">Column A</th><th style="width:50%">Column B</th></tr></thead><tbody>`;
            for (let r = 0; r < maxRows; r++) {
              const left = pairs[r] ? `${r + 1}. ${escapeHtml(pairs[r].prompt || '')}` : '';
              const right = taggedColB[r] ? `${INSTRUMENT_LETTERS[r] || r + 1}. ${escapeHtml(taggedColB[r].text)}` : '';
              block += `<tr><td>${left}</td><td>${right}</td></tr>`;
            }
            block += `</tbody></table>`;
            if (pairs.length > 0) {
              const mapStr = pairs.map((_, pi) => {
                const foundIdx = taggedColB.findIndex((b) => b.pairIdx === pi);
                const letter = foundIdx >= 0 ? (INSTRUMENT_LETTERS[foundIdx] || (foundIdx + 1)) : '?';
                return `${pi + 1}-${letter}`;
              }).join(', ');
              answerKeyEntries.push(`<b>${escapeHtml(keyLabel)} (Matching):</b> ${escapeHtml(mapStr)}`);
            }
          } else if (iType === 'enumeration') {
            const answers = Array.isArray(d.answers) ? d.answers.filter(Boolean) : [];
            block += `<div class="q-stem"><b>${qCounter}.</b> ${escapeMultiline(item.instruction || '')} ${ptsTag}</div>`;
            block += `<div class="q-meta">(${answers.length} required${d.anyOrder !== false ? ' · any order' : ' · in order'})</div>`;
            if (answers.length > 0) {
              answerKeyEntries.push(`<b>${escapeHtml(keyLabel)} (Enumeration):</b> ${escapeHtml(answers.join('; '))}`);
            }
          }

          block += `</div>`;
          coBodyHtml += block;
        });
      }

      if (coBodyHtml) {
        writtenHtml += `<div class="co-heading">${escapeHtml(co.co)}</div>${coBodyHtml}`;
      }
    }
  }

  let outputHtml = '';
  if (effectiveFormat !== 'written' && outputCriteria.length > 0) {
    const outTotal = outputCriteria.reduce((s, c) => s + (Number(c.points) || 0), 0);
    const instAtt = outputSpec.instructionAttachmentId ? attById[Number(outputSpec.instructionAttachmentId)] : null;
    const rubricAtt = outputSpec.rubricAttachmentId ? attById[Number(outputSpec.rubricAttachmentId)] : null;
    const hasMatrix = outputSpec.scaleEnabled !== false && outputCriteria.some((c) => Array.isArray(c.details?.levels) && c.details.levels.some((l) => (l?.desc || '').trim()));

    outputHtml += `<div class="part-heading">${effectiveFormat === 'mixed' ? 'Part II: Performance / Output' : 'Performance / Output'} (${text(outTotal)} pts)</div>`;
    if (outputSpec.title) {
      outputHtml += `<div class="q-task-title">${escapeHtml(outputSpec.title)}</div>`;
    }
    if (outputSpec.instructionMode === 'file') {
      outputHtml += `<div class="q-meta" style="margin-left:0"><b>Instructions File:</b> ${escapeHtml(instAtt?.filename || 'Attached file')}</div>`;
      if (outputSpec.instructions) outputHtml += `<div class="q-instructions">${escapeMultiline(outputSpec.instructions)}</div>`;
    } else if (outputSpec.instructions) {
      outputHtml += `<div class="q-instructions">${escapeMultiline(outputSpec.instructions)}</div>`;
    }
    if (rubricAtt) {
      outputHtml += `<div class="q-meta" style="margin-left:0"><b>Scoring Rubric File:</b> ${escapeHtml(rubricAtt.filename || 'Attached rubric file')}</div>`;
    }

    if (hasMatrix) {
      const rawOutSc = Number(outputSpec.scaleLevels) || outputCriteria.find((c) => Array.isArray(c.details?.levels) && c.details.levels.length)?.details.levels.length || 3;
      const outSc = [3, 4, 5].includes(rawOutSc) ? rawOutSc : 3;
      const headers = resolveScaleHeaders(outputCriteria.map((c) => c.details || {}), outSc, outputSpec.scaleHeaderLabels);
      outputHtml += `<table class="comp-table"><thead><tr><th>Criterion</th><th class="c">CO · ILO</th><th class="c">Pts</th>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>`;
      outputCriteria.forEach((c) => {
        const d = c.details || {};
        const lvls = normalizeCriteriaLevels(d.levels, outSc, headers);
        const bands = getRubricPointBandList(c.points, outSc);
        outputHtml += `<tr><td><b>${escapeHtml(d.criterionName || c.instruction || '')}</b>${d.description ? `<br/>${escapeHtml(d.description)}` : ''}</td><td class="c">${escapeHtml(c.co || '')} ${escapeHtml(c.ilo || '')}</td><td class="c">${text(c.points)}</td>${lvls.map((lv, hi) => `<td>${bands[hi] ? `<div><b>${escapeHtml(bands[hi])}</b></div>` : ''}${escapeHtml(lv?.desc || '')}</td>`).join('')}</tr>`;
      });
      outputHtml += `</tbody></table>`;
    } else {
      outputHtml += `<table class="comp-table"><thead><tr><th style="width:28%">Criterion</th><th>What is Assessed</th><th class="c" style="width:14%">CO · ILO</th><th class="c" style="width:10%">Pts</th></tr></thead><tbody>`;
      outputCriteria.forEach((c) => {
        const d = c.details || {};
        outputHtml += `<tr><td><b>${escapeHtml(d.criterionName || c.instruction || '')}</b></td><td>${escapeHtml(d.description || '')}</td><td class="c">${escapeHtml(c.co || '')} ${escapeHtml(c.ilo || '')}</td><td class="c">${text(c.points)}</td></tr>`;
      });
      outputHtml += `</tbody></table>`;
    }
  }

  const partsBody = effectiveFormat === 'mixed' && writtenHtml
    ? `<div class="part-heading">Part I: Written Exam</div>${writtenHtml}${outputHtml}`
    : `${writtenHtml}${outputHtml}`;

  const answerKeyHtml = answerKeyEntries.length > 0
    ? `<div class="answer-key">
        <div class="answer-key-title">Answer Key &amp; Grading Guide</div>
        <ul class="answer-key-list" style="list-style:none;padding-left:0">${answerKeyEntries.map((entry) => `<li>${entry}</li>`).join('')}</ul>
      </div>`
    : '';

  const courseLine = [tos.courseCode, tos.courseName].filter(Boolean).join(' — ');
  const metaParts = [
    `${period} Assessment Compilation`,
    semester,
    schoolYear ? `SY ${schoolYear}` : '',
    `Total: ${grandTotal} pts`
  ].filter(Boolean);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(docTitle(tos, 'Assessment Compilation'))}</title>
  <style>${COMPILATION_CSS}</style>
</head>
<body data-paginated="1">
  <div class="comp-root">
    <div class="comp-header">
      <h1 class="comp-title">${escapeHtml(courseLine || 'Assessment Compilation')}</h1>
      <div class="comp-sub">${metaParts.map((m) => `<span>${escapeHtml(m)}</span>`).join('<span>&middot;</span>')}</div>
    </div>
    ${partsBody || '<p>No in-app assessment items available.</p>'}
    ${answerKeyHtml}
  </div>
</body>
</html>`;
}
