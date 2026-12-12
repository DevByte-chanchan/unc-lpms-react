'use strict';

/**
 * The Program Head's Program of Study → the built-in course classifications and
 * descriptions (course_catalog_info, services/courseCatalog.js).
 *
 *   GET  /api/course-catalog/mine                 the programs you head, each with its catalog
 *   POST /api/course-catalog/upload[?preview=1]   a new Program of Study (.xlsx, or the .docx
 *                                                 curriculum): preview new / changed / unchanged
 *                                                 per course, then save (Undo for 30 s)
 *
 * Only the Program Head's own program's courses and the shared courses (GE, PE, NSTP,
 * Social Arts) change; another program's courses in the file are skipped.
 */

const db = require('../../../models');
const { removeUploads } = require('../../../middleware/upload');
const { isPreviewRequest, PreviewRows, previewResponse } = require('../../../utils/m1/importPreview');
const {
  parseProgramOfStudyWorkbook, parseProgramOfStudy, readDocxTables, codeKey,
} = require('../../../utils/m1/programOfStudyWorkbook');
const { planProgramUpdate, applyProgramUpdate, isProgramCourse } = require('../../../services/courseCatalog');
const { uploadTerm, headProgramFor, headPrograms } = require('../../../utils/m1/uploadScope');
const { beginImportBatch, completeImportBatch } = require('../importController');
const { PREFIX_PROGRAM } = require('../../../utils/m1/courseCodeRules');

class CatalogUploadError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const short = (s, n = 140) => {
  const t = String(s || '');
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

async function readFile(file) {
  const fs = require('fs');
  if (/\.docx$/i.test(file.originalname || '')) {
    return parseProgramOfStudy(await readDocxTables(fs.readFileSync(file.path)), { filename: file.originalname });
  }
  try {
    return parseProgramOfStudyWorkbook(file.path, { filename: file.originalname });
  } catch {
    throw new CatalogUploadError('This file could not be opened as a workbook. Upload the Program of Study .xlsx.');
  }
}

/** Which program a file is for, from its courses' prefixes (BIT… → BSIT), or null. */
function programOfFile(parsed) {
  const tally = {};
  for (const c of parsed.courses) {
    const k = codeKey(c.course_code);
    const prefix = Object.keys(PREFIX_PROGRAM).find((p) => k.startsWith(p));
    if (prefix) tally[PREFIX_PROGRAM[prefix]] = (tally[PREFIX_PROGRAM[prefix]] || 0) + 1;
  }
  const best = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

const STATUS_LABEL = { new: 'New', changed: 'Changed', unchanged: 'Unchanged', skipped: 'Skipped' };

exports.uploadCatalog = async (req, res, next) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'No file uploaded.' });
    const period = await uploadTerm(req, res);
    if (!period) return undefined;
    const program = await headProgramFor(req, res, (req.body && (req.body.programId || req.body.program_id)) || (req.query && (req.query.programId || req.query.program_id)));
    if (!program) return undefined;

    const parsed = await readFile(file);
    if (!parsed.courses.some((c) => c.group || c.description)) {
      throw new CatalogUploadError('No course classifications or descriptions were found. The Program of Study needs its "(4)Course Grouping" and "(6)Course Description" sheets.');
    }
    const own = parsed.courses.filter((c) => isProgramCourse(c.course_code, program.code));
    if (!own.length) {
      const other = programOfFile(parsed);
      throw new CatalogUploadError(other
        ? `This Program of Study is for ${other}, not ${program.code}. Upload ${program.code}'s Program of Study.`
        : `This file has none of ${program.code}'s courses.`);
    }

    const plan = await planProgramUpdate(program, parsed);
    if (isPreviewRequest(req)) {
      const preview = new PreviewRows();
      plan.items.forEach((it, i) => {
        const cells = {
          'Course No.': it.course_code,
          'Course Title': it.title || '',
          Classification: (it.after && it.after.classification) || '',
          Change: STATUS_LABEL[it.status] + (it.status === 'changed' ? `: ${it.changes.map((c) => c.label).join(', ')}` : ''),
          'Applies to': it.target === 'shared' ? 'All programs (shared)' : (it.target ? program.code : ''),
          Description: short(it.after && it.after.description),
        };
        if (it.status === 'skipped') preview.error(i + 1, cells, [{ field: 'Change', message: it.reason }]);
        else if (it.status === 'changed') {
          preview.warning(i + 1, cells, it.changes.map((c) => ({
            field: c.field === 'description' ? 'Description' : 'Classification',
            message: c.field === 'description'
              ? `Description changes (was: "${short(c.before, 90) || 'none'}").`
              : `${c.label}: ${c.before || 'none'} → ${c.after || 'none'}.`,
          })));
        } else preview.ok(i + 1, cells);
      });
      return previewResponse(res, {
        filename: file.originalname,
        headers: ['Course Grouping', 'Course Description'],
        preview,
        extra: {
          catalog: {
            program: program.code,
            revision: parsed.revision,
            counts: plan.counts,
            byGroup: parsed.counts.byGroup,
            noDescription: parsed.noDescription,
          },
        },
      });
    }

    const todo = plan.items.filter((it) => it.status === 'new' || it.status === 'changed');
    if (!todo.length) {
      return res.status(200).json({ inserted: 0, updated: 0, unchanged: plan.counts.unchanged, skipped: plan.counts.skipped, batch_id: null, message: 'Nothing changed: the catalog already matches this Program of Study.' });
    }
    const batch = await beginImportBatch('course_catalog', period.academic_period_id, file.originalname, req.user, { subject: program.code });
    const result = await applyProgramUpdate(program, plan, { filename: file.originalname, revision: parsed.revision });
    const summary = { inserted: result.inserted, updated: result.updated, program: program.code };
    await completeImportBatch(batch, summary);
    return res.status(201).json({
      ...result,
      unchanged: plan.counts.unchanged,
      skipped: plan.counts.skipped,
      program: program.code,
      revision: parsed.revision,
      batch_id: batch ? batch.import_batch_id : null,
    });
  } catch (err) {
    if (err instanceof CatalogUploadError) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    removeUploads(req);
  }
};

/** The programs you head, each with its catalog rows (its own and the shared ones it overrides) and when they last changed. */
exports.myCatalog = async (req, res, next) => {
  try {
    const programs = await headPrograms(req);
    const out = [];
    for (const p of programs) {
      const rows = await db.CourseCatalogInfo.findAll({ where: { program_code: p.code }, order: [['course_code', 'ASC']], raw: true });
      const shared = await db.CourseCatalogInfo.count({ where: { program_code: null } });
      const last = rows.reduce((a, r) => (!a || new Date(r.updated_at) > new Date(a.updated_at) ? r : a), null);
      const byGroup = {};
      for (const r of rows) if (r.classification) byGroup[r.classification] = (byGroup[r.classification] || 0) + 1;
      out.push({
        program_id: p.program_id,
        code: p.code,
        name: p.name,
        courses: rows.map((r) => ({
          course_code: r.course_code, classification: r.classification, classification_group: r.classification_group,
          description: r.description, revision: r.revision, source_file: r.source_file, updated_at: r.updated_at,
        })),
        byGroup,
        shared_count: shared,
        source_file: last ? last.source_file : null,
        revision: last ? last.revision : null,
        updated_at: last ? last.updated_at : null,
      });
    }
    return res.json({ programs: out });
  } catch (err) {
    return next(err);
  }
};
