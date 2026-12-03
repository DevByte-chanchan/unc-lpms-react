'use strict';

/**
 * The kept Program of Study PDFs (ported from the stand-alone module,
 * services/curriculumDocuments.js).
 *
 * A course offerings upload from the registrar's Program of Study keeps its
 * PDFs so the Dean and the Program Head can open them later ("View Program of
 * Study"). Files are stored once by their SHA-256 under storage/curriculum; a
 * new revision supersedes the active files it replaces; undoing the upload takes
 * its files back and puts the superseded ones back.
 */

const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const db = require('../models');

const DEFAULT_STORAGE_DIR = path.resolve(__dirname, '..', 'storage', 'curriculum');
const storageDir = () => process.env.CURRICULUM_STORAGE_DIR || DEFAULT_STORAGE_DIR;
const SHA_RE = /^[a-f0-9]{64}$/;

/** The kinds of Program of Study file kept: the PDFs, and the registrar's workbook / Word curriculum. */
const EXTS = ['pdf', 'xlsx', 'xls', 'docx'];
const MIME_OF_EXT = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
/** 'pdf' / 'xlsx' / 'xls' / 'docx' from a file name (anything else counts as a PDF, as before). */
function extOf(name) {
  const e = String(path.extname(String(name || ''))).slice(1).toLowerCase();
  return EXTS.includes(e) ? e : 'pdf';
}

/** The stored file for a hash, or null for anything that isn't one (no path tricks). */
function storedPath(sha256, ext = 'pdf', dir = storageDir()) {
  const sha = String(sha256 || '');
  if (!SHA_RE.test(sha)) return null;
  if (!EXTS.includes(ext)) return null;
  const base = path.resolve(dir);
  const full = path.resolve(base, `${sha}.${ext}`);
  return path.dirname(full) === base ? full : null;
}

function sanitizeName(name) {
  const base = String(name || 'program-of-study.pdf').split(/[\\/]/).pop();
  const cleaned = base.replace(/[\u0000-\u001f\u007f"<>|*?:]/g, '_').replace(/\s+/g, ' ').trim() || 'program-of-study.pdf';
  if (cleaned.length <= 150) return cleaned;
  const ext = path.extname(cleaned).slice(0, 10);
  return cleaned.slice(0, 150 - ext.length) + ext;
}

/** The program and any other program row with the same code (one program across terms). */
async function programIdsLike(programId) {
  const id = Number(programId);
  if (!id) return [];
  const p = await db.Program.findByPk(id, { attributes: ['program_id', 'code'], raw: true });
  if (!p || !p.code) return [id];
  const same = await db.Program.findAll({ where: { code: p.code }, attributes: ['program_id'], raw: true });
  return [...new Set([id, ...same.map((r) => r.program_id)])];
}

const yearsKey = (years) => (Array.isArray(years) ? years.slice().sort().join(',') : String(years || ''));

async function copyIn(srcPath, sha256, ext = 'pdf') {
  const dest = storedPath(sha256, ext);
  if (!dest) throw new Error('Invalid file hash.');
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  if (fs.existsSync(dest)) return false;
  const tmp = `${dest}.${process.pid}.tmp`;
  await fs.promises.copyFile(srcPath, tmp);
  await fs.promises.rename(tmp, dest);
  return true;
}

/**
 * Keep the uploaded PDFs for a program. `files` are { path, originalname, size,
 * parsed } (parsed = parseProgramOfStudyPdf output). Active files of the same
 * revision that cover other years stay; everything else active is superseded.
 */
async function storeDocuments({ files, programId, periodId, batchId, actorId }) {
  const programIds = await programIdsLike(programId);
  const rows = [];
  let copied = 0;
  let reused = 0;
  for (const f of files) {
    const p = f.parsed;
    if (await copyIn(f.path, p.sha256, extOf(f.originalname))) copied += 1;
    const existing = await db.CurriculumDocument.findOne({
      where: { sha256: p.sha256, program_id: { [Op.in]: programIds } },
      order: [['curriculum_document_id', 'DESC']],
    });
    if (existing) {
      reused += 1;
      if (existing.status !== 'active') {
        await existing.update({ status: 'active', import_batch_id: batchId || existing.import_batch_id, superseded_by_batch_id: null });
      }
      rows.push(existing);
      continue;
    }
    rows.push(await db.CurriculumDocument.create({
      program_id: programId,
      academic_period_id: periodId || null,
      import_batch_id: batchId || null,
      sha256: p.sha256,
      original_name: sanitizeName(f.originalname),
      size_bytes: Number(f.size) || 0,
      pages: p.pages || null,
      part_label: p.part_label ? String(p.part_label).slice(0, 64) : null,
      years_covered: yearsKey(p.years_covered) || null,
      course_codes: (p.courses || []).map((c) => String(c.code).toUpperCase()).join(',') || null,
      program_name: p.header && p.header.program_name ? String(p.header.program_name).slice(0, 150) : null,
      cmo: p.header && p.header.cmo ? String(p.header.cmo).slice(0, 64) : null,
      effectivity: p.header && p.header.effectivity ? String(p.header.effectivity).slice(0, 100) : null,
      revision: p.header && p.header.revision ? String(p.header.revision).slice(0, 16) : null,
      uploaded_by_account_id: actorId || null,
      status: 'active',
    }));
  }
  const keepIds = rows.map((r) => r.curriculum_document_id);
  const revisions = new Set(rows.map((r) => r.revision || ''));
  const coveredNow = new Set(rows.flatMap((r) => String(r.years_covered || '').split(',').filter(Boolean)));
  const others = await db.CurriculumDocument.findAll({
    where: { program_id: { [Op.in]: programIds }, status: 'active', curriculum_document_id: { [Op.notIn]: keepIds } },
  });
  let superseded = 0;
  for (const o of others) {
    const years = String(o.years_covered || '').split(',').filter(Boolean);
    const overlaps = years.length === 0 || years.some((y) => coveredNow.has(y));
    if (revisions.has(o.revision || '') && !overlaps) continue;
    await o.update({ status: 'superseded', superseded_by_batch_id: batchId || null });
    superseded += 1;
  }
  return { rows, copied, reused, superseded };
}

/** Delete stored files no document row uses any more. */
async function pruneUnusedFiles(shas) {
  const deleted = [];
  for (const sha of [...new Set(shas)]) {
    const inUse = await db.CurriculumDocument.count({ where: { sha256: sha, status: { [Op.ne]: 'removed' } } });
    if (inUse > 0) continue;
    for (const ext of EXTS) {
      const p = storedPath(sha, ext);
      if (!p) continue;
      try { await fs.promises.unlink(p); deleted.push(sha); } catch (err) { if (err.code !== 'ENOENT') throw err; }
    }
  }
  return deleted;
}

/** Undo: the batch's files go, the files it superseded come back. */
async function undoBatchDocuments(batchId) {
  if (!batchId) return { removed: 0, restored: 0, deletedFiles: [] };
  const mine = await db.CurriculumDocument.findAll({ where: { import_batch_id: batchId, status: { [Op.ne]: 'removed' } } });
  for (const r of mine) await r.update({ status: 'removed' });
  const back = await db.CurriculumDocument.findAll({ where: { superseded_by_batch_id: batchId, status: 'superseded' } });
  for (const r of back) await r.update({ status: 'active', superseded_by_batch_id: null });
  const deletedFiles = await pruneUnusedFiles(mine.map((r) => r.sha256));
  return { removed: mine.length, restored: back.length, deletedFiles };
}

function presentDocument(r, names = new Map()) {
  const plain = typeof r.get === 'function' ? r.get({ plain: true }) : r;
  const id = plain.curriculum_document_id;
  return {
    id,
    curriculum_document_id: id,
    program_id: plain.program_id,
    period_id: plain.academic_period_id,
    import_batch_id: plain.import_batch_id,
    sha256: plain.sha256,
    original_name: plain.original_name,
    size_bytes: plain.size_bytes,
    pages: plain.pages,
    part_label: plain.part_label,
    years_covered: plain.years_covered ? String(plain.years_covered).split(',').map(Number) : [],
    program_name: plain.program_name,
    cmo: plain.cmo,
    effectivity: plain.effectivity,
    revision: plain.revision,
    status: plain.status,
    superseded_by_batch_id: plain.superseded_by_batch_id,
    uploaded_by_account_id: plain.uploaded_by_account_id,
    uploaded_by_name: plain.uploaded_by_account_id ? (names.get(plain.uploaded_by_account_id) || null) : null,
    created_at: plain.createdAt || plain.created_at,
    url: `/api/curriculum-documents/${id}/file`,
    file_type: extOf(plain.original_name),
  };
}

const byYearThenId = (a, b) => {
  const ya = Number(String(a.years_covered || '9').split(',')[0]);
  const yb = Number(String(b.years_covered || '9').split(',')[0]);
  return ya - yb || a.curriculum_document_id - b.curriculum_document_id;
};

/** { active: [...], previous: [...] } for a program (active parts in year order). */
async function listForProgram(programId) {
  const ids = await programIdsLike(programId);
  if (!ids.length) return { active: [], previous: [] };
  const rows = await db.CurriculumDocument.findAll({
    where: { program_id: { [Op.in]: ids }, status: { [Op.in]: ['active', 'superseded'] } },
    order: [['created_at', 'DESC'], ['curriculum_document_id', 'DESC']],
  });
  const accountIds = [...new Set(rows.map((r) => r.uploaded_by_account_id).filter(Boolean))];
  const names = new Map(accountIds.length
    ? (await db.User.findAll({ where: { user_id: accountIds }, attributes: ['user_id', 'name'], raw: true })).map((u) => [u.user_id, u.name])
    : []);
  return {
    active: rows.filter((r) => r.status === 'active').sort(byYearThenId).map((r) => presentDocument(r, names)),
    previous: rows.filter((r) => r.status === 'superseded').map((r) => presentDocument(r, names)),
  };
}

module.exports = {
  storageDir,
  storedPath,
  extOf,
  MIME_OF_EXT,
  sanitizeName,
  programIdsLike,
  storeDocuments,
  pruneUnusedFiles,
  undoBatchDocuments,
  presentDocument,
  listForProgram,
};
