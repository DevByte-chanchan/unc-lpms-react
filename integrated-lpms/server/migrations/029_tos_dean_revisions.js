'use strict';

/**
 * Migration 018 — Post-Dean Consultation TOS Revisions (Additive, TOS-only)
 *
 * Adds:
 *  - TosStatuses: assessment_format, ilo_modes_json, output_spec_json,
 *                 nte_issued_at, nte_issued_by_user_id, nte_issued_by_name, nte_issued_by_role
 *  - TosAssessmentItems: mode_bucket ('written' | 'output') for Finals draft parking
 *  - TosIloAttachments: mode_bucket ('written' | 'output') + nullable ilo_id for output-level files
 */

const { DataTypes } = require('sequelize');
const { addColumnIfMissing, removeColumnIfPresent } = require('../utils/migrationHelpers');

async function up({ context: { db } }) {
  const qi = db.sequelize.getQueryInterface();

  await addColumnIfMissing(qi, 'TosStatuses', 'assessment_format', {
    type: DataTypes.ENUM('written', 'output', 'mixed'),
    allowNull: false,
    defaultValue: 'written',
  });
  await addColumnIfMissing(qi, 'TosStatuses', 'ilo_modes_json', {
    type: DataTypes.TEXT,
    allowNull: true,
  });
  await addColumnIfMissing(qi, 'TosStatuses', 'output_spec_json', {
    type: DataTypes.TEXT('long'),
    allowNull: true,
  });
  await addColumnIfMissing(qi, 'TosStatuses', 'nte_issued_at', {
    type: DataTypes.DATE,
    allowNull: true,
  });
  await addColumnIfMissing(qi, 'TosStatuses', 'nte_issued_by_user_id', {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: true,
  });
  await addColumnIfMissing(qi, 'TosStatuses', 'nte_issued_by_name', {
    type: DataTypes.STRING(150),
    allowNull: true,
  });
  await addColumnIfMissing(qi, 'TosStatuses', 'nte_issued_by_role', {
    type: DataTypes.STRING(30),
    allowNull: true,
  });

  await addColumnIfMissing(qi, 'TosAssessmentItems', 'mode_bucket', {
    type: DataTypes.ENUM('written', 'output'),
    allowNull: false,
    defaultValue: 'written',
  });

  await addColumnIfMissing(qi, 'TosIloAttachments', 'mode_bucket', {
    type: DataTypes.ENUM('written', 'output'),
    allowNull: false,
    defaultValue: 'written',
  });

  // Allow nullable ilo_id on TosIloAttachments so Finals Output instructions/rubric files
  // can attach at the offering+period level without tying to a single ILO.
  try {
    const desc = await qi.describeTable('TosIloAttachments');
    if (desc.ilo_id && desc.ilo_id.allowNull === false) {
      await db.sequelize.query(
        'ALTER TABLE `TosIloAttachments` MODIFY COLUMN `ilo_id` INT UNSIGNED NULL;'
      );
    }
  } catch (err) {
    console.warn('[018_tos_dean_revisions] TosIloAttachments.ilo_id modify skipped:', err.message);
  }
}

async function down({ context: { db } }) {
  const qi = db.sequelize.getQueryInterface();
  await removeColumnIfPresent(qi, 'TosIloAttachments', 'mode_bucket');
  await removeColumnIfPresent(qi, 'TosAssessmentItems', 'mode_bucket');
  await removeColumnIfPresent(qi, 'TosStatuses', 'nte_issued_by_role');
  await removeColumnIfPresent(qi, 'TosStatuses', 'nte_issued_by_name');
  await removeColumnIfPresent(qi, 'TosStatuses', 'nte_issued_by_user_id');
  await removeColumnIfPresent(qi, 'TosStatuses', 'nte_issued_at');
  await removeColumnIfPresent(qi, 'TosStatuses', 'output_spec_json');
  await removeColumnIfPresent(qi, 'TosStatuses', 'ilo_modes_json');
  await removeColumnIfPresent(qi, 'TosStatuses', 'assessment_format');
}

module.exports = { up, down };
