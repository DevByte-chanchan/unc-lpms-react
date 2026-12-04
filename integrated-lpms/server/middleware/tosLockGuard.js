'use strict';

const {
  normalizeExamPeriod,
  loadOfferingTosRecord,
} = require('../services/tos/tosService');

/**
 * Guards all mutating TOS routes against:
 *  - Missing offering (404)
 *  - Past / closed academic term (403)
 *  - Unapproved Learning Plan (403)
 *  - Finals before Midterm TOS is approved (403)
 *  - Approved TOS (403)
 *  - Pending TOS (only comment & status routes permitted)
 */
async function tosLockGuard(req, res, next) {
  const pcOfferingId = Number(req.params.pcOfferingId);
  if (!pcOfferingId) return next();

  try {
    const record = await loadOfferingTosRecord(pcOfferingId);
    if (!record) {
      return res.status(404).json({ error: 'Course offering not found' });
    }
    req.tosOfferingRecord = record;

    const period = normalizeExamPeriod(req.params.period || req.query?.period || req.body?.examPeriod || 'Midterm');
    req.tosExamPeriod = period;

    if (record.isPastTerm) {
      return res.status(403).json({ error: 'Cannot modify a TOS belonging to a closed academic term' });
    }

    const currentTos = period === 'Finals' ? record.finalsTos : record.midtermTos;
    const currentStatus = currentTos ? currentTos.status : 'draft';

    if (currentStatus === 'approved') {
      return res.status(403).json({ error: 'Cannot modify an approved TOS' });
    }

    if (currentStatus === 'pending') {
      const isCommentRoute = req.originalUrl.includes('/comments');
      const isStatusRoute = req.originalUrl.includes('/status');
      if (!isCommentRoute && !isStatusRoute) {
        return res.status(403).json({ error: 'Cannot edit TOS while it is pending review' });
      }
    }

    const lock = period === 'Finals' ? record.finalsLock : record.midtermLock;
    if (lock?.locked) {
      return res.status(403).json({ error: lock.reason || 'TOS is currently locked' });
    }

    return next();
  } catch (err) {
    console.error('[tosLockGuard] error:', err);
    return res.status(500).json({ error: 'Internal server error during TOS lock check' });
  }
}

module.exports = { tosLockGuard };
