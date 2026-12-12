'use strict';

/**
 * Shared pieces of the list uploads (departments, faculty, programs,
 * industry consultants): read the sheet, refuse an empty file or one without
 * the template's columns with a plain message, and the small helpers every
 * list uses.
 */

const { parseSheet, canonicalize } = require('./excelParser');

class UploadError extends Error {
  constructor(message, extra = {}) {
    super(message);
    this.status = 400;
    this.extra = extra;
  }
}

/**
 * Read the first sheet. `required` are the template headers a file must have
 * (as written in the template, e.g. ['Name', 'Code']); each may list
 * alternatives: [['Faculty ID', 'Faculty No']].
 */
function readListSheet(file, { required = [], label = 'list' } = {}) {
  let parsed;
  try {
    parsed = parseSheet(file.path);
  } catch (err) {
    throw new UploadError(`Could not read "${file.originalname}" as a spreadsheet. Save it as .xlsx, .xls or .csv and try again.`);
  }
  const { rows, headers } = parsed;
  if (!headers.length || !rows.length) {
    throw new UploadError(`"${file.originalname}" is empty: no ${label} rows under the header row.`, { headers });
  }
  const have = new Set(headers.map(canonicalize));
  const missing = required.filter((h) => ![].concat(h).some((alt) => have.has(canonicalize(alt))));
  if (missing.length) {
    const names = missing.map((h) => [].concat(h)[0]);
    throw new UploadError(
      `This doesn't look like the ${label} template: it has no ${names.join(', ')} column${names.length > 1 ? 's' : ''}. `
      + `Columns found: ${headers.filter(Boolean).join(', ') || 'none'}.`,
      { headers, missingColumns: names },
    );
  }
  return { rows, headers };
}

/** Answer an UploadError as a 400 (anything else goes to `next`). */
function handleUploadError(err, res, next) {
  if (err instanceof UploadError) return res.status(400).json({ error: err.message, ...err.extra });
  return next(err);
}

const text = (v) => (v === null || v === undefined ? '' : String(v).trim());
const lower = (v) => text(v).toLowerCase();

module.exports = { UploadError, readListSheet, handleUploadError, text, lower };
