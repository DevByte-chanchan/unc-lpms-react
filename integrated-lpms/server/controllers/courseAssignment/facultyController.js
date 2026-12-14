'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const { normalizeEmail, toCanonicalRole } = require('../../utils/roles');
const {
  grantRole,
  sendNewTempPassword,
  sendAccountDetails,
  accessFor,
  accessByUserId,
  handleAccountError,
  mailNotice,
  detailsNotice,
} = require('../../services/accountService');
const { syncArchive, isInForce, provision } = require('../../services/recordAccounts');
const { runBulkInvite, askedIds, MAX_IDS } = require('../../services/bulkAccounts');
const { deanDepartmentId } = require('../../utils/m1/uploadScope');
const { facultyStatusProblem, unassignLeadInCurrentTerm } = require('../../services/facultyStatusService');
const { linkAssignmentsSafely } = require('../../services/facultyLinkService');

/**
 * After a status change: a faculty member who stopped being Active is taken
 * off as Lead in the current term. Returns a short note, or null.
 */
async function afterStatusChange(fac, before, actor) {
  if (before !== 'Active' || fac.status === 'Active') return null;
  const n = await unassignLeadInCurrentTerm(fac, { actor });
  return n ? `${fac.name} is now ${fac.status}. ${n} course${n === 1 ? '' : 's'} this term ${n === 1 ? 'is' : 'are'} now Unassigned; pick a new Lead.` : null;
}

/** Trimmed Faculty ID, or null when blank. */
function cleanFacultyNo(value) {
  const v = String(value ?? '').trim();
  return v || null;
}

/**
 * The 409 body when another faculty row already holds this Faculty ID, or null.
 * `exceptId` is the row being edited (it may keep its own ID).
 */
async function facultyNoConflict(facultyNo, exceptId = null) {
  if (!facultyNo) return null;
  const where = { faculty_no: facultyNo };
  if (exceptId) where.faculty_id = { [Op.ne]: exceptId };
  const other = await db.Faculty.findOne({ where, attributes: ['faculty_id', 'name'] });
  if (!other) return null;
  return {
    error: `This Faculty ID is already used by ${other.name}.`,
    code: 'FACULTY_NO_TAKEN',
    field: 'faculty_no',
  };
}

/** 400 body for a bad Faculty ID, or null. `required` is false only for legacy blank rows. */
function facultyNoProblem(facultyNo, { required = true } = {}) {
  if (!facultyNo) return required ? { error: 'Faculty ID is required.', field: 'faculty_no' } : null;
  if (facultyNo.length > 30) return { error: 'Faculty ID can be at most 30 characters.', field: 'faculty_no' };
  return null;
}

exports.listFaculty = async (req, res, next) => {
  try {
    const where = {};
    if (req.query?.department_id) where.department_id = Number(req.query.department_id);
    if (req.query?.status) where.status = req.query.status;
    if (req.query?.role) where.role = req.query.role;
    if (req.query?.search) {
      where[Op.or] = [
        { name: { [Op.like]: `%${req.query.search}%` } },
        { faculty_no: { [Op.like]: `%${req.query.search}%` } },
        { email: { [Op.like]: `%${req.query.search}%` } },
        { department: { [Op.like]: `%${req.query.search}%` } },
      ];
    }

    const rows = await db.Faculty.findAll({
      where,
      include: [{ model: db.Department, as: 'departmentRef', attributes: ['dept_id', 'name', 'code'], required: false }],
      order: [['faculty_id', 'ASC']],
    });

    // Attach the linked account and its plain Access state.
    const users = await db.User.findAll({ attributes: ['user_id', 'email', 'faculty_id', 'roles', 'status'] });
    const byFacId = new Map();
    const byEmail = new Map();
    for (const u of users) {
      if (u.faculty_id) byFacId.set(u.faculty_id, u);
      if (u.email) byEmail.set(u.email.toLowerCase(), u);
    }
    const linkedOf = (f) => byFacId.get(f.faculty_id) || (f.email ? byEmail.get(f.email.toLowerCase()) : null);
    const access = await accessByUserId(rows.map((f) => linkedOf(f)?.user_id));

    const enriched = rows.map((f) => {
      const json = f.toJSON();
      const linked = linkedOf(f);
      json.user_id = linked?.user_id || null;
      json.hasAccount = Boolean(linked);
      json.accountStatus = linked?.status || null;
      json.access = linked ? access.get(linked.user_id) : accessFor(null);
      return json;
    });

    return res.json(enriched);
  } catch (err) {
    return next(err);
  }
};

exports.createFaculty = async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Faculty name is required.' });

    const faculty_no = cleanFacultyNo(req.body?.faculty_no);
    const bad = facultyNoProblem(faculty_no);
    if (bad) return res.status(400).json(bad);
    const taken = await facultyNoConflict(faculty_no);
    if (taken) return res.status(409).json(taken);

    const email = req.body?.email ? normalizeEmail(req.body.email) : null;
    // The rank as entered (Professor, Instructor, Dean…); the login role is its canonical form.
    const role = String(req.body?.role || req.body?.position || 'Instructor').trim();
    let department_id = req.body?.department_id ? Number(req.body.department_id) : (req.user?.departmentId || 3);
    let department = req.body?.department || null;

    if (department_id && !department) {
      const dept = await db.Department.findByPk(department_id);
      if (dept) department = dept.name;
    }

    const activePeriod = await db.AcademicPeriod.findOne({ where: { is_active: true } });

    const statusBad = facultyStatusProblem(req.body?.status);
    if (statusBad) return res.status(400).json(statusBad);

    const created = await db.Faculty.create({
      faculty_no,
      name,
      role,
      department,
      department_id,
      employment_type: req.body?.employment_type || 'Full-time',
      status: req.body?.status || 'Active',
      about: req.body?.about || null,
      sex: req.body?.sex || null,
      birthdate: req.body?.birthdate || null,
      email,
      contact_number: req.body?.contact_number || null,
      academic_period_id: req.body?.academic_period_id || activePeriod?.academic_period_id || null,
    });

    // First time this person is added: one account, a temporary password, one email.
    // Already has an account: they gain the role only.
    let account = null;
    if (email && req.body?.provisionAccount !== false) {
      account = await grantRole({
        email,
        name,
        role: toCanonicalRole(role) || 'Instructor',
        actor: req.user,
        link: { faculty_id: created.faculty_id },
        source: 'faculty',
        periodId: created.academic_period_id,
      });
    }

    const body = created.toJSON();
    if (account) {
      body.user_id = account.user?.user_id || null;
      body.account = { created: account.created, roleAdded: account.roleAdded, mail: account.mail };
      body.message = mailNotice(account, name);
    }
    // Anyone on a current-term course assignment who matches this person is linked now.
    await linkAssignmentsSafely({ actor: req.user });
    return res.status(201).json(body);
  } catch (err) {
    return next(err);
  }
};

exports.updateFaculty = async (req, res, next) => {
  try {
    const fac = await db.Faculty.findByPk(Number(req.params.id));
    if (!fac) return res.status(404).json({ error: 'Faculty member not found.' });

    const fields = ['faculty_no', 'name', 'role', 'department', 'department_id', 'employment_type', 'status', 'about', 'sex', 'birthdate', 'email', 'contact_number'];
    const updates = {};
    for (const f of fields) {
      if (req.body?.[f] !== undefined) updates[f] = req.body[f];
    }
    if (updates.email) updates.email = normalizeEmail(updates.email);
    if (updates.faculty_no !== undefined) {
      updates.faculty_no = cleanFacultyNo(updates.faculty_no);
      // Legacy rows may still be blank, but once a Faculty ID is set it can't be cleared.
      const bad = facultyNoProblem(updates.faculty_no, { required: Boolean(fac.faculty_no) });
      if (bad) return res.status(400).json(bad);
      const taken = await facultyNoConflict(updates.faculty_no, fac.faculty_id);
      if (taken) return res.status(409).json(taken);
    }
    const statusBad = facultyStatusProblem(updates.status);
    if (statusBad) return res.status(400).json(statusBad);
    const before = fac.status;
    const oldEmail = fac.email ? normalizeEmail(fac.email) : null;
    const roleChanged = updates.role !== undefined && String(updates.role || '') !== String(fac.role || '');
    let accountEmailChanged = false;

    // A corrected email also corrects the LPMS account made with the old one, as
    // long as that person hasn't signed in yet (their temporary password then goes
    // to the right inbox with "Send new temporary password").
    let emailNote = null;
    // Saving also brings a not-yet-used account's name in line with the faculty
    // record (the emails greet them by it), e.g. after fixing a typo in the name.
    const finalName = String(updates.name !== undefined ? updates.name : fac.name || '').trim();
    {
      const u = await db.User.findOne({ where: { faculty_id: fac.faculty_id } })
        || (oldEmail ? await db.User.findOne({ where: { email: oldEmail } }) : null);
      if (u && u.must_change_password && finalName && u.name !== finalName) await u.update({ name: finalName });
    }
    // Compared with the account's email (not only the old faculty email), so a
    // save also repairs an account that was left with an earlier, wrong address.
    const finalEmail = updates.email !== undefined ? (updates.email || null) : oldEmail;
    if (finalEmail) {
      const user = (await db.User.findOne({ where: { faculty_id: fac.faculty_id } }))
        || (oldEmail ? await db.User.findOne({ where: { email: oldEmail } }) : null);
      if (user && user.email !== finalEmail) {
        updates.email = finalEmail;
        const clash = await db.User.findOne({ where: { email: updates.email } });
        if (clash && clash.user_id !== user.user_id) {
          return res.status(409).json({ error: `${updates.email} already belongs to another LPMS account (${clash.name}).` });
        }
        if (user.must_change_password) {
          await user.update({ email: updates.email });
          accountEmailChanged = true;
        } else {
          emailNote = `${fac.name} has already signed in with ${user.email}, so their sign-in email was not changed. Ask an administrator to change it under User Accounts.`;
        }
      }
    }

    await fac.update(updates);
    const note = await afterStatusChange(fac, before, req.user);
    // Archived / restored: the Instructor role and the account follow (CA-REQ-21).
    const archiveNote = await syncArchive('faculty', fac, before, req.user);
    // CA-REQ-20: a changed email or role sends the account details again; an Active person with an email and no
    // account yet gets one.
    let accountNote = null;
    if (isInForce('faculty', fac.status)) {
      const user = await linkedUserFor(fac);
      if (!user && fac.email) {
        accountNote = mailNotice(await provision('faculty', fac, req.user), fac.name);
      } else if (user && (accountEmailChanged || roleChanged)) {
        const sent = await sendAccountDetails({ userId: user.user_id, actor: req.user, source: 'faculty', periodId: fac.academic_period_id });
        accountNote = detailsNotice(sent, fac.name);
      }
    }
    const body = fac.toJSON();
    const message = [note, archiveNote, emailNote, accountNote].filter(Boolean).join(' ');
    if (message) body.message = message;
    // Anyone on a current-term course assignment who matches this person is linked now.
    await linkAssignmentsSafely({ actor: req.user });
    return res.json(body);
  } catch (err) {
    return next(err);
  }
};

exports.inactivateFaculty = async (req, res, next) => {
  try {
    const fac = await db.Faculty.findByPk(Number(req.params.id));
    if (!fac) return res.status(404).json({ error: 'Faculty member not found.' });
    const nextStatus = req.body?.status || (fac.status === 'Active' ? 'Inactive' : 'Active');
    const statusBad = facultyStatusProblem(nextStatus);
    if (statusBad) return res.status(400).json(statusBad);
    const before = fac.status;
    await fac.update({ status: nextStatus });
    const note = [await afterStatusChange(fac, before, req.user), await syncArchive('faculty', fac, before, req.user)].filter(Boolean).join(' ');
    const body = fac.toJSON();
    if (note) body.message = note;
    // Anyone on a current-term course assignment who matches this person is linked now.
    await linkAssignmentsSafely({ actor: req.user });
    return res.json(body);
  } catch (err) {
    return next(err);
  }
};

exports.inviteFaculty = async (req, res, next) => {
  try {
    const fac = await db.Faculty.findByPk(Number(req.params.id));
    if (!fac) return res.status(404).json({ error: 'Faculty member not found.' });
    const email = normalizeEmail(req.body?.email || fac.email);
    if (!email) return res.status(400).json({ error: 'Add an email address for this faculty member first.' });

    const result = await grantRole({
      email,
      name: fac.name,
      role: toCanonicalRole(fac.role) || 'Instructor',
      actor: req.user,
      link: { faculty_id: fac.faculty_id },
      source: 'faculty',
      periodId: fac.academic_period_id,
    });
    const access = (await accessByUserId([result.user.user_id])).get(result.user.user_id);
    return res.json({
      ok: true,
      faculty: fac,
      user: result.user.toJSON(),
      created: result.created,
      access,
      message: mailNotice(result, fac.name) || `${fac.name} already has an account with this role.`,
    });
  } catch (err) {
    return next(err);
  }
};

/** The account linked to a faculty row: by faculty_id, else by email. */
async function linkedUserFor(fac) {
  const byId = await db.User.findOne({ where: { faculty_id: fac.faculty_id } });
  if (byId) return byId;
  return fac.email ? db.User.findOne({ where: { email: normalizeEmail(fac.email) } }) : null;
}

exports.sendTempPassword = async (req, res, next) => {
  try {
    const fac = await db.Faculty.findByPk(Number(req.params.id));
    if (!fac) return res.status(404).json({ error: 'Faculty member not found.' });
    const user = await linkedUserFor(fac);
    const result = await sendNewTempPassword({ userId: user?.user_id, actor: req.user, source: 'faculty', periodId: fac.academic_period_id });
    const access = (await accessByUserId([result.user.user_id])).get(result.user.user_id);
    return res.json({ ok: true, access, mail: result.mail, message: mailNotice(result, fac.name) });
  } catch (err) {
    return handleAccountError(err, res, next);
  }
};

exports.deleteFaculty = async (req, res, next) => {
  try {
    const fac = await db.Faculty.findByPk(Number(req.params.id));
    if (!fac) return res.status(404).json({ error: 'Faculty member not found.' });
    await fac.destroy();
    return res.json({ ok: true, id: fac.faculty_id });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/faculty/invite-missing  { ids?: number[], retry?: boolean }   (VPAA, Dean)
 * "Create missing accounts": the Instructor account of every listed Active faculty member who has none
 * (services/bulkAccounts.js). A Dean only reaches their own department's faculty.
 */
exports.inviteMissingFaculty = async (req, res, next) => {
  try {
    const asked = askedIds(req);
    if (asked && asked.length > MAX_IDS) return res.status(400).json({ error: `Send at most ${MAX_IDS} faculty members at a time.` });
    const ownDeptId = deanDepartmentId(req);
    if (req.user.activeRole === 'Dean' && !ownDeptId) return res.status(403).json({ error: 'Your account is not linked to a department.' });
    const allowed = (fac) => !ownDeptId || Number(fac.department_id) === Number(ownDeptId);
    const ids = asked || (await db.Faculty.findAll({ attributes: ['faculty_id', 'department_id'], order: [['faculty_id', 'ASC']] })).filter(allowed).map((x) => x.faculty_id);
    return await runBulkInvite(req, res, { kind: 'faculty', ids, load: (id) => db.Faculty.findByPk(id), allowed, action: 'faculty.invite_missing' });
  } catch (err) {
    if (res.headersSent) { res.end(); return undefined; }
    return next(err);
  }
};
