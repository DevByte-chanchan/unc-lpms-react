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
 * through accountService in the SAME transaction (CA-REQ-19): a new account for a
 * new email, the existing one (and its password) for a returning Dean. The account
 * emails are queued and sent after the commit, once the undo window is over
 * (CA-REQ-20); a failed email never undoes the import.
 *
 * Preview errors (the row is skipped): a Dean with no Dean Email, an invalid or
 * non-UNC email, an email repeated in the file, or one that is already the Dean of
 * another department. The "Account" column says what Confirm will do:
 * New account / Existing account kept / Role/scope will change.
 */

const db = require('../../../models');
const { normalizeEmail, isAllowedEmail } = require('../../../utils/roles');
const { grantRole, accessByUserId, accessFor, planAccounts } = require('../../../services/accountService');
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
    const seenEmail = new Map(); // email → { rowNum, code }

    // The existing departments and the accounts behind every email in the file, looked up once.
    const existing = await db.Department.findAll();
    const byCode = new Map(existing.map((d) => [lower(d.code), d]));
    const fileEmails = rows.map((row) => normalizeEmail(text(pick(row, 'deanemail', 'email')))).filter(Boolean);
    const fileEmailByCode = new Map(rows.map((row) => [lower(text(pick(row, 'code', 'departmentcode'))), normalizeEmail(text(pick(row, 'deanemail', 'email')))]));
    const planFor = await planAccounts(fileEmails);

    rows.forEach((row, i) => {
      const rowNum = i + 2;
      const name = text(pick(row, 'name', 'departmentname'));
      const code = text(pick(row, 'code', 'departmentcode')).toUpperCase();
      const dean = displayName(text(pick(row, 'dean', 'deanname')));
      const given = text(pick(row, 'deanemail', 'email'));
      const cells = { Name: name, Code: code, Dean: dean, 'Dean Email': given, Account: '' };
      const problems = [];
      if (!name) problems.push({ field: 'Name', message: 'Missing Name: this row is skipped.' });
      if (!code) problems.push({ field: 'Code', message: 'Missing Code: this row is skipped.' });
      if (code && seen.has(code)) problems.push({ field: 'Code', message: `Code ${code} is already on row ${seen.get(code)}: this row is skipped.` });
      const deanEmail = given ? normalizeEmail(given) : null;
      if (dean && !deanEmail) {
        const formed = schoolEmail(dean);
        problems.push({ field: 'Dean Email', message: `Missing Dean Email: the Dean signs in with it${formed ? ` (e.g. ${formed})` : ''}. Add it to the file.` });
      } else if (deanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(deanEmail)) {
        problems.push({ field: 'Dean Email', message: `"${given}" is not an email address.` });
      } else if (deanEmail && !isAllowedEmail(deanEmail, ['Dean'])) {
        problems.push({ field: 'Dean Email', message: `"${given}" is not a UNC email address. A Dean needs one.` });
      } else if (deanEmail && seenEmail.has(deanEmail) && seenEmail.get(deanEmail).code !== code) {
        problems.push({ field: 'Dean Email', message: `${deanEmail} is already the Dean Email on row ${seenEmail.get(deanEmail).rowNum}.` });
      } else if (deanEmail) {
        // Already the Dean of another department, which keeps them (it is not in this file with another Dean).
        const other = existing.find((d) => lower(d.code) !== lower(code) && !ARCHIVED.has(d.status)
          && lower(d.dean_email) === deanEmail && (!fileEmailByCode.has(lower(d.code)) || fileEmailByCode.get(lower(d.code)) === deanEmail));
        if (other) problems.push({ field: 'Dean Email', message: `${deanEmail} is already the Dean of ${other.name} (${other.code}).` });
      }
      if (problems.length) {
        errors.push({ row: rowNum, message: problems.map((p) => p.message).join(' ') });
        preview.error(rowNum, cells, problems);
        return;
      }
      seen.set(code, rowNum);
      if (deanEmail) seenEmail.set(deanEmail, { rowNum, code });
      const warnings = [];
      if (!dean) warnings.push({ field: 'Dean', message: 'No Dean: the department is added without one, and no account is made.' });
      if (dean && deanEmail) {
        const row0 = byCode.get(lower(code));
        const plan = planFor(deanEmail, 'Dean', { scopeChanged: false });
        // The Dean of a new department, or a department that had someone else's account: the scope changes.
        const scopeChanged = Boolean(plan.user && (!row0 || Number(row0.stakeholder_id) !== Number(plan.user.user_id)));
        cells.Account = planFor(deanEmail, 'Dean', { scopeChanged }).label;
      }
      if (warnings.length) preview.warning(rowNum, cells, warnings); else preview.ok(rowNum, cells);
      records.push({ name, code, dean: dean || null, dean_email: deanEmail });
    });

    if (isPreviewRequest(req)) return previewResponse(res, { filename: req.file.originalname, headers, preview });
    if (!records.length) return res.status(400).json({ error: 'No valid rows found.', headers, errors });

    const batch = await beginImportBatch('departments', period.academic_period_id, req.file.originalname, req.user);
    const sendAfter = sendAfterFor(batch);

    let inserted = 0;
    let updated = 0;
    const touched = [];
    const accounts = { created: 0, kept: 0, changed: 0 };
    const invitations = { scheduled: 0, held: 0, failed: 0 };
    // The rows and the Deans' accounts in one transaction: either both are saved or neither.
    await db.sequelize.transaction(async (transaction) => {
      for (const r of records) {
        const row = byCode.get(lower(r.code));
        const fields = { name: r.name, code: r.code, dean: r.dean, dean_email: r.dean_email, status: 'Active' };
        let dept;
        if (row) {
          if (lower(row.dean_email) !== lower(r.dean_email)) fields.stakeholder_id = null;
          await row.update(fields, { transaction });
          updated += 1;
          dept = row;
        } else {
          dept = await db.Department.create({ ...fields, academic_period_id: period.academic_period_id }, { transaction });
          inserted += 1;
        }
        touched.push({ dept });
        if (!dept.dean || !dept.dean_email) continue;
        const before = dept.stakeholder_id;
        const result = await grantRole({
          email: dept.dean_email, name: dept.dean, role: 'Dean', actor: req.user, source: 'department',
          periodId: period.academic_period_id, sendAfter, importBatchId: batch ? batch.import_batch_id : null,
          transaction, reactivate: true,
        });
        if (!result.user) continue;
        await dept.update({ stakeholder_id: result.user.user_id }, { transaction });
        if (result.created) accounts.created += 1;
        else if (result.roleAdded || result.reactivated || Number(before) !== Number(result.user.user_id)) accounts.changed += 1;
        else accounts.kept += 1;
        if (result.mail && result.mail.status === 'scheduled') invitations.scheduled += 1;
      }
    });

    const seenCodes = new Set(records.map((r) => lower(r.code)));
    const missing = existing
      .filter((d) => !ARCHIVED.has(d.status) && !seenCodes.has(lower(d.code)))
      .map((d) => ({ id: d.dept_id, name: d.name, code: d.code, status: d.status }));

    await completeImportBatch(batch, { inserted, updated, accounts });

    const access = await accessByUserId(touched.map((t) => t.dept.stakeholder_id));
    return res.status(201).json({
      inserted, updated, skipped: errors.length, errors, headers, missing, invitations, accounts,
      batch_id: batch ? batch.import_batch_id : null,
      rows: touched.map(({ dept }) => ({ id: dept.dept_id, code: dept.code, access: access.get(dept.stakeholder_id) || accessFor(null) })),
    });
  } catch (err) {
    return handleUploadError(err, res, next);
  } finally {
    removeUploads(req);
  }
};
