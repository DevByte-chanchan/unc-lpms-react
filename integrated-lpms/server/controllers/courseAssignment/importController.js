'use strict';

/**
 * Import batches — the Undo behind every upload button (ported from the
 * stand-alone module, controllers/importController.js).
 *
 *   GET  /api/imports/latest?entity=&period_id=   what (if anything) YOU can undo
 *   POST /api/imports/:id/undo                    restore that batch
 *
 * Only the person who uploaded, or the VPAA, may undo it, and only within the
 * 30-second window (enforced here, not just in the UI: a stale tab gets 410).
 * Undo also cancels the upload's held account emails and removes the accounts
 * it made, and takes back a Program of Study's kept PDFs.
 */

const db = require('../../models');
const { pastTermProblem } = require('../../services/termGuard');
const { cancelScheduledForBatch, importAccountSummary, requeueFailedEmails } = require('../../services/accountService');
const { undoBatchDocuments } = require('../../services/curriculumDocuments');
const {
  captureSnapshot, restoreSnapshot, isKnownEntity, isExpired, msRemaining,
  LABELS, UNDO_WINDOW_MS, primaryTable, periodList,
} = require('../../utils/m1/importUndo');

const { ImportBatch } = db;

// Entities whose snapshot includes course assignments: undoing them can change who teaches a course.
const ASSIGNMENT_ENTITIES = ['course_offering_assignments', 'courses'];

const hasRole = (user, role) => Boolean(user && (user.roles || []).includes(role));
const canUndo = (user, batch) => Boolean(user) && (
  (batch.created_by_account_id != null && Number(batch.created_by_account_id) === Number(user.user_id)) || hasRole(user, 'VPAA')
);

const parseJson = (value, fallback) => {
  try { return JSON.parse(value); } catch { return fallback; }
};

/** A batch for the client (never the snapshot itself). */
const present = (batch) => ({
  id: batch.import_batch_id,
  entity: batch.entity,
  action: batch.action,
  subject: batch.subject,
  period_id: batch.academic_period_id,
  filename: batch.filename,
  label: LABELS[batch.entity] || batch.entity,
  summary: parseJson(batch.summary, null),
  created_at: batch.createdAt,
  expires_at: new Date(new Date(batch.createdAt).getTime() + UNDO_WINDOW_MS),
  ms_remaining: msRemaining(batch),
  undoable: !isExpired(batch),
});

/**
 * Photograph the tables an upload is about to touch. Called BEFORE the write.
 * Returns the batch (completed once the write succeeds), or null when the
 * snapshot failed — the upload then goes ahead without an Undo.
 */
// alsoPeriods: other terms the change writes into (a course file covering both semesters).
async function beginImportBatch(entity, periodId, filename, actor, { action = 'upload', subject = null, alsoPeriods = [] } = {}) {
  try {
    const snapshot = await captureSnapshot(entity, [periodId, ...alsoPeriods]);
    return await ImportBatch.create({
      entity,
      action,
      subject: subject ? String(subject).slice(0, 255) : null,
      academic_period_id: periodId,
      filename: filename ? String(filename).slice(0, 255) : null,
      snapshot: JSON.stringify(snapshot),
      status: 'pending',
      created_by_account_id: actor && actor.user_id ? actor.user_id : null,
    });
  } catch (err) {
    console.error(`[import] snapshot failed for ${entity}; the change goes ahead WITHOUT undo:`, err.message);
    return null;
  }
}

/** Mark the batch undoable (a write that threw halfway leaves a 'pending' batch that is never offered). */
async function completeImportBatch(batch, summary) {
  if (!batch) return;
  try {
    await batch.update({ status: 'complete', summary: JSON.stringify(summary || {}) });
  } catch (err) {
    console.error(`[import] could not finalize batch ${batch.import_batch_id}:`, err.message);
  }
}

/** When an upload's held emails may go out: the end of its undo window. */
const sendAfterFor = (batch) => new Date((batch && batch.createdAt ? new Date(batch.createdAt).getTime() : Date.now()) + UNDO_WINDOW_MS);

/**
 * The Composition scaffold (course outcomes, weeks, and what hangs off them) of
 * offerings an undo took away, so nothing is left pointing at a missing offering.
 */
async function removeOfferingScaffolds(offeringIds) {
  if (!offeringIds.length) return 0;
  const cos = await db.CourseOutcome.findAll({ where: { pc_offering_id: offeringIds }, attributes: ['co_id'], raw: true });
  const coIds = cos.map((c) => c.co_id);
  if (coIds.length) {
    const weeks = await db.Week.findAll({ where: { co_id: coIds }, attributes: ['week_id'], raw: true });
    const weekIds = weeks.map((w) => w.week_id);
    if (weekIds.length) {
      await db.Subtopic.destroy({ where: { week_id: weekIds } });
      await db.TeachingAndLearningActivity.destroy({ where: { week_id: weekIds } });
      await db.WeeklyReference.destroy({ where: { week_id: weekIds } });
      await db.Week.destroy({ where: { week_id: weekIds } });
    }
    await db.ProgramOutcomeAlignment.destroy({ where: { co_id: coIds } });
    await db.IntendedLearningOutcome.destroy({ where: { co_id: coIds } });
    await db.CourseOutcome.destroy({ where: { co_id: coIds } });
  }
  return offeringIds.length;
}

/** Record in the assignment history every course an undo changed. */
async function recordUndoHistory(before, after, { actorId, note }) {
  const key = (r) => `${r.program_id}|${String(r.course_code || '').toUpperCase()}`;
  const lead = (r) => (r && r.faculty_id ? { faculty_id: r.faculty_id, faculty_name: r.faculty_name } : null);
  const beforeMap = new Map(before.map((r) => [key(r), r]));
  const afterMap = new Map(after.map((r) => [key(r), r]));
  const keys = new Set([...beforeMap.keys(), ...afterMap.keys()]);
  for (const k of keys) {
    const b = beforeMap.get(k);
    const a = afterMap.get(k);
    const same = b && a && Number(b.faculty_id || 0) === Number(a.faculty_id || 0)
      && JSON.stringify(b.contributors || []) === JSON.stringify(a.contributors || []);
    if (same) continue;
    const row = a || b;
    await db.CourseAssignmentHistory.create({
      academic_period_id: row.academic_period_id,
      program_id: row.program_id || 0,
      course_code: row.course_code || '',
      course_name: row.course_name || null,
      action: 'upload_undone',
      lead_before: lead(b),
      lead_after: lead(a),
      contributors_before: b ? b.contributors || [] : null,
      contributors_after: a ? a.contributors || [] : null,
      source: 'undo',
      changed_by_account_id: actorId || null,
      note: note ? String(note).slice(0, 255) : null,
    });
  }
}

/** GET /api/imports/latest?entity=faculty&period_id=5 */
exports.getLatestBatch = async (req, res, next) => {
  try {
    const entity = String(req.query.entity || '');
    const periodId = Number(req.query.period_id || req.query.academic_period_id);
    if (!isKnownEntity(entity)) return res.status(400).json({ error: `Unknown entity: ${entity}` });
    if (!periodId) return res.status(400).json({ error: 'period_id is required.' });
    const batch = await ImportBatch.findOne({
      where: { entity, academic_period_id: periodId, status: 'complete' },
      order: [['created_at', 'DESC'], ['import_batch_id', 'DESC']],
    });
    if (!batch || isExpired(batch) || !canUndo(req.user, batch)) return res.json({ batch: null });
    return res.json({ batch: present(batch) });
  } catch (err) {
    return next(err);
  }
};

// The uploads that make accounts (CA-REQ-19/20).
const ACCOUNT_ENTITIES = new Set(['departments', 'faculty', 'industry_consultants']);

/** The batch, if this user may see its accounts (who uploaded it, or the VPAA: the same rule as Undo). */
async function accountBatch(req, res) {
  const batch = await ImportBatch.findByPk(req.params.id);
  if (!batch || !ACCOUNT_ENTITIES.has(batch.entity)) { res.status(404).json({ error: 'That upload is no longer on record.' }); return null; }
  if (!canUndo(req.user, batch)) { res.status(403).json({ error: 'Only the person who made this upload can see its accounts.' }); return null; }
  return batch;
}

/**
 * GET /api/imports/:id/accounts → the confirm summary:
 * { saved, accounts: { created, kept, changed }, emails: { pending, sent, failed, cancelled }, failures, settled }.
 * Emails go out after the undo window, one at a time, so the page asks again until settled.
 */
exports.getBatchAccounts = async (req, res, next) => {
  try {
    const batch = await accountBatch(req, res);
    if (!batch) return undefined;
    const summary = parseJson(batch.summary, {}) || {};
    const live = await importAccountSummary(batch.import_batch_id);
    const planned = summary.accounts || {};
    return res.json({
      batch_id: batch.import_batch_id,
      entity: batch.entity,
      status: batch.status,
      saved: (summary.inserted || 0) + (summary.updated || 0),
      accounts: { created: live.created, kept: planned.kept || 0, changed: Math.max(live.roleChanged, planned.changed || 0) },
      emails: live.emails,
      failures: live.failures,
      settled: live.settled,
    });
  } catch (err) {
    return next(err);
  }
};

/** POST /api/imports/:id/retry-emails → { queued } (the worker sends them within seconds). */
exports.retryBatchEmails = async (req, res, next) => {
  try {
    const batch = await accountBatch(req, res);
    if (!batch) return undefined;
    if (batch.status === 'undone') return res.status(409).json({ error: 'This upload was undone.' });
    const result = await requeueFailedEmails({ importBatchId: batch.import_batch_id, actor: req.user });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
};

/** POST /api/imports/:id/undo */
exports.undoBatch = async (req, res, next) => {
  try {
    const batch = await ImportBatch.findByPk(req.params.id);
    if (!batch) return res.status(404).json({ error: 'That upload is no longer on record.' });
    if (!canUndo(req.user, batch)) {
      return res.status(403).json({ error: 'Only the person who made this change, or the VPAA, can undo it.' });
    }
    if (batch.status === 'undone') return res.status(409).json({ error: 'This upload has already been undone.' });
    if (batch.status !== 'complete') return res.status(409).json({ error: 'That upload is not undoable.' });
    if (isExpired(batch)) return res.status(410).json({ error: 'The 30-second window for undoing this upload has passed.' });
    const problem = await pastTermProblem(batch.academic_period_id);
    if (problem) return res.status(403).json(problem);

    const snapshot = parseJson(batch.snapshot, null);
    if (!snapshot) return res.status(500).json({ error: 'The saved snapshot for this upload is unreadable.' });

    const touchesAssignments = ASSIGNMENT_ENTITIES.includes(batch.entity);
    // Every term the change wrote into (one, or both semesters of a course file).
    const where = { academic_period_id: periodList(snapshot.__periods || batch.academic_period_id) };
    const assignmentsBefore = touchesAssignments ? await db.CourseOfferingAssignment.findAll({ where, raw: true }) : null;
    const offeringsBefore = touchesAssignments ? (await db.ProgramCourseOffering.findAll({ where, attributes: ['pc_offering_id'], raw: true })).map((o) => o.pc_offering_id) : [];

    const { restored, removed } = await restoreSnapshot(batch.entity, batch.academic_period_id, snapshot);
    await batch.update({ status: 'undone', undone_at: new Date() });

    let documents = null;
    if (touchesAssignments) {
      try {
        const after = new Set((await db.ProgramCourseOffering.findAll({ where, attributes: ['pc_offering_id'], raw: true })).map((o) => o.pc_offering_id));
        await removeOfferingScaffolds(offeringsBefore.filter((id) => !after.has(id)));
        const keptRows = new Set((await db.CourseOfferingAssignment.findAll({ where, attributes: ['co_assign_id'], raw: true })).map((r) => r.co_assign_id));
        const goneRows = assignmentsBefore.map((r) => r.co_assign_id).filter((id) => !keptRows.has(id));
        if (goneRows.length) await db.AssignmentWorkflowLog.destroy({ where: { co_assign_id: goneRows } });
      } catch (err) {
        console.error(`[import] undo could not clear the Composition scaffold of batch ${batch.import_batch_id}:`, err.message);
      }
    }
    if (batch.entity === 'courses') {
      try { documents = await undoBatchDocuments(batch.import_batch_id); } catch (err) {
        console.error(`[import] undo could not take back the PDFs of batch ${batch.import_batch_id}:`, err.message);
      }
    }
    if (assignmentsBefore) {
      try {
        const after = await db.CourseOfferingAssignment.findAll({ where, raw: true });
        await recordUndoHistory(assignmentsBefore, after, {
          actorId: req.user.user_id,
          note: `Undid ${batch.filename || batch.subject || LABELS[batch.entity] || batch.entity}`,
        });
      } catch (err) {
        console.error(`[import] undo could not record history for batch ${batch.import_batch_id}:`, err.message);
      }
    }
    let invitations = null;
    try { invitations = await cancelScheduledForBatch(batch.import_batch_id); } catch (err) {
      console.error(`[import] undo could not cancel the emails of batch ${batch.import_batch_id}:`, err.message);
    }

    const table = primaryTable(batch.entity);
    const previous = await ImportBatch.findOne({
      where: { entity: batch.entity, academic_period_id: batch.academic_period_id, status: 'complete' },
      order: [['created_at', 'DESC'], ['import_batch_id', 'DESC']],
    });
    return res.json({
      undone: true,
      entity: batch.entity,
      label: LABELS[batch.entity] || batch.entity,
      filename: batch.filename,
      summary: { removed: table ? (removed[table] || 0) : 0, restored: table ? (restored[table] || 0) : 0 },
      restored,
      removed,
      invitations,
      documents,
      previous: previous && !isExpired(previous) && canUndo(req.user, previous) ? present(previous) : null,
    });
  } catch (err) {
    return next(err);
  }
};

exports.beginImportBatch = beginImportBatch;
exports.completeImportBatch = completeImportBatch;
exports.sendAfterFor = sendAfterFor;
exports.present = present;
