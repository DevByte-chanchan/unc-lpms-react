'use strict';

/**
 * Read-only: lists programs with more than one Program Head (their links name
 * different people) and accounts with the Program Head role that head no program.
 * Changes nothing; fix a program with "Assign Program Head" on the Programs page.
 *
 *   npm run ph:check
 */

const db = require('../models');
const { programHeadConflicts } = require('../services/programHeadService');

programHeadConflicts()
  .then(({ conflicts, headless }) => {
    if (!conflicts.length) console.log('[ph:check] Every program has at most one Program Head.');
    for (const c of conflicts) {
      console.log(`[ph:check] ${c.code} (${c.name}) names ${c.people.length} people as Program Head:`);
      for (const p of c.people) console.log(`             - ${p.name} (by ${p.via})`);
    }
    if (headless.length) {
      console.log('[ph:check] Program Head role but no program:');
      for (const u of headless) console.log(`             - ${u.name} <${u.email}>`);
    }
    return db.sequelize.close();
  })
  .then(() => process.exit(0))
  .catch((err) => { console.error('[ph:check] Failed:', err.message); process.exit(1); });
