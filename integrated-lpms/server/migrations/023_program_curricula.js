'use strict';

/**
 * Migration 023 — curriculum revisions side by side.
 *
 *   program_curricula        one row per uploaded Program of Study revision of a program
 *                            (revision, CMO, effectivity, source file, uploaded at/by).
 *                            A new revision never replaces an older one.
 *   curriculum_courses       that revision's courses (code, title, units, hours, year
 *                            level, semester, prerequisites).
 *   curriculum_year_levels   per program and term: which revision each year level (1–4)
 *                            follows. A new revision starts at 1st Year and moves up one
 *                            year level each school year (services/curriculumService.js).
 *
 * Existing data: each program's current Program of Study becomes its first revision
 * (from its kept PDFs' header and its courses as the terms have them), mapped to all
 * four year levels in every term the program has courses. No offering is rewritten,
 * so nothing changes on screen.
 */

const { DataTypes, QueryTypes } = require('sequelize');

const YEAR = { 'FIRST YEAR': 1, 'SECOND YEAR': 2, 'THIRD YEAR': 3, 'FOURTH YEAR': 4 };
const parseJson = (v) => { if (!v) return null; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return null; } };

async function backfill(sequelize) {
  const q = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
  const programs = await q('SELECT DISTINCT program_id FROM ProgramCourseOfferings');
  for (const { program_id: programId } of programs) {
    const had = await q('SELECT curriculum_id FROM program_curricula WHERE program_id = :programId LIMIT 1', { programId });
    if (had.length) continue;
    const docs = await q("SELECT revision, cmo, effectivity, original_name, created_at, uploaded_by_account_id FROM curriculum_documents WHERE program_id = :programId AND status = 'active' ORDER BY created_at DESC", { programId });
    const doc = docs[0] || null;
    const offerings = await q(`SELECT o.academic_period_id, o.course_snapshot, o.archived, c.course_no, c.course_title, c.credit, c.contact_hrs, c.cmo,
        c.year_lvl, c.semester, c.prerequisites_text, p.sort_order
      FROM ProgramCourseOfferings o JOIN Courses c ON c.course_id = o.course_id
      LEFT JOIN academic_periods p ON p.academic_period_id = o.academic_period_id
      WHERE o.program_id = :programId ORDER BY p.sort_order ASC, o.pc_offering_id ASC`, { programId });
    if (!offerings.length) continue;
    // The newest term's copy of each course wins.
    const courses = new Map();
    for (const o of offerings) {
      const snap = parseJson(o.course_snapshot) || {};
      const pick = (f) => (snap[f] !== undefined && snap[f] !== null ? snap[f] : o[f]);
      courses.set(String(o.course_no).toUpperCase(), {
        course_no: o.course_no, course_title: pick('course_title'), credit: pick('credit'), contact_hrs: pick('contact_hrs'),
        year_level: YEAR[pick('year_lvl')] || null, semester: Number(pick('semester')) || null, prerequisites_text: pick('prerequisites_text'),
        cmo: pick('cmo'),
      });
    }
    const cmo = (doc && doc.cmo) || [...courses.values()].map((c) => c.cmo).find(Boolean) || null;
    await sequelize.query(`INSERT INTO program_curricula (program_id, revision, cmo, effective_term, source_file, uploaded_at, uploaded_by, created_at, updated_at)
      VALUES (:programId, :revision, :cmo, :eff, :src, :at, :by, NOW(), NOW())`, {
      replacements: {
        programId, revision: (doc && doc.revision) || '1', cmo, eff: (doc && doc.effectivity) || null,
        src: doc ? docs.map((d) => d.original_name).filter((v, i, a) => a.indexOf(v) === i).join(' + ') : 'Existing courses',
        at: doc ? doc.created_at : new Date(), by: doc ? doc.uploaded_by_account_id : null,
      },
    });
    const [{ id }] = await q('SELECT curriculum_id AS id FROM program_curricula WHERE program_id = :programId ORDER BY curriculum_id DESC LIMIT 1', { programId });
    for (const c of courses.values()) {
      await sequelize.query(`INSERT INTO curriculum_courses (curriculum_id, course_no, course_title, credit, contact_hrs, year_level, semester, prerequisites_text, created_at, updated_at)
        VALUES (:id, :no, :title, :credit, :hrs, :year, :sem, :pre, NOW(), NOW())`, {
        replacements: { id, no: c.course_no, title: c.course_title || c.course_no, credit: c.credit || null, hrs: c.contact_hrs || null, year: c.year_level, sem: c.semester, pre: c.prerequisites_text || null },
      });
    }
    const terms = [...new Set(offerings.map((o) => o.academic_period_id).filter(Boolean))];
    const open = await q("SELECT academic_period_id FROM academic_periods WHERE is_active = 1 OR status = 'Upcoming'");
    for (const t of [...new Set([...terms, ...open.map((o) => o.academic_period_id)])]) {
      for (const year of [1, 2, 3, 4]) {
        await sequelize.query(`INSERT IGNORE INTO curriculum_year_levels (program_id, academic_period_id, year_level, curriculum_id, created_at, updated_at)
          VALUES (:programId, :t, :year, :id, NOW(), NOW())`, { replacements: { programId, t, year, id } });
      }
    }
  }
}

async function up({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  const ts = {
    created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
    updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP') },
  };
  if (!tables.includes('program_curricula')) {
    await qi.createTable('program_curricula', {
      curriculum_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
      program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      revision: { type: DataTypes.STRING(16), allowNull: false },
      cmo: { type: DataTypes.STRING(100), allowNull: true },
      effective_term: { type: DataTypes.STRING(100), allowNull: true },
      source_file: { type: DataTypes.STRING(255), allowNull: true },
      uploaded_at: { type: DataTypes.DATE, allowNull: true },
      uploaded_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      ...ts,
    });
    await qi.addIndex('program_curricula', ['program_id', 'revision'], { unique: true, name: 'uq_program_curriculum_revision' });
  }
  if (!tables.includes('curriculum_courses')) {
    await qi.createTable('curriculum_courses', {
      curriculum_course_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
      curriculum_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      course_no: { type: DataTypes.STRING(32), allowNull: false },
      course_title: { type: DataTypes.STRING(150), allowNull: false },
      credit: { type: DataTypes.STRING(50), allowNull: true },
      contact_hrs: { type: DataTypes.STRING(64), allowNull: true },
      year_level: { type: DataTypes.INTEGER, allowNull: true },
      semester: { type: DataTypes.INTEGER, allowNull: true },
      prerequisites_text: { type: DataTypes.TEXT, allowNull: true },
      ...ts,
    });
    await qi.addIndex('curriculum_courses', ['curriculum_id', 'course_no'], { unique: true, name: 'uq_curriculum_course' });
  }
  if (!tables.includes('curriculum_year_levels')) {
    await qi.createTable('curriculum_year_levels', {
      curriculum_year_level_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
      program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      year_level: { type: DataTypes.INTEGER, allowNull: false },
      curriculum_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      set_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      ...ts,
    });
    await qi.addIndex('curriculum_year_levels', ['program_id', 'academic_period_id', 'year_level'], { unique: true, name: 'uq_curriculum_year_level' });
  }
  await backfill(sequelize);
}

async function down({ context: { sequelize } }) {
  const qi = sequelize.getQueryInterface();
  const tables = (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
  for (const t of ['curriculum_year_levels', 'curriculum_courses', 'program_curricula']) if (tables.includes(t)) await qi.dropTable(t);
}

module.exports = { up, down, backfill };
