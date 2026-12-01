'use strict';

// The COAEP built from a learning plan (ported from the Submissions module, composition branch v2): one row per ILO
// under its CO, with its IED level, topics, TLAs, assessments and performance target, plus the plan's approval status
// and the form's header and signatures. Read by the Program Head's COAEP page (COAEPView) and its Excel / PDF exports.
// Only an approved plan gives a final COAEP; the page marks every other state as a draft.
//   GET /api/coaep/:pcId
//   POST /api/course-documents/export/coaep   body: { record, fileName }   the official COAEP workbook (.xlsx)

const db = require('../../models');
const { computeWorkflowState } = require('../../utils/workflowRules');
const { buildCoaepWorkbook } = require('../../utils/coaepWorkbook');

const select = (sql, replacements) => db.sequelize.query(sql, { replacements, type: db.Sequelize.QueryTypes.SELECT });
const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();
const IED_NAMES = { I: 'Introductory', E: 'Enabling', D: 'Demonstrative' };
const PERIOD_LABELS = { p: 'Prelim', m: 'Midterm', s: 'Semi-final', f: 'Final' };
// The official form has four CO rows (panel feedback, Nov 2026: 4 COs x 3 ILOs).
const MAX_COURSE_OUTCOMES = 4;
const STATE_OF_STAGE = { draft: 'Draft', returned: 'Returned', approved: 'Approved' };

const group = (rows, key) => {
  const byKey = new Map();
  for (const row of rows) {
    if (!byKey.has(row[key])) byKey.set(row[key], []);
    byKey.get(row[key]).push(row);
  }
  return byKey;
};
const uniqueBy = (items, keyOf) => {
  const seen = new Set();
  return items.filter((item) => { const k = keyOf(item); if (seen.has(k)) return false; seen.add(k); return true; });
};
const iso = (d) => (d ? new Date(d).toISOString() : null);

const assembleCoaep = ({ baseRows, topicRows, tlaRows, assessmentRows }) => {
  const topicsByIlo = group(topicRows, 'ilo_id');
  const tlasByIlo = group(tlaRows, 'ilo_id');
  const assessmentsByIlo = group(assessmentRows, 'ilo_id');
  const cosById = new Map();
  for (const row of baseRows) {
    if (!cosById.has(row.co_id)) {
      cosById.set(row.co_id, { number: `${cosById.size + 1}.0`, statement: clean(row.co_description).replace(/^CO\s*\d+\s*:\s*/i, ''), ilos: [] });
    }
    const level = IED_NAMES[row.ied_level] ? row.ied_level : null;
    const assessments = uniqueBy(assessmentsByIlo.get(row.ilo_id) || [], (a) => a.method_id).map((a) => ({
      name: clean(a.name), period: a.period, periodLabel: PERIOD_LABELS[a.period] || '',
      weight: String(Math.round((parseFloat(a.weight) || 0) * 100) / 100),
    }));
    cosById.get(row.co_id).ilos.push({
      outcome: clean(row.ilo_description),
      isOrientation: false,
      level,
      levelName: level ? IED_NAMES[level] : '',
      levelWeight: null,
      topics: uniqueBy(topicsByIlo.get(row.ilo_id) || [], (t) => t.title).map((t) => clean(t.title)),
      tlas: uniqueBy(tlasByIlo.get(row.ilo_id) || [], (t) => t.tla_id).map((t) => ({ name: clean(t.tla_name), phase: clean(t.class_phase) })),
      assessments,
      assessmentTools: assessments.map((a) => a.name),
      performanceTarget: `At least ${row.target_students_percent ?? 90}% of enrolled students with a rating of at least ${row.target_score_percent ?? 60}% of the total score`,
    });
  }
  return [...cosById.values()].slice(0, MAX_COURSE_OUTCOMES);
};

exports.getCoaep = async (req, res, next) => {
  try {
    const pcId = Number(req.params.pcId);
    const baseRows = await select(
      `SELECT co.co_id, co.co_description, ilo.ilo_id, ilo.description AS ilo_description, ilo.ied_level,
              ilo.target_students_percent, ilo.target_score_percent, crs.course_no, crs.course_title
         FROM CourseOutcomes co
         INNER JOIN ProgramCourseOfferings pco ON pco.pc_offering_id = co.pc_offering_id
         INNER JOIN Courses crs ON crs.course_id = pco.course_id
         INNER JOIN IntendedLearningOutcomes ilo ON ilo.co_id = co.co_id
        WHERE pco.pc_offering_id = ?
          -- the course orientation ILO is an institutional outcome, not one of the course's (panel: 4 x 3, not 4 x 4)
          AND COALESCE(ilo.is_orientation, 0) = 0
        ORDER BY co.co_id ASC, ilo.ilo_id ASC`, [pcId]);
    if (!baseRows.length) return res.status(404).json({ message: 'No composed learning plan found for this course.' });

    const iloIds = baseRows.map((r) => r.ilo_id);
    const assessed = 'FROM TLAAssessments ta INNER JOIN TeachingAndLearningActivities assessed ON assessed.tla_id = ta.tla_id';
    const [topicRows, tlaRows, assessmentRows] = await Promise.all([
      select(`SELECT ta.ilo_id, tp.title, MIN(st.subtopic_id) AS first_subtopic_id ${assessed}
                INNER JOIN Subtopics st ON st.week_id = assessed.week_id AND st.is_orientation = assessed.is_orientation
                INNER JOIN Topics tp ON tp.topic_id = st.topic_id
               WHERE ta.ilo_id IN (?) GROUP BY ta.ilo_id, tp.topic_id, tp.title ORDER BY first_subtopic_id ASC`, [iloIds]),
      select(`SELECT DISTINCT ta.ilo_id, tla.tla_id, tla.tla_name, tla.class_phase ${assessed}
                INNER JOIN TeachingAndLearningActivities tla ON tla.week_id = assessed.week_id AND tla.is_orientation = assessed.is_orientation
               WHERE ta.ilo_id IN (?) ORDER BY tla.tla_id ASC`, [iloIds]),
      select('SELECT DISTINCT ta.ilo_id, ta.method_id, ta.name, ta.period, ta.weight FROM TLAAssessments ta WHERE ta.ilo_id IN (?) ORDER BY ta.method_id ASC', [iloIds]),
    ]);

    const offering = await db.ProgramCourseOffering.findByPk(pcId);
    const assignment = await db.CourseOfferingAssignment.findOne({
      where: { pc_offering_id: pcId }, include: [{ model: db.AssignmentWorkflowLog, as: 'logs' }], order: [['co_assign_id', 'DESC']],
    });
    const logs = [...(assignment?.logs || [])].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || a.log_id - b.log_id);
    const wf = computeWorkflowState(logs, offering);
    const state = STATE_OF_STAGE[wf.stage] || 'Pending';
    const lastIndex = (test) => { for (let i = logs.length - 1; i >= 0; i--) if (test(logs[i])) return i; return -1; };
    const submitAt = lastIndex((l) => l.actor_role === 'INSTRUCTOR' && l.action_type === 'SUBMITTED');
    const submission = submitAt >= 0 ? logs[submitAt] : null;
    // "Approved by" on the form is the Program Head: their acceptance after the latest submission.
    const headAt = lastIndex((l) => l.actor_role === 'PROGRAM_HEAD' && ['ACCEPTED', 'APPROVED'].includes(l.action_type));
    const head = headAt > submitAt ? logs[headAt] : null;
    const deanAt = lastIndex((l) => l.actor_role === 'DEAN' && ['ACCEPTED', 'APPROVED'].includes(l.action_type));

    return res.json({
      course: { code: baseRows[0].course_no, title: baseRows[0].course_title || '' },
      term: { schoolYear: offering?.school_year || null, semester: offering?.semester || null },
      preparedBy: submission ? { name: submission.actor_name || null, submittedAt: iso(submission.createdAt) } : null,
      approvedBy: head ? { name: head.actor_name || null, approvedAt: iso(head.createdAt) } : null,
      status: {
        state,
        approved: state === 'Approved',
        revisionNumber: offering?.revision_number > 0 ? offering.revision_number : null,
        approvedAt: state === 'Approved' ? iso(offering?.approved_at || (deanAt >= 0 ? logs[deanAt].createdAt : null)) : null,
      },
      cos: assembleCoaep({ baseRows, topicRows, tlaRows, assessmentRows }),
    });
  } catch (err) {
    return next(err);
  }
};

exports.exportCoaep = async (req, res, next) => {
  try {
    const record = req.body?.record;
    if (!record || !Array.isArray(record.cos) || !record.cos.length) return res.status(400).json({ error: 'There is no COAEP to export.' });
    const bytes = await buildCoaepWorkbook(record);
    const name = String(req.body?.fileName || 'COAEP').replace(/[^\w.\- ]/g, '_').slice(0, 120);
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', `attachment; filename="${name}.xlsx"`);
    return res.send(bytes);
  } catch (err) {
    return next(err);
  }
};

// Whether each offering's COAEP is complete, for the course picker: every CO has an ILO and every ILO an assessment
// tool. From the uploaded COAEP when there is one, else from the plan (its TLA assessments).
//   GET /api/coaep-status?ids=1,2,3  ->  { [pcId]: { complete, source: 'upload' | 'plan' | 'none', cos, ilos, missing } }
// Counts only: no content, so it needs no per-offering access check beyond the approver roles on the route.
exports.coaepStatus = async (req, res, next) => {
  try {
    const ids = String(req.query.ids || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 300);
    if (!ids.length) return res.json({});
    const { parsedOfRow } = require('./courseDocumentsController');
    const uploads = await db.CourseDocument.findAll({ where: { pc_offering_id: ids, kind: 'coaep' }, raw: true });
    const ilos = await select(
      `SELECT co.pc_offering_id, co.co_id, ilo.ilo_id, COUNT(ta.method_id) AS tools
         FROM CourseOutcomes co
         LEFT JOIN IntendedLearningOutcomes ilo ON ilo.co_id = co.co_id AND COALESCE(ilo.is_orientation, 0) = 0
         LEFT JOIN TLAAssessments ta ON ta.ilo_id = ilo.ilo_id
        WHERE co.pc_offering_id IN (?)
        GROUP BY co.pc_offering_id, co.co_id, ilo.ilo_id`, [ids]);
    const out = {};
    for (const id of ids) {
      const upload = uploads.find((u) => Number(u.pc_offering_id) === id);
      const parsed = upload ? await parsedOfRow(upload) : null;
      if (parsed?.cos) {
        const all = parsed.cos.flatMap((co) => co.ilos);
        const missing = all.filter((i) => !(i.assessments || []).some((a) => String(a.name || '').trim())).length
          + parsed.cos.filter((co) => !co.ilos.length).length;
        out[id] = { complete: parsed.cos.length > 0 && missing === 0, source: 'upload', cos: parsed.cos.length, ilos: all.length, missing };
        continue;
      }
      const rows = ilos.filter((r) => Number(r.pc_offering_id) === id);
      const cos = new Set(rows.map((r) => r.co_id)).size;
      const withIlo = rows.filter((r) => r.ilo_id);
      const missing = withIlo.filter((r) => !Number(r.tools)).length + rows.filter((r) => !r.ilo_id).length;
      out[id] = { complete: cos > 0 && missing === 0, source: cos ? 'plan' : 'none', cos, ilos: withIlo.length, missing };
    }
    return res.json(out);
  } catch (err) {
    return next(err);
  }
};
