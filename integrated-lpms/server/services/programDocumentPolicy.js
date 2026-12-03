'use strict';

/**
 * Program Documents are final once uploaded (Dean's rule).
 *
 *   COAEP / CO–PO (per course offering) and the PO–PEO table (per program) are treated
 *   as APPROVED when uploaded: their content isn't edited in the system afterwards.
 *   The only way to change one is to upload a new version; every version is kept
 *   (program_document_versions, with who and when) and the latest applies.
 *
 *   A new version is allowed only while no learning plan of that course (PO–PEO: of
 *   the program) has been submitted in the current term. lockReason() says why not.
 *
 *   The learning plan's CO–PO alignment comes from the uploaded CO–PO document, so
 *   the instructor can't change it once that document exists (coPoEditProblem).
 *
 * Used by the Program Documents controllers (controllers/submissions/*Documents*,
 * programOutcomeFilesController) and the learning plan's CO–PO save.
 */

const db = require('../models');
const { computeWorkflowState } = require('../utils/workflowRules');
const { currentTerm } = require('./termGuard');

const fmt = (d) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });

/**
 * The first submitted learning plan among these offerings of the current term:
 * { course_no, submitted_at } or null.
 */
async function firstSubmitted(where) {
  const term = await currentTerm();
  if (!term) return null;
  const offerings = await db.ProgramCourseOffering.findAll({
    where: { ...where, academic_period_id: term.academic_period_id },
    include: [{ model: db.Course, as: 'Course', attributes: ['course_no'] }],
  });
  for (const o of offerings) {
    const assigns = await db.CourseOfferingAssignment.findAll({
      where: { pc_offering_id: o.pc_offering_id },
      include: [{ model: db.AssignmentWorkflowLog, as: 'logs' }],
    });
    for (const a of assigns) {
      const logs = [...(a.logs || [])].sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt));
      const wf = computeWorkflowState(logs, o);
      if (wf.stage !== 'draft' || o.approved_at) {
        const sub = logs.find((l) => l.action_type === 'SUBMITTED');
        return { course_no: o.Course ? o.Course.course_no : 'this course', submitted_at: sub ? sub.createdAt : (o.approved_at || null), term: term.label };
      }
    }
  }
  return null;
}

/** Why a course offering's COAEP / CO–PO can't get a new version, or null. */
async function courseDocumentLock(pcOfferingId) {
  const offering = await db.ProgramCourseOffering.findByPk(pcOfferingId, { attributes: ['course_id', 'program_id'] });
  if (!offering) return null;
  const s = await firstSubmitted({ course_id: offering.course_id, program_id: offering.program_id });
  if (!s) return null;
  return `The learning plan for ${s.course_no} (${s.term}) was submitted${s.submitted_at ? ' on ' + fmt(s.submitted_at) : ''}, so its program documents are final: a new version can't be uploaded this term.`;
}

/** Why a program's PO–PEO table / front pages can't get a new version, or null. */
async function programDocumentLock(programId) {
  const s = await firstSubmitted({ program_id: programId });
  if (!s) return null;
  return `A learning plan of this program (${s.course_no}, ${s.term}) was submitted${s.submitted_at ? ' on ' + fmt(s.submitted_at) : ''}, so its program documents are final: a new version can't be uploaded this term.`;
}

/** Keep a version (the latest applies elsewhere; this is the history). */
async function recordVersion({ kind, pcOfferingId = null, programId = null, fileName = null, contentType = null, data = null, content = null, actor = null, transaction = null }) {
  try {
    let program = programId;
    if (!program && pcOfferingId) {
      const o = await db.ProgramCourseOffering.findByPk(pcOfferingId, { attributes: ['program_id'], transaction });
      program = o ? o.program_id : null;
    }
    const where = pcOfferingId ? { kind, pc_offering_id: pcOfferingId } : { kind, program_id: program, pc_offering_id: null };
    const last = await db.ProgramDocumentVersion.max('version', { where, transaction });
    return await db.ProgramDocumentVersion.create({
      kind, pc_offering_id: pcOfferingId, program_id: program, version: (Number(last) || 0) + 1,
      file_name: fileName, content_type: contentType, data,
      content_json: content == null ? null : (typeof content === 'string' ? content : JSON.stringify(content)),
      uploaded_by: actor ? actor.user_id || null : null, uploaded_by_name: actor ? actor.name || null : null, uploaded_at: new Date(),
    }, { transaction });
  } catch (err) {
    console.warn('[program documents] version not kept:', err.message);
    return null;
  }
}

/** The versions of one document, newest first (no file bytes). */
async function versions({ kind, pcOfferingId = null, programId = null }) {
  const where = pcOfferingId ? { pc_offering_id: pcOfferingId } : { program_id: programId, pc_offering_id: null };
  if (kind) where.kind = kind;
  return db.ProgramDocumentVersion.findAll({
    where, attributes: { exclude: ['data', 'content_json'] }, order: [['kind', 'ASC'], ['version', 'DESC']], raw: true,
  });
}

/** The instructor's CO–PO change, refused once the CO–PO document is uploaded for the offering. */
async function coPoEditProblem(pcOfferingId) {
  const doc = await db.CourseDocument.findOne({ where: { pc_offering_id: pcOfferingId, kind: 'co-po' }, attributes: ['pc_offering_id'] });
  return doc
    ? 'The CO–PO alignment comes from the Program Head\'s uploaded CO–PO document and can\'t be edited in the learning plan. Ask the Program Head to upload a new version if it needs to change.'
    : null;
}

module.exports = { courseDocumentLock, programDocumentLock, recordVersion, versions, coPoEditProblem };
