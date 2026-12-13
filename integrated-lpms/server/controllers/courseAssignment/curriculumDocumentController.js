'use strict';

/**
 * The kept Program of Study PDFs (ported from the stand-alone module,
 * routes/curriculumDocuments.js).
 *
 *   GET /api/curriculum-documents?program_id=        { active, previous } for a program
 *   GET /api/curriculum-documents?course_code=&period_id=   the same, for the program offering that course
 *   GET /api/curriculum-documents                    [active documents] (which programs have one)
 *   GET /api/curriculum-documents/:id/file[?download=1]     the PDF (session cookie; the viewer fetches it)
 */

const fs = require('fs');
const db = require('../../models');
const { listForProgram, storedPath, extOf, MIME_OF_EXT, presentDocument } = require('../../services/curriculumDocuments');

const MISSING = 'This file is no longer on the server.';
const headerName = (name) => String(name || 'program-of-study.pdf').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');

exports.listDocuments = async (req, res, next) => {
  try {
    let programId = Number(req.query.program_id);
    if (!programId && req.query.course_code) {
      const code = String(req.query.course_code).trim().toUpperCase();
      const course = await db.Course.findOne({ where: { course_no: code } });
      const where = { course_id: course ? course.course_id : -1 };
      if (Number(req.query.period_id)) where.academic_period_id = Number(req.query.period_id);
      const offering = course ? await db.ProgramCourseOffering.findOne({ where, order: [['program_id', 'ASC']] }) : null;
      if (!offering) return res.json({ active: [], previous: [], program_id: null });
      programId = offering.program_id;
    }
    if (programId) return res.json({ ...(await listForProgram(programId)), program_id: programId });
    const rows = await db.CurriculumDocument.findAll({ where: { status: 'active' }, order: [['curriculum_document_id', 'DESC']] });
    return res.json(rows.map((r) => presentDocument(r)));
  } catch (err) {
    return next(err);
  }
};

exports.sendFile = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: MISSING });
    const row = await db.CurriculumDocument.findByPk(id);
    if (!row || ['removed', 'undone'].includes(row.status)) return res.status(404).json({ error: MISSING });
    const ext = extOf(row.original_name);
    const file = storedPath(row.sha256, ext);
    if (!file) return res.status(404).json({ error: MISSING });
    let stat;
    try { stat = await fs.promises.stat(file); } catch { return res.status(404).json({ error: MISSING }); }
    // A workbook / Word file can't be shown in the browser: always a download.
    const disposition = ext !== 'pdf' || ['1', 'true', 'yes'].includes(String(req.query.download || '').toLowerCase()) ? 'attachment' : 'inline';
    const name = headerName(row.original_name);
    res.set({
      'Content-Type': MIME_OF_EXT[ext] || 'application/pdf',
      'Content-Length': String(stat.size),
      'Content-Disposition': `${disposition}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(row.original_name || name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=300',
    });
    const stream = fs.createReadStream(file);
    stream.on('error', (err) => next(err));
    return stream.pipe(res);
  } catch (err) {
    return next(err);
  }
};
