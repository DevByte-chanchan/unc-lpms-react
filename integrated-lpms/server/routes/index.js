'use strict';

const express = require('express');
const router = express.Router();

const { requireAuth, requireRole } = require('../middleware/auth');
const { requireOfferingAccess } = require('../middleware/courseAuthorization');
const {
  requireEditableByOffering,
  requireEditableByWeek,
  requireEditableByIloRef,
} = require('../middleware/editLock');
const { uploadSingle, uploadSheet, uploadSheetOrPdf, uploadPdf, uploadCourseFiles, uploadCalendar, uploadProgramOfStudyFile, uploadSheetPdfOrImage } = require('../middleware/upload');
const importCtrl = require('../controllers/courseAssignment/importController');
const departmentUpload = require('../controllers/courseAssignment/uploads/departmentUpload');
const facultyUpload = require('../controllers/courseAssignment/uploads/facultyUpload');
const programUpload = require('../controllers/courseAssignment/uploads/programUpload');
const courseUpload = require('../controllers/courseAssignment/uploads/courseUpload');
const consultantUpload = require('../controllers/courseAssignment/uploads/consultantUpload');
const assignmentUpload = require('../controllers/courseAssignment/uploads/assignmentUpload');
const officialCompare = require('../controllers/courseAssignment/uploads/officialCompare');
const catalogUpload = require('../controllers/courseAssignment/uploads/catalogUpload');
const complianceCtrl = require('../controllers/courseAssignment/complianceController');
const curriculumCtrl = require('../controllers/courseAssignment/curriculumController');
const curriculumDocsCtrl = require('../controllers/courseAssignment/curriculumDocumentController');
const documentReading = require('../controllers/courseAssignment/documentReadingController');

// Auth & Account Controllers
const authCtrl = require('../controllers/auth/authController');
const userAccountCtrl = require('../controllers/auth/userAccountController');
const profileCtrl = require('../controllers/auth/profileController');
const notificationCtrl = require('../controllers/auth/notificationController');
const deanAccountsCtrl = require('../controllers/courseAssignment/deanAccountsController');

// M1 Course Assignment Controllers
const academicPeriodCtrl = require('../controllers/courseAssignment/academicPeriodController');
const departmentCtrl = require('../controllers/courseAssignment/departmentController');
const facultyCtrl = require('../controllers/courseAssignment/facultyController');
const programCtrl = require('../controllers/courseAssignment/programController');
const courseCtrl = require('../controllers/courseAssignment/courseController');
const courseAssignCtrl = require('../controllers/courseAssignment/courseOfferingAssignmentController');
const consultantCtrl = require('../controllers/courseAssignment/industryConsultantController');
const supportingCtrl = require('../controllers/courseAssignment/supportingController');
const termDashboardCtrl = require('../controllers/courseAssignment/termDashboardController');

// M2 Learning Plan Composition Controllers (PRIORITY MODULE)
const dashboardCtrl = require('../controllers/composition/dashboardController');
const courseDetailsCtrl = require('../controllers/composition/courseDetailsController');
const courseOutcomeAlignmentCtrl = require('../controllers/composition/courseOutcomeAlignmentController');
const iloCtrl = require('../controllers/composition/iloController');
const iloScheduleCtrl = require('../controllers/composition/iloScheduleController');
const courseCriteriaCtrl = require('../controllers/composition/courseCriteriaController');
const courseCoverageCtrl = require('../controllers/composition/courseCoverageController');
const topicCtrl = require('../controllers/composition/topicController');
const tlaCtrl = require('../controllers/composition/tlaController');
const iloRefCtrl = require('../controllers/composition/iloReferenceController');
const refSummaryCtrl = require('../controllers/composition/referenceSummaryController');
const revisionCtrl = require('../controllers/composition/revisionController');
const submissionCtrl = require('../controllers/composition/submissionController');
const weeklyContentWorkflowCtrl = require('../controllers/composition/weeklyContentWorkflowController');
const referenceTocCtrl = require('../controllers/composition/referenceTocController');

// M3 Learning Plan Submissions Management Controllers
const workflowCtrl = require('../controllers/submissions/assignmentWorkflowController');
const commentCtrl = require('../controllers/submissions/commentController');
const refLibCtrl = require('../controllers/submissions/referenceLibraryController');
const progDocCtrl = require('../controllers/submissions/programDocumentsController');
const coaepCtrl = require('../controllers/submissions/coaepController');
const courseRefCtrl = require('../controllers/submissions/courseReferencesController');
const courseDocCtrl = require('../controllers/submissions/courseDocumentsController');
const deadlineConsultCtrl = require('../controllers/submissions/deadlinesAndConsultantsController');

// M4 Table of Specifications (TOS) Composition & Approval Controllers (Additive)
const { tosLockGuard } = require('../middleware/tosLockGuard');
const tosCourseCtrl = require('../controllers/tos/tosCourseController');
const tosItemsCtrl = require('../controllers/tos/tosItemsController');
const tosAttachmentsCtrl = require('../controllers/tos/tosAttachmentsController');
const tosWorkflowCtrl = require('../controllers/tos/tosWorkflowController');
const tosAiRoutes = require('./tosAiRoutes');

/* ============================================================================
 * 1. AUTHENTICATION, PROFILE, USER ACCOUNTS & NOTIFICATIONS
 * ============================================================================ */
router.get('/auth/demo-accounts', authCtrl.getDemoAccounts);
router.post('/auth/login', authCtrl.login);
router.post('/auth/logout', authCtrl.logout);
router.get('/auth/me', authCtrl.getMe);
router.get('/auth/session', authCtrl.getSession);
// Superuser UI reset & secret-key wipe/reseed (controller strictly enforces LPMS_SHOW_DEMO_ACCOUNTS=1 or local dev).
router.post('/auth/reset-database', requireAuth, requireRole('Superuser'), authCtrl.resetDatabase);
router.post('/dev/reset-database', authCtrl.devResetDatabase);
router.get('/dev/reset-database/status', authCtrl.getResetDatabaseStatus);
router.post('/auth/switch-role', requireAuth, authCtrl.switchRole);
router.post('/auth/change-password', requireAuth, authCtrl.changePassword);
router.post('/auth/forgot-password', authCtrl.forgotPassword);
router.post('/auth/reset-password', authCtrl.resetPassword);
router.get('/auth/invitations/:token', authCtrl.getInvitation);
router.post('/auth/invitations/:token/accept', authCtrl.acceptInvitation);

// Profile & E-Signature
router.get('/profile', requireAuth, profileCtrl.getProfile);
router.put('/profile', requireAuth, profileCtrl.updateProfile);
router.post('/profile/signature', requireAuth, uploadSingle('signature'), profileCtrl.uploadSignature);
router.get('/profile/signature', requireAuth, profileCtrl.getSignature);
router.get('/profile/signature/:userId', requireAuth, profileCtrl.getSignature);
router.delete('/profile/signature', requireAuth, profileCtrl.deleteSignature);

// User Accounts: the Dean's own faculty only (list, new temporary password, password reset).
router.get('/user-accounts/mine', requireAuth, requireRole('Dean'), deanAccountsCtrl.listMine);
router.post('/user-accounts/:id/resend', requireAuth, requireRole('Dean'), deanAccountsCtrl.resend);
router.post('/user-accounts/:id/reset', requireAuth, requireRole('Dean'), deanAccountsCtrl.reset);

// User Accounts, full (system admin): Superuser only.
router.get('/user-accounts', requireAuth, requireRole('Superuser'), userAccountCtrl.listAccounts);
router.post('/user-accounts', requireAuth, requireRole('Superuser'), userAccountCtrl.createAccount);
router.put('/user-accounts/:id', requireAuth, requireRole('Superuser'), userAccountCtrl.updateAccount);
router.patch('/user-accounts/:id/status', requireAuth, requireRole('Superuser'), userAccountCtrl.toggleStatus);
router.post('/user-accounts/:id/send-temp-password', requireAuth, requireRole('Superuser'), userAccountCtrl.sendTempPassword);
// No VPAA page reads the audit log, so the VPAA is not on it.
router.get('/audit-logs', requireAuth, requireRole('Superuser', 'Dean'), userAccountCtrl.listAuditLogs);

// Notifications (Unified M1/M2/M3)
router.get('/notifications', requireAuth, notificationCtrl.listNotifications);
router.get('/notifications/unread-count', requireAuth, notificationCtrl.getUnreadCount);
router.get('/notifications/departments', requireAuth, notificationCtrl.departmentCounts);
router.patch('/notifications/read-all', requireAuth, notificationCtrl.markAllRead);
router.post('/notifications/read-all', requireAuth, notificationCtrl.markAllRead);
router.patch('/notifications/view-all', requireAuth, notificationCtrl.markAllRead);
router.post('/notifications/view-all', requireAuth, notificationCtrl.markAllRead);
router.patch('/notifications/:id/read', requireAuth, notificationCtrl.markOneRead);
router.post('/notifications/:id/read', requireAuth, notificationCtrl.markOneRead);
router.patch('/notifications/:logId/view', requireAuth, notificationCtrl.markLogViewed);
router.post('/notifications/:logId/view', requireAuth, notificationCtrl.markLogViewed);

/* ============================================================================
 * 2. MODULE 1: COURSE ASSIGNMENT & ACADEMIC GOVERNANCE
 * ============================================================================ */
// Academic Periods (Terms)
router.get('/academic-periods', academicPeriodCtrl.listPeriods);
router.get('/academic-periods/current', academicPeriodCtrl.getCurrentPeriod);
router.post('/academic-periods/open-next', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), academicPeriodCtrl.openNextPeriod);
router.get('/academic-periods/planned', requireAuth, requireRole('VPAA'), academicPeriodCtrl.getPlannedTerm);
router.post('/academic-periods', requireAuth, requireRole('VPAA'), academicPeriodCtrl.createPeriod);
router.put('/academic-periods/:id', requireAuth, requireRole('VPAA'), academicPeriodCtrl.updatePeriod);
router.post('/academic-periods/:id/close', requireAuth, requireRole('VPAA'), academicPeriodCtrl.closePeriod);
router.post('/academic-periods/:id/reopen', requireAuth, requireRole('VPAA'), academicPeriodCtrl.reopenPeriod);
router.delete('/academic-periods/:id', requireAuth, requireRole('VPAA'), academicPeriodCtrl.deletePeriod);
// The VPAA's deadlines per term (days before Start of classes / Midterm / Final) and their dates; read by every module.
router.get('/terms/:id/deadlines', requireAuth, academicPeriodCtrl.getDeadlines);
router.put('/terms/:id/deadlines', requireAuth, requireRole('VPAA'), academicPeriodCtrl.saveDeadlines);

// Departments & Dean Accounts
router.get('/departments', requireAuth, departmentCtrl.listDepartments);
router.post('/departments', requireAuth, requireRole('VPAA'), departmentCtrl.createDepartment);
// Upload the department list: ?preview=1 checks every row and saves nothing; without it, saves (undoable for 30 s).
router.post('/departments/upload', requireAuth, requireRole('VPAA'), uploadSheet, departmentUpload.uploadDepartments);
router.put('/departments/:id', requireAuth, requireRole('VPAA'), departmentCtrl.updateDepartment);
router.post('/departments/:id/unlist', requireAuth, requireRole('VPAA'), departmentCtrl.unlistDepartment);
// Create all accounts: every eligible department's Dean, one at a time (departmentController.inviteAllDeans).
router.post('/departments/invite-deans', requireAuth, requireRole('VPAA'), departmentCtrl.inviteAllDeans);
router.post('/departments/:id/invite-dean', requireAuth, requireRole('VPAA'), departmentCtrl.inviteDean);
router.post('/departments/:id/send-temp-password', requireAuth, requireRole('VPAA'), departmentCtrl.sendDeanTempPassword);
router.delete('/departments/:id', requireAuth, requireRole('VPAA'), departmentCtrl.deleteDepartment);

// Faculty Directory & Accounts
router.get('/faculty', requireAuth, facultyCtrl.listFaculty);
router.post('/faculty', requireAuth, requireRole('VPAA', 'Dean'), facultyCtrl.createFaculty);
router.post('/faculty/upload', requireAuth, requireRole('VPAA', 'Dean'), uploadSheetPdfOrImage, facultyUpload.uploadFaculty);
router.put('/faculty/:id', requireAuth, requireRole('VPAA', 'Dean'), facultyCtrl.updateFaculty);
router.post('/faculty/:id/inactivate', requireAuth, requireRole('VPAA', 'Dean'), facultyCtrl.inactivateFaculty);
// Create missing accounts: every listed Active faculty member without one (services/bulkAccounts.js).
router.post('/faculty/invite-missing', requireAuth, requireRole('VPAA', 'Dean'), facultyCtrl.inviteMissingFaculty);
router.post('/faculty/:id/invite', requireAuth, requireRole('VPAA', 'Dean'), facultyCtrl.inviteFaculty);
router.post('/faculty/:id/send-temp-password', requireAuth, requireRole('VPAA', 'Dean'), facultyCtrl.sendTempPassword);
router.delete('/faculty/:id', requireAuth, requireRole('VPAA', 'Dean'), facultyCtrl.deleteFaculty);

// Programs & Program Heads
router.get('/programs', requireAuth, programCtrl.listPrograms);
router.post('/programs', requireAuth, requireRole('VPAA', 'Dean'), programCtrl.createProgram);
router.post('/programs/upload', requireAuth, requireRole('Dean'), uploadSheetPdfOrImage, programUpload.uploadPrograms);
router.put('/programs/:id', requireAuth, requireRole('VPAA', 'Dean'), programCtrl.updateProgram);
router.post('/programs/:id/send-temp-password', requireAuth, requireRole('Dean'), programCtrl.sendProgramHeadTempPassword);
router.delete('/programs/:id', requireAuth, requireRole('VPAA', 'Dean'), programCtrl.deleteProgram);

// Courses & Program of Study
router.get('/courses/prereq-options', requireAuth, courseCtrl.getPrereqOptions);
router.get('/courses/reference', requireAuth, courseCtrl.getReferenceCourse);
router.get('/courses/:id/requisites', requireAuth, courseCtrl.getRequisites);
router.get('/courses', requireAuth, courseCtrl.listCourses);
router.post('/courses', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), courseCtrl.createCourse);
// Course offerings: one spreadsheet, or the Program of Study PDFs (up to 4).
router.post('/courses/upload', requireAuth, requireRole('Program Head'), uploadCourseFiles, courseUpload.uploadCourses);
// Built-in course classifications and descriptions: the Program Head's new Program of Study (Program Documents).
// Curriculum revisions and which one each year level follows in a term.
router.get('/programs/:id/curricula', requireAuth, curriculumCtrl.getCurricula);
router.put('/programs/:id/curricula/mapping', requireAuth, requireRole('Program Head'), curriculumCtrl.setMapping);
router.get('/programs/:id/curricula/:cid', requireAuth, curriculumCtrl.getRevision);
router.get('/course-catalog/mine', requireAuth, requireRole('Program Head'), catalogUpload.myCatalog);
router.post('/course-catalog/upload', requireAuth, requireRole('Program Head'), uploadProgramOfStudyFile, catalogUpload.uploadCatalog);
router.put('/courses/:id', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), courseCtrl.updateCourse);
router.delete('/courses/:id', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), courseCtrl.deleteCourse);

// M1 Course Offering Assignments (wired to M2 ProgramCourseOffering via offeringSyncService)
router.get('/course-assignments/faculty-load', requireAuth, courseAssignCtrl.getFacultyLoad);
router.get('/course-assignments/history', requireAuth, courseAssignCtrl.getHistory);
router.get('/course-assignments/carry-over', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), courseAssignCtrl.getCarryOver);
router.post('/course-assignments/carry-over', requireAuth, requireRole('Program Head'), courseAssignCtrl.copyFromTerm);
router.post('/course-assignments/carry-over/confirm', requireAuth, requireRole('Program Head'), courseAssignCtrl.confirmCarryOver);
router.post('/course-assignments/:id/confirm', requireAuth, requireRole('Program Head'), courseAssignCtrl.confirmOne);
// Faculty Compliance: learning plan / TOS states against the VPAA's due dates; NTE for an overdue item.
router.get('/compliance', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), complianceCtrl.getCompliance);
router.post('/compliance/nte', requireAuth, requireRole('Program Head'), complianceCtrl.issueNte);
router.post('/course-assignments/upload', requireAuth, requireRole('Program Head'), uploadSheetOrPdf, assignmentUpload.uploadAssignments);
router.post('/course-assignments/compare-official', requireAuth, requireRole('Program Head'), uploadSheetOrPdf, officialCompare.compareOfficial);
router.post('/course-assignments/revalidate', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), assignmentUpload.revalidate);
router.post('/course-assignments/:id/notify', requireAuth, requireRole('Program Head'), assignmentUpload.notify);
router.get('/course-assignments', requireAuth, courseAssignCtrl.listAssignments);
router.post('/course-assignments', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), courseAssignCtrl.createAssignment);
router.put('/course-assignments/:id', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), courseAssignCtrl.updateAssignment);
router.delete('/course-assignments/:id', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), courseAssignCtrl.deleteAssignment);

// Industry Consultants (M1 + M3 bridged)
router.get('/industry-consultants/my-courses', requireAuth, consultantCtrl.getMyAssignedCourses);
router.get('/industry-consultants', requireAuth, consultantCtrl.listConsultants);
router.post('/industry-consultants', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), consultantCtrl.createConsultant);
router.post('/industry-consultants/upload', requireAuth, requireRole('Program Head'), uploadSheet, consultantUpload.uploadConsultants);
router.post('/industry-consultants/:id/assign-course', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), consultantCtrl.assignCourse);
router.put('/industry-consultants/:id', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), consultantCtrl.updateConsultant);
router.post('/industry-consultants/invite-missing', requireAuth, requireRole('Program Head'), consultantCtrl.inviteMissingConsultants);
router.post('/industry-consultants/:id/send-temp-password', requireAuth, requireRole('Program Head'), consultantCtrl.sendTempPassword);
router.delete('/industry-consultants/:id', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), consultantCtrl.deleteConsultant);

// University VMGO, Department Vision/Mission, Archive, Supporting Records
router.get('/university-statements', requireAuth, supportingCtrl.getUniversityStatements);
// Read a VMGO / vision-and-mission PDF for review (nothing is saved).
router.post('/university-statements/extract', requireAuth, requireRole('VPAA'), uploadPdf, documentReading.extractUniversityStatements);
router.post('/department-statements/extract', requireAuth, requireRole('VPAA', 'Dean'), uploadPdf, documentReading.extractDepartmentStatements);
router.post('/university-statements', requireAuth, requireRole('VPAA'), supportingCtrl.saveUniversityStatement);
router.put('/university-statements', requireAuth, requireRole('VPAA'), supportingCtrl.saveUniversityStatement);

router.get('/department-statements', requireAuth, supportingCtrl.getDepartmentStatements);
router.post('/department-statements', requireAuth, requireRole('VPAA', 'Dean'), supportingCtrl.saveDepartmentStatement);
router.put('/department-statements', requireAuth, requireRole('VPAA', 'Dean'), supportingCtrl.saveDepartmentStatement);

router.get('/archive', requireAuth, supportingCtrl.getArchive);
router.get('/imports', requireAuth, supportingCtrl.listImports);
// Undo for the uploads: the batch you can still undo (30 s), and undoing it.
router.get('/imports/latest', requireAuth, importCtrl.getLatestBatch);
router.post('/imports/:id/undo', requireAuth, importCtrl.undoBatch);
// An upload's accounts: the confirm summary and "Retry failed emails" (who uploaded it, or the VPAA).
router.get('/imports/:id/accounts', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), importCtrl.getBatchAccounts);
router.post('/imports/:id/retry-emails', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), importCtrl.retryBatchEmails);
router.get('/curriculum-documents', requireAuth, curriculumDocsCtrl.listDocuments);
router.get('/curriculum-documents/:id/file', requireAuth, curriculumDocsCtrl.sendFile);
// The school calendar (VPAA): read a picture or PDF to fill the term form; the latest kept one; its file.
router.post('/school-calendars', requireAuth, requireRole('VPAA'), uploadCalendar, documentReading.uploadCalendar);
router.get('/school-calendars', requireAuth, documentReading.latestCalendar);
router.get('/school-calendars/:id/file', requireAuth, documentReading.calendarFile);

// VPAA dashboard charts: real submitted-learning-plan counts per department for one term
router.get('/term-submission-counts', requireAuth, requireRole('VPAA', 'Dean'), termDashboardCtrl.getTermSubmissionCounts);

/* ============================================================================
 * 3. MODULE 2: LEARNING PLAN COMPOSITION (PRIORITY MODULE — 100% PRESERVED)
 * ============================================================================ */
// Instructor Dashboard
router.get('/dashboard/summary', requireAuth, dashboardCtrl.getDashboardSummary);
router.get('/dashboard', requireAuth, dashboardCtrl.getDashboardSummary);

// Course Details (Seam #2: metadata from M1 Courses & Offerings)
router.get('/course-details/:pcId/:revNum', requireAuth, requireOfferingAccess, courseDetailsCtrl.getCourseDetailsByPcOffering);
router.put('/course-details/:pcId/:revNum', requireAuth, requireEditableByOffering, courseDetailsCtrl.updateCourseDetailsByPcOffering);

// Course Outcomes & Program Outcomes (CO-PO) Alignment (Seam #3: synced from M3)
router.get('/course-outcome-alignment/:pcId/:revNum', requireAuth, requireOfferingAccess, courseOutcomeAlignmentCtrl.getCourseProgramOutcomeAlignment);
router.put('/course-outcome-alignment/:pcId/:revNum', requireAuth, requireEditableByOffering, courseOutcomeAlignmentCtrl.updateCourseProgramOutcomeAlignment);

// ILOs & Schedule Distribution (Seam #4a: COs/ILOs from M3 COAEP)
router.get('/ilos/:pcId/:revNum', requireAuth, requireOfferingAccess, iloCtrl.getILOsByPcOffering);
router.put('/ilos/:ilo_id/schedule', requireAuth, requireEditableByWeek, iloScheduleCtrl.updateIloSchedule);

// Criteria for Grading (Seam #5: baseline from M3 COAEP + interactive validation)
router.get('/course-criteria/:pcId/:revNum', requireAuth, requireOfferingAccess, courseCriteriaCtrl.getCourseCriteriaByPcOffering);
router.put('/course-criteria/:pcId/:revNum', requireAuth, requireEditableByOffering, courseCriteriaCtrl.updateCourseCriteriaByPcOffering);

// Course Coverage Preview (Print-ready syllabus matrix)
router.get('/course-coverage/:pcId/:revNum', requireAuth, requireOfferingAccess, courseCoverageCtrl.getCourseCoverage);

// Course Reference Summary (APA / Category grouped)
router.get('/courses/:pcId/:revNum/references', requireAuth, requireOfferingAccess, refSummaryCtrl.getReferenceSummary);

// Weekly Topics & Subtopics (Seam #4b: M2 full CRUD + Copy-on-Write + Previous Import + AI Suggest)
router.get('/topics/week-context/:weekId', requireAuth, topicCtrl.getWeekContext);
router.get('/topics/available', requireAuth, topicCtrl.getAvailableTopics);
router.get('/topics/previous/:weekId', requireAuth, topicCtrl.getPreviousTopics);
router.get('/topics/assigned/:iloId', requireAuth, topicCtrl.getAssignedTopics);
router.post('/topics/assign', requireAuth, requireEditableByWeek, topicCtrl.assignTopicsToILO);
router.post('/topics/ai-suggest', requireAuth, topicCtrl.suggestTopicsWithAI);

// Weekly TLAs & Assessments (Seam #4b: M2 full CRUD + 300-min budget)
router.get('/tlas/available', requireAuth, tlaCtrl.getAvailableTlas);
router.get('/tlas/previous/:weekId', requireAuth, tlaCtrl.getPreviousTlas);
router.get('/tlas/ilo/:iloId', requireAuth, tlaCtrl.getTlasForIlo);
router.post('/tlas/ilo/:iloId', requireAuth, requireEditableByWeek, tlaCtrl.syncTlasToIlo);
router.get('/tlas/week/:weekId', requireAuth, tlaCtrl.getTlasForIlo);
router.post('/tlas/week/:weekId', requireAuth, requireEditableByWeek, tlaCtrl.syncTlasToIlo);

// Weekly References (Seam #4c: backed by M3 Unified Reference Repository)
router.get('/ilo-references/previous/:iloId', requireAuth, iloRefCtrl.getPreviousReferences);
router.get('/ilo-references/:iloId', requireAuth, iloRefCtrl.getReferencesByILO);
router.post('/ilo-references/assign', requireAuth, requireEditableByWeek, iloRefCtrl.assignReferencesToILO);
router.delete('/ilo-references/:iloReferenceId', requireAuth, requireEditableByIloRef, iloRefCtrl.deleteILOReference);

// Revision History, Weekly Validation, Bulk Previous Import & Submission
router.get('/courses/:pcId/:revNum/weekly-validation', requireAuth, requireOfferingAccess, weeklyContentWorkflowCtrl.getWeeklyContentValidation);
router.post('/courses/:pcId/:revNum/import-previous-all-weeks', requireAuth, requireEditableByOffering, weeklyContentWorkflowCtrl.importPreviousTermAllWeeks);
router.get('/revisions/:pcId', requireAuth, requireOfferingAccess, revisionCtrl.getRevisionsByOffering);
router.post('/submit-learning-plan/:pcId/:revNum', requireAuth, requireEditableByOffering, submissionCtrl.submitLearningPlan);

/* ============================================================================
 * 4. MODULE 3: LEARNING PLAN SUBMISSIONS MANAGEMENT & APPROVAL WORKFLOW
 * ============================================================================ */
// Unified Assignments & Workflow State Machine
router.get('/assignments/waiting-on-me', requireAuth, workflowCtrl.getWaitingOnMe);
router.post('/assignments/action', requireAuth, workflowCtrl.performWorkflowAction);
router.get('/assignments', requireAuth, workflowCtrl.listAssignments);
router.get('/assignments/:pcId/workflow', requireAuth, requireOfferingAccess, workflowCtrl.getOfferingWorkflow);
router.get('/assignments/:pcId/checks', requireAuth, requireOfferingAccess, workflowCtrl.getPlanChecks);
router.get('/assignments/:pcId/submit-check', requireAuth, requireOfferingAccess, workflowCtrl.getSubmitCheck);
router.get('/plan-changes/:pcId', requireAuth, requireOfferingAccess, workflowCtrl.getPlanChanges);
// POST /api/export/pdf — the signed-in user's export page (HTML) as a PDF, by headless Chrome (utils/pdfRenderer.js)
// A failure → 503 { error, code: PDF_BROWSER_MISSING | PDF_TIMEOUT | PDF_OUT_OF_MEMORY | PDF_RENDER_ERROR }.
router.post('/export/pdf', requireAuth, express.text({ type: () => true, limit: '15mb' }), require('../utils/pdfRenderer').exportPdfHandler());
router.get('/assignments/:pcId/review-record', requireAuth, requireOfferingAccess, workflowCtrl.getReviewRecord);
router.get('/assignments/:pcId/signatures', requireAuth, requireOfferingAccess, workflowCtrl.getOfferingSignatures);
router.post('/assignments/:pcId/start-revision', requireAuth, requireRole('Program Head', 'Dean', 'VPAA', 'Instructor'), deadlineConsultCtrl.startRevision);
router.post('/assignments/:pcId/carry-over', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), deadlineConsultCtrl.carryOverOffering);
router.get('/assignments/:pcId/export-bundle', requireAuth, requireOfferingAccess, deadlineConsultCtrl.getExportBundle);
router.get('/assignments/:pcId', requireAuth, requireOfferingAccess, workflowCtrl.getOfferingWorkflow);

// Review Comments & Industry Consultant Suggestions (Unified M2 + M3)
router.get('/comments/unresolved-counts/:pcId/:revNum', requireAuth, requireOfferingAccess, commentCtrl.getUnresolvedCounts);
router.get('/comments/unresolved-counts/:pcId', requireAuth, requireOfferingAccess, commentCtrl.getUnresolvedCounts);
router.get('/comments/filter/:weekId/:type', requireAuth, commentCtrl.getCommentsByWeekAndType);
router.get('/comments/offering/:pcId', requireAuth, requireOfferingAccess, commentCtrl.getCommentsByOffering);
router.get('/comments/course/:courseCode', requireAuth, commentCtrl.getCommentsByCourseCode);
router.get('/comments/suggestions/:pcId', requireAuth, requireOfferingAccess, commentCtrl.listSuggestions);
router.post('/comments/suggestions/:pcId', requireAuth, requireRole('Industry Consultant', 'Program Head', 'Dean', 'VPAA'), requireOfferingAccess, commentCtrl.createSuggestion);
router.put('/comments/suggestions/item/:commentId', requireAuth, requireRole('Industry Consultant', 'Program Head', 'Dean', 'VPAA'), commentCtrl.updateSuggestion);
router.delete('/comments/suggestions/item/:commentId', requireAuth, requireRole('Industry Consultant', 'Program Head', 'Dean', 'VPAA'), commentCtrl.deleteComment);
router.put('/comments/update-resolution', requireAuth, commentCtrl.updateResolution);
router.post('/comments', requireAuth, requireRole('Director of Libraries', 'Program Head', 'Dean'), commentCtrl.createComment);
router.delete('/comments/:commentId', requireAuth, commentCtrl.deleteComment);

// Reference Library & Catalog (Director of Libraries + Composition Picker)
router.get('/references/types', refLibCtrl.getReferenceTypes);
router.get('/references/isbn/:isbn', requireAuth, refLibCtrl.lookupIsbn);
router.post('/references/import', requireAuth, requireRole('Director of Libraries', 'VPAA'), refLibCtrl.importReferences);
router.get('/references/health', requireAuth, refLibCtrl.getLibraryHealth);
router.post('/references/resolve-tocs', requireAuth, referenceTocCtrl.resolveCourseTocs);
router.get('/references', requireAuth, refLibCtrl.listReferences);
router.post('/references', requireAuth, refLibCtrl.createReference);
router.get('/references/:id/toc', requireAuth, referenceTocCtrl.getReferenceToc);
router.post('/references/:id/toc', requireAuth, referenceTocCtrl.saveManualToc);
router.put('/references/:id', requireAuth, refLibCtrl.updateReference);
router.patch('/references/:id/archive', requireAuth, requireRole('Director of Libraries', 'VPAA'), refLibCtrl.archiveReference);
router.delete('/references/:id', requireAuth, requireRole('Director of Libraries', 'VPAA'), refLibCtrl.deleteReference);

router.get('/course-references', requireAuth, refLibCtrl.listCourseReferences);
router.get('/course-references/tree', requireAuth, courseRefCtrl.tree);
router.get('/course-references/by-reference/:referenceId', requireAuth, courseRefCtrl.byReference);
router.get('/course-references/:courseId', requireAuth, courseRefCtrl.list);
router.post('/course-references/:courseId', requireAuth, requireRole('Director of Libraries'), courseRefCtrl.add);
router.delete('/course-references/:courseId/:referenceId', requireAuth, requireRole('Director of Libraries'), courseRefCtrl.remove);
router.post('/course-references', requireAuth, requireRole('Director of Libraries', 'Program Head', 'Instructor'), refLibCtrl.fileCourseReference);

router.get('/catalog-settings', requireAuth, refLibCtrl.getCatalogSettings);
router.put('/catalog-settings', requireAuth, requireRole('Director of Libraries', 'VPAA'), refLibCtrl.updateCatalogSettings);

router.get('/title-requests', requireAuth, refLibCtrl.listTitleRequests);
router.post('/title-requests', requireAuth, refLibCtrl.createTitleRequest);
router.put('/title-requests/:id', requireAuth, requireRole('Director of Libraries', 'VPAA'), refLibCtrl.decideTitleRequest);

// Program Documents, Front Pages, PO-PEO, Course Documents (COAEP/CO-PO) & Form Settings
// The PO / PEO table read from a spreadsheet or a scan, and the front pages checked (programOutcomeFilesController)
const poFilesCtrl = require('../controllers/submissions/programOutcomeFilesController');
router.get('/program-outcomes/template.xlsx', requireAuth, poFilesCtrl.template);
router.post('/program-outcomes/:programId/import', requireAuth, requireRole('Program Head'), express.raw({ type: () => true, limit: '6mb' }), poFilesCtrl.importProgramOutcomes);
router.post('/program-outcomes/:programId/scan', requireAuth, requireRole('Program Head'), express.raw({ type: () => true, limit: '13mb' }), poFilesCtrl.scanProgramOutcomes);
router.get('/program-outcomes/:programId/front-pages', requireAuth, poFilesCtrl.getFrontPages);
router.post('/program-outcomes/:programId/front-pages/check', requireAuth, requireRole('Program Head'), poFilesCtrl.checkFrontPages);
router.get('/program-outcomes', requireAuth, progDocCtrl.getProgramOutcomes);
router.put('/program-outcomes', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), poFilesCtrl.refuseWhenProgramLocked, progDocCtrl.saveProgramOutcomes);

router.post('/programs/:programId/front-page', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), uploadSingle('file'), poFilesCtrl.refuseWhenProgramLocked, progDocCtrl.uploadFrontPage);
router.get('/programs/:programId/front-page', requireAuth, progDocCtrl.getFrontPagePdf);
router.delete('/programs/:programId/front-page', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), poFilesCtrl.refuseWhenProgramLocked, progDocCtrl.deleteFrontPage);

// Every version of a Program Document (?pc_offering_id= or ?program_id=, optional &kind=): who uploaded it and when.
router.get('/program-documents/versions', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), async (req, res, next) => {
  try {
    const { versions } = require('../services/programDocumentPolicy');
    const pcOfferingId = Number(req.query.pc_offering_id) || null;
    const programId = Number(req.query.program_id) || null;
    if (!pcOfferingId && !programId) return res.status(400).json({ error: 'pc_offering_id or program_id is required.' });
    return res.json({ versions: await versions({ kind: req.query.kind || null, pcOfferingId, programId }) });
  } catch (err) { return next(err); }
});
// one offering's documents, under the plan access rules (?pc_offering_id= is required)
router.get('/course-documents', requireAuth, (req, res, next) => {
  if (!req.query.pc_offering_id) return res.status(400).json({ error: 'pc_offering_id is required.' });
  req.query.pcId = req.query.pc_offering_id;
  return next();
}, requireOfferingAccess, progDocCtrl.listCourseDocuments);
router.post('/course-documents', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), uploadSingle('file'), courseDocCtrl.refuseWhenLocked, progDocCtrl.saveCourseDocument);
// before /course-documents/:pcId/coaep, which would read 'export' as an offering id
router.post('/course-documents/export/coaep', requireAuth, coaepCtrl.exportCoaep);
router.get('/coaep-status', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), coaepCtrl.coaepStatus);
router.get('/coaep/:pcId', requireAuth, requireOfferingAccess, coaepCtrl.getCoaep);
// A course's uploaded COAEP / CO-PO file: Excel read into the table, PDF kept, picture or PDF scanned (courseDocumentsController)
const rawFile = express.raw({ type: () => true, limit: '11mb' });
router.get('/course-documents/template/:kind', requireAuth, courseDocCtrl.template);
router.get('/course-documents/:pcId', requireAuth, requireOfferingAccess, courseDocCtrl.info);
router.get('/course-documents/:pcId/:kind/file', requireAuth, requireOfferingAccess, courseDocCtrl.download);
router.put('/course-documents/:pcId/:kind', requireAuth, requireRole('Program Head'), rawFile, courseDocCtrl.upload);
router.delete('/course-documents/:pcId/:kind', requireAuth, requireRole('Program Head'), courseDocCtrl.remove);
router.post('/course-documents/:pcId/:kind/scan', requireAuth, requireRole('Program Head'), rawFile, courseDocCtrl.scan);
router.put('/course-documents/:pcId/:kind/scanned', requireAuth, requireRole('Program Head'), courseDocCtrl.saveScanned);
router.post('/course-documents/:pcId/coaep', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), uploadSingle('file'), courseDocCtrl.refuseWhenLocked, (req, res, next) => {
  req.body = { ...req.body, pc_offering_id: req.params.pcId, kind: 'coaep' };
  return progDocCtrl.saveCourseDocument(req, res, next);
});
router.get('/course-documents/:pcId/coaep', requireAuth, requireOfferingAccess, progDocCtrl.getCoaepByOffering);

router.get('/form-settings', requireAuth, progDocCtrl.listFormSettings);
router.put('/form-settings/:formKey', requireAuth, requireRole('VPAA', 'Dean', 'Program Head'), progDocCtrl.updateFormSetting);

// Term Deadlines, Missing Submissions & Reminders
router.get('/term-deadlines', requireAuth, deadlineConsultCtrl.listTermDeadlines);
router.post('/term-deadlines', requireAuth, requireRole('VPAA'), deadlineConsultCtrl.saveTermDeadline);
router.put('/term-deadlines', requireAuth, requireRole('VPAA'), deadlineConsultCtrl.saveTermDeadline);
router.delete('/term-deadlines/:id', requireAuth, requireRole('VPAA'), deadlineConsultCtrl.deleteTermDeadline);
router.get('/missing-submissions', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), deadlineConsultCtrl.listMissingSubmissions);
router.post('/reminders/:pcId/toggle-pause', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), requireOfferingAccess, deadlineConsultCtrl.toggleReminderPause);
router.post('/reminders/:pcId/send-now', requireAuth, requireRole('Program Head', 'Dean', 'VPAA'), requireOfferingAccess, deadlineConsultCtrl.sendReminderNow);

// Industry Consultant Signoffs on Approved Plans
router.get('/course-consultants', requireAuth, deadlineConsultCtrl.listCourseConsultants);
// The Program Head's "Industry consultant" window on a plan (controllers/submissions/courseConsultantsController.js)
const courseConsultCtrl = require('../controllers/submissions/courseConsultantsController');
router.get('/course-consultants/candidates', requireAuth, requireRole('Program Head'), courseConsultCtrl.candidates);
router.get('/course-consultants/course/:courseId', requireAuth, courseConsultCtrl.forCourse);
router.post('/course-consultants', requireAuth, requireRole('Program Head'), courseConsultCtrl.assign);
router.put('/course-consultants/:id/deactivate', requireAuth, requireRole('Program Head'), courseConsultCtrl.deactivate);
router.post('/course-consultants/signoff/:pcId', requireAuth, requireRole('Industry Consultant'), requireOfferingAccess, deadlineConsultCtrl.signoffApprovedPlan);

/* ============================================================================
 * 5. MODULE 4: TABLE OF SPECIFICATIONS (TOS) COMPOSITION & APPROVAL (ADDITIVE)
 * ============================================================================ */
router.get('/tos/courses', requireAuth, tosCourseCtrl.listCourses);
router.get('/tos/courses/:pcOfferingId', requireAuth, tosCourseCtrl.getCourse);
router.put('/tos/courses/:pcOfferingId', requireAuth, tosLockGuard, tosCourseCtrl.updateCourse);

router.get('/tos/courses/:pcOfferingId/:period/outcomes', requireAuth, tosCourseCtrl.getOutcomes);
router.put('/tos/courses/:pcOfferingId/:period/outcomes', requireAuth, tosLockGuard, tosCourseCtrl.updateOutcomes);
router.get('/tos/courses/:pcOfferingId/outcomes', requireAuth, tosCourseCtrl.getOutcomes);
router.put('/tos/courses/:pcOfferingId/outcomes', requireAuth, tosLockGuard, tosCourseCtrl.updateOutcomes);

router.get('/tos/courses/:pcOfferingId/:period/items', requireAuth, tosItemsCtrl.listItems);
router.put('/tos/courses/:pcOfferingId/:period/items', requireAuth, tosLockGuard, tosItemsCtrl.saveItems);

router.get('/tos/courses/:pcOfferingId/:period/attachments', requireAuth, tosAttachmentsCtrl.listAttachments);
router.post('/tos/courses/:pcOfferingId/:period/attachments', requireAuth, tosLockGuard, tosAttachmentsCtrl.handleTosUpload, tosAttachmentsCtrl.uploadAttachment);
router.put('/tos/courses/:pcOfferingId/:period/attachments/:id', requireAuth, tosLockGuard, tosAttachmentsCtrl.handleTosUpload, tosAttachmentsCtrl.replaceAttachment);
router.delete('/tos/courses/:pcOfferingId/:period/attachments/:id', requireAuth, tosLockGuard, tosAttachmentsCtrl.deleteAttachment);
router.get('/tos/attachments/download/:filename', requireAuth, tosAttachmentsCtrl.downloadAttachment);

router.get('/tos/courses/:pcOfferingId/:period/status', requireAuth, tosWorkflowCtrl.getStatus);
router.put('/tos/courses/:pcOfferingId/:period/status', requireAuth, tosLockGuard, tosWorkflowCtrl.updateStatus);
router.post('/tos/courses/:pcOfferingId/:period/issue-nte', requireAuth, tosWorkflowCtrl.issueNte);
// VPAA Approved TOS → Export: the APPROVED TOS as a PDF (403 not VPAA, 404 not approved). tosExportController.js
router.post('/tos/courses/:pcOfferingId/:period/export-pdf', requireAuth, requireRole('VPAA'),
  require('../controllers/tos/tosExportController').requireApprovedTos,
  express.text({ type: () => true, limit: '15mb' }),
  require('../controllers/tos/tosExportController').exportApprovedTosPdf);

router.get('/tos/courses/:pcOfferingId/:period/comments', requireAuth, tosWorkflowCtrl.listComments);
router.post('/tos/courses/:pcOfferingId/:period/comments', requireAuth, tosLockGuard, tosWorkflowCtrl.createComment);
router.patch('/tos/courses/:pcOfferingId/:period/comments/:id', requireAuth, tosLockGuard, tosWorkflowCtrl.resolveComment);
router.delete('/tos/courses/:pcOfferingId/:period/comments/:id', requireAuth, tosLockGuard, tosWorkflowCtrl.deleteComment);

router.use('/tos/ai', requireAuth, tosAiRoutes);

module.exports = router;
