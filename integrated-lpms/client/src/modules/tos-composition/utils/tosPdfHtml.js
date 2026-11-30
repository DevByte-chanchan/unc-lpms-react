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
import { classifyAssessmentTool, OBJECTIVE_ITEM_TYPES, isObjectiveItemType } from './assessmentTool.js';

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
      <div class="dright"><span class="lbl">School Year</span>${detail(schoolYear)}</div>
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

// Column widths from the form's table grid (twips): 3645, 1470, 1020, 1260, 6 × 1410 (of 15855).
const REPORT_COLS = [3645, 1470, 1020, 1260, 1410, 1410, 1410, 1410, 1410, 1410];
const colgroup = (cols) => {
  const sum = cols.reduce((s, w) => s + w, 0);
  return '<colgroup>' + cols.map((w) => `<col style="width:${((w / sum) * 100).toFixed(3)}%">`).join('') + '</colgroup>';
};

const REPORT_CSS = FORM_CSS + `
  table.tos-table { font-size: 9.5pt; }
  table.tos-table th, table.tos-table td { padding: 0.45mm 1.1mm; line-height: 1.18; }
  table.tos-table tr.co-row td { background: #DEEAF6; }
  .sig-block { display: flex; gap: 20mm; margin-top: 2.5mm; font-size: 9.5pt; page-break-inside: avoid; break-inside: avoid; }
  .sig { flex: 1; }
  .sig .name { font-weight: bold; text-transform: uppercase; margin-top: 2.5mm; min-height: 1.25em; }
  .sig .name.empty { border-bottom: 1px solid #000; width: 70mm; }
  .sig .caption { font-size: 9pt; }
  .sig .date { margin-top: 1.2mm; }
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

// ─────────────────────── Assessment Instrument (TQ & Rubrics) ───────────────────────

const INSTRUMENT_COLS = [1400, 9555, 1900, 3000];
const INSTRUMENT_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

const INSTRUMENT_CSS = REPORT_CSS + `
  table.inst-table { font-size: 9pt; }
  table.inst-table td { padding: 0.5mm 1.2mm; line-height: 1.22; }
  table.inst-table tr { page-break-inside: avoid; break-inside: avoid; }
  table.inst-table tr.ilo-band td { background: #F3F6FA; font-weight: bold; }
  table.inst-table tr.part-band td { background: #FAFAFC; }
  .part-title { font-weight: bold; font-size: 9.5pt; }
  .part-dir { font-style: italic; font-size: 9pt; color: #222; margin-top: 1px; }
  .inst-prompt { margin-top: 2px; font-weight: normal; font-style: italic; }
  .inst-choices { margin: 2px 0 0 12px; padding: 0; list-style: none; }
  .inst-choices li { margin: 1px 0; }
  .inst-meta { color: #333; font-size: 8.5pt; margin-top: 2px; }
  .match-grid { width: 100%; border-collapse: collapse; margin-top: 3px; font-size: 8.5pt; page-break-inside: avoid; break-inside: avoid; }
  .match-grid th, .match-grid td { border: 1px solid #999; padding: 1.5px 4px; vertical-align: top; }
  .match-grid th { background: #F3F4F6; font-weight: bold; text-align: left; }
  .sub-rubric { width: 100%; border-collapse: collapse; margin-top: 3px; font-size: 8pt; line-height: 1.18; page-break-inside: avoid; break-inside: avoid; }
  .sub-rubric tr { page-break-inside: avoid; break-inside: avoid; }
  .sub-rubric th, .sub-rubric td { border: 1px solid #888; padding: 1.5px 4px; vertical-align: top; }
  .sub-rubric th { background: #F3F4F6; font-weight: bold; text-align: left; }
  .answer-key-box { margin-top: 4mm; page-break-inside: avoid; break-inside: avoid; }
  .answer-key-title { font-weight: bold; font-size: 9.5pt; margin-bottom: 1.5mm; text-transform: uppercase; border-bottom: 1px solid #000; padding-bottom: 1mm; }
  .answer-key-list { margin: 0; padding-left: 16px; font-size: 8.5pt; line-height: 1.35; }
`;

export function buildAssessmentInstrumentHtml(tos, logoDataUrl, { formInfo } = {}) {
  const baseForm = formFor(formInfo);
  const form = {
    ...baseForm,
    lines: (baseForm.lines || []).map((line, idx) =>
      idx === 1 ? { ...line, text: 'ASSESSMENT INSTRUMENT (TEST QUESTIONNAIRE & RUBRICS)' } : line
    ),
  };
  const outcomes = Array.isArray(tos.outcomes) ? tos.outcomes : [];
  const allItems = Array.isArray(tos.questions || tos.items) ? (tos.questions || tos.items) : [];
  const builderItems = allItems.filter((q) => q && q.source === 'builder');
  const attById = {};
  (Array.isArray(tos.attachments) ? tos.attachments : []).forEach((a) => {
    if (a?.id) attById[Number(a.id)] = a;
  });

  const thead = `<thead>
    <tr>
      <th class="bold">Item / #</th>
      <th class="bold">Question / Task &amp; Scoring Details</th>
      <th class="bold">Points</th>
      <th class="bold">Bloom&apos;s Level</th>
    </tr>
  </thead>`;

  let body = '';
  let grandTotal = 0;
  const answerKeyEntries = [];

  for (const co of outcomes) {
    const coItems = builderItems.filter((q) => q.co === co.co);
    if (coItems.length === 0) continue;

    body += `<tr class="co-row keep-next">
      <td colspan="4" class="b">${escapeHtml(co.co)}${co.description ? ' &mdash; ' + escapeHtml(co.description) : ''}</td>
    </tr>`;

    for (const ilo of (co.ilos || [])) {
      const iloItems = builderItems.filter((q) =>
        (q.co === co.co && q.ilo === ilo.id) ||
        (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId))
      );
      if (iloItems.length === 0) continue;

      const toolInfo = classifyAssessmentTool(ilo.assessmentTool, ilo.id);
      const iloPts = iloItems.reduce((s, q) => s + (Number(q.points) || 0), 0);
      grandTotal += iloPts;

      const modeBadge = toolInfo.mode === 'mixed'
        ? 'Mixed Format'
        : toolInfo.mode === 'rubric'
          ? 'Task / Rubric'
          : 'Objective';

      body += `<tr class="ilo-band keep-next">
        <td colspan="2">
          ${escapeHtml(ilo.id)}: ${escapeHtml(ilo.description || '')} &nbsp; [${escapeHtml(toolInfo.toolName)}]
        </td>
        <td class="c b">${text(iloPts)}</td>
        <td class="c">${escapeHtml(modeBadge)}</td>
      </tr>`;

      const objItems = iloItems.filter((q) => isObjectiveItemType(q.itemType));
      const taskItems = iloItems.filter((q) => !isObjectiveItemType(q.itemType));

      objItems.forEach((item, idx) => {
        const iType = OBJECTIVE_ITEM_TYPES.some((t) => t.value === item.itemType) ? item.itemType : 'multiple_choice';
        const num = idx + 1;
        const d = item.details || {};
        const keyLabel = `${co.co} ${ilo.id} · Q${num}`;
        let contentHtml = '';

        if (iType === 'multiple_choice') {
          const choices = Array.isArray(d.choices) ? d.choices.filter(Boolean) : [];
          contentHtml += `<div>${escapeMultiline(item.instruction || '')}</div>`;
          if (choices.length > 0) {
            contentHtml += `<ul class="inst-choices">${choices.map((c, ci) => `<li><b>${INSTRUMENT_LETTERS[ci] || (ci + 1)}.</b> ${escapeHtml(c)}</li>`).join('')}</ul>`;
          }
          if (d.answerKey) answerKeyEntries.push(`<b>${escapeHtml(keyLabel)}:</b> ${escapeHtml(d.answerKey)}`);
        } else if (iType === 'true_false') {
          contentHtml += `<div>________ ${escapeMultiline(item.instruction || '')}</div>`;
          if (d.answerKey) {
            const corr = d.tfModified && d.answerKey === 'False' && d.correction ? ` (Correction: ${escapeHtml(d.correction)})` : '';
            answerKeyEntries.push(`<b>${escapeHtml(keyLabel)}:</b> ${escapeHtml(d.answerKey)}${corr}`);
          }
        } else if (iType === 'identification') {
          contentHtml += `<div>${escapeMultiline(item.instruction || '')}</div>`;
          const acc = Array.isArray(d.acceptedAnswers) ? d.acceptedAnswers.filter(Boolean) : [];
          const ansTxt = acc.length > 0 ? acc.join(' / ') : (d.answerKey || '');
          if (ansTxt) answerKeyEntries.push(`<b>${escapeHtml(keyLabel)}:</b> ${escapeHtml(ansTxt)}`);
        } else if (iType === 'matching') {
          const pairs = Array.isArray(d.pairs) ? d.pairs.filter((p) => p?.prompt || p?.answer) : [];
          const distractors = Array.isArray(d.distractors) ? d.distractors.filter(Boolean) : [];
          const colB = [...pairs.map((p) => p.answer), ...distractors];
          if (item.instruction) contentHtml += `<div>${escapeMultiline(item.instruction)}</div>`;
          const maxRows = Math.max(pairs.length, colB.length);
          contentHtml += `<table class="match-grid"><thead><tr><th style="width:50%">Column A</th><th style="width:50%">Column B</th></tr></thead><tbody>`;
          for (let r = 0; r < maxRows; r++) {
            const left = pairs[r] ? `${r + 1}. ${escapeHtml(pairs[r].prompt || '')}` : '';
            const right = colB[r] ? `${INSTRUMENT_LETTERS[r] || r + 1}. ${escapeHtml(colB[r])}` : '';
            contentHtml += `<tr><td>${left}</td><td>${right}</td></tr>`;
          }
          contentHtml += `</tbody></table>`;
          if (pairs.length > 0) {
            const mapStr = pairs.map((_, pi) => `${pi + 1}-${INSTRUMENT_LETTERS[pi] || pi + 1}`).join(', ');
            answerKeyEntries.push(`<b>${escapeHtml(keyLabel)} (Matching):</b> ${escapeHtml(mapStr)}`);
          }
        } else if (iType === 'enumeration') {
          const answers = Array.isArray(d.answers) ? d.answers.filter(Boolean) : [];
          contentHtml += `<div>${escapeMultiline(item.instruction || '')}</div>`;
          contentHtml += `<div class="inst-meta">(${answers.length} required ${d.anyOrder !== false ? '· any order' : '· in order'} · ${text(d.pointsPerAnswer || 1)} pt each)</div>`;
          if (answers.length > 0) {
            answerKeyEntries.push(`<b>${escapeHtml(keyLabel)} (Enumeration):</b> ${escapeHtml(answers.join('; '))}`);
          }
        }

        body += `<tr>
          <td class="c">${num}</td>
          <td>${contentHtml}</td>
          <td class="c">${text(item.points)}</td>
          <td class="c">${escapeHtml(item.cognitiveLevel || '')}</td>
        </tr>`;
      });

      // Non-Objective Tasks
      taskItems.forEach((item, tIdx) => {
        const d = item.details || {};
        const scoringMethod = d.scoringMethod || 'analytic';
        const criteria = Array.isArray(d.criteria) ? d.criteria : [];
        const holisticLevels = Array.isArray(d.holisticLevels) ? d.holisticLevels : [];
        const instAtt = d.instructionAttachmentId ? attById[Number(d.instructionAttachmentId)] : null;
        const rubricAtt = d.rubricAttachmentId ? attById[Number(d.rubricAttachmentId)] : null;
        const refTaskIdx = d.rubricRef ? taskItems.findIndex((t) => String(t.id) === String(d.rubricRef)) : -1;

        let contentHtml = '';
        if (d.title) contentHtml += `<div><b>${escapeHtml(d.title)}</b></div>`;

        if (d.instructionMode === 'file') {
          contentHtml += `<div class="inst-meta"><b>Instructions File:</b> ${escapeHtml(instAtt?.filename || 'Attached file')}</div>`;
          if (item.instruction) contentHtml += `<div>${escapeMultiline(item.instruction)}</div>`;
        } else {
          contentHtml += `<div>${escapeMultiline(item.instruction || '')}</div>`;
        }

        if (refTaskIdx >= 0) {
          contentHtml += `<div class="inst-meta"><b>Scoring Rubric:</b> Shared with Task ${refTaskIdx + 1}</div>`;
        } else if (scoringMethod === 'analytic' && criteria.length > 0) {
          const hasDescriptors = criteria.some((c) => Array.isArray(c.levels) && c.levels.some((l) => (l?.desc || '').trim()));
          if (hasDescriptors && Array.isArray(criteria[0]?.levels) && criteria[0].levels.length > 0) {
            const headers = criteria[0].levels.map((l) => l.label);
            contentHtml += `<table class="sub-rubric"><thead><tr><th>Criterion</th><th>Pts</th>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>`;
            criteria.forEach((c) => {
              const lvls = Array.isArray(c.levels) ? c.levels : [];
              contentHtml += `<tr><td><b>${escapeHtml(c.name || '')}</b>${c.description ? `<br/><span>${escapeHtml(c.description)}</span>` : ''}</td><td class="c">${text(c.points)}</td>${headers.map((h, hi) => `<td>${escapeHtml(lvls[hi]?.desc || '')}</td>`).join('')}</tr>`;
            });
            contentHtml += `</tbody></table>`;
          } else {
            contentHtml += `<table class="sub-rubric"><thead><tr><th style="width:32%">Criterion</th><th>What is assessed</th><th style="width:12%">Pts</th></tr></thead><tbody>`;
            criteria.forEach((c) => {
              contentHtml += `<tr><td><b>${escapeHtml(c.name || '')}</b></td><td>${escapeHtml(c.description || '')}</td><td class="c">${text(c.points)}</td></tr>`;
            });
            contentHtml += `</tbody></table>`;
          }
        } else if (scoringMethod === 'holistic' && holisticLevels.length > 0) {
          contentHtml += `<table class="sub-rubric"><thead><tr><th style="width:22%">Level</th><th style="width:12%">Pts</th><th>Performance Description</th></tr></thead><tbody>`;
          holisticLevels.forEach((lv) => {
            contentHtml += `<tr><td><b>${escapeHtml(lv.label || '')}</b></td><td class="c">${text(lv.points)}</td><td>${escapeHtml(lv.desc || '')}</td></tr>`;
          });
          contentHtml += `</tbody></table>`;
        } else if (scoringMethod === 'rubric_file') {
          contentHtml += `<div class="inst-meta"><b>Scoring Rubric File:</b> ${escapeHtml(rubricAtt?.filename || 'Attached rubric file')}</div>`;
        } else if (scoringMethod === 'points_guide') {
          contentHtml += `<div class="inst-meta"><b>Scoring:</b> ${text(item.points)} pts (Points + Answer Guide)</div>`;
          if (d.answerGuide) {
            answerKeyEntries.push(`<b>${escapeHtml(`${co.co} ${ilo.id} · Task ${tIdx + 1}`)} (Guide):</b><br/>${escapeMultiline(d.answerGuide)}`);
          }
        }

        body += `<tr>
          <td class="c">Task ${tIdx + 1}</td>
          <td>${contentHtml}</td>
          <td class="c">${text(item.points)}</td>
          <td class="c">${escapeHtml(item.cognitiveLevel || '')}</td>
        </tr>`;
      });
    }
  }

  body += `<tr class="total-row">
    <td colspan="2" class="r b">Total In-App Assessment Points</td>
    <td class="c b">${text(grandTotal)}</td>
    <td></td>
  </tr>`;

  const answerKeyHtml = answerKeyEntries.length > 0
    ? `<div class="answer-key-box">
        <div class="answer-key-title">Answer Key &amp; Grading Guide (Instructor Reference)</div>
        <ol class="answer-key-list">${answerKeyEntries.map((entry) => `<li>${entry}</li>`).join('')}</ol>
      </div>`
    : '';

  return docHead(docTitle(tos, 'Assessment Instrument'), INSTRUMENT_CSS)
    + flowPage(logoDataUrl, form, {
      firstOnly: detailsLines(tos),
      table: `<table class="flow-table form-table inst-table">${colgroup(INSTRUMENT_COLS)}${thead}<tbody>${body}</tbody></table>`,
      tail: answerKeyHtml + signatureBlock(tos.signatories),
    })
    + docFoot;
}
