'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const { CANONICAL_REFERENCE_TYPES, normalizeReferenceType, describeReferenceTypes, missingRequiredFields, isTextbookType } = require('../../config/referenceTypes');
const { normalizeIsbn, lookupIsbn } = require('../../utils/isbnLookup');
const { notifyUsersByRole, createNotification } = require('../../services/notifyService');

/**
 * Unified Reference Repository & Library Management Controller
 * Serves:
 *  - M3 Director of Libraries Reference Repository (Textbooks, OER, Online Resourcess)
 *  - M2 Composition Reference Picker (reads directly from this unified repository!) + Copy-on-Write updates
 *  - CourseReferences filing, CatalogSettings recency policy, and TitleRequests workflow
 */

exports.getReferenceTypes = (_req, res) => {
  return res.json({ types: describeReferenceTypes() });
};

exports.listReferences = async (req, res, next) => {
  try {
    const where = {};
    if (req.query?.includeArchived !== 'true') where.archived = false;
    if (req.query?.type) where.type = normalizeReferenceType(req.query.type);
    if (req.query?.status) where.status = req.query.status;
    if (req.query?.course_id) where.course_id = Number(req.query.course_id);
    if (req.query?.course_no) where.course_no = String(req.query.course_no).trim();

    // Support M2 Composition weekId/iloId scoping so Composition's Reference dropdown shows references for that course!
    if (req.query?.weekId || req.query?.iloId) {
      const week = await db.Week.findByPk(Number(req.query.weekId || req.query.iloId), {
        include: [{ model: db.CourseOutcome, as: 'courseOutcome', include: [{ model: db.ProgramCourseOffering, as: 'offering' }] }],
      });
      const courseId = week?.courseOutcome?.offering?.course_id;
      if (courseId) {
        const filed = await db.CourseReference.findAll({ where: { course_id: courseId } });
        const filedRefIds = filed.map((f) => f.reference_id);
        where[Op.or] = [
          { course_id: courseId },
          ...(filedRefIds.length > 0 ? [{ reference_id: { [Op.in]: filedRefIds } }] : []),
        ];
      }
    }

    if (req.query?.search) {
      const q = `%${req.query.search}%`;
      const searchOr = [
        { title: { [Op.like]: q } },
        { author: { [Op.like]: q } },
        { isbn: { [Op.like]: q } },
        { course_no: { [Op.like]: q } },
      ];
      if (where[Op.or]) {
        where[Op.and] = [{ [Op.or]: where[Op.or] }, { [Op.or]: searchOr }];
        delete where[Op.or];
      } else {
        where[Op.or] = searchOr;
      }
    }

    const settings = await db.CatalogSetting.findByPk(1);
    const recencyYears = settings?.recency_years || 5;
    const currentYear = new Date().getFullYear();

    const rows = await db.Reference.findAll({
      where,
      order: [['reference_id', 'ASC']],
    });

    const enriched = rows.map((r) => {
      const json = r.toJSON();
      const pubYear = r.publication_year ? new Date(r.publication_year).getFullYear() : null;
      json.year = pubYear;
      json.is_deprecated = Boolean(r.type === 'Textbook' && pubYear && (currentYear - pubYear) > recencyYears);
      return json;
    });

    // Return array directly if M2 Composition expects an array (when weekId/iloId or raw=true), else include wrapper & array compatibility
    if (req.query?.weekId || req.query?.iloId || req.query?.format === 'array') {
      return res.json(enriched);
    }

    return res.json({
      references: enriched,
      total: enriched.length,
      recencyYears,
    });
  } catch (err) {
    return next(err);
  }
};

exports.getLibraryHealth = async (_req, res, next) => {
  try {
    const settings = await db.CatalogSetting.findByPk(1);
    const recencyYears = settings?.recency_years || 5;
    const currentYear = new Date().getFullYear();
    const refs = await db.Reference.findAll({ where: { archived: false } });

    const byType = {};
    let outdatedTextbooks = 0;
    let unavailable = 0;

    for (const r of refs) {
      byType[r.type] = (byType[r.type] || 0) + 1;
      if (r.status !== 'available') unavailable += 1;
      if (r.type === 'Textbook' && r.publication_year) {
        const yr = new Date(r.publication_year).getFullYear();
        if (currentYear - yr > recencyYears) outdatedTextbooks += 1;
      }
    }

    const pendingRequests = await db.TitleRequest.count({ where: { status: 'pending' } });

    return res.json({
      totalActive: refs.length,
      byType,
      outdatedTextbooks,
      unavailable,
      pendingRequests,
      recencyYears,
    });
  } catch (err) {
    return next(err);
  }
};

// ---- duplicates, ISBN lookup and bulk import (ported from the Submissions module, composition branch v2)
const cleanText = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
// same title and authors (case and spacing ignored), or the same ISBN (an ISBN-10 compared as its ISBN-13)
const duplicateKey = (title, authors) => `${cleanText(title).toLowerCase()}|${cleanText(authors).toLowerCase()}`;
const isbnKey = (isbn) => {
  const digits = cleanText(isbn).replace(/[ -]/g, '').toUpperCase();
  if (digits.length !== 10 || !normalizeIsbn(digits)) return digits;
  const body = `978${digits.slice(0, 9)}`;
  const sum = [...body].reduce((acc, c, i) => acc + Number(c) * (i % 2 ? 3 : 1), 0);
  return `${body}${(10 - (sum % 10)) % 10}`;
};
const storedForDuplicates = () => db.Reference.findAll({ attributes: ['reference_id', 'title', 'author', 'isbn', 'archived'], raw: true });
const findDuplicate = (values, stored, except = null) => {
  const key = duplicateKey(values.title, values.author);
  const isbn = isbnKey(values.isbn);
  return stored.find((row) => Number(row.reference_id) !== Number(except)
    && (duplicateKey(row.title, row.author) === key || (isbn !== '' && isbnKey(row.isbn) === isbn))) || null;
};
const duplicateReply = (existing) => ({
  error: existing.archived
    ? 'This reference already exists in the library and is archived. Restore it instead of adding it again.'
    : 'This reference already exists in the library (same title and authors, or the same ISBN).',
  code: 'DUPLICATE_REFERENCE',
  existing: { reference_id: existing.reference_id, title: existing.title, archived: Boolean(existing.archived) },
});

// GET /api/references/isbn/:isbn — title, authors, publisher and year from Open Library, to fill the form.
exports.lookupIsbn = async (req, res, next) => {
  try {
    const isbn = normalizeIsbn(req.params.isbn);
    if (!isbn) return res.status(400).json({ error: 'This is not a valid ISBN-10 or ISBN-13. Check the digits.' });
    const book = await lookupIsbn(isbn);
    if (!book) return res.status(404).json({ error: 'No book with this ISBN was found in Open Library.' });
    return res.json(book);
  } catch (err) {
    return res.status(502).json({ error: 'The book lookup is not available right now. Type the details in.' });
  }
};

// One import row checked: { ok, errors, values } with References columns as values.
const checkImportRow = (raw) => {
  const row = raw && typeof raw === 'object' ? raw : {};
  const errors = {};
  const type = normalizeReferenceType(row.type);
  if (!CANONICAL_REFERENCE_TYPES.includes(type)) errors.type = 'Unknown reference type.';
  const title = cleanText(row.title);
  if (!title) errors.title = 'Title is required.';
  else if (title.length > 500) errors.title = 'Title must be at most 500 characters.';
  const author = cleanText(row.authors ?? row.author);
  const isbn = cleanText(row.isbn);
  if (isbn && !normalizeIsbn(isbn.replace(/[ -]/g, ''))) errors.isbn = 'This ISBN is not valid: its check digit does not match.';
  const year = cleanText(row.year ?? row.publication_year).slice(0, 4);
  if (year && !(/^\d{4}$/.test(year) && Number(year) >= 1900 && Number(year) <= new Date().getFullYear() + 1)) {
    errors.year = 'Publication year must be a 4-digit year from 1900.';
  }
  const link = cleanText(row.link ?? row.url);
  if (link) {
    try { if (!['http:', 'https:'].includes(new URL(link).protocol)) errors.link = 'Enter a valid http(s) link.'; } catch { errors.link = 'Enter a valid http(s) link.'; }
  }
  // the same required fields as the Add form (config/referenceTypes.js)
  if (!errors.type) {
    const missing = missingRequiredFields(type, { title, authors: author, isbn, year, link });
    for (const [key, message] of Object.entries(missing)) if (!errors[key]) errors[key] = message;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    values: {
      type, title, author: author || null, isbn: isbn || null, link: link || null,
      publisher: cleanText(row.publisher) || null,
      publication_year: year ? new Date(Date.UTC(Number(year), 0, 1)) : null,
      status: 'available',
    },
  };
};

// POST /api/references/import  { rows: [{ type, title, authors, isbn, year, link, publisher }], dryRun }
// Every row is checked; dryRun only reports. Otherwise the valid, non-duplicate rows are created together.
exports.importReferences = async (req, res, next) => {
  try {
    const rows = req.body?.rows;
    const dryRun = req.body?.dryRun === true;
    if (!Array.isArray(rows) || rows.length === 0) return res.status(400).json({ error: 'rows must be a non-empty array.' });
    if (rows.length > 1000) return res.status(400).json({ error: 'At most 1000 rows per import.' });
    const known = await storedForDuplicates();
    const seen = new Set(known.map((r) => duplicateKey(r.title, r.author)));
    const seenIsbn = new Set(known.map((r) => isbnKey(r.isbn)).filter(Boolean));
    const report = [];
    const toCreate = [];
    rows.forEach((row, index) => {
      const result = checkImportRow(row);
      if (!result.ok) return report.push({ row: index + 1, status: 'invalid', errors: result.errors });
      const key = duplicateKey(result.values.title, result.values.author);
      const isbn = isbnKey(result.values.isbn);
      if (seen.has(key) || (isbn && seenIsbn.has(isbn))) return report.push({ row: index + 1, status: 'duplicate', reason: seen.has(key) ? 'title' : 'isbn' });
      seen.add(key);
      if (isbn) seenIsbn.add(isbn);
      toCreate.push({ index, values: result.values });
      return report.push({ row: index + 1, status: 'ok' });
    });
    if (!dryRun && toCreate.length) {
      const created = await db.sequelize.transaction((t) => Promise.all(toCreate.map(({ values }) =>
        db.Reference.create({ ...values, archived: false, created_by: req.user?.user_id || null }, { transaction: t }))));
      created.forEach((ref, i) => { report[toCreate[i].index].status = 'created'; report[toCreate[i].index].referenceId = ref.reference_id; });
    }
    const count = (status) => report.filter((r) => r.status === status).length;
    return res.status(dryRun ? 200 : 201).json({
      dryRun, total: rows.length, created: count('created'), valid: count('ok') + count('created'),
      duplicates: count('duplicate'), invalid: count('invalid'), rows: report,
    });
  } catch (err) {
    return next(err);
  }
};

const LIBRARY_ROLES = new Set(['Director of Libraries', 'VPAA'].map((r) => require('../../utils/roles').toCanonicalRole(r)));

exports.createReference = async (req, res, next) => {
  try {
    const title = String(req.body?.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Reference title is required.' });
    const missing = missingRequiredFields(req.body?.type || req.body?.reference_type || 'Textbook', req.body || {});
    if (Object.keys(missing).length) return res.status(400).json({ error: Object.values(missing)[0], errors: missing });
    if (req.body?.isbn && !normalizeIsbn(String(req.body.isbn).replace(/[ -]/g, ''))) {
      return res.status(400).json({ error: 'This ISBN is not valid: its check digit does not match. Check the digits.', errors: { isbn: 'This ISBN is not valid.' } });
    }
    const duplicate = findDuplicate({ title, author: req.body?.author || req.body?.authors, isbn: req.body?.isbn }, await storedForDuplicates());
    if (duplicate) return res.status(409).json(duplicateReply(duplicate));

    const type = normalizeReferenceType(req.body?.type || req.body?.reference_type || 'Textbook');
    let pubDate = null;
    const rawYear = req.body?.publication_year || req.body?.year;
    if (rawYear) {
      const str = String(rawYear).trim();
      pubDate = /^\d{4}$/.test(str) ? new Date(`${str}-01-01`) : new Date(str);
      if (Number.isNaN(pubDate.getTime())) pubDate = null;
    }

    let courseId = req.body?.course_id ? Number(req.body.course_id) : null;
    let courseNo = req.body?.course_no ? String(req.body.course_no).trim() : null;
    if (!courseId && courseNo) {
      const c = await db.Course.findOne({ where: { course_no: courseNo } });
      if (c) courseId = c.course_id;
    } else if (courseId && !courseNo) {
      const c = await db.Course.findByPk(courseId);
      if (c) courseNo = c.course_no;
    }

    const created = await db.sequelize.transaction(async (t) => {
      const ref = await db.Reference.create({
        course_id: courseId,
        course_no: courseNo,
        title,
        type,
        author: req.body?.author || req.body?.authors || null,
        isbn: req.body?.isbn || null,
        link: req.body?.link || req.body?.url || null,
        publisher: req.body?.publisher || null,
        publication_year: pubDate,
        copies: req.body?.copies != null ? Number(req.body.copies) : null,
        status: req.body?.status || 'available',
        category: req.body?.category || null,
        date_received: req.body?.date_received || req.body?.received || null,
        archived: false,
        created_by: req.user?.user_id || null,
      }, { transaction: t });

      if (courseId) {
        await db.CourseReference.findOrCreate({
          where: { course_id: courseId, reference_id: ref.reference_id },
          defaults: { added_by: req.user?.user_id || null },
          transaction: t,
        });
      }
      return ref;
    });

    return res.status(201).json(created);
  } catch (err) {
    return next(err);
  }
};

exports.updateReference = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const ref = await db.Reference.findByPk(id);
    if (!ref) return res.status(404).json({ error: 'Reference not found.' });
    // The library's own records are the Director of Libraries' (and the VPAA's). Anyone else (an instructor
    // writing a plan) may update Open Educational Resources / Online Resources (and Textbooks they added themselves),
    // but never archive a reference, set its library stock, or modify a library-managed Textbook.
    const librarian = (req.user?.roles || []).some((r) => LIBRARY_ROLES.has(r));
    const nextType = req.body?.type !== undefined ? normalizeReferenceType(req.body.type) : normalizeReferenceType(ref.type);
    if (!librarian) {
      const isOwnRef = String(ref.created_by || '') !== '' && String(ref.created_by || '') === String(req.user?.user_id || '');
      const touchesTextbook = isTextbookType(ref.type) || isTextbookType(nextType);
      if (touchesTextbook && !isOwnRef) {
        return res.status(403).json({ error: 'Only the Director of Libraries can change this reference.' });
      }
      for (const key of ['archived', 'status', 'copies', 'category']) delete req.body?.[key];
    }

    const updates = {};
    if (req.body?.title !== undefined) {
      const trimmedTitle = String(req.body.title).trim();
      if (!trimmedTitle) return res.status(400).json({ error: 'Reference title is required.' });
      updates.title = trimmedTitle;
    }
    if (req.body?.type !== undefined) updates.type = normalizeReferenceType(req.body.type);
    if (req.body?.author !== undefined || req.body?.authors !== undefined) updates.author = req.body.author ?? req.body.authors;
    if (req.body?.isbn !== undefined) updates.isbn = req.body.isbn;
    if (req.body?.link !== undefined || req.body?.url !== undefined) updates.link = req.body.link ?? req.body.url;
    if (req.body?.publisher !== undefined) updates.publisher = req.body.publisher;
    if (req.body?.copies !== undefined) updates.copies = req.body.copies != null ? Number(req.body.copies) : null;
    if (req.body?.status !== undefined) updates.status = req.body.status;
    if (req.body?.category !== undefined) updates.category = req.body.category;
    if (req.body?.archived !== undefined) updates.archived = Boolean(req.body.archived);
    if (req.body?.course_id !== undefined) updates.course_id = req.body.course_id ? Number(req.body.course_id) : null;
    if (req.body?.course_no !== undefined) updates.course_no = req.body.course_no;
    if (req.body?.date_received !== undefined || req.body?.received !== undefined) updates.date_received = (req.body.date_received ?? req.body.received) || null;
    // An edit may not turn it into a copy of another title (same title and authors, or the same ISBN).
    if (updates.title !== undefined || updates.author !== undefined || updates.isbn !== undefined) {
      const after = { title: updates.title ?? ref.title, author: updates.author ?? ref.author, isbn: updates.isbn ?? ref.isbn };
      const duplicate = findDuplicate(after, await storedForDuplicates(), id);
      if (duplicate) return res.status(409).json(duplicateReply(duplicate));
    }

    const rawYear = req.body?.publication_year ?? req.body?.year;
    if (rawYear !== undefined) {
      if (!rawYear) updates.publication_year = null;
      else {
        const str = String(rawYear).trim();
        const d = /^\d{4}$/.test(str) ? new Date(`${str}-01-01`) : new Date(str);
        updates.publication_year = Number.isNaN(d.getTime()) ? null : d;
      }
    }

    await ref.update(updates);
    const json = ref.toJSON();
    json.year = ref.publication_year ? new Date(ref.publication_year).getFullYear() : null;
    return res.json(json);
  } catch (err) {
    return next(err);
  }
};

exports.archiveReference = async (req, res, next) => {
  try {
    const ref = await db.Reference.findByPk(Number(req.params.id));
    if (!ref) return res.status(404).json({ error: 'Reference not found.' });
    const nextArchived = typeof req.body?.archived === 'boolean' ? req.body.archived : !ref.archived;
    await ref.update({ archived: nextArchived });
    return res.json(ref);
  } catch (err) {
    return next(err);
  }
};

exports.deleteReference = async (req, res, next) => {
  try {
    const ref = await db.Reference.findByPk(Number(req.params.id));
    if (!ref) return res.status(404).json({ error: 'Reference not found.' });
    await ref.update({ archived: true });
    return res.json({ ok: true, id: ref.reference_id, archived: true });
  } catch (err) {
    return next(err);
  }
};

// CourseReferences filing
exports.listCourseReferences = async (req, res, next) => {
  try {
    const where = {};
    if (req.query?.course_id) where.course_id = Number(req.query.course_id);
    const rows = await db.CourseReference.findAll({
      where,
      include: [
        { model: db.Course, as: 'course', attributes: ['course_id', 'course_no', 'course_title'] },
        { model: db.Reference, as: 'reference' },
      ],
      order: [['id', 'ASC']],
    });
    return res.json({ courseReferences: rows });
  } catch (err) {
    return next(err);
  }
};

exports.fileCourseReference = async (req, res, next) => {
  try {
    const course_id = Number(req.body?.course_id);
    const reference_id = Number(req.body?.reference_id);
    if (!course_id || !reference_id) return res.status(400).json({ error: 'course_id and reference_id are required.' });
    const [row] = await db.CourseReference.findOrCreate({
      where: { course_id, reference_id },
      defaults: { added_by: req.user?.user_id || null },
    });
    return res.status(201).json(row);
  } catch (err) {
    return next(err);
  }
};

// CatalogSettings. Outdated titles are highlighted, not blocked, unless the Director turns blocking on (panel
// feedback, Nov 2026: some subjects have nothing newer). The Reference rules window reads and sends camelCase
// (recencyYears, enforceRecency, requireLibraryAvailability); the row's own columns are kept in the answer too.
const CATALOG_DEFAULTS = { recency_years: 5, enforce_recency: false, require_availability: true };
const catalogJson = (row) => ({
  ...row.toJSON(),
  recencyYears: row.recency_years,
  enforceRecency: Boolean(row.enforce_recency),
  requireLibraryAvailability: Boolean(row.require_availability),
});
const pick = (body, camel, snake) => (body?.[camel] !== undefined ? body[camel] : body?.[snake]);

exports.getCatalogSettings = async (_req, res, next) => {
  try {
    const [row] = await db.CatalogSetting.findOrCreate({ where: { id: 1 }, defaults: CATALOG_DEFAULTS });
    return res.json(catalogJson(row));
  } catch (err) {
    return next(err);
  }
};

exports.updateCatalogSettings = async (req, res, next) => {
  try {
    const [row] = await db.CatalogSetting.findOrCreate({ where: { id: 1 }, defaults: CATALOG_DEFAULTS });
    const years = pick(req.body, 'recencyYears', 'recency_years');
    const enforce = pick(req.body, 'enforceRecency', 'enforce_recency');
    const availability = pick(req.body, 'requireLibraryAvailability', 'require_availability');
    if (years != null && !(Number.isInteger(Number(years)) && Number(years) >= 1 && Number(years) <= 50)) {
      return res.status(400).json({ error: 'The recency window must be a whole number of years from 1 to 50.' });
    }
    await row.update({
      recency_years: years != null ? Number(years) : row.recency_years,
      enforce_recency: typeof enforce === 'boolean' ? enforce : row.enforce_recency,
      require_availability: typeof availability === 'boolean' ? availability : row.require_availability,
      updated_by_name: req.user?.name || 'Director of Libraries',
    });
    return res.json(catalogJson(row));
  } catch (err) {
    return next(err);
  }
};

// TitleRequests
// The list in the shape the Reference Library and the instructor's panel read (TitleRequestsPanel): pending first
// for the Director; an instructor sees only their own, without who asked.
const TITLE_REQUEST_SQL = `SELECT r.request_id AS id, r.title, r.authors, r.note, r.status, r.reason, r.reference_id AS referenceId,
       r.createdAt, r.decided_at AS decidedAt, r.pc_offering_id AS offeringId, c.course_no AS courseCode,
       u.name AS requestedBy, ref.title AS referenceTitle
  FROM TitleRequests r
  LEFT JOIN ProgramCourseOfferings pco ON pco.pc_offering_id = r.pc_offering_id
  LEFT JOIN Courses c ON c.course_id = pco.course_id
  LEFT JOIN Users u ON u.user_id = r.requested_by
  LEFT JOIN \`References\` ref ON ref.reference_id = r.reference_id`;

exports.listTitleRequests = async (req, res, next) => {
  try {
    // the Director (who answers them) and the VPAA see every request; anyone else sees only their own
    const mine = !['Director of Libraries', 'VPAA'].includes(req.user?.activeRole);
    const status = req.query?.status ? String(req.query.status) : null;
    const where = [mine ? 'r.requested_by = :me' : null, status ? 'r.status = :status' : null].filter(Boolean);
    const rows = await db.sequelize.query(
      `${TITLE_REQUEST_SQL} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.createdAt DESC LIMIT 500`,
      { replacements: { me: req.user.user_id, status }, type: db.Sequelize.QueryTypes.SELECT });
    return res.json({ requests: mine ? rows.map(({ requestedBy: _who, ...row }) => row) : rows });
  } catch (err) {
    return next(err);
  }
};

exports.createTitleRequest = async (req, res, next) => {
  try {
    const title = String(req.body?.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Requested title is required.' });
    const created = await db.TitleRequest.create({
      title,
      authors: req.body?.authors || null,
      note: req.body?.note || null,
      pc_offering_id: req.body?.pc_offering_id ? Number(req.body.pc_offering_id) : null,
      requested_by: req.user.user_id,
      status: 'pending',
    });
    await notifyUsersByRole('Director of Libraries', {
      type: 'title_request',
      title: `New Reference Title Request`,
      message: `${req.user.name} requested "${title}" for the Reference Repository.`,
      link: '/submissions/references',
      actorRole: req.user.workflowRole,
      sentByAccountId: req.user.user_id,
    });
    return res.status(201).json(created);
  } catch (err) {
    return next(err);
  }
};

// The Director answers once: added (optionally naming the reference now in the library) or declined with a reason
// the instructor reads. Only the answer that finds the request still pending counts, so two answers never both win.
exports.decideTitleRequest = async (req, res, next) => {
  try {
    const row = await db.TitleRequest.findByPk(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Title request not found.' });
    const status = String(req.body?.status || 'added').toLowerCase();
    if (!['added', 'declined'].includes(status)) {
      return res.status(400).json({ error: 'Status must be added or declined.' });
    }
    const reason = String(req.body?.reason || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
    if (status === 'declined' && reason.length < 5) {
      return res.status(400).json({ error: 'Say why, so the instructor knows (a few words).' });
    }
    const referenceId = req.body?.reference_id ? Number(req.body.reference_id) : null;
    const reference = referenceId ? await db.Reference.findByPk(referenceId) : null;
    if (referenceId && !reference) return res.status(400).json({ error: 'That reference is not in the library.' });
    const [changed] = await db.TitleRequest.update({
      status,
      reason: status === 'declined' ? reason : null,
      reference_id: status === 'added' ? referenceId : null,
      decided_by: req.user.user_id,
      decided_at: new Date(),
    }, { where: { request_id: row.request_id, status: 'pending' } });
    if (!changed) return res.status(409).json({ error: 'This request was already answered.' });
    await createNotification({
      recipientUserId: row.requested_by,
      type: 'title_request',
      title: `Title Request ${status === 'added' ? 'Approved' : 'Declined'}`,
      message: status === 'added'
        ? `The title you asked for is in the library: "${reference?.title || row.title}".`
        : `Your title request "${row.title}" was declined: ${reason}`,
      link: '/submissions/references',
      actorRole: 'LIBRARY_DIRECTOR',
      sentByAccountId: req.user.user_id,
    });
    return res.json(await row.reload());
  } catch (err) {
    return next(err);
  }
};
