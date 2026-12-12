'use strict';

/**
 * POST /api/industry-consultants/upload[?preview=1]   (Program Head)
 *
 * Ported from the stand-alone module (industryConsultantController.uploadConsultants).
 * Template: Name, Email, and optional Assigned Course (one code, or several
 * separated by ; or ,). Company / Expertise columns are read but not stored.
 *
 *   - Rows match existing consultants by email (else by name).
 *   - Each assigned course code is checked against this term's offerings of
 *     the Program Head's program; a code that isn't one is flagged on the row
 *     and not linked.
 *   - Consultants get the Industry Consultant role through accountService
 *     (emails held for the undo window). A non-UNC email is allowed only for an
 *     account that is Industry Consultant only.
 */

const { Op } = require('sequelize');
const db = require('../../../models');
const { normalizeEmail, isAllowedEmail, normalizeRoleList } = require('../../../utils/roles');
const { grantRole, accessByUserId, accessFor } = require('../../../services/accountService');
const { removeUploads } = require('../../../middleware/upload');
const { pick } = require('../../../utils/m1/excelParser');
const { isPreviewRequest, PreviewRows, previewResponse } = require('../../../utils/m1/importPreview');
const { displayName } = require('../../../utils/m1/nameCase');
const { nameMatches } = require('../../../services/facultyMatch');
const { readListSheet, handleUploadError, text, lower } = require('../../../utils/m1/listUpload');
const { uploadTerm, headProgramFor } = require('../../../utils/m1/uploadScope');
const { beginImportBatch, completeImportBatch, sendAfterFor } = require('../importController');

const STATUSES = { active: 'Active', inactive: 'Inactive' };
const isUnc = (email) => /@unc\.edu\.ph$/i.test(String(email || ''));

exports.uploadConsultants = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
    const period = await uploadTerm(req, res);
    if (!period) return undefined;
    const program = await headProgramFor(req, res, req.body && (req.body.program_id || req.body.programId));
    if (!program) return undefined;

    const { rows, headers } = readListSheet(req.file, { required: ['Name', 'Email'], label: 'industry consultant list' });

    // This term's offerings of the program: the only courses a consultant here can be assigned.
    const offerings = await db.ProgramCourseOffering.findAll({ where: { program_id: program.program_id, academic_period_id: period.academic_period_id, archived: false } });
    const offeredCourses = offerings.length ? await db.Course.findAll({ where: { course_id: offerings.map((o) => o.course_id) } }) : [];
    const offeredByCode = new Map(offeredCourses.map((c) => [String(c.course_no).toUpperCase(), c]));
    const existing = await db.IndustryConsultant.findAll();

    const preview = new PreviewRows();
    const records = [];
    const errors = [];
    const seenEmail = new Map();

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const rowNum = i + 2;
      const name = displayName(text(pick(row, 'name', 'fullname', 'consultantname')));
      const emailRaw = text(pick(row, 'email', 'emailaddress'));
      const coursesRaw = text(pick(row, 'assignedcourse', 'assignedcourses', 'course', 'courses', 'coursecode', 'assignedcourseoffering'));
      const statusRaw = text(pick(row, 'status'));
      const cells = { Name: name, Email: emailRaw, 'Assigned Course': coursesRaw, Status: statusRaw || 'Active' };
      const problems = [];
      const warnings = [];
      const email = emailRaw ? normalizeEmail(emailRaw) : null;
      if (!name) problems.push({ field: 'Name', message: 'Missing Name: this row is skipped.' });
      if (!email) problems.push({ field: 'Email', message: 'Missing Email: an industry consultant signs in with it.' });
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push({ field: 'Email', message: `"${emailRaw}" is not an email address.` });
      else if (seenEmail.has(email)) problems.push({ field: 'Email', message: `${emailRaw} is already on row ${seenEmail.get(email)}.` });
      else if (!isAllowedEmail(email, ['Industry Consultant'])) problems.push({ field: 'Email', message: `"${emailRaw}" is not allowed.` });
      const status = statusRaw ? STATUSES[lower(statusRaw)] : 'Active';
      if (!status) problems.push({ field: 'Status', message: `Status "${statusRaw}" is not one of Active, Inactive.` });

      if (email && !isUnc(email) && !problems.length) {
        const user = await db.User.findOne({ where: { email } });
        const roles = user ? normalizeRoleList(user.roles || user.role) : [];
        if (roles.some((r) => r !== 'Industry Consultant')) {
          problems.push({ field: 'Email', message: `${emailRaw} is not a UNC address, and that account also has other roles (${roles.join(', ')}). A non-UNC email is only for an Industry Consultant-only account.` });
        } else {
          warnings.push({ field: 'Email', message: 'Not a UNC address: allowed, because this account is Industry Consultant only.' });
        }
      }

      const codes = coursesRaw ? coursesRaw.split(/[;,/|]+/).map((s) => s.trim().toUpperCase()).filter(Boolean) : [];
      const linked = [];
      for (const code of codes) {
        const course = offeredByCode.get(code);
        if (course) linked.push(course);
        else warnings.push({ field: 'Assigned Course', message: `${code} is not offered by ${program.code} this term (${period.label}): it is not linked. Add it to the course offerings first.` });
      }

      if (problems.length) {
        errors.push({ row: rowNum, message: problems.map((p) => p.message).join(' ') });
        preview.error(rowNum, cells, problems);
        continue;
      }
      seenEmail.set(email, rowNum);
      if (warnings.length) preview.warning(rowNum, cells, warnings); else preview.ok(rowNum, cells);
      const target = existing.find((c) => c.email && lower(c.email) === email) || existing.find((c) => !c.email && nameMatches(c.name, name)) || null;
      records.push({ target, name, email, status, linked });
    }

    if (isPreviewRequest(req)) return previewResponse(res, { filename: req.file.originalname, headers, preview });
    if (!records.length) return res.status(400).json({ error: 'No valid rows found.', headers, errors });

    const batch = await beginImportBatch('industry_consultants', period.academic_period_id, req.file.originalname, req.user);
    const sendAfter = sendAfterFor(batch);
    let inserted = 0;
    let updated = 0;
    let linksAdded = 0;
    await db.sequelize.transaction(async (transaction) => {
      for (const r of records) {
        const first = r.linked[0] || null;
        const fields = { name: r.name, email: r.email, status: r.status };
        if (first) Object.assign(fields, { assigned_course_id: first.course_id, assigned_course_code: first.course_no });
        if (r.target) {
          await r.target.update(fields, { transaction });
          updated += 1;
        } else {
          r.target = await db.IndustryConsultant.create({ ...fields, user_id: null, academic_period_id: period.academic_period_id }, { transaction });
          inserted += 1;
        }
        for (const c of r.linked) {
          const [, made] = await db.ConsultantCourse.findOrCreate({
            where: { industry_consultant_id: r.target.industry_consultant_id, course_id: c.course_id },
            defaults: { course_code: c.course_no },
            transaction,
          });
          if (made) linksAdded += 1;
        }
      }
    });

    const invitations = { scheduled: 0, roleAdded: 0, failed: 0 };
    for (const r of records) {
      if (r.status !== 'Active') continue;
      try {
        const result = await grantRole({
          email: r.email, name: r.name, role: 'Industry Consultant', actor: req.user,
          link: { industry_consultant_id: r.target.industry_consultant_id }, source: 'consultant',
          periodId: period.academic_period_id, sendAfter, importBatchId: batch ? batch.import_batch_id : null,
        });
        if (!result.user) continue;
        await r.target.update({ user_id: result.user.user_id });
        if (!result.user.industry_consultant_id) await db.User.update({ industry_consultant_id: r.target.industry_consultant_id }, { where: { user_id: result.user.user_id } });
        for (const c of r.linked) {
          await db.CourseConsultant.findOrCreate({
            where: { course_id: c.course_id, consultant_user_id: result.user.user_id, is_active: true },
            defaults: { assigned_by_user_id: req.user.user_id, is_active: true },
          });
        }
        if (result.mail && result.mail.status === 'scheduled') invitations.scheduled += 1;
        if (!result.created && result.roleAdded) invitations.roleAdded += 1;
      } catch (err) {
        invitations.failed += 1;
        console.warn('[consultants upload] could not give the Industry Consultant role:', err.message);
      }
    }

    // Consultants linked to this program's offered courses who are not in the file.
    const offeredIds = offeredCourses.map((c) => c.course_id);
    const linkedHere = offeredIds.length ? await db.ConsultantCourse.findAll({ where: { course_id: { [Op.in]: offeredIds } }, attributes: ['industry_consultant_id'], raw: true }) : [];
    const seenIds = new Set(records.map((r) => r.target.industry_consultant_id));
    const missing = existing
      .filter((c) => c.status !== 'Inactive' && linkedHere.some((l) => l.industry_consultant_id === c.industry_consultant_id) && !seenIds.has(c.industry_consultant_id))
      .map((c) => ({ id: c.industry_consultant_id, name: displayName(c.name), email: c.email, status: c.status }));

    await completeImportBatch(batch, { inserted, updated, linksAdded });
    const access = await accessByUserId(records.map((r) => r.target.user_id));
    return res.status(201).json({
      inserted, updated, linksAdded, skipped: errors.length, errors, headers, missing, invitations,
      batch_id: batch ? batch.import_batch_id : null,
      rows: records.map((r) => ({ id: r.target.industry_consultant_id, email: r.email, access: access.get(r.target.user_id) || accessFor(null) })),
    });
  } catch (err) {
    return handleUploadError(err, res, next);
  } finally {
    removeUploads(req);
  }
};
