'use strict';

/**
 * Writes docs/database/ERD.md and docs/database/DATA_DICTIONARY.md from the real
 * database (information_schema) and the migration files, not from memory.
 *
 *   node scripts/dbDocs.js                     the database in .env (DB_NAME)
 *   DB_NAME=unc_lpms_reset_check node scripts/dbDocs.js
 *
 * Read only: it never changes the database. Meanings come from
 * scripts/dbDocs.descriptions.js; a Course Assignment column without one is listed
 * and the script exits with code 1.
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { getConfig } = require('../config/database');
const { COURSE_ASSIGNMENT, OTHER, MODULES, ALIASES } = require('./dbDocs.descriptions');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'docs', 'database');
const MIGRATIONS = path.join(__dirname, '..', 'migrations');
// Migrations made for the Dean's consultation revisions.
const DEAN_FIRST = 18;
const DEAN_LAST = 26;

const migNo = (f) => Number(f.slice(0, 3));
const isDean = (f) => migNo(f) >= DEAN_FIRST && migNo(f) <= DEAN_LAST;

/** Which migration creates each table, and which ones add/alter its columns. */
function scanMigrations() {
  const files = fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.js')).sort();
  const created = new Map();   // table → file
  const columns = new Map();   // "table.column" → file
  const touched = new Map();   // table → Set(file)
  for (const f of files) {
    const src = fs.readFileSync(path.join(MIGRATIONS, f), 'utf8');
    const creates = [
      ...src.matchAll(/createTable\(\s*'([A-Za-z_]+)'/g),
      ...src.matchAll(/CREATE TABLE IF NOT EXISTS \\?`([A-Za-z_]+)\\?`/g),
    ].map((m) => m[1]);
    for (const t of creates) if (!created.has(t)) created.set(t, f);
    // addColumnIfMissing(qi | sequelize.getQueryInterface(), 'Table' | T, 'column', …), T being `const T = 'Table'`.
    const consts = new Map([...src.matchAll(/const\s+([A-Za-z_]\w*)\s*=\s*'([A-Za-z_]+)'/g)].map((m) => [m[1], m[2]]));
    for (const m of src.matchAll(/addColumnIfMissing\(\s*(?:qi|sequelize\.getQueryInterface\(\)),\s*(?:'([A-Za-z_]+)'|([A-Za-z_]\w*)),\s*'([A-Za-z_]+)'/g)) {
      const table = m[1] || consts.get(m[2]);
      if (!table) continue;
      if (!columns.has(`${table}.${m[3]}`)) columns.set(`${table}.${m[3]}`, f);
      touched.set(table, (touched.get(table) || new Set()).add(f));
    }
    for (const m of src.matchAll(/ALTER TABLE \\?`([A-Za-z_]+)\\?` MODIFY \\?`([A-Za-z_]+)\\?`/g)) {
      if (!columns.has(`${m[1]}.${m[2]}`)) columns.set(`${m[1]}.${m[2]}`, f);
      touched.set(m[1], (touched.get(m[1]) || new Set()).add(f));
    }
  }
  return { files, created, columns, touched };
}

async function readSchema(conn, schema) {
  const [cols] = await conn.query(
    `SELECT TABLE_NAME t, COLUMN_NAME c, COLUMN_TYPE ct, DATA_TYPE dt, IS_NULLABLE n, COLUMN_DEFAULT d, COLUMN_KEY k, EXTRA x
     FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION`, [schema]);
  const [fks] = await conn.query(
    `SELECT TABLE_NAME t, COLUMN_NAME c, REFERENCED_TABLE_NAME rt, REFERENCED_COLUMN_NAME rc
     FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL`, [schema]);
  const [idx] = await conn.query(
    `SELECT TABLE_NAME t, INDEX_NAME i, NON_UNIQUE nu, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) cols
     FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? GROUP BY TABLE_NAME, INDEX_NAME, NON_UNIQUE`, [schema]);
  const tables = new Map();
  for (const r of cols) {
    if (r.t === 'SequelizeMeta') continue;
    if (!tables.has(r.t)) tables.set(r.t, { name: r.t, columns: [], uniques: [], indexes: [] });
    tables.get(r.t).columns.push(r);
  }
  for (const r of idx) {
    const t = tables.get(r.t);
    if (!t || r.i === 'PRIMARY') continue;
    (Number(r.nu) === 0 ? t.uniques : t.indexes).push({ name: r.i, cols: r.cols.split(',') });
  }
  return { tables, fks };
}

/** Relationships: FOREIGN KEY constraints, plus columns that hold another table's key. */
function relationships(tables, fks) {
  const pkOf = new Map();
  for (const t of tables.values()) {
    const pk = t.columns.filter((c) => c.k === 'PRI');
    if (pk.length === 1 && pk[0].c !== 'id') pkOf.set(pk[0].c, t.name);
  }
  const rels = new Map();
  const add = (from, col, to, enforced) => {
    const key = `${from}.${col}`;
    if (from === to && !ALIASES[col]) return;
    if (!rels.has(key) || enforced) rels.set(key, { from, col, to, enforced });
  };
  for (const f of fks) if (tables.has(f.t) && tables.has(f.rt)) add(f.t, f.c, f.rt, true);
  for (const t of tables.values()) {
    for (const c of t.columns) {
      if (c.k === 'PRI' || !/int$/.test(c.dt)) continue;
      const to = ALIASES[c.c] || pkOf.get(c.c);
      if (to && tables.has(to)) add(t.name, c.c, to, false);
    }
  }
  return [...rels.values()];
}

const moduleOf = (t) => Object.entries(MODULES).find(([, list]) => list.includes(t))?.[0] || 'Other';
const mType = (c) => String(c.dt).replace(/[^a-z0-9]/gi, '') || 'col';

function mermaidEntity(t, { keysOnly, mark, colMark, fkCols }) {
  const lines = [`  ${t.name} {`];
  for (const c of t.columns) {
    const isPk = c.k === 'PRI';
    const isFk = fkCols.has(c.c);
    const isUk = c.k === 'UNI';
    if (keysOnly && !isPk && !isFk && !colMark(c.c)) continue;
    const keys = [isPk && 'PK', isFk && 'FK', isUk && 'UK'].filter(Boolean).join(', ');
    const note = isPk && mark ? mark : colMark(c.c);
    lines.push(`    ${mType(c)} ${c.c}${keys ? ' ' + keys : ''}${note ? ` "${note}"` : ''}`);
  }
  lines.push('  }');
  return lines.join('\n');
}

function relLine(r, tables) {
  const col = tables.get(r.from).columns.find((c) => c.c === r.col);
  const parent = col && col.n === 'NO' ? '||' : 'o|';
  return `  ${r.to} ${parent}${r.enforced ? '--' : '..'}o{ ${r.from} : "${r.col}"`;
}

function writeErd({ tables, rels, mig, schema }) {
  const deanTable = (t) => mig.created.has(t) && isDean(mig.created.get(t));
  const tableMark = (t) => (deanTable(t) ? `DEAN REVISION - ${mig.created.get(t).slice(0, 3)}` : '');
  const colMarkFor = (t) => (c) => {
    const f = mig.columns.get(`${t}.${c}`);
    return f && isDean(f) && !deanTable(t) ? `DEAN REVISION - ${f.slice(0, 3)}` : '';
  };
  const fkColsOf = (t) => new Set(rels.filter((r) => r.from === t).map((r) => r.col));

  const out = [];
  out.push('# Database ERD');
  out.push('');
  out.push(`Generated by \`server/scripts/dbDocs.js\` from the \`${schema}\` database (MySQL 8, ${tables.size} tables, migrations 001–${String(migNo(mig.files[mig.files.length - 1])).padStart(3, '0')}). Do not edit by hand: run \`node scripts/dbDocs.js\` in \`server\` after a migration.`);
  out.push('');
  out.push('**How to read it**');
  out.push('');
  out.push('- One diagram per module, then a whole-database overview. Each module diagram shows its own tables (keys and the Dean-revision columns) and the tables of other modules it points to.');
  out.push('- Solid line `--`: a real FOREIGN KEY constraint. Dotted line `..`: the column holds that table\'s key but the database has no constraint (the application keeps it consistent). Most Course Assignment links are dotted.');
  out.push('- `"DEAN REVISION - 0NN"` on a table\'s primary key: the table was added for the Dean\'s consultation revisions by migration 0NN. On a column: that column was added to an older table by migration 0NN. See [CHANGES_FROM_DEAN_CONSULTATION.md](CHANGES_FROM_DEAN_CONSULTATION.md).');
  out.push('- Roles are not a table: they are a JSON list on `Users.roles`.');
  out.push('- Every column, type and default of the Course Assignment tables: [DATA_DICTIONARY.md](DATA_DICTIONARY.md).');
  out.push('');

  const order = ['Shared', 'Course Assignment', 'Composition', 'Submissions', 'TOS', 'Other'];
  for (const mod of order) {
    const own = [...tables.keys()].filter((t) => moduleOf(t) === mod).sort();
    if (!own.length) continue;
    const ownSet = new Set(own);
    const modRels = rels.filter((r) => ownSet.has(r.from));
    const refs = [...new Set(modRels.map((r) => r.to).filter((t) => !ownSet.has(t)))].sort();
    out.push(`## ${mod}`);
    out.push('');
    const dean = own.filter(deanTable);
    out.push(`${own.length} tables${dean.length ? `; added for the Dean's revisions: ${dean.map((t) => `\`${t}\``).join(', ')}` : ''}.${refs.length ? ` Tables of other modules it points to are shown with their primary key only: ${refs.map((t) => `\`${t}\``).join(', ')}.` : ''}`);
    out.push('');
    out.push('```mermaid');
    out.push('erDiagram');
    for (const t of own) out.push(mermaidEntity(tables.get(t), { keysOnly: true, mark: tableMark(t), colMark: colMarkFor(t), fkCols: fkColsOf(t) }));
    for (const t of refs) {
      const pk = tables.get(t).columns.find((c) => c.k === 'PRI');
      out.push(`  ${t} {\n    ${mType(pk)} ${pk.c} PK "${moduleOf(t)}"\n  }`);
    }
    for (const r of modRels) out.push(relLine(r, tables));
    out.push('```');
    out.push('');
  }

  out.push('## Whole database (overview)');
  out.push('');
  out.push('Every table with its primary key, and every relationship. Module of each table in quotes.');
  out.push('');
  out.push('```mermaid');
  out.push('erDiagram');
  for (const t of [...tables.keys()].sort()) {
    const pk = tables.get(t).columns.find((c) => c.k === 'PRI');
    const note = [moduleOf(t), deanTable(t) ? tableMark(t) : ''].filter(Boolean).join(' - ');
    out.push(`  ${t} {\n    ${pk ? mType(pk) : 'int'} ${pk ? pk.c : 'id'} PK "${note}"\n  }`);
  }
  for (const r of rels) out.push(relLine(r, tables));
  out.push('```');
  out.push('');
  fs.writeFileSync(path.join(OUT, 'ERD.md'), out.join('\n'));
}

const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

function writeDictionary({ tables, rels, mig, schema }) {
  const missing = [];
  const out = [];
  out.push('# Data Dictionary — Course Assignment');
  out.push('');
  out.push(`Generated by \`server/scripts/dbDocs.js\` from the \`${schema}\` database. Types, NULL, defaults and keys are read from MySQL's \`information_schema\`; the descriptions are in \`server/scripts/dbDocs.descriptions.js\`. Do not edit by hand.`);
  out.push('');
  out.push('**Key column**: `PK` primary key · `FK → t` FOREIGN KEY constraint to table t · `→ t` holds table t\'s key, no constraint (kept by the application) · `UK` part of a unique index (named below the table).');
  out.push('');
  out.push('`academic_periods` is listed here because Course Assignment maintains it (the VPAA\'s term setup), though every module reads it.');
  out.push('');
  out.push('## Tables');
  out.push('');
  const mine = Object.keys(COURSE_ASSIGNMENT).filter((t) => tables.has(t));
  for (const t of mine) {
    const f = mig.created.get(t);
    out.push(`- [\`${t}\`](#${t.toLowerCase()})${f && isDean(f) ? ' — *Dean revision*' : ''}`);
  }
  out.push('');
  for (const t of mine) {
    const info = COURSE_ASSIGNMENT[t];
    const table = tables.get(t);
    const created = mig.created.get(t) || '001_create_unified_superset_schema.js';
    const later = [...(mig.touched.get(t) || [])].filter((f) => f !== created);
    out.push(`### ${t}`);
    out.push('');
    out.push(info.purpose);
    out.push('');
    out.push(`*Created by* \`${created}\`${isDean(created) ? ' (Dean revision)' : ''}${later.length ? `; *changed by* ${later.map((f) => `\`${f}\``).join(', ')}` : ''}.`);
    out.push('');
    out.push('| Column | Type | Null | Default | Key | Description |');
    out.push('|---|---|---|---|---|---|');
    const uqCols = new Set(table.uniques.flatMap((u) => u.cols));
    for (const c of table.columns) {
      const rel = rels.find((r) => r.from === t && r.col === c.c);
      const keys = [
        c.k === 'PRI' && 'PK',
        rel && (rel.enforced ? `FK → ${rel.to}` : `→ ${rel.to}`),
        uqCols.has(c.c) && 'UK',
      ].filter(Boolean).join(', ');
      const def = c.d === null ? (c.x.includes('auto_increment') ? 'auto' : '—') : String(c.d);
      let desc = info.columns[c.c];
      if (!desc && /^(created_?at|createdAt)$/i.test(c.c)) desc = 'When the row was created.';
      if (!desc && /^(updated_?at|updatedAt)$/i.test(c.c)) desc = 'When the row was last changed.';
      if (!desc) { missing.push(`${t}.${c.c}`); desc = '—'; }
      const added = mig.columns.get(`${t}.${c.c}`);
      if (added && added !== created) desc += ` *(added by ${added.slice(0, 3)}${isDean(added) ? ', Dean revision' : ''})*`;
      out.push(`| \`${c.c}\` | ${esc(c.ct)} | ${c.n === 'YES' ? 'YES' : 'NO'} | ${esc(def)} | ${keys || ''} | ${esc(desc)} |`);
    }
    const named = [...table.uniques.map((u) => `unique \`${u.name}\` (${u.cols.join(', ')})`), ...table.indexes.map((u) => `index \`${u.name}\` (${u.cols.join(', ')})`)];
    if (named.length) {
      out.push('');
      out.push(`Indexes: ${named.join('; ')}.`);
    }
    out.push('');
  }

  out.push('## Other modules\' tables');
  out.push('');
  for (const mod of ['Shared', 'Composition', 'Submissions', 'TOS']) {
    const list = [...tables.keys()].filter((t) => moduleOf(t) === mod && !COURSE_ASSIGNMENT[t]).sort();
    if (!list.length) continue;
    out.push(`### ${mod}`);
    out.push('');
    out.push('| Table | Purpose |');
    out.push('|---|---|');
    for (const t of list) {
      if (!OTHER[t]) missing.push(`${t} (purpose)`);
      out.push(`| \`${t}\` | ${esc(OTHER[t] || '—')} |`);
    }
    out.push('');
  }
  const unplaced = [...tables.keys()].filter((t) => moduleOf(t) === 'Other');
  if (unplaced.length) missing.push(...unplaced.map((t) => `${t} (no module)`));
  fs.writeFileSync(path.join(OUT, 'DATA_DICTIONARY.md'), out.join('\n'));
  return missing;
}

async function main() {
  const cfg = getConfig();
  const conn = await mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.username,
    password: cfg.password,
    ...(cfg.dialectOptions?.ssl ? { ssl: cfg.dialectOptions.ssl } : {}),
  });
  try {
    const { tables, fks } = await readSchema(conn, cfg.database);
    if (!tables.size) throw new Error(`Database "${cfg.database}" has no tables. Run npm run db:migrate first.`);
    const mig = scanMigrations();
    const rels = relationships(tables, fks);
    fs.mkdirSync(OUT, { recursive: true });
    writeErd({ tables, rels, mig, schema: cfg.database });
    const missing = writeDictionary({ tables, rels, mig, schema: cfg.database });
    console.log(`[db:docs] ${tables.size} tables, ${rels.length} relationships (${rels.filter((r) => r.enforced).length} FOREIGN KEY constraints) → docs/database/ERD.md, DATA_DICTIONARY.md`);
    if (missing.length) {
      console.error(`[db:docs] No description for: ${missing.join(', ')}`);
      process.exitCode = 1;
    }
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  main().catch((err) => { console.error('[db:docs] Failed:', err.message); process.exit(1); });
}
