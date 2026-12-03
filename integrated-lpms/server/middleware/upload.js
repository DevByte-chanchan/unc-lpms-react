'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const multer = require('multer');

// ─── In-memory uploads (signatures, program documents, logos) ─────────────────

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB max
    files: 6,
  },
});

// ─── Course Assignment list uploads (ported from the stand-alone module) ──────
//
// These land on disk (a temp folder) because the ported parsers read files by
// path. The controller removes the file once it has been read (removeUploads).

const UPLOAD_DIR = path.join(os.tmpdir(), 'unc-lpms-uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const diskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const safe = String(file.originalname || 'upload').replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safe}`);
  },
});

const SHEET_EXT = ['.xlsx', '.xls', '.csv'];
const MAX_BYTES = 10 * 1024 * 1024;

const MESSAGES = {
  sheet: 'Upload a spreadsheet: .xlsx, .xls or .csv.',
  sheetOrPdf: 'Upload a spreadsheet (.xlsx, .xls, .csv) or a PDF.',
  pdf: 'Upload a PDF.',
  calendar: 'Upload a PNG, JPG or WEBP picture, or a PDF, of the school calendar.',
  programOfStudy: 'Upload the Program of Study workbook (.xlsx) or curriculum (.docx).',
  sheetPdfOrImage: 'Upload a spreadsheet (.xlsx, .xls, .csv), a PDF, or a PNG/JPG screenshot.',
};

function refuse(message) {
  const err = new Error(message);
  err.status = 400;
  err.code = 'UNSUPPORTED_FILE';
  return err;
}

function filterFor(allowed, message) {
  return (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (allowed.includes(ext)) return cb(null, true);
    return cb(refuse(`${message} "${file.originalname}" is not one of those.`));
  };
}

/**
 * Run a multer middleware and turn its errors into a plain 400 (wrong type,
 * too big, too many files) instead of a 500.
 */
function friendly(mw) {
  return (req, res, next) => mw(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const message = err.code === 'LIMIT_FILE_SIZE' ? 'That file is larger than 10 MB.'
        : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? 'Too many files. Upload at most 4 at once.'
          : err.message;
      return res.status(400).json({ error: message, code: err.code });
    }
    if (err.status === 400) return res.status(400).json({ error: err.message, code: err.code });
    return next(err);
  });
}

const diskUpload = (allowed, message, files = 1) => multer({
  storage: diskStorage,
  limits: { fileSize: MAX_BYTES, files },
  fileFilter: filterFor(allowed, message),
});

/** One spreadsheet (.xlsx/.xls/.csv), field `file`. */
const uploadSheet = friendly(diskUpload(SHEET_EXT, MESSAGES.sheet).single('file'));
/** One spreadsheet or one PDF (the registrar's Subject Offerings / Teaching Assignment), field `file`. */
const uploadSheetOrPdf = friendly(diskUpload([...SHEET_EXT, '.pdf'], MESSAGES.sheetOrPdf).single('file'));
/** One PDF (University VMGO, department vision and mission), field `file`. */
const uploadPdf = friendly(diskUpload(['.pdf'], MESSAGES.pdf).single('file'));
/** Course offerings: one spreadsheet (or the Program of Study workbook / .docx curriculum), or up to 4 Program of Study PDFs, field `file`. */
const uploadCourseFiles = friendly(diskUpload([...SHEET_EXT, '.pdf', '.docx'], MESSAGES.sheetOrPdf, 4).array('file', 4));
/** The Program of Study workbook (.xlsx) or curriculum (.docx), field `file`. */
const uploadProgramOfStudyFile = friendly(diskUpload(['.xlsx', '.xls', '.docx'], MESSAGES.programOfStudy).single('file'));
/** A list as a spreadsheet, a PDF or a screenshot (read with OCR), field `file`. */
const uploadSheetPdfOrImage = friendly(diskUpload([...SHEET_EXT, '.pdf', '.png', '.jpg', '.jpeg'], MESSAGES.sheetPdfOrImage).single('file'));
/** School calendar: one picture or PDF, field `file`. */
const uploadCalendar = friendly(diskUpload(['.png', '.jpg', '.jpeg', '.webp', '.pdf'], MESSAGES.calendar).single('file'));

/** True when the file on disk starts with the PDF signature `%PDF-` (a renamed file passes the name check). */
function hasPdfMagic(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(5);
    fs.readSync(fd, buf, 0, 5, 0);
    return buf.toString('latin1') === '%PDF-';
  } finally {
    fs.closeSync(fd);
  }
}

/** Remove the temp files of a request (never fails the request). */
function removeUploads(req) {
  const files = [].concat(req.file || [], req.files || []);
  for (const f of files) if (f && f.path) fs.unlink(f.path, () => {});
}

module.exports = {
  memoryUpload,
  uploadSingle: (field = 'file') => memoryUpload.single(field),
  uploadMultiple: (field = 'files', max = 4) => memoryUpload.array(field, max),
  uploadSheet,
  uploadProgramOfStudyFile,
  uploadSheetPdfOrImage,
  uploadSheetOrPdf,
  uploadPdf,
  uploadCourseFiles,
  uploadCalendar,
  hasPdfMagic,
  removeUploads,
  UPLOAD_MESSAGES: MESSAGES,
};
