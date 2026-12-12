'use strict';

/**
 * Built-in course classifications and descriptions (course_catalog_info) from the
 * registrar's Program of Study files in seeders/data/program-of-study:
 * BSIT, BSCS, ACT (Rev 2 workbooks) and BLIS (BLIS_CURR_2023.docx).
 *
 *   npm run catalog:load     an existing database (runs pending migrations first)
 *   npm run db:reset         does it by itself
 *
 * Safe to run again: rows are matched by program and course code and updated.
 */

const db = require('../models');
const { loadCatalogFromFiles } = require('../services/courseCatalog');

async function seedCourseCatalog({ quiet = false } = {}) {
  const result = await loadCatalogFromFiles();
  if (!quiet) {
    const w = result.written;
    console.log(`[catalog] ${result.rows} rows: ${w.inserted} added, ${w.updated} updated, ${w.unchanged} unchanged.`);
    for (const p of result.programs) {
      if (p.missingFile) { console.log(`[catalog] ${p.program}: file not found, skipped.`); continue; }
      console.log(`[catalog] ${p.program} (${p.file}, revision ${p.revision || '—'}): ${p.courses} courses, ${p.classified} classified, ${p.withDescription} with a description.`);
      if (p.noGroup.length) console.log(`[catalog]   no classification: ${p.noGroup.join(', ')}`);
      if (p.noDescription.length) console.log(`[catalog]   no description: ${p.noDescription.join(', ')}`);
      if (p.unmatchedDescriptions.length) console.log(`[catalog]   descriptions for no course: ${p.unmatchedDescriptions.map((u) => `${u.code || ''} ${u.title}`.trim()).join('; ')}`);
    }
  }
  return result;
}

if (require.main === module) {
  const { runMigrations } = require('../migrate');
  runMigrations()
    .then(() => seedCourseCatalog())
    .then(() => db.sequelize.close())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[catalog] Failed:', err);
      process.exit(1);
    });
}

module.exports = { seedCourseCatalog };
