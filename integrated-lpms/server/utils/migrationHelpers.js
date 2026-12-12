'use strict';

/**
 * Helpers for additive migrations.
 *
 * Migration 001 builds every table with `model.sync()`, so on a fresh
 * `npm run db:reset` a column added to a model already exists by the time a
 * later migration runs. These helpers make each later migration safe in both
 * cases: a fresh database (column already there) and an existing one (column
 * missing).
 */

async function columnExists(qi, table, column) {
  const desc = await qi.describeTable(table);
  return Object.prototype.hasOwnProperty.call(desc, column);
}

async function addColumnIfMissing(qi, table, column, spec) {
  if (await columnExists(qi, table, column)) return false;
  await qi.addColumn(table, column, spec);
  return true;
}

async function removeColumnIfPresent(qi, table, column) {
  if (!(await columnExists(qi, table, column))) return false;
  await qi.removeColumn(table, column);
  return true;
}

async function indexExists(qi, table, name) {
  const indexes = await qi.showIndex(table);
  return indexes.some((ix) => ix.name === name);
}

/** True if any unique index covers exactly this one column. */
async function uniqueIndexOn(qi, table, column) {
  const indexes = await qi.showIndex(table);
  return indexes.some((ix) => ix.unique && ix.fields.length === 1 && ix.fields[0].attribute === column);
}

module.exports = {
  columnExists,
  addColumnIfMissing,
  removeColumnIfPresent,
  indexExists,
  uniqueIndexOn,
};
