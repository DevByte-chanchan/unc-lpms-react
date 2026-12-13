'use strict';

/**
 * Sends the account emails an upload held back.
 *
 * An upload's new accounts and added roles are recorded at once (so the Access
 * column shows them), but their emails wait as 'scheduled' AccountInvitations
 * rows until the 30-second undo window is over. Every few seconds this sends
 * the ones that are due; an undone upload has cancelled its rows by then
 * (accountService.cancelScheduledForBatch), so it sends nothing.
 *
 * The mailer still decides delivery (MAIL_MODE, MAIL_DEV_ALLOWLIST).
 */

const { Op } = require('sequelize');
const db = require('../models');
const { deliverScheduled } = require('./accountService');

const INTERVAL_MS = 5 * 1000;
let timer = null;
let running = false;

/** Send every held email that is due. Returns how many were handled. */
async function sendDueAccountEmails(now = new Date()) {
  const { isResetInProgress } = require('./resetDatabaseService');
  if (running || isResetInProgress()) return 0;
  running = true;
  let handled = 0;
  try {
    const due = await db.AccountInvitation.findAll({
      where: { status: 'scheduled', send_after: { [Op.lte]: now } },
      order: [['account_invitation_id', 'ASC']],
      limit: 50,
    });
    for (const row of due) {
      // Claim it first, so two workers (or a restart) never send it twice.
      const [claimed] = await db.AccountInvitation.update(
        { status: 'sending' },
        { where: { account_invitation_id: row.account_invitation_id, status: 'scheduled' } },
      );
      if (!claimed) continue;
      try {
        await row.reload();
        await deliverScheduled(row);
      } catch (err) {
        await row.update({ status: 'failed', last_error: String(err.message || err).slice(0, 255) }).catch(() => {});
      }
      handled += 1;
    }
  } finally {
    running = false;
  }
  return handled;
}

function startAccountEmailWorker() {
  if (timer) return;
  timer = setInterval(() => {
    sendDueAccountEmails().catch((err) => console.warn('[accountEmailWorker]', err.message));
  }, INTERVAL_MS);
  if (timer.unref) timer.unref();
}

function stopAccountEmailWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { sendDueAccountEmails, startAccountEmailWorker, stopAccountEmailWorker };
