'use strict';

/**
 * Migration 030 — the school calendar's file is kept in the database.
 *
 *   school_calendar_chunks   the uploaded calendar's bytes (picture or PDF), in parts of
 *                            at most 512 KB, keyed by (school_calendar_id, chunk_index).
 *
 * The file used to be kept only on the server's disk (storage/calendars), which the host
 * wipes on every redeploy, so the "View school calendar" picture broke. Files still on
 * this server's disk are copied in the first time they are opened.
 */

async function up({ context: { sequelize } }) {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS \`school_calendar_chunks\` (
      \`school_calendar_id\` INT UNSIGNED NOT NULL,
      \`chunk_index\` INT UNSIGNED NOT NULL,
      \`data\` MEDIUMBLOB NOT NULL,
      PRIMARY KEY (\`school_calendar_id\`, \`chunk_index\`)
    )
  `);
}

async function down({ context: { sequelize } }) {
  await sequelize.query('DROP TABLE IF EXISTS `school_calendar_chunks`');
}

module.exports = { up, down };
