'use strict';

const { QueryTypes } = require('sequelize');
const { getConfig } = require('../config/database');
const { runMigrations } = require('../migrate');
const { seedIntegratedMaster } = require('../seeders/seedIntegratedMaster');
const { seedCourseCatalog } = require('../seeders/seedCourseCatalog');
const db = require('../models');

let resetInProgress = false;
let resetState = {
  inProgress: false,
  stage: 'idle', // 'idle' | 'wiping' | 'migrating' | 'seeding_master' | 'seeding_catalog' | 'done' | 'error'
  message: '',
  startedAt: null,
  finishedAt: null,
  error: null,
  droppedCount: 0,
};

function isResetInProgress() {
  return resetInProgress;
}

function getResetStatus() {
  return { ...resetState };
}

function updateStage(stage, message, extra = {}) {
  resetState = {
    ...resetState,
    stage,
    message,
    ...extra,
  };
}

/**
 * Safely wipes all tables & views inside the live MySQL/TiDB database WITHOUT closing
 * Sequelize's connection pool or dropping the database schema itself, then re-runs
 * all migrations and reseeds initial data.
 */
async function wipeAndReseedLiveDatabase() {
  if (resetInProgress) {
    const err = new Error('A database reset is already in progress. Please wait a moment.');
    err.status = 409;
    throw err;
  }

  resetInProgress = true;
  resetState = {
    inProgress: true,
    stage: 'wiping',
    message: 'Dropping existing tables…',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
    droppedCount: 0,
  };

  const cfg = getConfig();
  const qi = db.sequelize.getQueryInterface();

  try {
    const tables = await db.sequelize.query(
      `SELECT TABLE_NAME, TABLE_TYPE FROM information_schema.TABLES WHERE TABLE_SCHEMA = :schema`,
      {
        replacements: { schema: cfg.database },
        type: QueryTypes.SELECT,
      }
    );

    await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
    try {
      for (const row of tables) {
        const name = String(row.TABLE_NAME || '').replace(/`/g, '``');
        if (!name) continue;
        if (String(row.TABLE_TYPE).toUpperCase() === 'VIEW') {
          await db.sequelize.query(`DROP VIEW IF EXISTS \`${name}\``);
        } else {
          await db.sequelize.query(`DROP TABLE IF EXISTS \`${name}\``);
        }
      }
    } finally {
      await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');
    }

    updateStage('migrating', 'Running database migrations…', { droppedCount: tables.length });
    // Re-run all migrations (creates all tables & triggers cleanly on the live pool)
    await runMigrations();

    updateStage('seeding_master', 'Seeding users, academic terms, courses, and sample learning plans…');
    // Re-seed all initial integrated-lpms data (roles, periods, depts, programs, courses, HCI & OOP)
    await seedIntegratedMaster();

    updateStage('seeding_catalog', 'Seeding program course catalog…');
    await seedCourseCatalog();

    const result = { ok: true, droppedCount: tables.length, database: cfg.database };
    resetState = {
      inProgress: false,
      stage: 'done',
      message: 'Database wiped and reseeded with initial data.',
      startedAt: resetState.startedAt,
      finishedAt: new Date().toISOString(),
      error: null,
      droppedCount: tables.length,
    };
    console.log(`[db:reset] Wipe & reseed completed (${tables.length} table(s) rebuilt in ${cfg.database}).`);
    return result;
  } catch (err) {
    resetState = {
      inProgress: false,
      stage: 'error',
      message: 'Database reset failed.',
      startedAt: resetState.startedAt,
      finishedAt: new Date().toISOString(),
      error: err?.message || 'Unknown error during wipe & reseed.',
      droppedCount: resetState.droppedCount,
    };
    console.error('[db:reset] Wipe & reseed failed:', err?.message || err);
    throw err;
  } finally {
    void qi;
    resetInProgress = false;
  }
}

/**
 * Starts wipe & reseed asynchronously in the background so HTTP proxies (Render / Cloudflare)
 * never time out mid-migration on remote databases like TiDB Serverless.
 */
function startWipeAndReseedAsync({ onSuccess } = {}) {
  if (resetInProgress) {
    return { started: false, alreadyRunning: true, status: getResetStatus() };
  }

  // Kick off immediately; wipeAndReseedLiveDatabase synchronously flips resetInProgress = true
  // before its first await so concurrent callers see alreadyRunning = true immediately.
  const promise = wipeAndReseedLiveDatabase();
  promise
    .then((result) => {
      if (typeof onSuccess === 'function') {
        return Promise.resolve(onSuccess(result)).catch(() => {});
      }
      return undefined;
    })
    .catch(() => {
      // Error already recorded in resetState and logged
    });

  return { started: true, alreadyRunning: false, status: getResetStatus() };
}

module.exports = {
  wipeAndReseedLiveDatabase,
  startWipeAndReseedAsync,
  getResetStatus,
  isResetInProgress,
};
