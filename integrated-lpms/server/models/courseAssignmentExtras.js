'use strict';

module.exports = (sequelize, DataTypes) => {
  // 25. Notifications (Unified M1 + M3)
  const INSTRUCTOR_TYPES = new Set(['assignment', 'returned', 'comment', 'approved', 'reminder']);
  const defaultRecipientRole = (n) => {
    if (n.getDataValue('recipient_role') == null && INSTRUCTOR_TYPES.has(String(n.getDataValue('type') || ''))) {
      n.setDataValue('recipient_role', 'Instructor');
    }
  };
  const Notification = sequelize.define('Notification', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    recipient_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    // The role it's for; NULL = any role (migration 009).
    recipient_role: { type: DataTypes.STRING(60), allowNull: true },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    type: { type: DataTypes.STRING(40), allowNull: false },
    title: { type: DataTypes.STRING(200), allowNull: true },
    message: { type: DataTypes.STRING(500), allowNull: false },
    link: { type: DataTypes.STRING(255), allowNull: true },
    offering_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    comment_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    actor_role: { type: DataTypes.STRING(30), allowNull: true },
    sent_by_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    target_type: { type: DataTypes.STRING(24), allowNull: true },
    target_id: { type: DataTypes.STRING(64), allowNull: true },
    target_program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    // The department it is about (migration 031); NULL = none ("Other").
    dept_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    is_read: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    read_at: { type: DataTypes.DATE, allowNull: true },
    emailed_at: { type: DataTypes.DATE, allowNull: true },
    created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  }, {
    tableName: 'Notifications',
    timestamps: false,
    hooks: {
      // Notices about a person's own course are for them as Instructor, however
      // they're created (services, seeders): a Program Head or Dean who also
      // teaches doesn't see them in those roles.
      beforeCreate: (n) => { defaultRecipientRole(n); },
      beforeBulkCreate: (rows) => { rows.forEach(defaultRecipientRole); },
    },
    getterMethods: {
      user_account_id() { return this.getDataValue('recipient_user_id'); },
      kind() { return this.getDataValue('type'); },
      body() { return this.getDataValue('message'); },
    },
  });

  // 26. AccountInvitations (Unified M1 + M3)
  const AccountInvitation = sequelize.define('AccountInvitation', {
    account_invitation_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    email: { type: DataTypes.STRING(160), allowNull: false },
    display_name: { type: DataTypes.STRING(150), allowNull: true },
    email_source: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'manual' },
    // The role the email is about (an upload's held emails: which role an undo takes back).
    role: { type: DataTypes.STRING(60), allowNull: true },
    source_entity: { type: DataTypes.STRING(32), allowNull: true },
    import_batch_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    created_account: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    sent_by_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'scheduled' },
    hold_reason: { type: DataTypes.STRING(255), allowNull: true },
    send_after: { type: DataTypes.DATE, allowNull: true },
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    last_error: { type: DataTypes.STRING(255), allowNull: true },
    sent_at: { type: DataTypes.DATE, allowNull: true },
    accepted_at: { type: DataTypes.DATE, allowNull: true },
    token_hash: { type: DataTypes.STRING(64), allowNull: true },
    expires_at: { type: DataTypes.DATE, allowNull: true },
  }, {
    tableName: 'AccountInvitations',
    timestamps: true,
    getterMethods: {
      id() { return this.getDataValue('account_invitation_id'); },
      user_account_id() { return this.getDataValue('user_id'); },
    },
  });

  // 27. PasswordResets (Unified M1 + M3)
  const PasswordReset = sequelize.define('PasswordReset', {
    password_reset_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    token_hash: { type: DataTypes.STRING(64), allowNull: false },
    expires_at: { type: DataTypes.DATE, allowNull: false },
    used_at: { type: DataTypes.DATE, allowNull: true },
    requested_ip: { type: DataTypes.STRING(64), allowNull: true },
  }, {
    tableName: 'PasswordResets',
    timestamps: true,
    getterMethods: {
      id() { return this.getDataValue('password_reset_id'); },
      user_account_id() { return this.getDataValue('user_id'); },
    },
  });

  // 28. consultant_courses
  const ConsultantCourse = sequelize.define('ConsultantCourse', {
    consultant_course_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    industry_consultant_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    course_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    course_code: { type: DataTypes.STRING(32), allowNull: true },
  }, {
    tableName: 'consultant_courses',
    timestamps: false,
    getterMethods: {
      id() { return this.getDataValue('consultant_course_id'); },
      consultant_id() { return this.getDataValue('industry_consultant_id'); },
    },
  });

  // 29. import_batches
  const ImportBatch = sequelize.define('ImportBatch', {
    import_batch_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    entity: { type: DataTypes.STRING(32), allowNull: false },
    action: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'upload' },
    subject: { type: DataTypes.STRING(255), allowNull: true },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    filename: { type: DataTypes.STRING(255), allowNull: true },
    snapshot: { type: DataTypes.TEXT('long'), allowNull: false },
    summary: { type: DataTypes.TEXT, allowNull: true },
    status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'pending' },
    undone_at: { type: DataTypes.DATE, allowNull: true },
    created_by_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
  }, {
    tableName: 'import_batches',
    timestamps: true,
    underscored: true,
    getterMethods: {
      id() { return this.getDataValue('import_batch_id'); },
      period_id() { return this.getDataValue('academic_period_id'); },
    },
  });

  // A course file's courses for a semester whose term isn't open yet (migration 016).
  // When the VPAA starts that term, they fill its Course Offerings (courseTermService).
  const CoursePendingTerm = sequelize.define('CoursePendingTerm', {
    course_pending_term_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    school_year: { type: DataTypes.STRING(20), allowNull: false },
    semester: { type: DataTypes.INTEGER, allowNull: false },
    courses: { type: DataTypes.JSON, allowNull: false },
    filename: { type: DataTypes.STRING(255), allowNull: true },
    revision_number: { type: DataTypes.INTEGER, allowNull: true },
    uploaded_in_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    applied_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    applied_at: { type: DataTypes.DATE, allowNull: true },
    created_by_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
  }, {
    tableName: 'course_pending_terms',
    timestamps: true,
    underscored: true,
  });

  // 30. university_statements
  const UniversityStatement = sequelize.define('UniversityStatement', {
    university_statement_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    vision: { type: DataTypes.TEXT, allowNull: false },
    mission: { type: DataTypes.TEXT, allowNull: false },
    educational_policy: { type: DataTypes.TEXT, allowNull: true },
    core_values: { type: DataTypes.JSON, allowNull: false },
    graduate_attributes: { type: DataTypes.JSON, allowNull: false },
    status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'Active' },
    source_filename: { type: DataTypes.STRING(255), allowNull: true },
    source_sha256: { type: DataTypes.STRING(64), allowNull: true },
    uploaded_by: { type: DataTypes.STRING(150), allowNull: true },
  }, {
    tableName: 'university_statements',
    timestamps: true,
    underscored: true,
    getterMethods: {
      id() { return this.getDataValue('university_statement_id'); },
    },
  });

  // 31. department_statements
  const DepartmentStatement = sequelize.define('DepartmentStatement', {
    department_statement_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    department_code: { type: DataTypes.STRING(20), allowNull: false },
    department_name: { type: DataTypes.STRING(120), allowNull: false },
    vision: { type: DataTypes.TEXT, allowNull: false },
    mission: { type: DataTypes.TEXT, allowNull: false },
    status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'Active' },
    source_filename: { type: DataTypes.STRING(255), allowNull: true },
    source_sha256: { type: DataTypes.STRING(64), allowNull: true },
    uploaded_by: { type: DataTypes.STRING(150), allowNull: true },
  }, {
    tableName: 'department_statements',
    timestamps: true,
    underscored: true,
    hooks: {
      beforeValidate(row) {
        if (row.department_code) row.department_code = String(row.department_code).trim().toUpperCase();
      },
    },
    getterMethods: {
      id() { return this.getDataValue('department_statement_id'); },
    },
  });

  // 32. account_notices
  const AccountNotice = sequelize.define('AccountNotice', {
    account_notice_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    told_roles: { type: DataTypes.JSON, allowNull: true },
    told_lead: { type: DataTypes.JSON, allowNull: true },
    told_contributor: { type: DataTypes.JSON, allowNull: true },
    told_consultant: { type: DataTypes.JSON, allowNull: true },
    dirty: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    send_after: { type: DataTypes.DATE, allowNull: true },
    first_dirty_at: { type: DataTypes.DATE, allowNull: true },
    sent_by_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    last_error: { type: DataTypes.STRING(255), allowNull: true },
    last_sent_at: { type: DataTypes.DATE, allowNull: true },
    last_result: { type: DataTypes.STRING(255), allowNull: true },
  }, {
    tableName: 'account_notices',
    timestamps: true,
    underscored: true,
  });

  // 33. course_assignment_history
  const CourseAssignmentHistory = sequelize.define('CourseAssignmentHistory', {
    course_assignment_history_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    course_code: { type: DataTypes.STRING(32), allowNull: false },
    course_name: { type: DataTypes.STRING(150), allowNull: true },
    action: { type: DataTypes.STRING(32), allowNull: false },
    lead_before: { type: DataTypes.JSON, allowNull: true },
    lead_after: { type: DataTypes.JSON, allowNull: true },
    contributors_before: { type: DataTypes.JSON, allowNull: true },
    contributors_after: { type: DataTypes.JSON, allowNull: true },
    source: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'manual' },
    changed_by_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    note: { type: DataTypes.STRING(255), allowNull: true },
  }, {
    tableName: 'course_assignment_history',
    timestamps: true,
    updatedAt: false,
    underscored: true,
    getterMethods: {
      id() { return this.getDataValue('course_assignment_history_id'); },
    },
  });

  // 34. curriculum_documents
  const CurriculumDocument = sequelize.define('CurriculumDocument', {
    curriculum_document_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    import_batch_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    superseded_by_batch_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    sha256: { type: DataTypes.CHAR(64), allowNull: false },
    original_name: { type: DataTypes.STRING(150), allowNull: false },
    size_bytes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    pages: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    part_label: { type: DataTypes.STRING(64), allowNull: true },
    years_covered: { type: DataTypes.STRING(16), allowNull: true },
    course_codes: { type: DataTypes.TEXT, allowNull: true },
    program_name: { type: DataTypes.STRING(150), allowNull: true },
    cmo: { type: DataTypes.STRING(64), allowNull: true },
    effectivity: { type: DataTypes.STRING(100), allowNull: true },
    revision: { type: DataTypes.STRING(16), allowNull: true },
    uploaded_by_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'active' },
  }, {
    tableName: 'curriculum_documents',
    timestamps: true,
    underscored: true,
    getterMethods: {
      id() { return this.getDataValue('curriculum_document_id'); },
    },
  });

  // 35. deadline_reminders
  const DeadlineReminder = sequelize.define('DeadlineReminder', {
    deadline_reminder_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    kind: { type: DataTypes.STRING(16), allowNull: false },
    due_date: { type: DataTypes.DATEONLY, allowNull: false },
    status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'sending' },
    courses: { type: DataTypes.JSON, allowNull: true },
    result: { type: DataTypes.STRING(255), allowNull: true },
  }, {
    tableName: 'deadline_reminders',
    timestamps: true,
    underscored: true,
  });

  // 36. school_calendars
  const SchoolCalendar = sequelize.define('SchoolCalendar', {
    school_calendar_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    school_year: { type: DataTypes.STRING(12), allowNull: true },
    sha256: { type: DataTypes.CHAR(64), allowNull: false, unique: true },
    original_name: { type: DataTypes.STRING(150), allowNull: false },
    mime: { type: DataTypes.STRING(64), allowNull: false },
    size_bytes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    extracted: { type: DataTypes.JSON, allowNull: true },
    uploaded_by_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
  }, {
    tableName: 'school_calendars',
    timestamps: true,
    underscored: true,
    getterMethods: {
      id() { return this.getDataValue('school_calendar_id'); },
    },
  });

  // 36b. school_calendar_chunks — the calendar file's bytes, kept in the database (the
  // host's disk is wiped on every redeploy). Split into small parts so each row stays
  // well under TiDB's entry-size limit.
  const SchoolCalendarChunk = sequelize.define('SchoolCalendarChunk', {
    school_calendar_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true },
    chunk_index: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true },
    data: { type: DataTypes.BLOB('medium'), allowNull: false },
  }, {
    tableName: 'school_calendar_chunks',
    timestamps: false,
  });

  // 37. term_carryovers — the carry-over ran once for (term, program) (defense revision, part 7)
  const TermCarryover = sequelize.define('TermCarryover', {
    term_carryover_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    source_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    status: { type: DataTypes.STRING(16), allowNull: false }, // copied | no_source
    offerings_copied: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    assignments_copied: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    courses_skipped: { type: DataTypes.JSON, allowNull: true },
    ran_by_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
  }, {
    tableName: 'term_carryovers',
    timestamps: true,
    underscored: true,
    indexes: [{ unique: true, fields: ['academic_period_id', 'program_id'], name: 'uq_term_carryovers_period_program' }],
  });

  // Built-in course classification and description, from the registrar's Program
  // of Study (migration 018, services/courseCatalog.js). One row per program and
  // course code; a course every program shares (GE, PE, NSTP, Social Arts) is one
  // row with program_code NULL. A program row wins over the shared row.
  const CourseCatalogInfo = sequelize.define('CourseCatalogInfo', {
    course_catalog_info_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    program_code: { type: DataTypes.STRING(20), allowNull: true },
    course_code: { type: DataTypes.STRING(32), allowNull: false },
    classification: { type: DataTypes.STRING(100), allowNull: true },
    classification_group: { type: DataTypes.STRING(100), allowNull: true },
    description: { type: DataTypes.TEXT, allowNull: true },
    // Title and units (migration 027): a shared or other program's course has no offering here.
    course_title: { type: DataTypes.STRING(150), allowNull: true },
    credit: { type: DataTypes.STRING(50), allowNull: true },
    contact_hrs: { type: DataTypes.STRING(64), allowNull: true },
    source_file: { type: DataTypes.STRING(255), allowNull: true },
    revision: { type: DataTypes.STRING(20), allowNull: true },
  }, {
    tableName: 'course_catalog_info',
    timestamps: true,
    underscored: true,
  });

  // The registrar's curriculum/block codes per program (migration 019): ID "OB",
  // Course "BSIT-4". Section codes start with the ID (BIT213L-OBa → BSIT).
  const ProgramRegistrarCode = sequelize.define('ProgramRegistrarCode', {
    program_registrar_code_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    registrar_id: { type: DataTypes.STRING(8), allowNull: true },
    registrar_course: { type: DataTypes.STRING(40), allowNull: false },
    description: { type: DataTypes.STRING(200), allowNull: true },
  }, {
    tableName: 'program_registrar_codes',
    timestamps: true,
    underscored: true,
  });

  // The VPAA's deadlines per term (migration 021, services/termDueDates.js).
  const TermDueDate = sequelize.define('TermDueDate', {
    term_due_date_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    item: { type: DataTypes.STRING(40), allowNull: false },
    days_before: { type: DataTypes.INTEGER, allowNull: false },
    anchor: { type: DataTypes.STRING(30), allowNull: true },
    due_date: { type: DataTypes.DATEONLY, allowNull: true },
    set_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
  }, {
    tableName: 'term_due_dates',
    timestamps: true,
    underscored: true,
  });

  // Notices to Explain (migration 022, services/complianceService.js): one per overdue item.
  const NteRecord = sequelize.define('NteRecord', {
    nte_record_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    pc_offering_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    faculty_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    faculty_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    faculty_name: { type: DataTypes.STRING(150), allowNull: false },
    course_code: { type: DataTypes.STRING(32), allowNull: false },
    course_title: { type: DataTypes.STRING(150), allowNull: true },
    item: { type: DataTypes.STRING(30), allowNull: false },
    due_date: { type: DataTypes.DATEONLY, allowNull: true },
    nte_issued_at: { type: DataTypes.DATE, allowNull: false },
    issued_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    issued_by_name: { type: DataTypes.STRING(150), allowNull: true },
    email_status: { type: DataTypes.STRING(20), allowNull: true },
  }, {
    tableName: 'nte_records',
    timestamps: true,
    underscored: true,
  });

  // Curriculum revisions (migration 023, services/curriculumService.js).
  const ProgramCurriculum = sequelize.define('ProgramCurriculum', {
    curriculum_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    revision: { type: DataTypes.STRING(16), allowNull: false },
    cmo: { type: DataTypes.STRING(100), allowNull: true },
    effective_term: { type: DataTypes.STRING(100), allowNull: true },
    source_file: { type: DataTypes.STRING(255), allowNull: true },
    uploaded_at: { type: DataTypes.DATE, allowNull: true },
    uploaded_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    // From the Program of Study workbook (migration 026).
    doc_control_no: { type: DataTypes.STRING(40), allowNull: true },
    summary_of_changes: { type: DataTypes.JSON, allowNull: true },
  }, { tableName: 'program_curricula', timestamps: true, underscored: true });

  const CurriculumCourse = sequelize.define('CurriculumCourse', {
    curriculum_course_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    curriculum_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    course_no: { type: DataTypes.STRING(32), allowNull: false },
    course_title: { type: DataTypes.STRING(150), allowNull: false },
    credit: { type: DataTypes.STRING(50), allowNull: true },
    contact_hrs: { type: DataTypes.STRING(64), allowNull: true },
    year_level: { type: DataTypes.INTEGER, allowNull: true },
    semester: { type: DataTypes.INTEGER, allowNull: true },
    prerequisites_text: { type: DataTypes.TEXT, allowNull: true },
    // From the Program of Study workbook (migration 026): (7) Course Mapping and (2) co-requisites.
    po_mapping: { type: DataTypes.JSON, allowNull: true },
    corequisites_text: { type: DataTypes.TEXT, allowNull: true },
  }, { tableName: 'curriculum_courses', timestamps: true, underscored: true });

  const CurriculumYearLevel = sequelize.define('CurriculumYearLevel', {
    curriculum_year_level_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    academic_period_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    year_level: { type: DataTypes.INTEGER, allowNull: false },
    curriculum_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    set_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
  }, { tableName: 'curriculum_year_levels', timestamps: true, underscored: true });

  // Every version of a Program Document (migration 025, services/programDocumentPolicy.js).
  const ProgramDocumentVersion = sequelize.define('ProgramDocumentVersion', {
    program_document_version_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    kind: { type: DataTypes.STRING(20), allowNull: false },
    pc_offering_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    program_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    file_name: { type: DataTypes.STRING(255), allowNull: true },
    content_type: { type: DataTypes.STRING(100), allowNull: true },
    data: { type: DataTypes.BLOB('long'), allowNull: true },
    content_json: { type: DataTypes.TEXT('long'), allowNull: true },
    uploaded_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    uploaded_by_name: { type: DataTypes.STRING(150), allowNull: true },
    uploaded_at: { type: DataTypes.DATE, allowNull: false },
  }, { tableName: 'program_document_versions', timestamps: true, underscored: true });

  return {
    ProgramDocumentVersion,
    ProgramCurriculum,
    CurriculumCourse,
    CurriculumYearLevel,
    NteRecord,
    TermDueDate,
    ProgramRegistrarCode,
    CourseCatalogInfo,
    TermCarryover,
    Notification,
    AccountInvitation,
    PasswordReset,
    ConsultantCourse,
    ImportBatch,
    CoursePendingTerm,
    UniversityStatement,
    DepartmentStatement,
    AccountNotice,
    CourseAssignmentHistory,
    CurriculumDocument,
    DeadlineReminder,
    SchoolCalendar,
    SchoolCalendarChunk,
  };
};
