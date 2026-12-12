# TOS PHASE 2 — Unified Integration Blueprint (Schema, API, Cross-Module Wiring & UI)

**Date:** 2026-11-30  
**Scope:** Read-only architecture and integration blueprint for Phases 3–5. Zero application code edited in Phase 2.  
**Upstream Status Verified:** `integrated-lpms` is up to date with `origin/integrated-lpms` at `a3d8226` (no unseen upstream commits).

---

## 1. Additive Database Schema Blueprint (Migration `015_create_tos_tables.js`)

All TOS tables are **100% additive** (zero destructive edits to `001`–`014` tables), use `INTEGER.UNSIGNED` foreign keys matching `integrated-lpms`, and are scoped by **`(pc_offering_id, exam_period)`** so historical and active academic terms never collide.

### New Tables (`server/models/tosExtras.js`, wired into `server/models/index.js`)

1. **`TosStatuses`** (1 row per `(pc_offering_id, exam_period)`):
   - `id` (`INT UNSIGNED PK AUTO_INCREMENT`)
   - `pc_offering_id` (`INT UNSIGNED NOT NULL`, FK → `ProgramCourseOfferings.pc_offering_id` ON DELETE CASCADE)
   - `exam_period` (`ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm'`)
   - `assessment_name` (`VARCHAR(150) NOT NULL DEFAULT ''`) — editable assessment title on TOS Composition
   - `status` (`ENUM('draft', 'pending', 'approved', 'returned') NOT NULL DEFAULT 'draft'`)
   - `submitted_at` (`DATETIME NULL`), `returned_at` (`DATETIME NULL`), `approved_at` (`DATETIME NULL`)
   - `return_count` (`INT NOT NULL DEFAULT 0`), `return_dates` (`TEXT NOT NULL DEFAULT '[]'`)
   - `submitted_by_user_id` (`INT UNSIGNED NULL`), `reviewed_by_user_id` (`INT UNSIGNED NULL`), `reviewed_by_role` (`VARCHAR(30) NULL`), `reviewed_by_name` (`VARCHAR(150) NULL`)
   - `deadline_override` (`DATETIME NULL`) — optional override; default deadline derived dynamically from `academic_periods` (`midterm_exam` / `final_exam`) or `TermDeadlines`
   - `createdAt`, `updatedAt`
   - **Unique Index:** `uq_tos_statuses_offering_period (pc_offering_id, exam_period)`

2. **`TosOutcomeConfigs`** (stores TOS-only `total_items` per CO without mutating M2 `CourseOutcomes`):
   - `id` (`INT UNSIGNED PK AUTO_INCREMENT`)
   - `pc_offering_id` (`INT UNSIGNED NOT NULL`, FK → `ProgramCourseOfferings.pc_offering_id` ON DELETE CASCADE)
   - `co_id` (`INT UNSIGNED NOT NULL`, FK → `CourseOutcomes.co_id` ON DELETE CASCADE)
   - `exam_period` (`ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm'`)
   - `total_items` (`INT NOT NULL DEFAULT 0`)
   - `createdAt`, `updatedAt`
   - **Unique Index:** `uq_tos_outcome_cfg (pc_offering_id, co_id, exam_period)`

3. **`TosIloConfigs`** (stores TOS-only `items` allocation per ILO without mutating M2 `IntendedLearningOutcomes`):
   - `id` (`INT UNSIGNED PK AUTO_INCREMENT`)
   - `pc_offering_id` (`INT UNSIGNED NOT NULL`, FK → `ProgramCourseOfferings.pc_offering_id` ON DELETE CASCADE)
   - `ilo_id` (`INT UNSIGNED NOT NULL`, FK → `IntendedLearningOutcomes.ilo_id` ON DELETE CASCADE)
   - `exam_period` (`ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm'`)
   - `items` (`INT NOT NULL DEFAULT 0`)
   - `createdAt`, `updatedAt`
   - **Unique Index:** `uq_tos_ilo_cfg (pc_offering_id, ilo_id, exam_period)`

4. **`TosIloAttachments`** (uploaded assessment/rubric/instruction files):
   - `id` (`INT UNSIGNED PK AUTO_INCREMENT`)
   - `pc_offering_id` (`INT UNSIGNED NOT NULL`, FK → `ProgramCourseOfferings.pc_offering_id` ON DELETE CASCADE)
   - `exam_period` (`ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm'`)
   - `ilo_id` (`INT UNSIGNED NOT NULL`, FK → `IntendedLearningOutcomes.ilo_id` ON DELETE CASCADE)
   - `filename` (`VARCHAR(255) NOT NULL`), `filepath` (`VARCHAR(255) NOT NULL`)
   - `type` (`ENUM('objective', 'non-objective') NOT NULL DEFAULT 'objective'`)
   - `role` (`VARCHAR(32) NOT NULL DEFAULT 'assessment'`) — `'assessment' | 'task_instructions' | 'task_rubric'`
   - `size` (`INT NOT NULL DEFAULT 0`)
   - `uploaded_by_user_id` (`INT UNSIGNED NULL`)
   - `createdAt`, `updatedAt`
   - Disk storage path: `integrated-lpms/server/storage/tos-uploads/`

5. **`TosAssessmentItems`** (uploaded file point rows + in-app builder items):
   - `id` (`INT UNSIGNED PK AUTO_INCREMENT`)
   - `pc_offering_id` (`INT UNSIGNED NOT NULL`, FK → `ProgramCourseOfferings.pc_offering_id` ON DELETE CASCADE)
   - `exam_period` (`ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm'`)
   - `ilo_id` (`INT UNSIGNED NULL`, FK → `IntendedLearningOutcomes.ilo_id` ON DELETE SET NULL)
   - `attachment_id` (`INT UNSIGNED NULL`, FK → `TosIloAttachments.id` ON DELETE CASCADE)
   - `source` (`ENUM('file', 'builder') NOT NULL DEFAULT 'file'`)
   - `item_type` (`VARCHAR(40) NULL`), `details_json` (`LONGTEXT NULL`)
   - `instruction` (`TEXT NOT NULL`), `points` (`INT NOT NULL DEFAULT 0`), `span` (`INT NOT NULL DEFAULT 1`)
   - `cognitive_level` (`ENUM('Remembering','Understanding','Applying','Analyzing','Evaluating','Creating') NOT NULL`)
   - `createdAt`, `updatedAt`

6. **`TosComments`** (isolated from M2/M3 LP `Comments` table so zero column/FK collisions occur):
   - `id` (`INT UNSIGNED PK AUTO_INCREMENT`)
   - `pc_offering_id` (`INT UNSIGNED NOT NULL`, FK → `ProgramCourseOfferings.pc_offering_id` ON DELETE CASCADE)
   - `exam_period` (`ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm'`)
   - `co_id` (`INT UNSIGNED NULL`), `assessment_item_id` (`INT UNSIGNED NULL`)
   - `co` (`VARCHAR(20) DEFAULT ''`), `ilo` (`VARCHAR(20) DEFAULT ''`)
   - `cognitive_level` (`VARCHAR(50) DEFAULT ''`), `item_number` (`VARCHAR(20) DEFAULT ''`), `type` (`VARCHAR(50) DEFAULT ''`)
   - `body` (`TEXT NOT NULL`), `resolved` (`BOOLEAN NOT NULL DEFAULT FALSE`), `return_number` (`INT NOT NULL DEFAULT 0`)
   - `author_user_id` (`INT UNSIGNED NULL`), `author_name` (`VARCHAR(150) NULL`), `author_role` (`VARCHAR(30) NULL`)
   - `createdAt`, `updatedAt`

7. **`TosAlignmentResults`** (persisted pre-submit AI alignment checks carried over read-only to PH/Dean):
   - `id` (`INT UNSIGNED PK AUTO_INCREMENT`)
   - `pc_offering_id` (`INT UNSIGNED NOT NULL`, FK → `ProgramCourseOfferings.pc_offering_id` ON DELETE CASCADE)
   - `exam_period` (`ENUM('Midterm', 'Finals') NOT NULL DEFAULT 'Midterm'`)
   - `ilo_id` (`INT UNSIGNED NOT NULL`)
   - `scope` (`VARCHAR(20) NOT NULL DEFAULT 'ilo'`)
   - `attachment_id` (`INT UNSIGNED NULL`)
   - `content_hash` (`VARCHAR(64) NOT NULL DEFAULT ''`)
   - `overall_status` (`VARCHAR(20) NOT NULL DEFAULT 'aligned'`)
   - `result_json` (`LONGTEXT NOT NULL`)
   - `createdAt`, `updatedAt`

---

## 2. Cross-Module Data Derivation & Business Rules Contract

| TOS Concept | Authoritative `integrated-lpms` Source | Exact Derivation Logic |
|---|---|---|
| **COs & Period Partitioning** | `CourseOutcomes` (ordered by `co_id ASC` for `pc_offering_id`) | Assign canonical codes `CO1`, `CO2`, `CO3`, `CO4`. **Strict rule:** `Midterm` = `CO1`–`CO2` ONLY; `Finals` = `CO3`–`CO4` ONLY (2 TOS per semester, Midterm first). |
| **ILOs & Assessment Tool** | `IntendedLearningOutcomes` WHERE `co_id IN (...)` AND **`is_orientation = false`** (ordered by `ilo_id ASC`) | Each CO yields its 3 graded ILOs (`ILO1`, `ILO2`, `ILO3`). `description` and `assessment_tool` come directly from COAEP (`IntendedLearningOutcomes`). |
| **Hours & Fixed 20/30/50% Split** | `IntendedLearningOutcomes.hours` (from LP) | `hours` pulled live from LP (`IntendedLearningOutcomes.hours`, fallback to `Weeks.hours` average if null). `percentage` is **strictly fixed at `[20, 30, 50]`** for ILO1/ILO2/ILO3. `items` = `TosIloConfigs.items` (or computed via `Math.round(total_items * pct / 100)` with remainder adjustment). |
| **Approved LP Topics** | `Weeks` (`co_id`) → `Subtopics` (`is_orientation = false`) → `Topics` | For each `co_id`, collect distinct non-orientation `Topics` with their ordered `Subtopics` titles, formatted cleanly for TOS topics column & AI alignment prompts. |
| **LP Approval Lock** | `ProgramCourseOfferings.approved_at` | `learningPlanApproved = Boolean(offering.approved_at)`. If `false`, **both** Midterm & Finals TOS are locked (`Locked: Learning Plan not approved`). |
| **Finals Sequential Lock** | `TosStatuses` (`exam_period = 'Midterm'`) | `midtermApproved = midtermStatus?.status === 'approved'`. If `false`, Finals TOS is locked (`Locked: Midterm TOS must be approved first`). Once Midterm TOS is approved (and LP is approved), Finals TOS unlocks! |
| **Semester, School Year & Deadlines** | `academic_periods` (`midterm_exam`, `final_exam`, `school_year`, `semester`, `status`) + `TermDeadlines` | Default Midterm TOS deadline = `midterm_exam` minus 7 days (or `midterm_exam` date if unset); Default Finals TOS deadline = `final_exam` minus 7 days (overridable via `TosStatuses.deadline_override`). Closed/past `academic_periods` are automatically read-only (`isCurrentTermActive === false`). |
| **Instructor Ownership** | `CourseOfferingAssignments` (`stakeholder_id`, `faculty_id`, `faculty_name`, `contributors`) | An Instructor sees offerings assigned to them (`stakeholder_id = req.user.user_id` OR `faculty_id = req.user.facultyId`) for the selected `academic_period_id`. |
| **PH vs Dean Escalation & Self-Approval Block** | `reviewScope.js` (`headsOfProgram`, `deanOfDepartment`) + `Users.roles` | Determine `instructorIsProgramHead`: `true` if the offering's Lead Instructor is listed in `headsOfProgram(offering.program_id)` OR has `'Program Head'` in `User.roles`.<br>• `instructorIsProgramHead === false` → `reviewerRole = 'program-head'` (Program Head of that program reviews).<br>• `instructorIsProgramHead === true` → `reviewerRole = 'dean'` (Dean of `offering.dept_id` reviews; hidden from Program Head queue).<br>• Backend enforces **strict self-approval block**: `req.user.user_id !== instructorUserId` on `approved` / `returned` / comment creation. |
| **Unified Notifications** | `server/services/notifyService.js` (`createNotification`, `notifyResponsible`) | • **Submit / Resubmit (Instructor → Reviewer):** `notifyResponsible(reviewerRole === 'dean' ? 'Dean' : 'Program Head', offering, { type: 'workflow', title: 'TOS Submitted / Resubmitted: <CODE> (<Period>)', link: '/<role>/tos/<pcOfferingId>?period=<Period>', offeringId, academicPeriodId })`.<br>• **Return (Reviewer → Instructor):** `createNotification({ recipientUserId: instructorUserId, recipientRole: 'Instructor', type: 'returned', title: 'TOS Returned: <CODE> (<Period>)', link: '/instructor/tos/<pcOfferingId>?period=<Period>', ... })`.<br>• **Approve (Reviewer → Instructor):** `createNotification({ recipientUserId: instructorUserId, recipientRole: 'Instructor', type: 'approved', title: 'TOS Approved: <CODE> (<Period>)', link: '/instructor/tos/<pcOfferingId>?period=<Period>', ... })`. |
| **Export Form Info & Signatories** | `FormSettings` (`GET /api/form-settings`) + `Users` / `Programs` / `Departments` | Wire `formSettings.js` to `/api/form-settings` (seed `form_key: 'tos'` in `FormSettings`: `UNC-FM-VPAA-06` or fallback defaults). Populate Export PDF Prepared By / Reviewed By / Approved By from real DB Instructor, Program Head (`Program.program_head`), and Dean (`Department.dean`) names — zero hardcoded names! |

---

## 3. Backend API Contract (CommonJS, Mounted under `/api/tos/*`)

All routes registered in `integrated-lpms/server/routes/index.js` behind `requireAuth` (except attachment download which verifies either cookie/Bearer token or `?token=` for `<iframe>`/`window.open` preview tabs!).

| Endpoint | Methods | Access / Guard | Purpose |
|---|---|---|---|
| `/api/tos/courses` | `GET` | `requireAuth` | Lists offerings with TOS Midterm & Finals status, lock states, deadlines, open comment counts, LP approval flag, and `reviewerRole`. Query params: `?academic_period_id=`, `?scope=instructor\|program-head\|dean`. Scoped cleanly by `req.user` + `reviewScope`. |
| `/api/tos/courses/:pcOfferingId` | `GET`, `PUT` | `requireAuth` (+ `tosLockGuard` on `PUT`) | Fetch single offering's full TOS metadata (course, program, dept, instructor, PH name, Dean name, Midterm/Finals status, locks, deadlines) or update `assessmentName` for a period. |
| `/api/tos/courses/:pcOfferingId/:period/outcomes` | `GET`, `PUT` | `requireAuth` (+ `tosLockGuard` on `PUT`) | `GET`: returns period-scoped COs (`CO1–CO2` for Midterm, `CO3–CO4` for Finals), non-orientation ILOs, LP hours, LP topics, COAEP `assessment_tool`, fixed `20/30/50%`, and saved `TosOutcomeConfigs.total_items` / `TosIloConfigs.items`. `PUT`: updates only `TosOutcomeConfigs.total_items` and `TosIloConfigs.items`. |
| `/api/tos/courses/:pcOfferingId/:period/items` | `GET`, `PUT` | `requireAuth` (+ `tosLockGuard` on `PUT`) | Fetch & atomically sync `TosAssessmentItems` (file rows + in-app builder items, Bloom's validation, `rubricRef` ID remapping, comment FK detachment). |
| `/api/tos/courses/:pcOfferingId/:period/attachments` | `GET`, `POST` | `requireAuth` (+ `tosLockGuard` on `POST`) | List & upload ILO attachments (`assessment`, `task_instructions`, `task_rubric`) into `server/storage/tos-uploads/`. |
| `/api/tos/courses/:pcOfferingId/:period/attachments/:id` | `PUT`, `DELETE` | `requireAuth` + `tosLockGuard` | Replace file in-place (preserving `attachment_id` & invalidating stale alignment check) or delete file + linked file point rows. |
| `/api/tos/attachments/download/:filename` | `GET` | `requireAuth` (supports cookie, `Authorization`, or `?token=`) | Stream inline (`?inline=1`) or download original filename. |
| `/api/tos/courses/:pcOfferingId/:period/status` | `GET`, `PUT` | `requireAuth` + `tosLockGuard` | State transitions (`draft→pending`, `pending→returned|approved`, `returned→pending`), full server-side submit validation, role/escalation/no-self-approval check, unified `Notifications` dispatch. |
| `/api/tos/courses/:pcOfferingId/:period/comments` | `GET`, `POST` | `requireAuth` (+ `tosLockGuard` on `POST`) | Fetch & create reviewer comments (only while `pending`, stamped with real `author_user_id`, `author_name`, `author_role`). |
| `/api/tos/courses/:pcOfferingId/:period/comments/:id` | `PATCH`, `DELETE` | `requireAuth` + `tosLockGuard` | Resolve comment (Instructor only while `returned`) or delete comment (Reviewer only while `pending`). |
| `/api/tos/ai/suggest-items` | `POST` | `requireAuth` | Gemini AI item/task suggestion (falls back cleanly if key unavailable). |
| `/api/tos/ai/check-alignment` | `POST` | `requireAuth` | Gemini AI per-ILO/per-file alignment check, persisted to `TosAlignmentResults`. |
| `/api/tos/ai/check-tos-alignment` | `POST` | `requireAuth` | Pre-submit full-TOS alignment check, persisted to `TosAlignmentResults` so PH/Dean view read-only without extra Gemini token calls. |
| `/api/tos/ai/alignment-results/:pcOfferingId/:period` | `GET` | `requireAuth` | Fetch latest persisted alignment checks for both Instructor and PH/Dean read-only carryover. |

---

## 4. Unified Routing, Navigation & CSS Isolation Blueprint

### 4.1 Badge-Free Combined Sidebar (`client/src/shared/navConfig.js`)
Add icon `table` (`Table2` / `ClipboardCheck` from `lucide-react`) to `CoreSideNavigation.jsx` and add **one clean item per role** (ZERO artificial module headers or badges):

- **`Instructor`:**
  1. `Dashboard` → `/instructor/dashboard`
  2. `Learning Plans` → `/instructor/assigned-courses`
  3. **`Table of Specifications`** → `/instructor/assigned-tos` (`matchPaths: ['/instructor/assigned-tos', '/instructor/tos']`)
- **`Program Head`:**
  1. `Course Offerings` → `/program-head/course-offerings`
  2. `Course Assignment` → `/program-head/course-assignments`
  3. `Industry Consultants` → `/program-head/industry-consultants`
  4. `Program Documents` → `/program-head/program-documents`
  5. `Learning Plan Approval` → `/program-head/learning-plans`
  6. **`TOS Approval`** → `/program-head/tos` (`matchPaths: ['/program-head/tos']`)
- **`Dean`:**
  1. `Faculty` → `/dean/faculty`
  2. `Programs` → `/dean/programs`
  3. `Vision & Mission` → `/dean/vision-mission`
  4. `Learning Plan Approval` → `/dean/learning-plans`
  5. **`TOS Approval`** → `/dean/tos` (`matchPaths: ['/dean/tos']`)
  6. `User Accounts` → `/dean/user-accounts`
- **`VPAA`:** Unchanged in this integration pass (VPAA TOS view explicitly deferred to last per user request).

### 4.2 Unified Routes (`client/src/App.jsx`)
- `/instructor/assigned-tos` → `RequireRole(['Instructor'])` → `AssignedTOS` (wrapped in `InstructorTosLayout` using shared `NavRail` + `CoreSideNavigation` + Composition `Header` + `.lpms-tos-scope`)
- `/instructor/tos/:pcOfferingId` → `RequireRole(['Instructor'])` → `TosWorkspacePage role="instructor"`
- `/program-head/tos` → `RequireRole(['Program Head'])` → `ProgramHeadTOS` (wrapped in `CoreShell scope="tos"`)
- `/program-head/tos/:pcOfferingId` → `RequireRole(['Program Head'])` → `TosWorkspacePage role="program-head"` (wrapped in `CoreShell scope="tos"`)
- `/dean/tos` → `RequireRole(['Dean'])` → `DeanTOS` (wrapped in `CoreShell scope="tos"`)
- `/dean/tos/:pcOfferingId` → `RequireRole(['Dean'])` → `TosWorkspacePage role="dean"` (wrapped in `CoreShell scope="tos"`)
- `/tos/preview-attachment` → `RequireRole` → `AttachmentViewerPage` (standalone full-viewport viewer for new-tab previews)

### 4.3 CSS Isolation (`.lpms-tos-scope`)
- Extend `CoreShell.jsx` to map `scope === 'tos'` → `'lpms-tos-scope'`.
- Create `modules/tos-composition/layouts/InstructorTosLayout.jsx` mirroring `modules/composition/layouts/Skeleton.jsx` (shared `NavRail` + `CoreSideNavigation` + Composition `Header`) with `.lpms-tos-scope` on the root wrapper instead of `.lpms-composition-scope`.
- Add zero-specificity `:where(.lpms-tos-scope)` base rules to `client/src/index.css` matching standalone `tos-composition/src/index.css` (flex-table rules, `.filter-container`, `.search-container`, `.fill`, `.actionLink`, `.x`, `.checkbox`) with transparent button defaults so M1/M2/M3 are 100% untouched and TOS renders with 100% visual fidelity.

---

## 5. Additive Seeder Extension Plan (`server/seeders/seedTosSamples.js`)

Called at the end of `seedIntegratedMaster.js` (idempotent — skips if `TosStatuses` already populated):
1. **Seed `FormSetting` row** for `form_key: 'tos'` (`UNC-FM-VPAA-06`, rev `01`, `June 2026`).
2. **Existing Approved Offerings (Kristine San Lorenzo, PH + Instructor → Escalates to Dean Edrian Lait):**
   - `BIT313L` Offering #1 (SY 2025-2026, Approved LP) → Seed **Approved Midterm TOS** (with real generated PDF attachments, in-app items, 1 past return round with resolved comments for History Log, approved by **Dean Edrian Lait**).
   - `BIT213L` Rev 1 (SY 2025-2026, Approved LP) → Seed **Approved Midterm TOS** (approved by **Dean Edrian Lait**).
   - `BIT213L` Rev 2 (SY 2026-2027 Active, **Approved LP**) → Seed **Draft Midterm TOS** (unlocked, ready for Kristine to compose, test AI, submit → escalates directly to **Dean Edrian Lait**!).
   - `BIT313L` Offering #2 (SY 2026-2027 Active, Draft LP) → No unlock; appears cleanly as **Locked (Learning Plan not approved)**!
3. **Regular Instructor → Program Head Test Case (Additive, Non-Destructive):**
   - Link a login `Users` account for already-seeded SCIS faculty member **`Juan Dela Cruz`** (`juan.delacruz@unc.edu.ph` / `12345678`, `roles: ['Instructor']`, `faculty_id: 4`).
   - Add 1 approved SCIS offering in SY 2026-2027 for already-seeded course **`BIT205 — Data Structures and Algorithms`** (`course_id = 7`, `program_id = 1`, `dept_id = 3`, `approved_at = 2026-06-10`, 4 COs, 12 graded ILOs + 1 orientation ILO, approved LP weeks/topics) assigned to **`Juan Dela Cruz`**.
   - Seed its Midterm TOS as **Pending** (complete with realistic file + in-app items + saved pre-submission AI alignment check) so **Program Head Kristine San Lorenzo** immediately has a live regular-instructor TOS in her Pending review queue (and **Juan Dela Cruz** can log in as a regular Instructor to test Returned/Draft/Approved flows!).

---

## 6. Execution Risk Checklist (Phases 3–5)
- **Local Environment Provisioning (Start of Phase 3):** `integrated-lpms/server/.env` does not exist yet on disk (`server/.env.example` does). Before running migrations/seeds, we will create `integrated-lpms/server/.env` locally (reusing existing MySQL credentials & `GEMINI_API_KEY` from local setup without ever logging secrets or committing `.env`) and run `npm install` in `server/` (and in `client/` + `docx-preview` in Phase 4).
- **Zero M1/M2/M3 Regressions:** Existing `ProgramCourseOfferings`, `CourseOutcomes`, `IntendedLearningOutcomes`, `Comments`, `Dashboard.jsx` layout, and all M1/M2/M3 routes remain completely untouched.
