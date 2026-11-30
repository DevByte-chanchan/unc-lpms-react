import fs from 'fs';

/**
 * Zero-dependency PDF 1.4 generator using built-in Helvetica / Helvetica-Bold fonts.
 * Produces crisp, multi-page, text-selectable PDFs readable by both browsers and Gemini.
 */

function escapePdfText(str = '') {
    return String(str || '')
        .replace(/[^\x20-\x7E]/g, (ch) => {
            const map = { '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '•': '*', '…': '...', '·': '-', '×': 'x' };
            return map[ch] || ' ';
        })
        .replace(/\\/g, '\\\\')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)');
}

function wrapText(text, maxChars = 84) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [''];
    const words = clean.split(' ');
    const lines = [];
    let current = '';
    for (const w of words) {
        if (!current) {
            current = w;
        } else if (current.length + 1 + w.length <= maxChars) {
            current += ' ' + w;
        } else {
            lines.push(current);
            current = w;
        }
    }
    if (current) lines.push(current);
    return lines;
}

/**
 * lines: Array<{ text: string, bold?: boolean, size?: number, gapAfter?: number, indent?: number }>
 */
export function buildPdfBuffer(lines = []) {
    const PAGE_W = 612;
    const PAGE_H = 792;
    const MARGIN_X = 50;
    const TOP_Y = 742;
    const BOTTOM_Y = 56;

    const pages = [];
    let ops = [];
    let y = TOP_Y;

    const flushPage = () => {
        if (ops.length > 0) {
            pages.push(ops.join('\n'));
            ops = [];
        }
        y = TOP_Y;
    };

    for (const entry of lines) {
        if (entry.rule) {
            if (y - 12 < BOTTOM_Y) flushPage();
            ops.push(`0.82 0.84 0.86 RG 0.6 w ${MARGIN_X} ${y} m ${PAGE_W - MARGIN_X} ${y} l S 0 0 0 RG`);
            y -= (entry.gapAfter ?? 12);
            continue;
        }

        const size = entry.size || 10;
        const font = entry.bold ? 'F2' : 'F1';
        const indent = entry.indent || 0;
        const lineHeight = Math.round(size * 1.42);
        const maxChars = Math.max(35, Math.floor((PAGE_W - MARGIN_X * 2 - indent) / (size * 0.53)));
        const wrapped = wrapText(entry.text, maxChars);

        for (const wLine of wrapped) {
            if (y - lineHeight < BOTTOM_Y) flushPage();
            ops.push(`BT /${font} ${size} Tf ${MARGIN_X + indent} ${y} Td (${escapePdfText(wLine)}) Tj ET`);
            y -= lineHeight;
        }
        if (entry.gapAfter) y -= entry.gapAfter;
    }
    if (ops.length > 0 || pages.length === 0) {
        pages.push(ops.join('\n'));
    }

    // Assemble PDF objects with exact byte offsets
    const objects = [];
    const addObj = (body) => {
        objects.push(body);
        return objects.length; // 1-based object number
    };

    const catalogId = addObj(''); // 1
    const pagesId = addObj('');   // 2
    const f1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');       // 3
    const f2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');  // 4

    const pageIds = [];
    for (let p = 0; p < pages.length; p++) {
        const footerOp = `\nBT /F1 8 Tf ${MARGIN_X} 32 Td (University of Nueva Caceres - Table of Specifications Assessment Document   |   Page ${p + 1} of ${pages.length}) Tj ET`;
        const stream = pages[p] + footerOp;
        const streamBytes = Buffer.byteLength(stream, 'utf-8');
        const contentId = addObj(`<< /Length ${streamBytes} >>\nstream\n${stream}\nendstream`);
        const pageId = addObj(
            `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R >> >> /Contents ${contentId} 0 R >>`
        );
        pageIds.push(pageId);
    }

    objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

    const chunks = ['%PDF-1.4\n'];
    let offset = Buffer.byteLength(chunks[0], 'utf-8');
    const offsets = [0];

    for (let i = 0; i < objects.length; i++) {
        offsets.push(offset);
        const part = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
        chunks.push(part);
        offset += Buffer.byteLength(part, 'utf-8');
    }

    const xrefStart = offset;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
        xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    const trailer = `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
    chunks.push(xref, trailer);

    return Buffer.from(chunks.join(''), 'utf-8');
}

function extractTopicTitles(topicsRaw) {
    try {
        const parsed = typeof topicsRaw === 'string' ? JSON.parse(topicsRaw) : topicsRaw;
        if (!Array.isArray(parsed)) return [];
        return parsed.map(t => (typeof t === 'string' ? t : (t?.title || ''))).filter(Boolean);
    } catch {
        return [];
    }
}

function distributeInt(total, parts) {
    const n = Math.max(1, parts);
    const base = Math.max(1, Math.floor(total / n));
    const arr = Array.from({ length: n }, () => base);
    let rem = total - base * n;
    let i = 0;
    while (rem > 0) {
        arr[i % n] += 1;
        rem -= 1;
        i += 1;
    }
    return arr;
}

/**
 * Generates a realistic, Bloom's-aligned, COAEP-aligned PDF assessment document on disk.
 * - type === 'objective' (ILO1): Multiple Choice, Identification, and True/False items (Remembering & Understanding) + Answer Key.
 * - type === 'non-objective' (ILO2 / ILO3): Task Prompts + Structured Scoring Rubrics matching Applying/Analyzing or Evaluating/Creating.
 */
export function writeAssessmentPdf(filepath, {
    courseCode,
    courseName,
    co,
    coDescription,
    iloNumber,
    iloDescription,
    assessmentTool,
    topicsRaw,
    type,
    rowsToCreate = []
}) {
    const topics = extractTopicTitles(topicsRaw);
    const t1 = topics[0] || courseName;
    const t2 = topics[1] || topics[0] || courseName;
    const t3 = topics[2] || t1;
    const totalPoints = rowsToCreate.reduce((s, r) => s + (Number(r.points) || 0), 0);
    const levelList = rowsToCreate.map(r => r.cognitiveLevel).filter(Boolean).join(', ');

    const lines = [
        { text: 'UNIVERSITY OF NUEVA CACERES', bold: true, size: 13 },
        { text: `MIDTERM ASSESSMENT - ${type === 'objective' ? 'OBJECTIVE TEST QUESTIONNAIRE' : 'NON-OBJECTIVE TASK & SCORING RUBRIC'}`, bold: true, size: 11, gapAfter: 6 },
        { rule: true, gapAfter: 8 },
        { text: `Course: ${courseCode} - ${courseName}`, bold: true, size: 10 },
        { text: `Course Outcome (${co}): ${coDescription}`, size: 9.5 },
        { text: `Intended Learning Outcome (ILO${iloNumber}): ${iloDescription}`, size: 9.5 },
        { text: `COAEP Assessment Tool: ${assessmentTool}   |   Cognitive Levels: ${levelList}   |   Total Points: ${totalPoints} pts`, bold: true, size: 9.5, gapAfter: 8 },
        { rule: true, gapAfter: 10 }
    ];

    if (type === 'objective') {
        const answerKeys = [];
        let qNum = 1;

        rowsToCreate.forEach((row, idx) => {
            const pts = Number(row.points) || 1;
            const lvl = row.cognitiveLevel || (idx === 0 ? 'Remembering' : 'Understanding');
            lines.push({
                text: `${row.ref} (${pts} pt${pts === 1 ? '' : 's'} - ${lvl})`,
                bold: true,
                size: 10.5,
                gapAfter: 4
            });
            lines.push({
                text: lvl === 'Remembering'
                    ? 'Directions: Choose the letter of the best answer or provide the exact term requested.'
                    : 'Directions: Read each statement carefully and select the option that best explains the concept.',
                size: 9,
                gapAfter: 6
            });

            const qCount = Math.max(1, pts);
            for (let i = 0; i < qCount; i++) {
                const topicFocus = [t1, t2, t3][(idx + i) % 3];
                if (lvl === 'Remembering') {
                    if (i % 2 === 0) {
                        lines.push({
                            text: `${qNum}. [1 pt | Remembering] Which statement accurately identifies the core definition of ${topicFocus} in ${courseName}?`,
                            bold: true,
                            size: 9.5
                        });
                        lines.push({ text: `A. The foundational principles and terminology of ${topicFocus} required to achieve ILO${iloNumber}.`, size: 9.5, indent: 14 });
                        lines.push({ text: `B. An unrelated legacy hardware routine no longer covered in ${courseCode}.`, size: 9.5, indent: 14 });
                        lines.push({ text: `C. A purely decorative convention with no technical impact on ${courseName}.`, size: 9.5, indent: 14 });
                        lines.push({ text: `D. A manual administrative checklist outside the scope of ${co}.`, size: 9.5, indent: 14, gapAfter: 6 });
                        answerKeys.push(`Q${qNum}: A`);
                    } else {
                        lines.push({
                            text: `${qNum}. [1 pt | Remembering - Identification] Name the core concept in ${courseName} that establishes the foundational rules of ${topicFocus}.`,
                            bold: true,
                            size: 9.5,
                            gapAfter: 6
                        });
                        answerKeys.push(`Q${qNum}: ${topicFocus}`);
                    }
                } else {
                    if (i % 2 === 0) {
                        lines.push({
                            text: `${qNum}. [1 pt | Understanding] Why is ${topicFocus} important when demonstrating "${iloDescription}"?`,
                            bold: true,
                            size: 9.5
                        });
                        lines.push({ text: `A. It bypasses all structured principles taught in ${co}.`, size: 9.5, indent: 14 });
                        lines.push({ text: `B. It explains how core concepts in ${topicFocus} interact to produce reliable outcomes in ${courseName}.`, size: 9.5, indent: 14 });
                        lines.push({ text: `C. It replaces the need to verify accuracy or consistency.`, size: 9.5, indent: 14 });
                        lines.push({ text: `D. It applies exclusively to non-technical documentation.`, size: 9.5, indent: 14, gapAfter: 6 });
                        answerKeys.push(`Q${qNum}: B`);
                    } else {
                        lines.push({
                            text: `${qNum}. [1 pt | Understanding - True or False] Understanding the relationship between ${t1} and ${t2} helps explain key trade-offs in ${courseName}. (True / False)`,
                            bold: true,
                            size: 9.5,
                            gapAfter: 6
                        });
                        answerKeys.push(`Q${qNum}: True`);
                    }
                }
                qNum += 1;
            }
            lines.push({ text: '', size: 4 });
        });

        lines.push({ rule: true, gapAfter: 6 });
        lines.push({ text: `ANSWER KEY: ${answerKeys.join('   |   ')}`, bold: true, size: 9 });
    } else {
        // Non-Objective Assessment (ILO2 Applying/Analyzing or ILO3 Evaluating/Creating)
        rowsToCreate.forEach((row, idx) => {
            const pts = Number(row.points) || 5;
            const lvl = row.cognitiveLevel || (iloNumber === 2 ? (idx === 0 ? 'Applying' : 'Analyzing') : (idx === 0 ? 'Evaluating' : 'Creating'));
            const topicFocus = [t1, t2, t3][idx % 3];

            lines.push({
                text: `TASK ${idx + 1}: ${row.ref} (${pts} pts - ${lvl})`,
                bold: true,
                size: 10.5,
                gapAfter: 4
            });

            let promptText = '';
            if (lvl === 'Applying') {
                promptText = `Task Instructions: Apply the principles of ${topicFocus} in ${courseName} to solve a realistic scenario aligned with ILO${iloNumber} (${iloDescription}). Submit a complete working output demonstrating step-by-step execution.`;
            } else if (lvl === 'Analyzing') {
                promptText = `Task Instructions: Analyze a given ${courseName} scenario involving ${topicFocus}. Break down the components, diagnose key constraints or defects, and contrast alternative approaches aligned with ILO${iloNumber} (${iloDescription}).`;
            } else if (lvl === 'Evaluating') {
                promptText = `Task Instructions: Critically evaluate two competing ${courseName} solutions involving ${topicFocus}. Audit each option against course standards, justify trade-offs, and defend your recommended approach aligned with ILO${iloNumber} (${iloDescription}).`;
            } else {
                promptText = `Task Instructions: Design and create an original ${courseName} artifact integrating ${t1} and ${t2} that satisfies the requirements of ILO${iloNumber} (${iloDescription}). Document your design rationale clearly.`;
            }

            lines.push({ text: promptText, size: 9.5, gapAfter: 6 });
            lines.push({ text: `Scoring Rubric (${assessmentTool} - Total: ${pts} pts):`, bold: true, size: 9.5, gapAfter: 3 });

            const critCount = pts >= 8 ? 3 : 2;
            const critPts = distributeInt(pts, critCount);
            const critSpecs = lvl === 'Applying' || lvl === 'Analyzing'
                ? [
                    { name: 'Technical Application & Accuracy', desc: `Accurately applies ${topicFocus} methods with correct execution and zero critical errors.` },
                    { name: 'Analytical Depth & Justification', desc: `Clearly examines constraints, edge cases, and reasoning tied to ${iloDescription}.` },
                    { name: 'Completeness & Organization', desc: 'Deliverable is complete, clearly structured, and adheres to course standards.' }
                ]
                : [
                    { name: 'Evaluation Rigor / Design Synthesis', desc: `Demonstrates high-order ${lvl.toLowerCase()} aligned directly with ILO${iloNumber}.` },
                    { name: 'Technical Justification & Standards', desc: `Supports decisions with sound ${courseName} principles and trade-off analysis.` },
                    { name: 'Quality, Originality & Documentation', desc: 'Produces a thorough, original, and well-documented final deliverable.' }
                ];

            critPts.forEach((cPt, ci) => {
                const spec = critSpecs[ci % critSpecs.length];
                lines.push({
                    text: `* ${spec.name} (${cPt} pts): ${spec.desc}`,
                    size: 9.2,
                    indent: 10
                });
                lines.push({
                    text: `Exemplary (${cPt} pts): Thorough & accurate | Proficient (${Math.max(1, Math.round(cPt * 0.75))} pts): Minor gaps | Developing (${Math.max(1, Math.round(cPt * 0.4))} pts): Incomplete`,
                    size: 8.5,
                    indent: 20,
                    gapAfter: 4
                });
            });
            lines.push({ text: '', size: 6 });
        });
    }

    const buf = buildPdfBuffer(lines);
    fs.writeFileSync(filepath, buf);
    return buf.length;
}
