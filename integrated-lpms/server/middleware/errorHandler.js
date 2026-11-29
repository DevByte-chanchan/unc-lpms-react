'use strict';

function errorHandler(err, _req, res, _next) {
  if (!err) return res.status(500).json({ error: 'Unknown server error' });
  // A unique index won a race the controller's own pre-check lost: report it as a conflict.
  if (err.name === 'SequelizeUniqueConstraintError') {
    const field = err.errors?.[0]?.path || null;
    return res.status(409).json({ error: field === 'faculty_no' ? 'This Faculty ID is already used.' : 'That value is already in use.', field });
  }
  const status = err.status || err.statusCode || 500;
  if (status >= 500) {
    console.error('[server error]', err);
  }
  const payload = { error: err.message || 'Internal Server Error' };
  if (err.details) payload.details = err.details;
  return res.status(status).json(payload);
}

module.exports = { errorHandler };
