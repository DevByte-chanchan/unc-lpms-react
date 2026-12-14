'use strict';

/**
 * "Create missing accounts" (CA-REQ-19/21): the account for every listed record that still has none — the same
 * work as one row's account (recordAccounts.provision → accountService.grantRole), one record at a time, one email
 * at a time. Used by the Departments (Deans), Faculty and Industry Consultants pages.
 *
 *   runBulkInvite(req, res, { kind, ids, load, allowed, action })
 *     ids      the records to try (the page sends the ones it showed); eligibility is checked again here
 *     load     id → the record (or null)
 *     allowed  record → true when this user may act on it (a Dean: their own department's faculty)
 *     body.retry: true → records whose account exists but whose email failed get a new temporary password.
 *     ?stream=1 → application/x-ndjson: { type: 'start', total }, one { type: 'result', ... } per record as it
 *               finishes, { type: 'done', summary }; otherwise one JSON { results, summary }.
 * Never a second account: the account is looked up by email right before it is made, and a record already being
 * worked on (a double click, a second tab) is skipped. A failure is recorded for that record; the rest go on.
 * One AuditLogs entry for the run (the accounts and emails have their own entries).
 */

const db = require('../models');
const { sendNewTempPassword, accessByUserId, accessFor, mailNotice } = require('./accountService');
const { userFor, missingReason, provision, emailOf, nameOf } = require('./recordAccounts');

const MAIL_OK = new Set(['sent', 'captured', 'scheduled']);
const inFlight = new Set(); // `${kind}:${id}` being worked on now, across requests
const MAX_IDS = 200;

const idOf = (kind, r) => (kind === 'department' ? r.dept_id : kind === 'faculty' ? r.faculty_id : r.industry_consultant_id);

function baseOf(kind, r) {
  const id = idOf(kind, r);
  const base = { id, name: kind === 'department' ? r.name : nameOf(kind, r), email: emailOf(kind, r) };
  if (kind === 'department') Object.assign(base, { dept_id: id, code: r.code, dean: r.dean });
  if (kind === 'faculty') Object.assign(base, { faculty_no: r.faculty_no });
  return base;
}

async function inviteOne(kind, id, { load, allowed, actor, retry }) {
  const r = await load(id);
  if (!r || (allowed && !allowed(r))) return { id, ...(kind === 'department' ? { dept_id: id } : {}), status: 'skipped', reason: 'Not found' };
  const base = baseOf(kind, r);
  const key = `${kind}:${base.id}`;
  if (inFlight.has(key)) return { ...base, status: 'skipped', reason: 'Already being created' };
  inFlight.add(key);
  try {
    const user = await userFor(kind, r);
    const access = user ? (await accessByUserId([user.user_id])).get(user.user_id) : accessFor(null);
    let reason = missingReason(kind, r, user);
    if (reason === 'Has an account') {
      reason = retry && access && access.status === 'failed' ? null
        : (access && access.status === 'active' ? 'Account active' : (access && access.label) || 'Has an account');
    }
    if (reason) return { ...base, status: 'skipped', reason, access };

    const result = user
      ? { ...(await sendNewTempPassword({ userId: user.user_id, actor, source: kind, periodId: r.academic_period_id })), resent: true }
      : await provision(kind, r, actor);
    const after = (await accessByUserId([result.user.user_id])).get(result.user.user_id);
    const message = mailNotice(result, nameOf(kind, r));
    if (!result.mail || !MAIL_OK.has(result.mail.status)) {
      return { ...base, status: 'failed', reason: (result.mail && result.mail.reason) || 'The email was not sent.', access: after, message };
    }
    return { ...base, status: 'created', access: after, message };
  } catch (err) {
    // Our own account errors say what to do; anything else stays generic (no internals).
    const known = err && err.status && err.message;
    return { ...base, status: 'failed', reason: known ? err.message : 'The account could not be created. Try again.' };
  } finally {
    inFlight.delete(key);
  }
}

async function runBulkInvite(req, res, { kind, ids, load, allowed = null, action }) {
  const retry = req.body?.retry === true;
  const stream = req.query?.stream === '1';
  if (stream) {
    res.status(200);
    res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.write(JSON.stringify({ type: 'start', total: ids.length }) + '\n');
  }
  const results = [];
  for (const id of ids) {
    if (stream && res.destroyed) break; // the page went away: stop before the next email
    const r = await inviteOne(kind, id, { load, allowed, actor: req.user, retry });
    results.push(r);
    if (stream) res.write(JSON.stringify({ type: 'result', ...r }) + '\n');
  }
  const summary = {
    total: results.length,
    created: results.filter((r) => r.status === 'created').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };
  if (db.AuditLog) {
    const actor = req.user || {};
    await db.AuditLog.create({
      actor_user_id: actor.user_id || actor.id || null,
      actor_name: actor.name || null,
      actor_role: actor.activeRole || actor.role || null,
      action: retry ? `${action}.retry` : action,
      entity_type: kind,
      entity_id: null,
      outcome: summary.failed ? 'partial' : 'success',
      details: JSON.stringify({
        ...summary,
        created_ids: results.filter((r) => r.status === 'created').map((r) => r.id),
        failed_ids: results.filter((r) => r.status === 'failed').map((r) => r.id),
      }).slice(0, 4000),
      ip_address: String(req.ip || req.socket?.remoteAddress || '').slice(0, 64),
    }).catch(() => {});
  }
  if (stream) {
    res.write(JSON.stringify({ type: 'done', summary }) + '\n');
    return res.end();
  }
  return res.json({ results, summary });
}

/** The ids of the request body (at most 200), or null when none were sent; 400 is the caller's to send. */
function askedIds(req) {
  if (!Array.isArray(req.body?.ids)) return null;
  return [...new Set(req.body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}

module.exports = { runBulkInvite, askedIds, MAX_IDS };
