'use strict';

/**
 * The registrar's curriculum/block codes per program (program_registrar_codes),
 * as the map the Teaching Assignment / Subject Offerings readers use to tell a
 * section's program: { OB: 'BSIT', KT: 'BSIT', P7: 'LIS', H6: 'LIS', … }.
 * The values are the readers' program keys (programKeyFromPrefixes), so BLIS → LIS.
 */

const db = require('../models');
const { programCoursePrefixes, programKeyFromPrefixes } = require('../utils/m1/courseCodeRules');

async function registrarSectionPrograms() {
  try {
    const rows = await db.ProgramRegistrarCode.findAll({ raw: true });
    if (!rows.length) return {};
    const programs = await db.Program.findAll({ where: { program_id: [...new Set(rows.map((r) => r.program_id))] }, attributes: ['program_id', 'code'], raw: true });
    const keyOf = new Map(programs.map((p) => [Number(p.program_id), programKeyFromPrefixes(programCoursePrefixes(p.code)) || String(p.code || '').toUpperCase()]));
    const out = {};
    for (const r of rows) {
      const id = String(r.registrar_id || '').toUpperCase();
      if (id && keyOf.get(Number(r.program_id))) out[id] = keyOf.get(Number(r.program_id));
    }
    return out;
  } catch {
    return {};   // before migration 019: the built-in section prefixes only
  }
}

module.exports = { registrarSectionPrograms };
