'use strict';

/**
 * VPAA Approved TOS → Export: the approved Table of Specifications of one course and exam period as a real PDF.
 *
 *   POST /api/tos/courses/:pcOfferingId/:period/export-pdf   (VPAA only; body: the TOS document page, HTML)
 *
 * The page is the same one the TOS preview and print show (form number, approval details), built in the browser
 * from the TOS the VPAA can already read; this route checks that it may be exported and makes the PDF:
 *   403  not the VPAA (requireRole in routes/index.js)
 *   404  no such offering, an unknown exam period, or a TOS that is not APPROVED
 *   200  application/pdf, named TOS_<CourseCode>_<Period>_<Term>.pdf  (TOS_BIT322L_Finals_2nd-Sem-2026-2027.pdf)
 *   503  { error, code } when the PDF cannot be made (utils/pdfRenderer.js codes)
 */

const db = require('../../models');
const { exportPdfHandler } = require('../../utils/pdfRenderer');

const PERIODS = { midterm: 'Midterm', midterms: 'Midterm', finals: 'Finals', final: 'Finals' };

/** "2nd Semester" + "2026-2027" → "2nd-Sem-2026-2027"; "Summer" → "Summer-2026-2027". */
function termPart(period) {
  if (!period) return '';
  const sem = String(period.semester || '').trim();
  const sy = (String(period.school_year || '').match(/\d{4}\s*-\s*\d{4}/) || [''])[0].replace(/\s+/g, '');
  const ord = (sem.match(/^(\d+(?:st|nd|rd|th))/i) || [])[1];
  const semPart = ord ? `${ord}-Sem` : /summer/i.test(sem) ? 'Summer' : sem.replace(/\s+/g, '-');
  return [semPart, sy].filter(Boolean).join('-');
}

const fileCode = (s) => String(s || '').replace(/[^A-Za-z0-9-]+/g, '');

/** TOS_<CourseCode>_<Period>_<Term>.pdf */
function tosFileName({ courseCode, period, term }) {
  return ['TOS', fileCode(courseCode) || 'Course', period, term].filter(Boolean).join('_') + '.pdf';
}

/** Middleware: 404 unless this offering's TOS for this period is APPROVED; keeps the file name for the handler. */
async function requireApprovedTos(req, res, next) {
  try {
    const examPeriod = PERIODS[String(req.params.period || '').trim().toLowerCase()];
    const pcOfferingId = Number(req.params.pcOfferingId);
    if (!examPeriod || !Number.isInteger(pcOfferingId) || pcOfferingId <= 0) {
      return res.status(404).json({ error: 'No such Table of Specifications.' });
    }
    const status = await db.TosStatus.findOne({ where: { pc_offering_id: pcOfferingId, exam_period: examPeriod } });
    if (!status || status.status !== 'approved') {
      return res.status(404).json({ error: "This TOS hasn't been approved yet.", code: 'TOS_NOT_APPROVED' });
    }
    const offering = await db.ProgramCourseOffering.findByPk(pcOfferingId, {
      include: [
        { model: db.Course, as: 'course', attributes: ['course_no'], required: false },
        { model: db.AcademicPeriod, as: 'period', attributes: ['semester', 'school_year'], required: false },
      ],
    });
    if (!offering) return res.status(404).json({ error: 'No such Table of Specifications.' });
    res.locals.tosFileName = tosFileName({
      courseCode: offering.course && offering.course.course_no,
      period: examPeriod,
      term: termPart(offering.period),
    });
    return next();
  } catch (err) {
    return next(err);
  }
}

const exportApprovedTosPdf = exportPdfHandler(undefined, { fileName: (_req, res) => res.locals.tosFileName });

module.exports = { requireApprovedTos, exportApprovedTosPdf, tosFileName, termPart };
