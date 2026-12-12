'use strict';

const { Op } = require('sequelize');
const db = require('../../models');

const { listTermCourses, setArchivedInTerm, freezeOtherTerms, refreshTermSnapshot } = require('../../services/courseTermService');
const { catalogResolver, programCodesById } = require('../../services/courseCatalog');
const { FIXED_MESSAGE, fixedFieldChanges, describeEdit } = require('../../utils/courseFixedFields');
const { fromCourse } = require('../../utils/m1/courseNumbers');

/**
 * Classification and description come from the built-in catalog (course_catalog_info,
 * read from the registrar's Program of Study), never from an uploaded file.
 */
async function withCatalog(rows, programId = null) {
  const lookup = await catalogResolver();
  const codes = await programCodesById([programId, ...rows.map((r) => r.program_id)]);
  return rows.map((r) => {
    const info = lookup(codes.get(Number(r.program_id || programId)) || null, r.course_no);
    return {
      ...r,
      classification: info ? info.classification : null,
      classification_group: info ? info.classification_group : null,
      catalog_description: info ? info.description : null,
      // Hrs/week, total, exam and topic hours (the hours rule, utils/m1/courseNumbers.js).
      numbers: fromCourse(r),
    };
  });
}
const { syncUnapprovedOfferingsScheduleForCourse } = require('../../services/offeringSyncService');

const termOf = (req) => Number(req.query?.period_id || req.query?.academic_period_id || req.body?.period_id || req.body?.academic_period_id) || null;
const programOf = (req) => Number(req.query?.program_id || req.body?.program_id) || null;

exports.listCourses = async (req, res, next) => {
  try {
    // A term's courses (Course Offerings): what that term offers, as that term has it.
    const periodId = termOf(req);
    if (periodId) {
      let rows = await listTermCourses({ periodId, programId: programOf(req), archived: req.query?.archived === 'true' });
      if (req.query?.year_lvl) rows = rows.filter((c) => c.year_lvl === req.query.year_lvl);
      if (req.query?.semester) rows = rows.filter((c) => Number(c.semester) === Number(req.query.semester));
      if (req.query?.search) {
        const s = String(req.query.search).toLowerCase();
        rows = rows.filter((c) => String(c.course_no).toLowerCase().includes(s) || String(c.course_title).toLowerCase().includes(s));
      }
      return res.json(await withCatalog(rows, programOf(req)));
    }

    const where = {};
    if (req.query?.archived !== 'true') where.archived = false;
    if (req.query?.year_lvl) where.year_lvl = req.query.year_lvl;
    if (req.query?.semester) where.semester = Number(req.query.semester);
    if (req.query?.search) {
      where[Op.or] = [
        { course_no: { [Op.like]: `%${req.query.search}%` } },
        { course_title: { [Op.like]: `%${req.query.search}%` } },
      ];
    }

    const courses = await db.Course.findAll({
      where,
      include: [
        {
          model: db.Prerequisite,
          as: 'prerequisites',
          include: [{ model: db.Course, as: 'prerequisiteCourse', attributes: ['course_id', 'course_no', 'course_title'] }],
          required: false,
        },
      ],
      order: [['course_id', 'ASC']],
    });
    return res.json(courses);
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/courses/:id/requisites?period_id=&program_id=  The course page's prerequisite and
 * co-requisite chips, each resolved across this program's terms, its curriculum and the catalog
 * (services/prerequisiteResolver.js).
 */
exports.getRequisites = async (req, res, next) => {
  try {
    const out = await require('../../services/prerequisiteResolver').resolveRequisites({
      courseId: Number(req.params.id), periodId: termOf(req), programId: programOf(req),
    });
    if (!out) return res.status(404).json({ error: 'Course not found.' });
    return res.json(out);
  } catch (err) {
    return next(err);
  }
};

/** GET /api/courses/reference?code=&program_id=  A course only in the curriculum or the catalog (read-only page). */
exports.getReferenceCourse = async (req, res, next) => {
  try {
    const out = await require('../../services/prerequisiteResolver').referenceCourse({ code: req.query?.code, programId: programOf(req) });
    if (!out) return res.status(404).json({ error: 'That course is not in the system.' });
    return res.json(out);
  } catch (err) {
    return next(err);
  }
};

exports.getPrereqOptions = async (_req, res, next) => {
  try {
    const courses = await db.Course.findAll({
      where: { archived: false },
      attributes: ['course_id', 'course_no', 'course_title', 'year_lvl'],
      order: [['course_no', 'ASC']],
    });
    return res.json(courses);
  } catch (err) {
    return next(err);
  }
};

exports.createCourse = async (req, res, next) => {
  try {
    const course_no = String(req.body?.course_no || req.body?.code || '').trim().toUpperCase();
    const course_title = String(req.body?.course_title || req.body?.title || '').trim();
    if (!course_no || !course_title) {
      return res.status(400).json({ error: 'course_no and course_title are required.' });
    }

    const activePeriod = await db.AcademicPeriod.findOne({ where: { is_active: true } });

    const created = await db.sequelize.transaction(async (t) => {
      const course = await db.Course.create({
        course_no,
        course_title,
        credit: req.body?.credit || '3 LEC, 0 LAB',
        contact_hrs: req.body?.contact_hrs || '3 Hrs Lec, 0 Hrs Lab',
        classification: req.body?.classification || 'Professional Courses',
        cmo: req.body?.cmo || null,
        year_lvl: req.body?.year_lvl || 'THIRD YEAR',
        prerequisites_text: req.body?.prerequisites_text || req.body?.prerequisites || null,
        term: req.body?.term || activePeriod?.label || null,
        semester: Number(req.body?.semester || 1),
        archived: false,
        academic_period_id: req.body?.academic_period_id || activePeriod?.academic_period_id || null,
      }, { transaction: t });

      if (Array.isArray(req.body?.prerequisite_course_ids) && req.body.prerequisite_course_ids.length > 0) {
        await db.Prerequisite.bulkCreate(
          req.body.prerequisite_course_ids.map((pid) => ({
            course_id: course.course_id,
            prerequisite_course_id: Number(pid),
          })),
          { transaction: t, ignoreDuplicates: true }
        );
      }
      return course;
    });

    return res.status(201).json(created);
  } catch (err) {
    return next(err);
  }
};

exports.updateCourse = async (req, res, next) => {
  try {
    const course = await db.Course.findByPk(Number(req.params.id));
    if (!course) return res.status(404).json({ error: 'Course not found.' });

    // With a term (the Course Offerings page sends it): archiving and edits apply to
    // THAT term; every other term keeps the course as it was.
    const periodId = termOf(req);
    // The course's details come from its Program of Study revision: fixed. Only the
    // description (per term) and archiving change here.
    const fixed = ['course_no', 'course_title', 'credit', 'contact_hrs', 'classification', 'cmo', 'year_lvl', 'prerequisites_text', 'term', 'semester'];
    const changed = fixedFieldChanges(course, req.body || {}, Object.fromEntries(fixed.map((f) => [f, f])));
    if (changed.length || Array.isArray(req.body?.prerequisite_course_ids)) {
      return res.status(400).json({ error: FIXED_MESSAGE, code: 'FIXED_COURSE_FIELDS', fields: changed });
    }
    if (req.body?.course_description !== undefined) {
      if (!periodId || !programOf(req)) return res.status(400).json({ error: 'period_id and program_id are required to edit a description.' });
      const offering = await db.ProgramCourseOffering.findOne({ where: { course_id: course.course_id, academic_period_id: periodId, program_id: programOf(req) } });
      if (!offering) return res.status(404).json({ error: 'This course is not offered by that program in that term.' });
      const text = String(req.body.course_description || '').trim();
      if (text.length > 4000) return res.status(400).json({ error: 'The description can be at most 4000 characters.' });
      await offering.update({ course_description: text || null, ...describeEdit(req.user) });
      return res.json({ ok: true, course_description: offering.course_description, description_edited_by_name: offering.description_edited_by_name, description_edited_at: offering.description_edited_at });
    }
    const fields = periodId ? [] : ['archived'];
    const updates = {};
    for (const f of fields) {
      if (req.body?.[f] !== undefined) updates[f] = req.body[f];
    }
    const prereqChange = false;
    if (periodId && (Object.keys(updates).length || prereqChange)) await freezeOtherTerms(course, periodId);
    if (Object.keys(updates).length) await course.update(updates);
    if (periodId && req.body?.archived !== undefined) {
      await setArchivedInTerm({ course, periodId, programId: programOf(req), archived: Boolean(req.body.archived) });
    }

    if (prereqChange) {
      await db.Prerequisite.destroy({ where: { course_id: course.course_id } });
      if (req.body.prerequisite_course_ids.length > 0) {
        await db.Prerequisite.bulkCreate(
          req.body.prerequisite_course_ids.map((pid) => ({
            course_id: course.course_id,
            prerequisite_course_id: Number(pid),
          })),
          { ignoreDuplicates: true }
        );
      }
    }
    if (periodId && (Object.keys(updates).length || prereqChange)) await refreshTermSnapshot(course, periodId);
    if (updates.credit !== undefined || updates.contact_hrs !== undefined) {
      await syncUnapprovedOfferingsScheduleForCourse(course, periodId);
    }

    return res.json(course);
  } catch (err) {
    return next(err);
  }
};

exports.deleteCourse = async (req, res, next) => {
  try {
    const course = await db.Course.findByPk(Number(req.params.id));
    if (!course) return res.status(404).json({ error: 'Course not found.' });
    await course.update({ archived: true });
    return res.json({ ok: true, id: course.course_id, archived: true });
  } catch (err) {
    return next(err);
  }
};
