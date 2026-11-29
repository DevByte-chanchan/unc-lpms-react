'use strict';

/**
 * POST /api/departments/upload[?preview=1]   (VPAA)
 *
 * Ported from the stand-alone module (departmentController.uploadDepartments).
 * Template: Name, Code, Dean, and optional Dean Email.
 *
 * Preview reads and checks every row and saves nothing. Confirm saves the valid
 * rows in one transaction (matched by Code, case-insensitive: updated; new codes
 * added), records an import batch for Undo, and gives each Dean the Dean role
 * through accountService (account emails wait out the undo window). A Dean with
 * no Dean Email gets a formed firstname.surname@unc.edu.ph address that is held
 * for the VPAA to review: no account until they click Create account.
 */

const db = require('../../../models');
const { normalizeEmail, isAllowedEmail } = require('../../../utils/roles');
const { grantRole, accessByUserId, accessFor } = require('../../../services/accountService');
const { removeUploads } = require('../../../middleware/upload');
const { pick } = require('../../../utils/m1/excelParser');
const { isPreviewRequest, PreviewRows, previewResponse } = require('../../../utils/m1/importPreview');
const { schoolEmail } = require('../../../utils/m1/schoolEmail');
const { displayName } = require('../../../utils/m1/nameCase');
const { readListSheet, handleUploadError, text, lower } = require('../../../utils/m1/listUpload');
const { uploadTerm } = require('../../../utils/m1/uploadScope');
const { beginImportBatch, completeImportBatch, sendAfterFor } = require('../importController');

const ARCHIVED = new Set(['Unlisted', 'Archived', 'Inactive']);

exports.uploadDepartments = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
    const period = await uploadTerm(req, res);
    if (!period) return undefined;

    const { rows, headers } = readListSheet(req.file, { required: ['Name', 'Code', 'Dean'], label: 'department list' });
    const preview = new PreviewRows();
    const records = [];
    const errors = [];
    const seen = new Map();

    rows.forEach((row, i) => {
      const rowNum = i + 2;
      const name = text(pick(row, 'name', 'departmentname'));
      const code = text(pick(row, 'code', 'departmentcode')).toUpperCase();
      const dean = displayName(text(pick(row, 'dean', 'deanname')));
      const given = text(pick(row, 'deanemail', 'email'));
      const cells = { Name: name, Code: code, Dean: dean, 'Dean Email': given };
      const problems = [];
      if (!name) problems.push({ field: 'Name', message: 'Missing Name: this row is skipped.' });
      if (!code) problems.push({ field: 'Code', message: 'Missing Code: this row is skipped.' });
      if (code && seen.has(code)) problems.push({ field: 'Code', message: `Code ${code} is already on row ${seen.get(code)}: this row is skipped.` });
      let deanEmail = given ? normalizeEmail(given) : null;
      if (deanEmail && !isAllowedEmail(deanEmail, ['Dean'])) {
        problems.push({ field: 'Dean Email', message: `"${given}" is not a UNC email address. A Dean needs one.` });
      }
      if (problems.length) {
        errors.push({ row: rowNum, message: problems.map((p) => p.message).join(' ') });
        preview.error(rowNum, cells, problems);
        return;
      }
      seen.set(code, rowNum);
      const warnings = [];
      let held = false;
      if (dean && !deanEmail) {
        deanEmail = schoolEmail(dean) || null;
        held = true;
        warnings.push({ field: 'Dean Email', message: deanEmail
          ? `No Dean Email: ${deanEmail} is filled in and held. Check it, then use Create account to send it.`
          : 'No Dean Email, and no UNC email could be formed from the name. Add one in Edit.' });
      }
      if (!dean) warnings.push({ field: 'Dean', message: 'No Dean: the department is added without one.' });
      if (warnings.length) preview.warning(rowNum, cells, warnings); else preview.ok(rowNum, cells);
      records.push({ name, code, dean: dean || null, dean_email: deanEmail, held });
    });

    if (isPreviewRequest(req)) return previewResponse(res, { filename: req.file.originalname, headers, preview });
    if (!records.length) return res.status(400).json({ error: 'No valid rows found.', headers, errors });

    const existing = await db.Department.findAll();
    const byCode = new Map(existing.map((d) => [lower(d.code), d]));
    const batch = await beginImportBatch('departments', period.academic_period_id, req.file.originalname, req.user);
    const sendAfter = sendAfterFor(batch);

    let inserted = 0;
    let updated = 0;
    const touched = [];
    await db.sequelize.transaction(async (transaction) => {
      for (const r of records) {
        const row = byCode.get(lower(r.code));
        const fields = { name: r.name, code: r.code, dean: r.dean, dean_email: r.dean_email, status: 'Active' };
        if (row) {
          if (lower(row.dean_email) !== lower(r.dean_email)) fields.stakeholder_id = null;
          await row.update(fields, { transaction });
          updated += 1;
          touched.push({ dept: row, held: r.held });
        } else {
          const created = await db.Department.create({ ...fields, academic_period_id: period.academic_period_id }, { transaction });
          inserted += 1;
          touched.push({ dept: created, held: r.held });
        }
      }
    });

    // Deans: the Dean role through accountService (emails held until the undo window ends).
    const invitations = { scheduled: 0, held: 0, failed: 0 };
    for (const { dept, held } of touched) {
      if (!dept.dean || !dept.dean_email) continue;
      if (held) { invitations.held += 1; continue; }
      try {
        const result = await grantRole({
          email: dept.dean_email, name: dept.dean, role: 'Dean', actor: req.user, source: 'department',
          periodId: period.academic_period_id, sendAfter, importBatchId: batch ? batch.import_batch_id : null,
        });
        if (result.user) await dept.update({ stakeholder_id: result.user.user_id });
        if (result.mail && result.mail.status === 'scheduled') invitations.scheduled += 1;
      } catch (err) {
        invitations.failed += 1;
        console.warn('[departments upload] could not give the Dean role:', err.message);
      }
    }

    const seenCodes = new Set(records.map((r) => lower(r.code)));
    const missing = existing
      .filter((d) => !ARCHIVED.has(d.status) && !seenCodes.has(lower(d.code)))
      .map((d) => ({ id: d.dept_id, name: d.name, code: d.code, status: d.status }));

    await completeImportBatch(batch, { inserted, updated });

    const access = await accessByUserId(touched.map((t) => t.dept.stakeholder_id));
    return res.status(201).json({
      inserted, updated, skipped: errors.length, errors, headers, missing, invitations,
      batch_id: batch ? batch.import_batch_id : null,
      rows: touched.map(({ dept }) => ({ id: dept.dept_id, code: dept.code, access: access.get(dept.stakeholder_id) || accessFor(null) })),
    });
  } catch (err) {
    return handleUploadError(err, res, next);
  } finally {
    removeUploads(req);
  }
};
