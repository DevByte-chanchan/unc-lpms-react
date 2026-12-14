'use strict';

const db = require('../models');
const { deptIdFor } = require('../utils/notificationDepartment');

// Notices about a person's own course go to them as Instructor, so someone who
// is also a Program Head or Dean doesn't see them in those roles.
const INSTRUCTOR_TYPES = new Set(['assignment', 'returned', 'comment', 'approved', 'reminder']);

async function createNotification({
  recipientUserId,
  recipientRole,
  type = 'workflow',
  title = null,
  message,
  link = null,
  offeringId = null,
  commentId = null,
  actorRole = null,
  sentByAccountId = null,
  academicPeriodId = null,
  targetType = null,
  targetId = null,
  targetProgramId = null,
  // The department it is about. Left out: found from the offering, else the program.
  deptId,
}, transaction = null) {
  if (!recipientUserId || !message) return null;
  let dept = deptId;
  if (dept === undefined) {
    // A failed lookup only leaves the department blank; the notice is still sent.
    try { dept = await deptIdFor(db, { offeringId, targetProgramId }, transaction); } catch (_) { dept = null; }
  }
  try {
    return await db.Notification.create({
      recipient_user_id: Number(recipientUserId),
      recipient_role: recipientRole !== undefined ? recipientRole : (INSTRUCTOR_TYPES.has(String(type)) ? 'Instructor' : null),
      academic_period_id: academicPeriodId ? Number(academicPeriodId) : null,
      type: String(type).slice(0, 40),
      title: title ? String(title).slice(0, 200) : null,
      message: String(message).slice(0, 500),
      link: link ? String(link).slice(0, 255) : null,
      offering_id: offeringId ? Number(offeringId) : null,
      comment_id: commentId ? Number(commentId) : null,
      actor_role: actorRole ? String(actorRole).slice(0, 30) : null,
      sent_by_account_id: sentByAccountId ? Number(sentByAccountId) : null,
      target_type: targetType,
      target_id: targetId != null ? String(targetId) : null,
      target_program_id: targetProgramId ? Number(targetProgramId) : null,
      dept_id: dept ? Number(dept) : null,
      is_read: false,
      created_at: new Date(),
    }, transaction ? { transaction } : {});
  } catch (err) {
    console.warn('[notifyService] failed to create notification:', err.message);
    return null;
  }
}

/** The payload with its department found once (not once per recipient). */
async function withDept(payload, transaction) {
  if (payload.deptId !== undefined) return payload;
  try {
    return { ...payload, deptId: await deptIdFor(db, { offeringId: payload.offeringId, targetProgramId: payload.targetProgramId }, transaction) };
  } catch (_) {
    return payload;
  }
}

async function notifyUsersByRole(canonicalRole, rawPayload, transaction = null) {
  const payload = await withDept(rawPayload, transaction);
  const users = await db.User.findAll({
    where: { is_active: true },
    ...(transaction ? { transaction } : {}),
  });
  const matching = users.filter((u) => {
    const roles = Array.isArray(u.roles) ? u.roles : [u.role];
    return roles.includes(canonicalRole);
  });
  const results = [];
  for (const u of matching) {
    const r = await createNotification({ ...payload, recipientUserId: u.user_id, recipientRole: canonicalRole }, transaction);
    if (r) results.push(r);
  }
  return results;
}

// A plan's own approvers: its program's Program Head or its department's Dean (utils/reviewScope.js), with that role.
// When the program has no head (or the department no Dean) on record, everyone with the role is told instead, so the
// notice is not lost.
async function notifyResponsible(canonicalRole, offering, rawPayload, transaction = null) {
  const payload = await withDept(
    rawPayload.deptId === undefined && offering && offering.dept_id ? { ...rawPayload, deptId: Number(offering.dept_id) } : rawPayload,
    transaction,
  );
  const { headsOfProgram, deanOfDepartment } = require('../utils/reviewScope');
  const ids = canonicalRole === 'Program Head' ? await headsOfProgram(offering?.program_id)
    : canonicalRole === 'Dean' ? await deanOfDepartment(offering?.dept_id) : [];
  if (!ids.length) return notifyUsersByRole(canonicalRole, payload, transaction);
  const results = [];
  for (const id of ids) {
    const r = await createNotification({ ...payload, recipientUserId: id, recipientRole: canonicalRole }, transaction);
    if (r) results.push(r);
  }
  return results;
}

module.exports = {
  createNotification,
  notifyUsersByRole,
  notifyResponsible,
};
