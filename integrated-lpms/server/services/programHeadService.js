'use strict';

/**
 * One Program Head per program.
 *
 * A program's Program Head is ONE link on its row: program_head_id (their faculty
 * row), with stakeholder_id (their account) and program_head (their name) kept in
 * step. Everything that sets or clears it goes through here:
 *
 *   assignProgramHead()    "Assign Program Head" (Programs page, Add / Edit program).
 *                          A program that already has a different Program Head is
 *                          only changed with `confirmReplace` (the Dean was asked
 *                          "Replace X with Y as BSIT Program Head?"); otherwise a
 *                          ReplaceProgramHeadError (409) says who is there now.
 *   unassignProgramHead()  the Program Head field cleared.
 *
 * Replacing or clearing: the previous person loses the Program Head role only if
 * they head no other program; every other role (Instructor …) stays. Both changes
 * are written to the audit log; the new Program Head gets the usual role email
 * (accountService.grantRole). One person may head several programs (the Course
 * Offerings page has a program switcher for that); this file doesn't change that.
 *
 * Uploads never call this: the Programs and Faculty uploads don't assign Program Heads.
 */

const { Op } = require('sequelize');
const db = require('../models');
const { grantRole, mailNotice } = require('./accountService');
const { pickDefaultActiveRole } = require('../utils/roles');

const ROLE = 'Program Head';

class ReplaceProgramHeadError extends Error {
  constructor({ program, current, next }) {
    super(`Replace ${current.name} with ${next.name} as ${program.code || program.name} Program Head?`);
    this.status = 409;
    this.code = 'REPLACE_PROGRAM_HEAD';
    this.current = current;
    this.next = next;
    this.program = { program_id: program.program_id, code: program.code, name: program.name };
  }
}

/** The program's Program Head as { faculty_id, user_id, name }, or null. */
async function currentHead(program, { transaction } = {}) {
  if (!program.program_head_id && !program.stakeholder_id) return null;
  let userId = program.stakeholder_id || null;
  if (!userId && program.program_head_id) {
    const u = await db.User.findOne({ where: { faculty_id: program.program_head_id }, attributes: ['user_id'], transaction });
    userId = u ? u.user_id : null;
  }
  return { faculty_id: program.program_head_id || null, user_id: userId, name: program.program_head || null };
}

const samePerson = (a, b) => Boolean(a && b) && (
  (a.faculty_id && b.faculty_id && Number(a.faculty_id) === Number(b.faculty_id))
  || (a.user_id && b.user_id && Number(a.user_id) === Number(b.user_id)));

/** The programs a person heads (by faculty row or account), optionally leaving one out. */
async function programsHeadedBy({ facultyId = null, userId = null }, { exceptProgramId = null, transaction } = {}) {
  const or = [];
  if (facultyId) or.push({ program_head_id: facultyId });
  if (userId) or.push({ stakeholder_id: userId });
  if (!or.length) return [];
  const where = { [Op.or]: or };
  if (exceptProgramId) where.program_id = { [Op.ne]: exceptProgramId };
  return db.Program.findAll({ where, transaction });
}

async function audit({ actor, action, program, details, transaction }) {
  try {
    await db.AuditLog.create({
      actor_user_id: actor ? actor.user_id : null,
      actor_name: actor ? actor.name : null,
      actor_role: actor ? (actor.activeRole || actor.role || null) : null,
      action,
      entity_type: 'program',
      entity_id: String(program.program_id),
      outcome: 'success',
      details: JSON.stringify(details),
    }, { transaction });
  } catch (err) {
    console.warn('[program head] audit log not written:', err.message);
  }
}

/**
 * The previous Program Head stops being one for `program`: their Program Head role
 * goes only when they head no other program. → { roleRemoved, stillHeads: [code] }
 */
async function releaseHead(prev, program, { actor, transaction } = {}) {
  if (!prev || !prev.user_id) return { roleRemoved: false, stillHeads: [] };
  const others = await programsHeadedBy({ facultyId: prev.faculty_id, userId: prev.user_id }, { exceptProgramId: program.program_id, transaction });
  if (others.length) return { roleRemoved: false, stillHeads: others.map((p) => p.code) };
  const user = await db.User.findByPk(prev.user_id, { transaction });
  if (!user) return { roleRemoved: false, stillHeads: [] };
  const roles = (Array.isArray(user.roles) ? user.roles : []).filter((r) => r !== ROLE);
  if (roles.length === (user.roles || []).length) return { roleRemoved: false, stillHeads: [] };
  const kept = roles.length ? roles : ['Instructor'];
  await user.update({
    roles: kept,
    role: kept[0],
    active_role: pickDefaultActiveRole(kept, user.active_role === ROLE ? kept[0] : user.active_role),
  }, { transaction });
  return { roleRemoved: true, stillHeads: [] };
}

/**
 * Make faculty `facultyId` the program's Program Head.
 * → { program, replaced: { name } | null, roleRemoved, message }
 */
async function assignProgramHead({ program, facultyId, actor = null, periodId = null, confirmReplace = false }) {
  const fac = await db.Faculty.findByPk(facultyId);
  if (!fac) throw Object.assign(new Error('That faculty member was not found.'), { status: 404 });
  const prev = await currentHead(program);
  const nextUser = await db.User.findOne({ where: { faculty_id: fac.faculty_id }, attributes: ['user_id'] });
  const next = { faculty_id: fac.faculty_id, user_id: nextUser ? nextUser.user_id : null, name: fac.name };
  if (prev && samePerson(prev, next) && program.stakeholder_id) {
    return { program, replaced: null, roleRemoved: false, message: null };
  }
  if (prev && !samePerson(prev, next) && !confirmReplace) {
    throw new ReplaceProgramHeadError({ program, current: { name: prev.name || 'the current Program Head' }, next: { name: fac.name } });
  }

  // The new Program Head's role and account (the usual role email; none without an email).
  let account = null;
  let noEmail = false;
  if (fac.email) {
    account = await grantRole({
      email: fac.email, name: fac.name, role: ROLE, actor, link: { faculty_id: fac.faculty_id }, source: 'program', periodId,
    });
  } else {
    noEmail = true;
  }

  let release = { roleRemoved: false, stillHeads: [] };
  await db.sequelize.transaction(async (transaction) => {
    await program.update({
      program_head_id: fac.faculty_id,
      program_head: fac.name,
      stakeholder_id: account && account.user ? account.user.user_id : null,
    }, { transaction });
    if (prev && !samePerson(prev, next)) release = await releaseHead(prev, program, { actor, transaction });
    await audit({
      actor, transaction, program,
      action: prev && !samePerson(prev, next) ? 'program_head_replaced' : 'program_head_assigned',
      details: {
        program: program.code, new_program_head: fac.name, new_faculty_id: fac.faculty_id,
        previous_program_head: prev && !samePerson(prev, next) ? prev.name : null,
      },
    });
    if (prev && !samePerson(prev, next)) {
      await audit({
        actor, transaction, program,
        action: release.roleRemoved ? 'program_head_role_removed' : 'program_head_released',
        details: { program: program.code, person: prev.name, user_id: prev.user_id, role_removed: release.roleRemoved, still_heads: release.stillHeads },
      });
    }
  });

  const parts = [];
  if (prev && !samePerson(prev, next)) {
    parts.push(`${fac.name} replaces ${prev.name} as ${program.code} Program Head.`);
    parts.push(release.roleRemoved
      ? `${prev.name} is no longer a Program Head and keeps their other roles.`
      : (release.stillHeads.length ? `${prev.name} still heads ${release.stillHeads.join(', ')}.` : ''));
  }
  if (noEmail) parts.push(`${fac.name} has no email address, so no account was created. Add one on the Faculty page.`);
  else if (account) parts.push(mailNotice(account, fac.name) || '');
  return {
    program,
    replaced: prev && !samePerson(prev, next) ? { name: prev.name } : null,
    roleRemoved: release.roleRemoved,
    message: parts.filter(Boolean).join(' ') || null,
  };
}

/** Clear the program's Program Head. → { released: { name } | null, roleRemoved } */
async function unassignProgramHead({ program, actor = null }) {
  const prev = await currentHead(program);
  if (!prev) return { released: null, roleRemoved: false };
  let release = { roleRemoved: false, stillHeads: [] };
  await db.sequelize.transaction(async (transaction) => {
    await program.update({ program_head_id: null, program_head: null, stakeholder_id: null }, { transaction });
    release = await releaseHead(prev, program, { actor, transaction });
    await audit({
      actor, transaction, program, action: 'program_head_unassigned',
      details: { program: program.code, person: prev.name, role_removed: release.roleRemoved, still_heads: release.stillHeads },
    });
  });
  return { released: { name: prev.name }, roleRemoved: release.roleRemoved };
}

/**
 * A role change (User Accounts) may not make or unmake a Program Head: the role
 * follows the program link. Adding "Program Head" to someone who heads no program,
 * or removing it from someone who does, is refused with what to do instead.
 *   user  the account (null for a new one); roles  the roles it would have
 * → null when allowed, else the message
 */
async function programHeadRoleProblem(user, roles) {
  const had = Boolean(user && (user.roles || []).includes(ROLE));
  const wants = (roles || []).includes(ROLE);
  if (had === wants) return null;
  const heads = user ? await programsHeadedBy({ facultyId: user.faculty_id, userId: user.user_id }) : [];
  if (wants && !heads.length) {
    return 'The Program Head role comes with a program: use "Assign Program Head" on the program (Programs page). Each program has one Program Head.';
  }
  if (!wants && heads.length) {
    return `${user.name} is the Program Head of ${heads.map((p) => p.code).join(', ')}: assign another Program Head there (or clear it) first.`;
  }
  return null;
}

/**
 * Programs whose Program Head links disagree (more than one person named as its
 * Program Head), and people with the Program Head role who head no program.
 * Read-only: scripts/programHeadCheck.js prints it.
 */
async function programHeadConflicts() {
  const programs = await db.Program.findAll({ order: [['program_id', 'ASC']] });
  const conflicts = [];
  for (const p of programs) {
    const people = new Map();
    const add = (key, person) => { if (!people.has(key)) people.set(key, person); };
    if (p.program_head_id) {
      const f = await db.Faculty.findByPk(p.program_head_id, { attributes: ['faculty_id', 'name'] });
      add(`f${p.program_head_id}`, { via: 'faculty', name: f ? f.name : `faculty #${p.program_head_id}`, faculty_id: p.program_head_id });
    }
    if (p.stakeholder_id) {
      const u = await db.User.findByPk(p.stakeholder_id, { attributes: ['user_id', 'name', 'faculty_id'] });
      if (u && (!u.faculty_id || Number(u.faculty_id) !== Number(p.program_head_id))) add(`u${u.user_id}`, { via: 'account', name: u.name, user_id: u.user_id });
    }
    if (p.program_head && ![...people.values()].some((x) => String(x.name).trim().toLowerCase() === String(p.program_head).trim().toLowerCase())) {
      add(`n${p.program_head}`, { via: 'name', name: p.program_head });
    }
    if (people.size > 1) conflicts.push({ program_id: p.program_id, code: p.code, name: p.name, people: [...people.values()] });
  }
  const heads = await db.User.findAll({ where: db.sequelize.where(db.sequelize.fn('JSON_CONTAINS', db.sequelize.col('roles'), JSON.stringify(ROLE)), 1), attributes: ['user_id', 'name', 'email', 'faculty_id'] });
  const headless = [];
  for (const u of heads) {
    const mine = await programsHeadedBy({ facultyId: u.faculty_id, userId: u.user_id });
    if (!mine.length) headless.push({ user_id: u.user_id, name: u.name, email: u.email });
  }
  return { conflicts, headless };
}

module.exports = {
  ROLE,
  ReplaceProgramHeadError,
  currentHead,
  programsHeadedBy,
  assignProgramHead,
  unassignProgramHead,
  releaseHead,
  programHeadConflicts,
  programHeadRoleProblem,
};
