'use strict';

/**
 * POST /api/faculty/upload[?preview=1]   (Dean; the VPAA too)
 *
 * Ported from the stand-alone module (facultyController.uploadFaculty), with
 * the defense revisions: the official Faculty ID is a column, there is no
 * "On Leave", and only Active faculty are in the term's list.
 *
 * Template: Name, Role, Faculty ID, and optional Department, Status, About,
 * Sex, Birthdate, Email, Contact Number.
 *
 *   - Rows match existing faculty by Faculty ID (or, for an old row with no
 *     Faculty ID yet, by name); a Faculty ID that already belongs to someone
 *     else is an error on that row, and so is one repeated in the file.
 *   - The Role column is information only (the person's rank): it gives no
 *     system access. Active faculty get an Instructor account through
 *     accountService (emails wait out the undo window).
 *   - No Email: firstname.surname@unc.edu.ph is formed and held for the Dean
 *     to review (no account until they click Create account).
 *   - A Dean only uploads for their own department.
 */

const db = require('../../../models');
const { normalizeEmail, isAllowedEmail } = require('../../../utils/roles');
const { grantRole, accessByUserId, accessFor } = require('../../../services/accountService');
const { unassignLeadInCurrentTerm } = require('../../../services/facultyStatusService');
const { removeUploads } = require('../../../middleware/upload');
const { pick } = require('../../../utils/m1/excelParser');
const { isPreviewRequest, PreviewRows, previewResponse } = require('../../../utils/m1/importPreview');
const { schoolEmail, samePerson } = require('../../../utils/m1/schoolEmail');
const { linkAssignmentsSafely } = require('../../../services/facultyLinkService');
const { displayName } = require('../../../utils/m1/nameCase');
const { readListSheet, handleUploadError, text, lower } = require('../../../utils/m1/listUpload');
const { uploadTerm, deanDepartmentId } = require('../../../utils/m1/uploadScope');
const { beginImportBatch, completeImportBatch, sendAfterFor } = require('../importController');

const STATUS = { active: 'Active', inactive: 'Inactive', emeritus: 'Emeritus' };
const deptKey = (s) => lower(s).replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');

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

    const { rows, headers } = readListSheet(req.file, { required: ['Name', 'Role', ['Faculty ID', 'Faculty No', 'Faculty Number', 'Employee ID']], label: 'faculty list' });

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

    const preview = new PreviewRows();
    const records = [];
    const errors = [];
    const seenNo = new Map();

    rows.forEach((row, i) => {
      const rowNum = i + 2;
      const name = displayName(text(pick(row, 'name', 'fullname', 'facultyname', 'completename', 'employeename')));
      const role = text(pick(row, 'role', 'position', 'designation', 'rank'));
      const facultyNo = text(pick(row, 'facultyid', 'facultyno', 'facultynumber', 'employeeid', 'employeeno'));
      const deptName = text(pick(row, 'department', 'college', 'school'));
      const statusRaw = text(pick(row, 'status'));
      const email = text(pick(row, 'email', 'emailaddress'));
      const cells = {
        Name: name, Role: role, 'Faculty ID': facultyNo, Department: deptName || (ownDept ? ownDept.name : ''),
        Status: statusRaw || 'Active', Email: email,
      };
      const problems = [];
      const warnings = [];
      if (!name) problems.push({ field: 'Name', message: 'Missing Name: this row is skipped.' });
      if (!role) problems.push({ field: 'Role', message: 'Missing Role: this row is skipped.' });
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

      const address = email ? normalizeEmail(email) : null;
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

      let finalEmail = address;
      let held = false;
      if (!finalEmail && status === 'Active') {
        finalEmail = schoolEmail(name) || null;
        held = Boolean(finalEmail);
        warnings.push({ field: 'Email', message: finalEmail
          ? `No Email: ${finalEmail} is filled in and held. Check it, then use Create account to send it.`
          : 'No Email, and no UNC email could be formed from the name: add one, then use Create account.' });
      }
      if (warnings.length) preview.warning(rowNum, cells, warnings); else preview.ok(rowNum, cells);
      records.push({
        target: match || legacy || null,
        held,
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

    if (isPreviewRequest(req)) return previewResponse(res, { filename: req.file.originalname, headers, preview });
    if (!records.length) return res.status(400).json({ error: 'No valid rows found.', headers, errors });

    const batch = await beginImportBatch('faculty', period.academic_period_id, req.file.originalname, req.user);
    const sendAfter = sendAfterFor(batch);
    let inserted = 0;
    let updated = 0;
    const saved = [];
    const leftTerm = [];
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
      }
    });

    // Leaving the term's list: their Lead assignments in the current term become Unassigned.
    for (const f of leftTerm) {
      try { await unassignLeadInCurrentTerm(f, { actor: req.user, reason: 'faculty upload' }); } catch (err) {
        console.warn('[faculty upload] could not unassign', f.name, err.message);
      }
    }

    // Active faculty: an Instructor account (the Role column gives no access).
    const invitations = { scheduled: 0, held: 0, roleAdded: 0, failed: 0 };
    const userIds = new Map();
    for (const r of saved) {
      const f = r.target;
      if (f.status !== 'Active' || !f.email) continue;
      if (r.held) { invitations.held += 1; continue; }
      try {
        const result = await grantRole({
          email: f.email, name: f.name, role: 'Instructor', actor: req.user, link: { faculty_id: f.faculty_id },
          source: 'faculty', periodId: period.academic_period_id, sendAfter, importBatchId: batch ? batch.import_batch_id : null,
        });
        if (result.user) userIds.set(f.faculty_id, result.user.user_id);
        if (result.mail && result.mail.status === 'scheduled') invitations.scheduled += 1;
        if (!result.created && result.roleAdded) invitations.roleAdded += 1;
      } catch (err) {
        invitations.failed += 1;
        console.warn('[faculty upload] could not make the account for', f.name, err.message);
      }
    }

    const seenIds = new Set(saved.map((r) => r.target.faculty_id));
    const scopeDept = ownDept ? Number(ownDept.dept_id) : null;
    const missing = existing
      .filter((f) => f.status === 'Active' && !seenIds.has(f.faculty_id) && (!scopeDept || Number(f.department_id) === scopeDept))
      .map((f) => ({ id: f.faculty_id, name: displayName(f.name), faculty_no: f.faculty_no, role: f.role, status: f.status }));

    await completeImportBatch(batch, { inserted, updated });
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
