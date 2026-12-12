'use strict';

module.exports = (sequelize, DataTypes) => {
  // 53. TosStatuses (1 row per pc_offering_id + exam_period)
  const TosStatus = sequelize.define('TosStatus', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    pc_offering_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    exam_period: { type: DataTypes.ENUM('Midterm', 'Finals'), allowNull: false, defaultValue: 'Midterm' },
    assessment_name: { type: DataTypes.STRING(150), allowNull: false, defaultValue: '' },
    status: { type: DataTypes.ENUM('draft', 'pending', 'approved', 'returned'), allowNull: false, defaultValue: 'draft' },
    submitted_at: { type: DataTypes.DATE, allowNull: true },
    returned_at: { type: DataTypes.DATE, allowNull: true },
    approved_at: { type: DataTypes.DATE, allowNull: true },
    return_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    return_dates: { type: DataTypes.TEXT, allowNull: false, defaultValue: '[]' },
    submitted_by_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    reviewed_by_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    reviewed_by_role: { type: DataTypes.STRING(30), allowNull: true },
    reviewed_by_name: { type: DataTypes.STRING(150), allowNull: true },
    deadline_override: { type: DataTypes.DATE, allowNull: true },
    assessment_format: {
      type: DataTypes.ENUM('written', 'output', 'mixed'),
      allowNull: false,
      defaultValue: 'written',
    },
    ilo_modes_json: { type: DataTypes.TEXT, allowNull: true },
    output_spec_json: { type: DataTypes.TEXT('long'), allowNull: true },
    nte_issued_at: { type: DataTypes.DATE, allowNull: true },
    nte_issued_by_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    nte_issued_by_name: { type: DataTypes.STRING(150), allowNull: true },
    nte_issued_by_role: { type: DataTypes.STRING(30), allowNull: true },
  }, {
    tableName: 'TosStatuses',
    timestamps: true,
    indexes: [
      { unique: true, fields: ['pc_offering_id', 'exam_period'], name: 'uq_tos_statuses_offering_period' },
    ],
  });

  // 54. TosOutcomeConfigs (TOS-only total_items per CO without mutating M2 CourseOutcomes)
  const TosOutcomeConfig = sequelize.define('TosOutcomeConfig', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    pc_offering_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    co_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    exam_period: { type: DataTypes.ENUM('Midterm', 'Finals'), allowNull: false, defaultValue: 'Midterm' },
    total_items: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  }, {
    tableName: 'TosOutcomeConfigs',
    timestamps: true,
    indexes: [
      { unique: true, fields: ['pc_offering_id', 'co_id', 'exam_period'], name: 'uq_tos_outcome_cfg' },
    ],
  });

  // 55. TosIloConfigs (TOS-only items count per ILO without mutating M2 IntendedLearningOutcomes)
  const TosIloConfig = sequelize.define('TosIloConfig', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    pc_offering_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    ilo_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    exam_period: { type: DataTypes.ENUM('Midterm', 'Finals'), allowNull: false, defaultValue: 'Midterm' },
    items: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  }, {
    tableName: 'TosIloConfigs',
    timestamps: true,
    indexes: [
      { unique: true, fields: ['pc_offering_id', 'ilo_id', 'exam_period'], name: 'uq_tos_ilo_cfg' },
    ],
  });

  // 56. TosIloAttachments (Uploaded assessment/rubric/instruction files per offering+period+ILO)
  const TosIloAttachment = sequelize.define('TosIloAttachment', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    pc_offering_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    exam_period: { type: DataTypes.ENUM('Midterm', 'Finals'), allowNull: false, defaultValue: 'Midterm' },
    ilo_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    mode_bucket: { type: DataTypes.ENUM('written', 'output'), allowNull: false, defaultValue: 'written' },
    filename: { type: DataTypes.STRING(255), allowNull: false },
    filepath: { type: DataTypes.STRING(255), allowNull: false },
    type: { type: DataTypes.ENUM('objective', 'non-objective'), allowNull: false, defaultValue: 'objective' },
    role: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'assessment' },
    size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    uploaded_by_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
  }, {
    tableName: 'TosIloAttachments',
    timestamps: true,
  });

  // 57. TosAssessmentItems (Uploaded file point rows + in-app builder items)
  const TosAssessmentItem = sequelize.define('TosAssessmentItem', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    pc_offering_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    exam_period: { type: DataTypes.ENUM('Midterm', 'Finals'), allowNull: false, defaultValue: 'Midterm' },
    ilo_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    mode_bucket: { type: DataTypes.ENUM('written', 'output'), allowNull: false, defaultValue: 'written' },
    attachment_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    source: { type: DataTypes.ENUM('file', 'builder'), allowNull: false, defaultValue: 'file' },
    item_type: { type: DataTypes.STRING(40), allowNull: true },
    details_json: { type: DataTypes.TEXT('long'), allowNull: true },
    instruction: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
    points: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    span: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    cognitive_level: {
      type: DataTypes.ENUM('Remembering', 'Understanding', 'Applying', 'Analyzing', 'Evaluating', 'Creating'),
      allowNull: false,
    },
  }, {
    tableName: 'TosAssessmentItems',
    timestamps: true,
  });

  // 58. TosComments (Isolated from LP Comments table — review comments per CO/ILO/item/round)
  const TosComment = sequelize.define('TosComment', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    pc_offering_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    exam_period: { type: DataTypes.ENUM('Midterm', 'Finals'), allowNull: false, defaultValue: 'Midterm' },
    co_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    assessment_item_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    co: { type: DataTypes.STRING(20), allowNull: false, defaultValue: '' },
    ilo: { type: DataTypes.STRING(20), allowNull: false, defaultValue: '' },
    cognitive_level: { type: DataTypes.STRING(50), allowNull: false, defaultValue: '' },
    item_number: { type: DataTypes.STRING(20), allowNull: false, defaultValue: '' },
    type: { type: DataTypes.STRING(50), allowNull: false, defaultValue: '' },
    body: { type: DataTypes.TEXT, allowNull: false },
    resolved: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    return_number: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    author_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    author_name: { type: DataTypes.STRING(150), allowNull: true },
    author_role: { type: DataTypes.STRING(30), allowNull: true },
  }, {
    tableName: 'TosComments',
    timestamps: true,
  });

  // 59. TosAlignmentResults (Persisted AI alignment checks carried over read-only to PH/Dean)
  const TosAlignmentResult = sequelize.define('TosAlignmentResult', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    pc_offering_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    exam_period: { type: DataTypes.ENUM('Midterm', 'Finals'), allowNull: false, defaultValue: 'Midterm' },
    ilo_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    scope: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'ilo' },
    attachment_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    content_hash: { type: DataTypes.STRING(64), allowNull: false, defaultValue: '' },
    overall_status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'aligned' },
    result_json: { type: DataTypes.TEXT('long'), allowNull: false },
  }, {
    tableName: 'TosAlignmentResults',
    timestamps: true,
  });

  return {
    TosStatus,
    TosOutcomeConfig,
    TosIloConfig,
    TosIloAttachment,
    TosAssessmentItem,
    TosComment,
    TosAlignmentResult,
  };
};
