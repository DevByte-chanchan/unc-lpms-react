'use strict';

/**
 * Migration 027 — the catalog knows each course's title and units.
 *
 *   course_catalog_info.course_title   "Mathematics in the Modern World"
 *   course_catalog_info.credit         "3 LEC, 0 LAB"   (utils/m1/courseNumbers.js formats)
 *   course_catalog_info.contact_hrs    "3 Hrs Lec"
 *
 * A prerequisite that is a shared GE / PE / NSTP course (MMW, PC, NSTP1k …) or another
 * program's course has no course offering of this program, so its chip shows its title and
 * units from here (services/prerequisiteResolver.js). Filled by the catalog loader and the
 * Program of Study workbook upload; existing rows are filled from the seeded Program of Study
 * files where they have no title yet (nothing else is changed).
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, removeColumnIfPresent } = require('../utils/migrationHelpers');

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  if (!tables.includes('course_catalog_info')) return;
  await addColumnIfMissing(qi, 'course_catalog_info', 'course_title', { type: DataTypes.STRING(150), allowNull: true });
  await addColumnIfMissing(qi, 'course_catalog_info', 'credit', { type: DataTypes.STRING(50), allowNull: true });
  await addColumnIfMissing(qi, 'course_catalog_info', 'contact_hrs', { type: DataTypes.STRING(64), allowNull: true });

  // Titles and units for the rows already there, from the seeded Program of Study files.
  try {
    const catalog = require('../services/courseCatalog');
    const rows = catalog.buildCatalogRows(await catalog.parseSources());
    const key = (p, c) => `${p || '*'}|${String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
    const byKey = new Map(rows.map((r) => [key(r.program_code, r.course_code), r]));
    const [existing] = await sequelize.query('SELECT course_catalog_info_id, program_code, course_code FROM course_catalog_info WHERE course_title IS NULL');
    for (const e of existing) {
      const r = byKey.get(key(e.program_code, e.course_code));
      if (!r || !r.course_title) continue;
      await sequelize.query(
        'UPDATE course_catalog_info SET course_title = :title, credit = :credit, contact_hrs = :hrs WHERE course_catalog_info_id = :id AND course_title IS NULL',
        { replacements: { title: r.course_title, credit: r.credit || null, hrs: r.contact_hrs || null, id: e.course_catalog_info_id } },
      );
    }
  } catch (err) {
    console.warn('[027] catalog titles not filled from the seeded files:', err.message);
  }
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  for (const c of ['course_title', 'credit', 'contact_hrs']) await removeColumnIfPresent(qi, 'course_catalog_info', c);
}

module.exports = { up, down };
