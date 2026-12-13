'use strict';

const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { Op } = require('sequelize');
const db = require('../../models');
const {
  normalizeExamPeriod,
  loadOfferingTosRecord,
  canUserAccessOfferingTos,
} = require('../../services/tos/tosService');

const TOS_UPLOAD_DIR = path.resolve(__dirname, '..', '..', 'storage', 'tos-uploads');
if (!fs.existsSync(TOS_UPLOAD_DIR)) {
  fs.mkdirSync(TOS_UPLOAD_DIR, { recursive: true });
}

const ALLOWED_EXTENSIONS = [
  '.pdf', '.docx', '.doc', '.xlsx', '.xls', '.csv',
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.txt',
];

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, TOS_UPLOAD_DIR),
  filename: (_req, file, cb) => {
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname)}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_EXTENSIONS.includes(ext)) cb(null, true);
    else cb(new Error('Only PDF, DOCX, Spreadsheets (XLSX, CSV), Images, and Text files are allowed'));
  },
});

function handleTosUpload(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'File upload failed' });
    return next();
  });
}

function decodeUploadFilename(raw) {
  const s = String(raw || '');
  if (!s) return s;
  // Multer decodes multipart headers as Latin-1; repair UTF-8 mojibake (e.g. "CAÃ\x91ESO" -> "CAÑESO")
  if (/[ÃÂâ]/.test(s)) {
    try {
      const fixed = Buffer.from(s, 'latin1').toString('utf8');
      if (fixed && !fixed.includes('\uFFFD')) return fixed;
    } catch { /* keep original */ }
  }
  return s;
}

function serializeAttachment(row) {
  const plain = typeof row.toJSON === 'function' ? row.toJSON() : row;
  return {
    id: Number(plain.id),
    pcOfferingId: Number(plain.pc_offering_id),
    examPeriod: plain.exam_period,
    iloId: plain.ilo_id ? Number(plain.ilo_id) : null,
    modeBucket: plain.mode_bucket === 'output' ? 'output' : 'written',
    filename: decodeUploadFilename(plain.filename),
    filepath: plain.filepath,
    type: plain.type,
    role: plain.role || 'assessment',
    size: Number(plain.size || 0),
    uploadedByUserId: plain.uploaded_by_user_id || null,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}

async function listAttachments(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    if (!Number.isInteger(pcOfferingId) || pcOfferingId <= 0) {
      return res.status(400).json({ error: 'Invalid course offering ID' });
    }
    const period = normalizeExamPeriod(req.params.period);
    const record = await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });
    if (!(await canUserAccessOfferingTos(req.user, record))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const attachments = await db.TosIloAttachment.findAll({
      where: { pc_offering_id: pcOfferingId, exam_period: period },
      order: [['id', 'ASC']],
    });
    return res.json(attachments.map(serializeAttachment));
  } catch (err) {
    return next(err);
  }
}

async function uploadAttachment(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period);
    const record = req.tosOfferingRecord || await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });

    const isOwner = (
      (record.instructorUserId && Number(record.instructorUserId) === Number(req.user.user_id))
      || (record.instructorFacultyId && req.user.facultyId && Number(record.instructorFacultyId) === Number(req.user.facultyId))
    );
    if (!isOwner) {
      if (req.file?.filename) {
        const p = path.join(TOS_UPLOAD_DIR, req.file.filename);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
      return res.status(403).json({ error: 'Only the assigned instructor can upload assessment files.' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const { iloId, type, role, modeBucket } = req.body;
    const safeRole = [
      'assessment',
      'task_instructions',
      'task_rubric',
      'output_instructions',
      'output_rubric',
    ].includes(role) ? role : 'assessment';
    const parsedIloId = iloId != null && String(iloId).trim() !== '' && Number.isInteger(Number(iloId)) && Number(iloId) > 0
      ? Number(iloId)
      : null;
    const safeModeBucket = (period === 'Finals' && (modeBucket === 'output' || safeRole.startsWith('output_')))
      ? 'output'
      : 'written';
    const attachment = await db.TosIloAttachment.create({
      pc_offering_id: pcOfferingId,
      exam_period: period,
      ilo_id: parsedIloId,
      mode_bucket: safeModeBucket,
      filename: decodeUploadFilename(req.file.originalname).slice(0, 255),
      filepath: req.file.filename,
      type: type === 'non-objective' ? 'non-objective' : 'objective',
      role: safeRole,
      size: req.file.size,
      uploaded_by_user_id: req.user.user_id,
    });

    return res.json(serializeAttachment(attachment));
  } catch (err) {
    if (req.file?.filename) {
      const p = path.join(TOS_UPLOAD_DIR, req.file.filename);
      if (fs.existsSync(p)) {
        try { fs.unlinkSync(p); } catch { /* ignore */ }
      }
    }
    return next(err);
  }
}

async function replaceAttachment(req, res, next) {
  const newFilename = req.file ? req.file.filename : null;
  const discardNewFile = () => {
    if (newFilename) {
      const p = path.join(TOS_UPLOAD_DIR, newFilename);
      if (fs.existsSync(p)) {
        try { fs.unlinkSync(p); } catch { /* ignore */ }
      }
    }
  };

  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period);
    const id = Number(req.params.id);
    const record = req.tosOfferingRecord || await loadOfferingTosRecord(pcOfferingId);
    if (!record) {
      discardNewFile();
      return res.status(404).json({ error: 'Course offering not found' });
    }

    const isOwner = (
      (record.instructorUserId && Number(record.instructorUserId) === Number(req.user.user_id))
      || (record.instructorFacultyId && req.user.facultyId && Number(record.instructorFacultyId) === Number(req.user.facultyId))
    );
    if (!isOwner) {
      discardNewFile();
      return res.status(403).json({ error: 'Only the assigned instructor can replace assessment files.' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const attachment = await db.TosIloAttachment.findOne({
      where: { id, pc_offering_id: pcOfferingId, exam_period: period },
    });
    if (!attachment) {
      discardNewFile();
      return res.status(404).json({ error: 'Attachment not found' });
    }

    const oldFilepath = attachment.filepath;
    attachment.filename = decodeUploadFilename(req.file.originalname).slice(0, 255);
    attachment.filepath = req.file.filename;
    attachment.size = req.file.size;
    await attachment.save();

    await db.TosAlignmentResult.destroy({
      where: { pc_offering_id: pcOfferingId, exam_period: period, attachment_id: attachment.id },
    }).catch(() => {});

    const oldPath = path.join(TOS_UPLOAD_DIR, oldFilepath);
    if (oldFilepath && oldFilepath !== req.file.filename && fs.existsSync(oldPath)) {
      try { fs.unlinkSync(oldPath); } catch { /* ignore */ }
    }

    return res.json(serializeAttachment(attachment));
  } catch (err) {
    discardNewFile();
    return next(err);
  }
}

async function deleteAttachment(req, res, next) {
  try {
    const pcOfferingId = Number(req.params.pcOfferingId);
    const period = normalizeExamPeriod(req.params.period);
    const id = Number(req.params.id);
    const record = req.tosOfferingRecord || await loadOfferingTosRecord(pcOfferingId);
    if (!record) return res.status(404).json({ error: 'Course offering not found' });

    const isOwner = (
      (record.instructorUserId && Number(record.instructorUserId) === Number(req.user.user_id))
      || (record.instructorFacultyId && req.user.facultyId && Number(record.instructorFacultyId) === Number(req.user.facultyId))
    );
    if (!isOwner) {
      return res.status(403).json({ error: 'Only the assigned instructor can delete assessment files.' });
    }

    const attachment = await db.TosIloAttachment.findOne({
      where: { id, pc_offering_id: pcOfferingId, exam_period: period },
    });
    if (attachment) {
      const filePath = path.join(TOS_UPLOAD_DIR, attachment.filepath);
      if (fs.existsSync(filePath)) {
        try { fs.unlinkSync(filePath); } catch { /* ignore */ }
      }
      await db.TosAlignmentResult.destroy({
        where: { pc_offering_id: pcOfferingId, exam_period: period, attachment_id: attachment.id },
      }).catch(() => {});

      const linkedRows = await db.TosAssessmentItem.findAll({
        where: { pc_offering_id: pcOfferingId, exam_period: period, attachment_id: attachment.id, source: 'file' },
        attributes: ['id'],
      }).catch(() => []);
      const linkedIds = linkedRows.map((r) => Number(r.id));
      if (linkedIds.length > 0) {
        await db.TosComment.update(
          { assessment_item_id: null },
          { where: { assessment_item_id: { [Op.in]: linkedIds } } }
        ).catch(() => {});
        await db.TosAssessmentItem.destroy({
          where: { id: { [Op.in]: linkedIds } },
        }).catch(() => {});
      }
      await attachment.destroy();
    }

    return res.json({ success: true });
  } catch (err) {
    return next(err);
  }
}

async function downloadAttachment(req, res, next) {
  try {
    const safeName = path.basename(String(req.params.filename || ''));
    const filePath = path.join(TOS_UPLOAD_DIR, safeName);
    if (!safeName || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found' });
    }

    let originalName = req.query.name;
    const att = await db.TosIloAttachment.findOne({ where: { filepath: safeName } });
    if (!att) {
      return res.status(404).json({ error: 'Attachment record not found' });
    }
    const record = await loadOfferingTosRecord(att.pc_offering_id);
    if (!record || !(await canUserAccessOfferingTos(req.user, record))) {
      return res.status(403).json({ error: 'Access denied to this attachment.' });
    }
    if (!originalName && att.filename) originalName = att.filename;
    if (!originalName) originalName = safeName;

    const ext = path.extname(safeName).toLowerCase();
    // Never render uploaded SVGs inline (prevents stored XSS via embedded script tags)
    if (req.query.inline === '1' && ext !== '.svg') {
      const mimeTypes = {
        '.pdf': 'application/pdf',
        '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.doc': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '.xls': 'application/vnd.ms-excel',
        '.csv': 'text/csv; charset=utf-8',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.txt': 'text/plain; charset=utf-8',
      };
      if (mimeTypes[ext]) res.setHeader('Content-Type', mimeTypes[ext]);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(originalName)}"`);
      return fs.createReadStream(filePath).pipe(res);
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.download(filePath, originalName);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  TOS_UPLOAD_DIR,
  handleTosUpload,
  listAttachments,
  uploadAttachment,
  replaceAttachment,
  deleteAttachment,
  downloadAttachment,
};
