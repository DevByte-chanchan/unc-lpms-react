'use strict';

/**
 * POST /api/faculty/upload[?preview=1]   (Dean; the VPAA too)
 *
 * Ported from the stand-alone module (facultyController.uploadFaculty), with
 * the defense revisions: the official Faculty ID is a column, there is no
 * "On Leave", and only Active faculty are in the term's list.
 *
 * Template: Faculty ID and Name (the registrar's list is just "Faculty ID |
 * Faculty Name"), and optional Role, Department, Status, About, Sex, Birthdate,
 * Email, Contact Number. A screenshot (PNG/JPG) of the list is read with OCR.
 *
 *   - Rows match existing faculty by Faculty ID (or, for an old row with no
 *     Faculty ID yet, by name); a Faculty ID that already belongs to someone
 *     else is an error on that row, and so is one repeated in the file.
 *   - The Role column is information only (the person's rank): it gives no
 *     system access, and defaults to Instructor. Active faculty get an
 *     Instructor account through accountService (emails wait out the undo window).
 *     A Program Head is never made by this upload ("Assign Program Head").
 *   - Names are stored "First M. Surname" in proper case ("DELA CRUZ, JUAN P."
 *     → "Juan P. Dela Cruz").
 *   - No Email: firstname.surname@unc.edu.ph is formed (utils/emailFromName.js)
 *     and shown as "generated" in the preview, where the Dean can change it (and
 *     the Role) before Confirm. Two people with the same email: the second gets
 *     a number (juan.delacruz2@…) and is flagged.
 *   - A Dean only uploads for their own department.
 *   - Accounts (CA-REQ-19/20): Active faculty get their Instructor account in the
 *     SAME transaction as the rows (a returning person keeps theirs and its
 *     password); the emails are queued and sent after the commit and the undo
 *     window. An email already used by another faculty member is an error; the
 *     "Account" column says New account / Existing account kept / Role/scope will
 *     change. Someone the file marks Inactive loses the Instructor role (their
 *     account is disabled when no other role is left).
 */

const db = require('../../../models');
const { normalizeEmail, isAllowedEmail } = require('../../../utils/roles');
const { grantRole, accessByUserId, accessFor, planAccounts } = require('../../../services/accountService');
const { syncArchive } = require('../../../services/recordAccounts');
const { unassignLeadInCurrentTerm } = require('../../../services/facultyStatusService');
const { removeUploads } = require('../../../middleware/upload');
const { pick } = require('../../../utils/m1/excelParser');
const { isPreviewRequest, PreviewRows, previewResponse } = require('../../../utils/m1/importPreview');
const { samePerson } = require('../../../utils/m1/schoolEmail');
const { emailFromName, nameFirstLast } = require('../../../utils/emailFromName');
const { readListRows, parseEdits, ListSourceError } = require('../../../utils/m1/listSource');
const { OcrTableError } = require('../../../utils/m1/ocrTable');
const { linkAssignmentsSafely } = require('../../../services/facultyLinkService');
const { displayName } = require('../../../utils/m1/nameCase');
const { handleUploadError, text, lower } = require('../../../utils/m1/listUpload');
const { uploadTerm, deanDepartmentId } = require('../../../utils/m1/uploadScope');
const { beginImportBatch, completeImportBatch, sendAfterFor } = require('../importController');

const STATUS = { active: 'Active', inactive: 'Inactive', emeritus: 'Emeritus' };
const deptKey = (s) => lower(s).replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const ROLES = ['Instructor', 'Assistant Professor', 'Associate Professor', 'Professor'];

const COLUMNS = [
  { key: 'facultyNo', label: 'Faculty ID', aliases: ['facultyid', 'facultyno', 'facultynumber', 'employeeid', 'employeeno'], words: [/^faculty$/i, /^(id|no\.?)$/i] },
  { key: 'name', label: 'Name', ocrLabel: 'Faculty Name', aliases: ['name', 'fullname', 'facultyname', 'completename', 'employeename'], words: [/^faculty$/i, /^name$/i] },
  { key: 'role', label: 'Role', aliases: ['role', 'position', 'designation', 'rank'], optional: true },
  { key: 'email', label: 'Email', aliases: ['email', 'emailaddress'], optional: true },
  { key: 'department', label: 'Department', aliases: ['department', 'college', 'school'], optional: true },
  { key: 'status', label: 'Status', aliases: ['status'], optional: true },
];

/** "juan.delacruz@unc.edu.ph" → the first free of it, juan.delacruz2@…, juan.delacruz3@… */
function numbered(email, taken) {
  if (!taken.has(email)) return email;
  const [local, domain] = email.split('@');
  for (let n = 2; ; n += 1) {
    const candidate = `${local}${n}@${domain}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** A sheet date (an Excel day number or a written date) as YYYY-MM-DD, or null. */
function toIsoDate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' && v > 59) {
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

exports.uploadFaculty = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
    const period = await uploadTerm(req, res);
    if (!period) return undefined;

    const edits = parseEdits(req.body && req.body.edits);
    const { rows, headers, source } = await readListRows(req.file, COLUMNS, { label: 'faculty list', edits });

    const ownDeptId = deanDepartmentId(req);
    const departments = await db.Department.findAll();
    const deptByKey = new Map();
    for (const d of departments) {
      deptByKey.set(deptKey(d.name), d);
      deptByKey.set(deptKey(d.code), d);
    }
    const ownDept = ownDeptId ? departments.find((d) => Number(d.dept_id) === Number(ownDeptId)) : null;
    if (req.user.activeRole === 'Dean' && !ownDept) {
      return res.status(403).json({ error: 'Your account is not linked to a department, so you cannot upload a faculty list yet.' });
    }

    const existing = await db.Faculty.findAll();
    const byNo = new Map(existing.filter((f) => f.faculty_no).map((f) => [lower(f.faculty_no), f]));
    // Emails already used by someone: a generated one that collides gets a number.
    const users = await db.User.findAll({ attributes: ['email', 'faculty_id'], raw: true });
    const planFor = await planAccounts(users.map((u) => u.email));
    const emailOwner = new Map();
    for (const f of existing) if (f.email) emailOwner.set(lower(f.email), f.faculty_id);
    for (const u of users) if (u.email && !emailOwner.has(lower(u.email))) emailOwner.set(lower(u.email), u.faculty_id || -1);
    const usedInFile = new Map();   // email → rowNum
    const cellFlags = {};

    const preview = new PreviewRows();
    const records = [];
    const errors = [];
    const seenNo = new Map();

    rows.forEach((r) => {
      const { rowNum } = r;
      const row = r.raw || {};
      const name = nameFirstLast(text(r.cells.name));
      let role = text(r.cells.role);
      const facultyNo = text(r.cells.facultyNo);
      const deptName = text(r.cells.department);
      const statusRaw = text(r.cells.status);
      const email = text(r.cells.email);
      const edited = new Set(r.edited || []);
      const problems = [];
      const warnings = [];
      if (/program\s*head/i.test(role)) {
        warnings.push({ field: 'Role', message: 'Program Heads are not made by an upload: imported as Instructor. Use "Assign Program Head" on the program (one per program).' });
        role = 'Instructor';
      }
      if (!role) role = 'Instructor';
      const cells = {
        'Faculty ID': facultyNo, Name: name, Role: role, Email: email,
        Department: deptName || (ownDept ? ownDept.name : ''), Status: statusRaw || 'Active', Account: '',
      };
      const flags = {};
      for (const k of r.low || []) flags[COLUMNS.find((c) => c.key === k).label] = 'low';
      for (const k of edited) flags[COLUMNS.find((c) => c.key === k).label] = 'edited';
      cellFlags[rowNum] = flags;
      if (r.low && r.low.length) {
        warnings.push({ field: COLUMNS.find((c) => c.key === r.low[0]).label, message: `OCR wasn't sure of ${r.low.map((k) => COLUMNS.find((c) => c.key === k).label).join(', ')}: check it against the screenshot and correct it here.` });
      }
      if (!name) problems.push({ field: 'Name', message: 'Missing Name: this row is skipped.' });
      if (!facultyNo) problems.push({ field: 'Faculty ID', message: 'Missing Faculty ID: every faculty member needs their official Faculty ID.' });
      else if (facultyNo.length > 30) problems.push({ field: 'Faculty ID', message: 'Faculty ID can be at most 30 characters.' });
      else if (seenNo.has(lower(facultyNo))) problems.push({ field: 'Faculty ID', message: `Faculty ID ${facultyNo} is already on row ${seenNo.get(lower(facultyNo))}.` });

      let status = STATUS[lower(statusRaw)] || (statusRaw ? null : 'Active');
      if (lower(statusRaw) === 'on leave') {
        status = 'Inactive';
        warnings.push({ field: 'Status', message: '"On Leave" is no longer used: this person is imported as Inactive (not in the term\'s list).' });
      } else if (!status) {
        problems.push({ field: 'Status', message: `Status "${statusRaw}" is not one of Active, Inactive, Emeritus.` });
      }

      let dept = ownDept;
      if (deptName) {
        const found = deptByKey.get(deptKey(deptName));
        if (ownDept && found && Number(found.dept_id) !== Number(ownDept.dept_id)) {
          problems.push({ field: 'Department', message: `${found.name} is not your department: you can only upload faculty for ${ownDept.name}.` });
        } else if (found) dept = found;
        else if (ownDept) warnings.push({ field: 'Department', message: `"${deptName}" did not match a department; the row goes to ${ownDept.name}.` });
        else warnings.push({ field: 'Department', message: `"${deptName}" did not match a department; it is kept as text.` });
      }

      let address = email ? normalizeEmail(email) : null;
      if (address && !isAllowedEmail(address, ['Instructor'])) {
        problems.push({ field: 'Email', message: `"${email}" is not a UNC email address. Faculty sign in with their UNC email.` });
      }

      const match = facultyNo ? byNo.get(lower(facultyNo)) : null;
      if (match && name && !samePerson(match.name, name)) {
        problems.push({ field: 'Faculty ID', message: `Faculty ID ${facultyNo} already belongs to ${displayName(match.name)}.` });
      } else if (match && ownDept && match.department_id && Number(match.department_id) !== Number(ownDept.dept_id)) {
        problems.push({ field: 'Faculty ID', message: `${displayName(match.name)} (${facultyNo}) is in another department.` });
      }
      // An old row with no Faculty ID yet: the same person by name in that department.
      const legacy = !match && name ? existing.find((f) => !f.faculty_no && samePerson(f.name, name)
        && (!dept || !f.department_id || Number(f.department_id) === Number(dept.dept_id))) : null;

      if (problems.length) {
        errors.push({ row: rowNum, message: problems.map((p) => p.message).join(' ') });
        preview.error(rowNum, cells, problems);
        return;
      }
      if (facultyNo) seenNo.set(lower(facultyNo), rowNum);

      // No email in the file: firstname.surname@unc.edu.ph, marked "generated" for the Dean to check.
      const self = (match || legacy) ? (match || legacy).faculty_id : null;
      let generated = false;
      if (!address) {
        const formed = emailFromName(name);
        if (formed) {
          generated = true;
          const taken = new Set([...usedInFile.keys(), ...[...emailOwner].filter(([, fid]) => fid !== self).map(([e]) => e)]);
          address = numbered(formed, taken);
          if (address !== formed) {
            const other = usedInFile.get(formed);
            warnings.push({ field: 'Email', message: other
              ? `${formed} is also generated for row ${other}: this person gets ${address}. Check it before Confirm.`
              : `${formed} already belongs to someone else: this person gets ${address}. Check it before Confirm.` });
          }
          flags.Email = 'generated';
        } else if (status === 'Active') {
          warnings.push({ field: 'Email', message: 'No Email, and no UNC email could be formed from the name: type one here, or this person gets no account.' });
        }
      } else if (usedInFile.has(address)) {
        problems.push({ field: 'Email', message: `${address} is already on row ${usedInFile.get(address)}.` });
      } else if (emailOwner.has(address) && emailOwner.get(address) !== self && emailOwner.get(address) !== -1) {
        problems.push({ field: 'Email', message: `${address} already belongs to another faculty member.` });
      }
      cells.Email = address || '';
      if (problems.length) {
        errors.push({ row: rowNum, message: problems.map((p) => p.message).join(' ') });
        preview.error(rowNum, cells, problems);
        return;
      }
      if (address) usedInFile.set(address, rowNum);
      if (status === 'Active' && address) {
        const target = match || legacy;
        const plan = planFor(address, 'Instructor');
        // Their department (the account's scope) changes, or the account belongs to no faculty record yet.
        const scopeChanged = Boolean(plan.user && target && dept && target.department_id && Number(target.department_id) !== Number(dept.dept_id));
        cells.Account = planFor(address, 'Instructor', { scopeChanged }).label;
      } else if (status !== 'Active') {
        cells.Account = 'No account (not Active)';
      }
      if (warnings.length) preview.warning(rowNum, cells, warnings); else preview.ok(rowNum, cells);
      const finalEmail = address;
      records.push({
        target: match || legacy || null,
        generated,
        fields: {
          faculty_no: facultyNo,
          name,
          role,
          department: dept ? dept.name : (deptName || null),
          department_id: dept ? dept.dept_id : null,
          status,
          about: text(pick(row, 'about', 'biography', 'bio')) || null,
          sex: text(pick(row, 'sex', 'gender')) || null,
          birthdate: toIsoDate(pick(row, 'birthdate', 'birthday', 'dob')),
          email: finalEmail,
          contact_number: text(pick(row, 'contactnumber', 'contact', 'phone', 'mobilenumber', 'mobile')) || null,
        },
      });
    });

    if (isPreviewRequest(req)) {
      return previewResponse(res, {
        filename: req.file.originalname, headers, preview,
        extra: {
          source,
          editableColumns: ['Faculty ID', 'Name', 'Role', 'Email'],
          columnOptions: { Role: ROLES },
          cellFlags,
          generatedEmails: Object.values(cellFlags).filter((f) => f.Email === 'generated').length,
        },
      });
    }
    if (!records.length) return res.status(400).json({ error: 'No valid rows found.', headers, errors });

    const batch = await beginImportBatch('faculty', period.academic_period_id, req.file.originalname, req.user);
    const sendAfter = sendAfterFor(batch);
    let inserted = 0;
    let updated = 0;
    const saved = [];
    const leftTerm = [];
    const accounts = { created: 0, kept: 0, changed: 0 };
    const invitations = { scheduled: 0, held: 0, roleAdded: 0, failed: 0 };
    const userIds = new Map();
    // The rows and the Active faculty's Instructor accounts in one transaction (the Role column gives no access).
    await db.sequelize.transaction(async (transaction) => {
      for (const r of records) {
        if (r.target) {
          if (r.target.status === 'Active' && r.fields.status !== 'Active') leftTerm.push(r.target);
          await r.target.update(r.fields, { transaction });
          updated += 1;
          saved.push(r);
        } else {
          const row = await db.Faculty.create({ ...r.fields, employment_type: 'Full-time', academic_period_id: period.academic_period_id }, { transaction });
          r.target = row;
          inserted += 1;
          saved.push(r);
        }
        const f = r.target;
        if (f.status !== 'Active' || !f.email) continue;
        const result = await grantRole({
          email: f.email, name: f.name, role: 'Instructor', actor: req.user, link: { faculty_id: f.faculty_id },
          source: 'faculty', periodId: period.academic_period_id, sendAfter, importBatchId: batch ? batch.import_batch_id : null,
          transaction, reactivate: true,
        });
        if (!result.user) continue;
        userIds.set(f.faculty_id, result.user.user_id);
        if (result.created) accounts.created += 1;
        else if (result.roleAdded || result.reactivated) accounts.changed += 1;
        else accounts.kept += 1;
        if (result.mail && result.mail.status === 'scheduled') invitations.scheduled += 1;
        if (!result.created && result.roleAdded) invitations.roleAdded += 1;
      }
    });

    // Leaving the term's list: their Lead assignments in the current term become Unassigned.
    for (const f of leftTerm) {
      try { await unassignLeadInCurrentTerm(f, { actor: req.user, reason: 'faculty upload' }); } catch (err) {
        console.warn('[faculty upload] could not unassign', f.name, err.message);
      }
    }

    // Marked Inactive / Emeritus by the file: their Instructor role goes (CA-REQ-21).
    for (const f of leftTerm) {
      try {
        await syncArchive('faculty', f, 'Active', req.user);
      } catch (err) {
        console.warn('[faculty upload] could not take the role away from', f.name, err.message);
      }
    }

    const seenIds = new Set(saved.map((r) => r.target.faculty_id));
    const scopeDept = ownDept ? Number(ownDept.dept_id) : null;
    const missing = existing
      .filter((f) => f.status === 'Active' && !seenIds.has(f.faculty_id) && (!scopeDept || Number(f.department_id) === scopeDept))
      .map((f) => ({ id: f.faculty_id, name: displayName(f.name), faculty_no: f.faculty_no, role: f.role, status: f.status }));

    await completeImportBatch(batch, { inserted, updated, accounts });
    // Anyone on a current-term course assignment who matches a new or changed faculty member is linked now.
    await linkAssignmentsSafely({ actor: req.user });
    const access = await accessByUserId([...userIds.values()]);
    return res.status(201).json({
      inserted,
      updated,
      skipped: errors.length,
      warnings: preview.rows.filter((r) => r.level === 'warning').length,
      errors,
      headers,
      missing,
      invitations,
      accounts,
      batch_id: batch ? batch.import_batch_id : null,
      rows: saved.map((r) => ({ id: r.target.faculty_id, faculty_no: r.target.faculty_no, access: access.get(userIds.get(r.target.faculty_id)) || accessFor(null) })),
    });
  } catch (err) {
    return handleUploadError(err, res, next);
  } finally {
    removeUploads(req);
  }
};

exports._test = { toIsoDate };
