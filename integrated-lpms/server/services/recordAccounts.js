'use strict';

/**
 * The account behind a department (its Dean), a faculty member or an industry consultant (CA-REQ-19/21).
 *
 *   userFor(kind, record)                 the linked account, or null
 *   isInForce(kind, status)               Active (consultants: Active or Available); anything else is archived
 *   syncArchive(kind, record, before, actor)
 *       The record's status moved between in force and archived: archiving takes away the role it gave
 *       (accountService.setRoleActive disables the account once no role is left); restoring gives it back and
 *       enables the account. Records are per term, so another record still in force for the same person
 *       (e.g. next term's copy) keeps the role. → the notice for the page, or null.
 *   provision(kind, record, actor)        "Create missing accounts": the account for a record that has none,
 *                                         through accountService.grantRole (email sent at once).
 *   missingReason(kind, record, user)     why a record is not in "Create missing accounts", or null.
 */

const { Op } = require('sequelize');
const db = require('../models');
const { normalizeEmail, isAllowedEmail } = require('../utils/roles');
const { grantRole, setRoleActive, accessChangeNotice } = require('./accountService');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const IN_FORCE = {
  department: new Set(['Active']),
  faculty: new Set(['Active']),
  consultant: new Set(['Active', 'Available']),
};
const ROLE = { department: 'Dean', faculty: 'Instructor', consultant: 'Industry Consultant' };

const isInForce = (kind, status) => IN_FORCE[kind].has(String(status || 'Active'));
const emailOf = (kind, r) => normalizeEmail(kind === 'department' ? r.dean_email : r.email);
const nameOf = (kind, r) => String((kind === 'department' ? r.dean : r.name) || '').trim();

async function userFor(kind, r) {
  if (kind === 'department' && r.stakeholder_id) {
    const u = await db.User.findByPk(r.stakeholder_id);
    if (u) return u;
  }
  if (kind === 'faculty') {
    const u = await db.User.findOne({ where: { faculty_id: r.faculty_id } });
    if (u) return u;
  }
  if (kind === 'consultant' && r.user_id) {
    const u = await db.User.findByPk(r.user_id);
    if (u) return u;
  }
  const email = emailOf(kind, r);
  return email ? db.User.findOne({ where: { email } }) : null;
}

/** Another record of this kind, still in force, that gives the same person this role. */
async function otherInForce(kind, r, user) {
  const email = normalizeEmail(user.email);
  if (kind === 'department') {
    return db.Department.findOne({
      where: {
        dept_id: { [Op.ne]: r.dept_id },
        status: [...IN_FORCE.department],
        [Op.or]: [{ stakeholder_id: user.user_id }, { dean_email: email }],
      },
    });
  }
  if (kind === 'faculty') {
    return db.Faculty.findOne({ where: { faculty_id: { [Op.ne]: r.faculty_id }, status: [...IN_FORCE.faculty], email } });
  }
  return db.IndustryConsultant.findOne({
    where: {
      industry_consultant_id: { [Op.ne]: r.industry_consultant_id },
      status: [...IN_FORCE.consultant],
      [Op.or]: [{ user_id: user.user_id }, { email }],
    },
  });
}

async function syncArchive(kind, r, beforeStatus, actor) {
  const was = isInForce(kind, beforeStatus);
  const now = isInForce(kind, r.status);
  if (was === now) return null;
  const user = await userFor(kind, r);
  if (!user) return null;
  if (!now && await otherInForce(kind, r, user)) return null;
  const result = await setRoleActive({ userId: user.user_id, role: ROLE[kind], active: now, actor, source: kind });
  return accessChangeNotice(result, user.name);
}

/** Why this record is left out of "Create missing accounts" (the server checks again), or null. */
function missingReason(kind, r, user) {
  if (!isInForce(kind, r.status)) return 'Archived';
  if (!nameOf(kind, r)) return kind === 'department' ? 'No dean' : 'No name';
  const email = emailOf(kind, r);
  if (!email || !EMAIL_RE.test(email)) return 'No email';
  if (kind !== 'consultant' && !isAllowedEmail(email, [ROLE[kind]])) return 'Not a UNC email';
  if (user) return 'Has an account';
  return null;
}

/** The account for a record that has none: { result, user }. Links it to the record. */
async function provision(kind, r, actor) {
  const result = await grantRole({
    email: emailOf(kind, r),
    name: nameOf(kind, r),
    role: ROLE[kind],
    actor,
    link: kind === 'faculty' ? { faculty_id: r.faculty_id } : kind === 'consultant' ? { industry_consultant_id: r.industry_consultant_id } : {},
    source: kind,
    periodId: r.academic_period_id,
  });
  if (result.user) {
    if (kind === 'department') await r.update({ stakeholder_id: result.user.user_id });
    if (kind === 'consultant') {
      await r.update({ user_id: result.user.user_id });
      if (!result.user.industry_consultant_id) await db.User.update({ industry_consultant_id: r.industry_consultant_id }, { where: { user_id: result.user.user_id } });
    }
  }
  return result;
}

module.exports = { ROLE, isInForce, userFor, syncArchive, missingReason, provision, emailOf, nameOf };
