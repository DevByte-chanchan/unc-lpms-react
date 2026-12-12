'use strict';

/**
 * Migration 012 — outdated references are highlighted, not blocked.
 *
 * Panel feedback (Nov 2026): a title past the recency window stays usable and is
 * flagged for the Director (some subjects have nothing newer). Turns blocking off
 * on the one CatalogSettings row; the Director can turn it back on in Reference rules.
 */

async function up({ context: { sequelize } }) {
  await sequelize.query('UPDATE CatalogSettings SET enforce_recency = 0 WHERE id = 1');
}

async function down({ context: { sequelize } }) {
  await sequelize.query('UPDATE CatalogSettings SET enforce_recency = 1 WHERE id = 1');
}

module.exports = { up, down };
