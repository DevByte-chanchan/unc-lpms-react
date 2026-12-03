'use strict';

const path = require('path');
const { Umzug, SequelizeStorage } = require('umzug');
const { createDatabase } = require('./scripts/createDatabase');
const db = require('./models');

/**
 * Migration names. Umzug runs them in filename order and records each FULL filename in
 * SequelizeMeta, so two files with the same number still run once each, in a fixed order.
 * The one known pair, 016_course_offerings_per_term.js and 016_document_locks.js, already
 * ran on every database and is independent (017 drops what 016_document_locks made), so it
 * keeps its names. Any OTHER repeated number stops the run before anything is migrated.
 */
const KNOWN_DUPLICATE_NUMBERS = new Set(['016']);
function checkMigrationNumbers(dir = path.join(__dirname, 'migrations')) {
  const seen = new Map();
  for (const f of require('fs').readdirSync(dir).filter((n) => n.endsWith('.js')).sort()) {
    const m = /^(\d{3})_/.exec(f);
    if (!m) throw new Error(`[db:migrate] "${f}" doesn't start with a 3-digit number.`);
    seen.set(m[1], [...(seen.get(m[1]) || []), f]);
  }
  const clashes = [...seen].filter(([n, files]) => files.length > 1 && !KNOWN_DUPLICATE_NUMBERS.has(n));
  if (clashes.length) {
    throw new Error('[db:migrate] Two migrations share a number: ' + clashes.map(([, files]) => files.join(' + ')).join('; ') + '. Give the newer one the next free number.');
  }
}

async function runMigrations() {
  checkMigrationNumbers();
  await createDatabase();
  await db.sequelize.authenticate();

  const umzug = new Umzug({
    migrations: {
      glob: path.join(__dirname, 'migrations', '*.js').replace(/\\/g, '/'),
      resolve: ({ name, path: filePath, context }) => {
        const migration = require(filePath);
        return {
          name,
          up: async () => migration.up({ context }),
          down: async () => migration.down({ context }),
        };
      },
    },
    context: { db, sequelize: db.sequelize },
    storage: new SequelizeStorage({ sequelize: db.sequelize }),
    logger: console,
  });

  const executed = await umzug.up();
  console.log(`[db:migrate] Complete. Executed ${executed.length} new migration(s).`);
  return executed;
}

if (require.main === module) {
  runMigrations()
    .then(() => db.sequelize.close())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[db:migrate] Failed:', err);
      process.exit(1);
    });
}

module.exports = { runMigrations, checkMigrationNumbers };
