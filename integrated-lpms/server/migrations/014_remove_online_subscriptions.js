'use strict';

/**
 * Migration 014 — the Online Subscriptions reference type is removed.
 *
 * The library does not use it. References stored with it are kept and become
 * Online Resources (a link to an online source), so no plan loses a citation.
 * The down step cannot tell which ones were subscriptions, so it changes nothing.
 */

async function up({ context: { sequelize } }) {
  await sequelize.query("UPDATE `References` SET type = 'Online Resources' WHERE type IN ('Online Subscriptions', 'Online Subscription')");
}

async function down() {}

module.exports = { up, down };
