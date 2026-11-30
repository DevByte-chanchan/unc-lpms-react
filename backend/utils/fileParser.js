import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const MAX_INLINE_BYTES = 18 * 1024 * 1024;
const MAX_TEXT_CHARS = 16000;

/**
 * Minimal zero-dependency ZIP entry reader using Node's built-in zlib.
 * Supports reading XML files inside Office Open XML archives (.docx, .xlsx).
 */
function readZipEntries(buffer, filterFn) {
    const entries = new Map();
    // Locate End of Central Directory (EOCD) signature 0x06054b50 from end of buffer
    let eocdOffset = -1;
    const minOffset = Math.max(0, buffer.length - 65557);
    for (let i = buffer.length - 22; i >= minOffset; i--) {
        if (buffer.readUInt32LE(i) === 0x06054b50) {
            eocdOffset = i;
            break;
        }
    }
    if (eocdOffset === -1) return entries;

    const cdSize = buffer.readUInt32LE(eocdOffset + 12);
    const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
    let pos = cdOffset;
    const end = Math.min(buffer.length, cdOffset + cdSize);

    while (pos + 46 <= end) {
        if (buffer.readUInt32LE(pos) !== 0x02014b50) break;
        const compression = buffer.readUInt16LE(pos + 10);
        const compressedSize = buffer.readUInt32LE(pos + 20);
        const nameLen = buffer.readUInt16LE(pos + 28);
        const extraLen = buffer.readUInt16LE(pos + 30);
        const commentLen = buffer.readUInt16LE(pos + 32);
        const localHeaderOffset = buffer.readUInt32LE(pos + 42);
        const fileName = buffer.toString('utf-8', pos + 46, pos + 46 + nameLen);

        pos += 46 + nameLen + extraLen + commentLen;

        if (!filterFn(fileName)) continue;
        if (localHeaderOffset + 30 > buffer.length) continue;
        if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

        const lhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
        const lhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        const dataEnd = dataStart + compressedSize;
        if (dataEnd > buffer.length) continue;

        const rawSlice = buffer.subarray(dataStart, dataEnd);
        try {
            const content = compression === 0
                ? rawSlice
                : compression === 8
                    ? zlib.inflateRawSync(rawSlice)
                    : null;
            if (content) entries.set(fileName, content.toString('utf-8'));
        } catch {
            // Skip unreadable entry
        }
    }
    return entries;
}

function decodeXmlEntities(str = '') {
    return str
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

export function extractDocxText(buffer) {
    const entries = readZipEntries(buffer, name =>
        name === 'word/document.xml' || /^word\/header\d+\.xml$/.test(name) || /^word\/footer\d+\.xml$/.test(name)
    );
    const docXml = entries.get('word/document.xml');
    if (!docXml) return '';

    const text = docXml
        .replace(/<w:tab[^>]*\/>/g, '\t')
        .replace(/<w:br[^>]*\/>/g, '\n')
        .replace(/<\/w:p>/g, '\n')
        .replace(/<\/w:tr>/g, '\n')
        .replace(/<\/w:tc>/g, ' | ')
        .replace(/<[^>]+>/g, '');

    return decodeXmlEntities(text)
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, MAX_TEXT_CHARS);
}

export function extractXlsxText(buffer) {
    const entries = readZipEntries(buffer, name =>
        name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(name)
    );
    const sharedXml = entries.get('xl/sharedStrings.xml') || '';
    const sharedStrings = [];
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = siRegex.exec(sharedXml)) !== null) {
        const plain = decodeXmlEntities(m[1].replace(/<[^>]+>/g, '')).trim();
        sharedStrings.push(plain);
    }

    const lines = [];
    const sheetNames = [...entries.keys()].filter(k => k.startsWith('xl/worksheets/')).sort();
    for (const sName of sheetNames) {
        const xml = entries.get(sName) || '';
        const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
        let rm;
        while ((rm = rowRegex.exec(xml)) !== null) {
            const cells = [];
            const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
            let cm;
            while ((cm = cellRegex.exec(rm[1])) !== null) {
                const attrs = cm[1];
                const body = cm[2];
                const tMatch = attrs.match(/t="([^"]+)"/);
                const cellType = tMatch ? tMatch[1] : '';
                if (cellType === 's') {
                    const vMatch = body.match(/<v>(\d+)<\/v>/);
                    if (vMatch) {
                        const idx = parseInt(vMatch[1], 10);
                        if (sharedStrings[idx]) cells.push(sharedStrings[idx]);
                    }
                } else if (cellType === 'inlineStr') {
                    const txt = decodeXmlEntities(body.replace(/<[^>]+>/g, '')).trim();
                    if (txt) cells.push(txt);
                } else {
                    const vMatch = body.match(/<v>([^<]+)<\/v>/);
                    if (vMatch && vMatch[1].trim()) cells.push(decodeXmlEntities(vMatch[1].trim()));
                }
            }
            if (cells.length) lines.push(cells.join(' | '));
        }
    }

    return lines.join('\n').trim().slice(0, MAX_TEXT_CHARS);
}

/**
 * Prepares an uploaded attachment file on disk for Gemini inspection (or local text analysis).
 * Returns: { parsed: boolean, kind: 'inline' | 'text' | 'unreadable', geminiPart, extractedText }
 */
export function parseUploadedFile(diskPath, originalFilename) {
    if (!diskPath || !fs.existsSync(diskPath)) {
        return { parsed: false, kind: 'unreadable', geminiPart: null, extractedText: '' };
    }

    const stat = fs.statSync(diskPath);
    const ext = path.extname(originalFilename || diskPath).toLowerCase();

    if (ext === '.pdf' || ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp') {
        if (stat.size > MAX_INLINE_BYTES) {
            return {
                parsed: false,
                kind: 'too_large',
                reason: `File is ${(stat.size / (1024 * 1024)).toFixed(1)} MB (exceeds 18 MB AI inspection limit).`,
                geminiPart: null,
                extractedText: ''
            };
        }
        const mimeMap = {
            '.pdf': 'application/pdf',
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.webp': 'image/webp'
        };
        return {
            parsed: true,
            kind: 'inline',
            geminiPart: {
                inlineData: {
                    mimeType: mimeMap[ext],
                    data: fs.readFileSync(diskPath).toString('base64')
                }
            },
            extractedText: ''
        };
    }

    if (ext === '.txt' || ext === '.csv') {
        const text = fs.readFileSync(diskPath, 'utf-8').slice(0, MAX_TEXT_CHARS).trim();
        return {
            parsed: text.length > 0,
            kind: 'text',
            geminiPart: text ? { text: `\n[Uploaded File: ${originalFilename}]\n${text}\n` } : null,
            extractedText: text
        };
    }

    if (ext === '.docx') {
        const buf = fs.readFileSync(diskPath);
        const text = extractDocxText(buf);
        return {
            parsed: text.length > 0,
            kind: 'text',
            geminiPart: text ? { text: `\n[Uploaded DOCX Content: ${originalFilename}]\n${text}\n` } : null,
            extractedText: text
        };
    }

    if (ext === '.xlsx') {
        const buf = fs.readFileSync(diskPath);
        const text = extractXlsxText(buf);
        return {
            parsed: text.length > 0,
            kind: 'text',
            geminiPart: text ? { text: `\n[Uploaded Spreadsheet Content: ${originalFilename}]\n${text}\n` } : null,
            extractedText: text
        };
    }

    return { parsed: false, kind: 'unreadable', geminiPart: null, extractedText: '' };
}
