'use strict';

// The Director of Libraries files library references under each course: Department > Program > Course > its references
// (ported from the Submissions module, composition branch v2). A course's references are the ones filed under it
// (CourseReferences) and the ones its learning plans use (WeeklyReferences on its offerings' weeks).
//   GET    /api/course-references/tree                       departments, programs and courses, with counts each
//   GET    /api/course-references/by-reference/:referenceId  the courses a reference is filed under
//   GET    /api/course-references/:courseId                  a course's references: filed, used in its plans, or both
//   POST   /api/course-references/:courseId                  { reference_id }  file one (Director)
//   DELETE /api/course-references/:courseId/:referenceId     take it off (Director)

const db = require('../../models');

const select = (sql, r = []) => db.sequelize.query(sql, { replacements: r, type: db.Sequelize.QueryTypes.SELECT });
const asInt = (value) => (/^\d+$/.test(String(value ?? '')) ? Number(value) : null);

const COURSE_REFERENCE_LINKS = `
  SELECT course_id, reference_id, MAX(filed) AS filed, MAX(used) AS used FROM (
    SELECT cr.course_id, cr.reference_id, 1 AS filed, 0 AS used FROM CourseReferences cr
    UNION ALL
    SELECT pco.course_id, wr.reference_id, 0 AS filed, 1 AS used FROM WeeklyReferences wr
      INNER JOIN Weeks w ON w.week_id = wr.week_id
      INNER JOIN CourseOutcomes co ON co.co_id = w.co_id
      INNER JOIN ProgramCourseOfferings pco ON pco.pc_offering_id = co.pc_offering_id
  ) AS links GROUP BY course_id, reference_id`;

exports.tree = async (_req, res, next) => {
  try {
    const rows = await select(
      `SELECT DISTINCT d.dept_id, d.name AS dept_name, p.program_id, p.name AS program_name, c.course_id, c.course_no, c.course_title,
              COALESCE(l.reference_count, 0) AS reference_count, COALESCE(l.filed_count, 0) AS filed_count, COALESCE(l.used_count, 0) AS used_count
         FROM ProgramCourseOfferings pco
         INNER JOIN Programs p ON p.program_id = pco.program_id
         INNER JOIN Departments d ON d.dept_id = p.dept_id
         INNER JOIN Courses c ON c.course_id = pco.course_id
         LEFT JOIN (SELECT course_id, COUNT(*) AS reference_count, SUM(filed) AS filed_count, SUM(used) AS used_count
                      FROM (${COURSE_REFERENCE_LINKS}) AS counted GROUP BY course_id) l ON l.course_id = c.course_id
        ORDER BY d.name, p.name, c.course_no`);
    const departments = [];
    for (const r of rows) {
      let dept = departments.find((d) => d.id === r.dept_id);
      if (!dept) departments.push(dept = { id: r.dept_id, name: r.dept_name, programs: [] });
      let program = dept.programs.find((p) => p.id === r.program_id);
      if (!program) dept.programs.push(program = { id: r.program_id, name: r.program_name, courses: [] });
      if (!program.courses.some((c) => c.id === r.course_id)) {
        program.courses.push({
          id: r.course_id, code: r.course_no, title: r.course_title,
          references: Number(r.reference_count) || 0, filed: Number(r.filed_count) || 0, used: Number(r.used_count) || 0,
        });
      }
    }
    return res.json({ departments });
  } catch (err) { return next(err); }
};

exports.list = async (req, res, next) => {
  try {
    const courseId = asInt(req.params.courseId);
    if (!courseId) return res.status(400).json({ error: 'A course is required.' });
    const references = await select(
      `SELECT r.reference_id, r.title, r.author, r.type, r.publication_year, r.status, r.archived,
              l.filed, l.used, cr.createdAt AS added_at
         FROM (${COURSE_REFERENCE_LINKS}) AS l
         INNER JOIN \`References\` r ON r.reference_id = l.reference_id
         LEFT JOIN CourseReferences cr ON cr.course_id = l.course_id AND cr.reference_id = l.reference_id
        WHERE l.course_id = ? ORDER BY r.title`, [courseId]);
    return res.json({ references });
  } catch (err) { return next(err); }
};

exports.byReference = async (req, res, next) => {
  try {
    const courses = await select(
      `SELECT c.course_id, c.course_no, c.course_title FROM CourseReferences cr INNER JOIN Courses c ON c.course_id = cr.course_id
        WHERE cr.reference_id = ? ORDER BY c.course_no`, [asInt(req.params.referenceId)]);
    return res.json({ courses });
  } catch (err) { return next(err); }
};

exports.add = async (req, res, next) => {
  try {
    const courseId = asInt(req.params.courseId);
    const referenceId = asInt(req.body?.reference_id);
    if (!courseId || !referenceId) return res.status(400).json({ error: 'A course and a reference are required.' });
    const [course, reference] = await Promise.all([db.Course.findByPk(courseId), db.Reference.findByPk(referenceId)]);
    if (!course || !reference) return res.status(404).json({ error: 'That course or reference does not exist.' });
    const [, created] = await db.CourseReference.findOrCreate({
      where: { course_id: courseId, reference_id: referenceId },
      defaults: { added_by: req.user?.user_id || null },
    });
    return res.status(created ? 201 : 200).json({ added: created });
  } catch (err) { return next(err); }
};

exports.remove = async (req, res, next) => {
  try {
    await db.CourseReference.destroy({ where: { course_id: asInt(req.params.courseId), reference_id: asInt(req.params.referenceId) } });
    return res.json({ removed: true });
  } catch (err) { return next(err); }
};
