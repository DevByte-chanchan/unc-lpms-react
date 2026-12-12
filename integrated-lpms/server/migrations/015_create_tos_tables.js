'use strict';

/**
 * Migration 015 — Additive TOS Composition Module Tables
 * Creates 7 isolated tables keyed by (pc_offering_id, exam_period) without
 * modifying any existing M1/M2/M3 tables or columns:
 *   1. TosStatuses
 *   2. TosOutcomeConfigs
 *   3. TosIloConfigs
 *   4. TosIloAttachments
 *   5. TosAssessmentItems
 *   6. TosComments
 *   7. TosAlignmentResults
 */

async function up({ context: { db } }) {
  await db.sequelize.query(`
    CREATE TABLE IF NOT EXISTS \`TosStatuses\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`pc_offering_id\` INT UNSIGNED NOT NULL,
      \`exam_period\` ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm',
      \`assessment_name\` VARCHAR(150) NOT NULL DEFAULT '',
      \`status\` ENUM('draft', 'pending', 'approved', 'returned') NOT NULL DEFAULT 'draft',
      \`submitted_at\` DATETIME NULL,
      \`returned_at\` DATETIME NULL,
      \`approved_at\` DATETIME NULL,
      \`return_count\` INT NOT NULL DEFAULT 0,
      \`return_dates\` TEXT NOT NULL,
      \`submitted_by_user_id\` INT UNSIGNED NULL,
      \`reviewed_by_user_id\` INT UNSIGNED NULL,
      \`reviewed_by_role\` VARCHAR(30) NULL,
      \`reviewed_by_name\` VARCHAR(150) NULL,
      \`deadline_override\` DATETIME NULL,
      \`createdAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_tos_statuses_offering_period\` (\`pc_offering_id\`, \`exam_period\`),
      KEY \`idx_tos_statuses_status\` (\`status\`),
      CONSTRAINT \`fk_tos_statuses_offering\`
        FOREIGN KEY (\`pc_offering_id\`)
        REFERENCES \`ProgramCourseOfferings\` (\`pc_offering_id\`)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await db.sequelize.query(`
    CREATE TABLE IF NOT EXISTS \`TosOutcomeConfigs\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`pc_offering_id\` INT UNSIGNED NOT NULL,
      \`co_id\` INT UNSIGNED NOT NULL,
      \`exam_period\` ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm',
      \`total_items\` INT NOT NULL DEFAULT 0,
      \`createdAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_tos_outcome_cfg\` (\`pc_offering_id\`, \`co_id\`, \`exam_period\`),
      CONSTRAINT \`fk_tos_outcome_cfg_offering\`
        FOREIGN KEY (\`pc_offering_id\`)
        REFERENCES \`ProgramCourseOfferings\` (\`pc_offering_id\`)
        ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT \`fk_tos_outcome_cfg_co\`
        FOREIGN KEY (\`co_id\`)
        REFERENCES \`CourseOutcomes\` (\`co_id\`)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await db.sequelize.query(`
    CREATE TABLE IF NOT EXISTS \`TosIloConfigs\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`pc_offering_id\` INT UNSIGNED NOT NULL,
      \`ilo_id\` INT UNSIGNED NOT NULL,
      \`exam_period\` ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm',
      \`items\` INT NOT NULL DEFAULT 0,
      \`createdAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_tos_ilo_cfg\` (\`pc_offering_id\`, \`ilo_id\`, \`exam_period\`),
      CONSTRAINT \`fk_tos_ilo_cfg_offering\`
        FOREIGN KEY (\`pc_offering_id\`)
        REFERENCES \`ProgramCourseOfferings\` (\`pc_offering_id\`)
        ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT \`fk_tos_ilo_cfg_ilo\`
        FOREIGN KEY (\`ilo_id\`)
        REFERENCES \`IntendedLearningOutcomes\` (\`ilo_id\`)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await db.sequelize.query(`
    CREATE TABLE IF NOT EXISTS \`TosIloAttachments\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`pc_offering_id\` INT UNSIGNED NOT NULL,
      \`exam_period\` ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm',
      \`ilo_id\` INT UNSIGNED NOT NULL,
      \`filename\` VARCHAR(255) NOT NULL,
      \`filepath\` VARCHAR(255) NOT NULL,
      \`type\` ENUM('objective', 'non-objective') NOT NULL DEFAULT 'objective',
      \`role\` VARCHAR(32) NOT NULL DEFAULT 'assessment',
      \`size\` INT NOT NULL DEFAULT 0,
      \`uploaded_by_user_id\` INT UNSIGNED NULL,
      \`createdAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_tos_att_scope\` (\`pc_offering_id\`, \`exam_period\`, \`ilo_id\`),
      CONSTRAINT \`fk_tos_att_offering\`
        FOREIGN KEY (\`pc_offering_id\`)
        REFERENCES \`ProgramCourseOfferings\` (\`pc_offering_id\`)
        ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT \`fk_tos_att_ilo\`
        FOREIGN KEY (\`ilo_id\`)
        REFERENCES \`IntendedLearningOutcomes\` (\`ilo_id\`)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await db.sequelize.query(`
    CREATE TABLE IF NOT EXISTS \`TosAssessmentItems\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`pc_offering_id\` INT UNSIGNED NOT NULL,
      \`exam_period\` ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm',
      \`ilo_id\` INT UNSIGNED NULL,
      \`attachment_id\` INT UNSIGNED NULL,
      \`source\` ENUM('file', 'builder') NOT NULL DEFAULT 'file',
      \`item_type\` VARCHAR(40) NULL,
      \`details_json\` LONGTEXT NULL,
      \`instruction\` TEXT NOT NULL,
      \`points\` INT NOT NULL DEFAULT 0,
      \`span\` INT NOT NULL DEFAULT 1,
      \`cognitive_level\` ENUM('Remembering', 'Understanding', 'Applying', 'Analyzing', 'Evaluating', 'Creating') NOT NULL,
      \`createdAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_tos_items_scope\` (\`pc_offering_id\`, \`exam_period\`),
      KEY \`idx_tos_items_ilo\` (\`ilo_id\`),
      KEY \`idx_tos_items_att\` (\`attachment_id\`),
      CONSTRAINT \`fk_tos_items_offering\`
        FOREIGN KEY (\`pc_offering_id\`)
        REFERENCES \`ProgramCourseOfferings\` (\`pc_offering_id\`)
        ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT \`fk_tos_items_ilo\`
        FOREIGN KEY (\`ilo_id\`)
        REFERENCES \`IntendedLearningOutcomes\` (\`ilo_id\`)
        ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT \`fk_tos_items_att\`
        FOREIGN KEY (\`attachment_id\`)
        REFERENCES \`TosIloAttachments\` (\`id\`)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await db.sequelize.query(`
    CREATE TABLE IF NOT EXISTS \`TosComments\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`pc_offering_id\` INT UNSIGNED NOT NULL,
      \`exam_period\` ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm',
      \`co_id\` INT UNSIGNED NULL,
      \`assessment_item_id\` INT UNSIGNED NULL,
      \`co\` VARCHAR(20) NOT NULL DEFAULT '',
      \`ilo\` VARCHAR(20) NOT NULL DEFAULT '',
      \`cognitive_level\` VARCHAR(50) NOT NULL DEFAULT '',
      \`item_number\` VARCHAR(20) NOT NULL DEFAULT '',
      \`type\` VARCHAR(50) NOT NULL DEFAULT '',
      \`body\` TEXT NOT NULL,
      \`resolved\` TINYINT(1) NOT NULL DEFAULT 0,
      \`return_number\` INT NOT NULL DEFAULT 0,
      \`author_user_id\` INT UNSIGNED NULL,
      \`author_name\` VARCHAR(150) NULL,
      \`author_role\` VARCHAR(30) NULL,
      \`createdAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_tos_comments_scope\` (\`pc_offering_id\`, \`exam_period\`),
      KEY \`idx_tos_comments_resolved\` (\`pc_offering_id\`, \`exam_period\`, \`resolved\`),
      CONSTRAINT \`fk_tos_comments_offering\`
        FOREIGN KEY (\`pc_offering_id\`)
        REFERENCES \`ProgramCourseOfferings\` (\`pc_offering_id\`)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await db.sequelize.query(`
    CREATE TABLE IF NOT EXISTS \`TosAlignmentResults\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`pc_offering_id\` INT UNSIGNED NOT NULL,
      \`exam_period\` ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm',
      \`ilo_id\` INT UNSIGNED NOT NULL,
      \`scope\` VARCHAR(20) NOT NULL DEFAULT 'ilo',
      \`attachment_id\` INT UNSIGNED NULL,
      \`content_hash\` VARCHAR(64) NOT NULL DEFAULT '',
      \`overall_status\` VARCHAR(20) NOT NULL DEFAULT 'aligned',
      \`result_json\` LONGTEXT NOT NULL,
      \`createdAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_tos_align_scope\` (\`pc_offering_id\`, \`exam_period\`, \`ilo_id\`),
      CONSTRAINT \`fk_tos_align_offering\`
        FOREIGN KEY (\`pc_offering_id\`)
        REFERENCES \`ProgramCourseOfferings\` (\`pc_offering_id\`)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
}

async function down({ context: { db } }) {
  await db.sequelize.query('DROP TABLE IF EXISTS `TosAlignmentResults`');
  await db.sequelize.query('DROP TABLE IF EXISTS `TosComments`');
  await db.sequelize.query('DROP TABLE IF EXISTS `TosAssessmentItems`');
  await db.sequelize.query('DROP TABLE IF EXISTS `TosIloAttachments`');
  await db.sequelize.query('DROP TABLE IF EXISTS `TosIloConfigs`');
  await db.sequelize.query('DROP TABLE IF EXISTS `TosOutcomeConfigs`');
  await db.sequelize.query('DROP TABLE IF EXISTS `TosStatuses`');
}

module.exports = { up, down };
