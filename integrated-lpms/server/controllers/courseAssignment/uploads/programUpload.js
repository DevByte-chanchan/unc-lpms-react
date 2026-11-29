'use strict';

/**
 * POST /api/programs/upload[?preview=1]   (Dean)
 *
 * Ported from the stand-alone module (programController.uploadPrograms).
 * Template: Code, Name, Program Head, and optional Status.
 *
 *   - The programs go into the Dean's own department. Rows match existing
 *     programs by Code; a code that belongs to another department's program is
 *     an error on that row.
 *   - Each Program Head is matched to the Dean's Active faculty (any name order,
 *     with or without middle initial) and gets the Program Head role through
 *     accountService (emails held for the undo window). A Program Head who
 *     matches no faculty member is a warning: the program is saved with the
 *     name only, and no account is made.
 */

const db = require('../../../models');
const { grantRole, accessByUserId, accessFor } = require('../../../services/accountService');
const { removeUploads } = require('../../../middleware/upload');
const { pick } = require('../../../utils/m1/excelParser');
const { isPreviewRequest, PreviewRows, previewResponse } = require('../../../utils/m1/importPreview');
const { nameMatches } = require('../../../utils/m1/officialMatch');
const { displayName } = require('../../../utils/m1/nameCase');
const { readListSheet, handleUploadError, text, lower } = require('../../../utils/m1/listUpload');
const { uploadTerm, deanDepartmentId } = require('../../../utils/m1/uploadScope');
const { beginImportBatch, completeImportBatch, sendAfterFor } = require('../importController');

const STATUSES = { active: 'Active', inactive: 'Inactive', archived: 'Archived', unlisted: 'Unlisted' };

exports.uploadPrograms = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
    const period = await uploadTerm(req, res);
    if (!period) return undefined;

    const deptId = deanDepartmentId(req);
    const dept = deptId ? await db.Department.findByPk(deptId) : null;
    if (!dept) return res.status(403).json({ error: 'Your account is not linked to a department, so you cannot upload a program list yet.' });

    const { rows, headers } = readListSheet(req.file, { required: ['Code', 'Name', ['Program Head', 'Head', 'Faculty Name']], label: 'program list' });
    const faculty = await db.Faculty.findAll({ where: { department_id: dept.dept_id, status: 'Active' } });
    const programs = await db.Program.findAll();
    const byCode = new Map(programs.filter((p) => p.code).map((p) => [lower(p.code), p]));

    const preview = new PreviewRows();
    const records = [];
    const errors = [];
    const seen = new Map();

    rows.forEach((row, i) => {
      const rowNum = i + 2;
      const code = text(pick(row, 'code', 'programcode')).toUpperCase();
      const name = text(pick(row, 'name', 'programname'));
      const head = displayName(text(pick(row, 'programhead', 'head', 'facultyname', 'faculty')));
      const statusRaw = text(pick(row, 'status'));
      const cells = { Code: code, Name: name, 'Program Head': head, Status: statusRaw || 'Active' };
      const problems = [];
      if (!code) problems.push({ field: 'Code', message: 'Missing Code: this row is skipped.' });
      if (!name) problems.push({ field: 'Name', message: 'Missing Name: this row is skipped.' });
      if (code && seen.has(code)) problems.push({ field: 'Code', message: `Code ${code} is already on row ${seen.get(code)}.` });
      const status = statusRaw ? STATUSES[lower(statusRaw)] : 'Active';
      if (!status) problems.push({ field: 'Status', message: `Status "${statusRaw}" is not one of Active, Inactive.` });
      const existing = code ? byCode.get(lower(code)) : null;
      if (existing && Number(existing.dept_id) !== Number(dept.dept_id)) {
        problems.push({ field: 'Code', message: `${code} is a program of another department: you can only upload programs for ${dept.name}.` });
      }
      if (problems.length) {
        errors.push({ row: rowNum, message: problems.map((p) => p.message).join(' ') });
        preview.error(rowNum, cells, problems);
        return;
      }
      seen.set(code, rowNum);
      const matches = head ? faculty.filter((f) => nameMatches(f.name, head)) : [];
      const warnings = [];
      if (head && matches.length === 0) {
        warnings.push({ field: 'Program Head', message: `${head} matches no Active faculty member of ${dept.code}: the program is saved with the name only, and no Program Head account is made. Add them to the faculty list first.` });
      } else if (matches.length > 1) {
        warnings.push({ field: 'Program Head', message: `${head} matches ${matches.length} faculty members; ${displayName(matches[0].name)} (${matches[0].faculty_no || 'no Faculty ID'}) is used.` });
      }
      if (warnings.length) preview.warning(rowNum, cells, warnings); else preview.ok(rowNum, cells);
      records.push({ existing, code, name, status, headName: head || null, headFaculty: matches[0] || null });
    });

    if (isPreviewRequest(req)) return previewResponse(res, { filename: req.file.originalname, headers, preview });
    if (!records.length) return res.status(400).json({ error: 'No valid rows found.', headers, errors });

    const batch = await beginImportBatch('programs', period.academic_period_id, req.file.originalname, req.user);
    const sendAfter = sendAfterFor(batch);
    let inserted = 0;
    let updated = 0;
    const saved = [];
    await db.sequelize.transaction(async (transaction) => {
      for (const r of records) {
        const fields = {
          code: r.code,
          name: r.name,
          status: r.status,
          program_head: r.headFaculty ? displayName(r.headFaculty.name) : r.headName,
          program_head_id: r.headFaculty ? r.headFaculty.faculty_id : null,
        };
        if (r.existing) {
          if (Number(r.existing.program_head_id || 0) !== Number(fields.program_head_id || 0)) fields.stakeholder_id = null;
          await r.existing.update(fields, { transaction });
          updated += 1;
          saved.push({ program: r.existing, head: r.headFaculty });
        } else {
          const program = await db.Program.create({ ...fields, dept_id: dept.dept_id, academic_period_id: period.academic_period_id }, { transaction });
          inserted += 1;
          saved.push({ program, head: r.headFaculty });
        }
      }
    });

    const invitations = { scheduled: 0, roleAdded: 0, noEmail: 0, failed: 0 };
    const unmatched = [];
    for (const { program, head } of saved) {
      if (!head) {
        if (program.program_head) unmatched.push({ id: program.program_id, code: program.code, program_head: program.program_head });
        continue;
      }
      if (!head.email) { invitations.noEmail += 1; continue; }
      try {
        const result = await grantRole({
          email: head.email, name: head.name, role: 'Program Head', actor: req.user, link: { faculty_id: head.faculty_id },
          source: 'program', periodId: period.academic_period_id, sendAfter, importBatchId: batch ? batch.import_batch_id : null,
        });
        if (result.user) await program.update({ stakeholder_id: result.user.user_id });
        if (result.mail && result.mail.status === 'scheduled') invitations.scheduled += 1;
        if (!result.created && result.roleAdded) invitations.roleAdded += 1;
      } catch (err) {
        invitations.failed += 1;
        console.warn('[programs upload] could not give the Program Head role:', err.message);
      }
    }

    const seenCodes = new Set(records.map((r) => lower(r.code)));
    const missing = programs
      .filter((p) => Number(p.dept_id) === Number(dept.dept_id) && p.status === 'Active' && !seenCodes.has(lower(p.code)))
      .map((p) => ({ id: p.program_id, code: p.code, name: p.name, status: p.status }));

    await completeImportBatch(batch, { inserted, updated });
    const access = await accessByUserId(saved.map((s) => s.program.stakeholder_id));
    return res.status(201).json({
      inserted, updated, skipped: errors.length, errors, headers, missing, invitations,
      warnings: unmatched.map((u) => ({ ...u, message: `${u.program_head} matches no Active faculty member.` })),
      batch_id: batch ? batch.import_batch_id : null,
      rows: saved.map(({ program }) => ({ id: program.program_id, code: program.code, access: access.get(program.stakeholder_id) || accessFor(null) })),
    });
  } catch (err) {
    return handleUploadError(err, res, next);
  } finally {
    removeUploads(req);
  }
};
