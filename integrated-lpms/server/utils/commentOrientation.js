'use strict';

const { Op } = require('sequelize');

/**
 * Loads orientation lookup maps for the given week IDs so comments sharing
 * Week 1's week_id can be accurately attributed to Course Orientation
 * (is_orientation = true) vs. Week 1 Learning Content (is_orientation = false).
 */
async function loadWeekOrientationLookup(db, weekIds) {
  const uniqueIds = Array.from(
    new Set((weekIds || []).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))
  );

  const subtopicById = new Map();
  const topicOrientByWeekKey = new Map();
  const tlaById = new Map();
  const weeklyRefById = new Map();
  const refOrientByWeekKey = new Map();

  if (uniqueIds.length === 0) {
    return {
      subtopicById,
      topicOrientByWeekKey,
      tlaById,
      weeklyRefById,
      refOrientByWeekKey,
    };
  }

  const [subtopics, tlas, weeklyRefs] = await Promise.all([
    db.Subtopic.findAll({
      where: { week_id: { [Op.in]: uniqueIds } },
      attributes: ['subtopic_id', 'topic_id', 'week_id', 'is_orientation'],
    }),
    db.TeachingAndLearningActivity.findAll({
      where: { week_id: { [Op.in]: uniqueIds } },
      attributes: ['tla_id', 'week_id', 'is_orientation'],
    }),
    db.WeeklyReference.findAll({
      where: { week_id: { [Op.in]: uniqueIds } },
      attributes: ['weekly_reference_id', 'reference_id', 'week_id', 'is_orientation'],
    }),
  ]);

  const recordGroupFlag = (map, key, isOrient) => {
    const entry = map.get(key) || { hasOrientation: false, hasRegular: false };
    if (isOrient) entry.hasOrientation = true;
    else entry.hasRegular = true;
    map.set(key, entry);
  };

  for (const s of subtopics) {
    const isOrient = Boolean(s.is_orientation);
    subtopicById.set(Number(s.subtopic_id), isOrient);
    if (s.topic_id != null && s.week_id != null) {
      recordGroupFlag(topicOrientByWeekKey, `${Number(s.week_id)}:${Number(s.topic_id)}`, isOrient);
    }
  }

  for (const t of tlas) {
    tlaById.set(Number(t.tla_id), Boolean(t.is_orientation));
  }

  for (const wr of weeklyRefs) {
    const isOrient = Boolean(wr.is_orientation);
    weeklyRefById.set(Number(wr.weekly_reference_id), isOrient);
    if (wr.reference_id != null && wr.week_id != null) {
      recordGroupFlag(refOrientByWeekKey, `${Number(wr.week_id)}:${Number(wr.reference_id)}`, isOrient);
    }
  }

  return {
    subtopicById,
    topicOrientByWeekKey,
    tlaById,
    weeklyRefById,
    refOrientByWeekKey,
  };
}

/**
 * Determines whether a comment belongs to Course Orientation (`orientation`),
 * regular weekly learning content (`regular`), or both (if multi-target across both).
 * Only checks the entity table matching `comment.comment_for` to avoid cross-table ID collisions.
 * Falls back to `{ orientation: false, regular: true }` when no target can be resolved.
 */
function resolveCommentOrientationSides(comment, lookup) {
  const targetIds = Array.isArray(comment?.targets)
    ? comment.targets.map((t) => Number(t?.target_id ?? t)).filter((n) => Number.isFinite(n) && n > 0)
    : [];

  if (targetIds.length === 0 || !lookup) {
    return { orientation: false, regular: true };
  }

  const weekId = Number(comment?.week_id) || 0;
  const cf = String(comment?.comment_for || '').toLowerCase();
  let hasOrientation = false;
  let hasRegular = false;

  for (const tid of targetIds) {
    if (cf.includes('topic')) {
      if (lookup.subtopicById?.has(tid)) {
        if (lookup.subtopicById.get(tid)) hasOrientation = true;
        else hasRegular = true;
      } else if (weekId && lookup.topicOrientByWeekKey?.has(`${weekId}:${tid}`)) {
        const flags = lookup.topicOrientByWeekKey.get(`${weekId}:${tid}`);
        if (flags.hasOrientation) hasOrientation = true;
        if (flags.hasRegular) hasRegular = true;
      }
    } else if (cf.includes('tla')) {
      if (lookup.tlaById?.has(tid)) {
        if (lookup.tlaById.get(tid)) hasOrientation = true;
        else hasRegular = true;
      }
    } else if (cf.includes('ref')) {
      if (lookup.weeklyRefById?.has(tid)) {
        if (lookup.weeklyRefById.get(tid)) hasOrientation = true;
        else hasRegular = true;
      } else if (weekId && lookup.refOrientByWeekKey?.has(`${weekId}:${tid}`)) {
        const flags = lookup.refOrientByWeekKey.get(`${weekId}:${tid}`);
        if (flags.hasOrientation) hasOrientation = true;
        if (flags.hasRegular) hasRegular = true;
      }
    }
  }

  if (!hasOrientation && !hasRegular) {
    return { orientation: false, regular: true };
  }

  return { orientation: hasOrientation, regular: hasRegular };
}

function emptyBucket() {
  return { topics: 0, tlas: 0, references: 0, total: 0 };
}

function addCommentToBucket(bucket, commentForLower) {
  if (commentForLower.includes('topic')) bucket.topics += 1;
  else if (commentForLower.includes('tla')) bucket.tlas += 1;
  else if (commentForLower.includes('ref')) bucket.references += 1;
  bucket.total += 1;
}

module.exports = {
  loadWeekOrientationLookup,
  resolveCommentOrientationSides,
  emptyBucket,
  addCommentToBucket,
};
