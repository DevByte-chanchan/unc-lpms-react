# TOS PHASE 1 — Deep Forensic Inventory & Instructor Dashboard Audit

**Date:** 2026-11-30  
**Scope:** Read-only forensic inventory of `_ref_sources/tos-composition` (`origin/feature/tos-management` @ `b19996b`) and exact audit of `integrated-lpms`'s Instructor Dashboard & existing seed/data structures. Zero application code edited.

---

## 1. Instructor Dashboard Static TOS Section Audit (UI FREEZE CONTRACT)

### Exact Files Inspected in `integrated-lpms/`
- `client/src/modules/composition/pages/Dashboard.jsx` (92 lines)
- `client/src/modules/composition/components/MiniAssignedCourses.jsx` (438 lines)
- `client/src/modules/composition/components/MiniAssignedTOS.jsx` (132 lines)
- `server/controllers/composition/dashboardController.js` (153 lines)

### Findings on `MiniAssignedTOS.jsx`
- **Visual Layout & CSS (FROZEN — DO NOT MODIFY):**
  - Uses `../styles/Dashboard.module.sass` with identical structure to `MiniAssignedCourses.jsx`:
    - `blockCard` → `blockHeader` (`blockTitleGroup` with `<h3>Assigned TOS</h3>` + `totalBadge`, `headerActions` with `miniTermFilters` / `<PeriodSelector prominent={false} />` + `segmentedControl` for `Draft / Pending / Returned / Approved` + `goToIconBtn` `<ExternalLink />`) → `blockBody` (`miniGridContainer` → `miniCard` → `miniCardMain` → `miniCardHeader` / `miniCardTitle` / `miniCardFooter` with `miniActionBtn` or `emptyState`).
  - Past-term behavior already synced with app-wide `useTermFilter()` from `shared/period.jsx` (shows `Approved` tab only for past terms).
- **Current Static/Placeholder Gaps to Replace in Phase 4 (Data Retrieval & Links ONLY):**
  1. Hardcoded counts: `Draft: isDefaultCurrentTerm ? 1 : 0`, `Pending: 0`, `Returned: 0`, `Approved: 0`, `totalCount: isDefaultCurrentTerm ? 1 : 0`.
  2. Hardcoded single card: `BIT213L`, `2026-06-01`, `Object-Oriented Programming`.
  3. Hardcoded navigation targets: both the header `ExternalLink` button and the card `Compose` button currently call `navigate('/assigned-courses')` (Learning Plans page!).
- **Exact Phase 4 Wire-Up Plan:**
  - Keep 100% of `Dashboard.jsx` and `MiniAssignedTOS.jsx` JSX hierarchy, class names, and `Dashboard.module.sass` unchanged.
  - Fetch live TOS rows for the signed-in Instructor & selected `academic_period_id` (`usePeriod()` / `useTermFilter()`) from the new unified `/api/tos/courses?mine=1&academic_period_id=...` endpoint.
  - Compute live `Draft / Pending / Returned / Approved` tab counts (and show Locked badge/disabled state if LP is not yet approved, or display actionable `Compose` / `Update` / `View` button per status).
  - Wire header `ExternalLink` → `/instructor/assigned-tos` and card button → `/instructor/tos/:pcOfferingId` (with `examPeriod` state).

---

## 2. Existing `integrated-lpms` Data Ground Truth (Available to TOS)

Inspected `server/seeders/seedIntegratedMaster.js`, `server/seeders/hciFoundationData.js`, and `server/seeders/seedOopRevisions.js`:

| Entity in `integrated-lpms` | Exact Structure / Seeded Records | How TOS Consumes It |
|---|---|---|
| **Users & Roles** (`Users`) | `user_id=2` **Kristine San Lorenzo** (`['Program Head','Instructor']`, BSIT PH, SCIS); `user_id=5` **Edrian Lait** (`['Dean','Instructor']`, SCIS Dean); `user_id=6` **Carlos Garcia** (`['VPAA']`); `user_id=3` **Maria Santos** (`['Director of Libraries']`); `user_id=4` **Roberto Cruz** (`['Industry Consultant']`); `user_id=1` **System Superuser**. Faculty roster also includes `Juan Dela Cruz` & `Elena Reyes` (SCIS Instructors). | Replaces standalone `Login.jsx`, `constants/users.js` (`Monica Norton`, `Jake Peralta`, `Sophia Sterling`), and `nortonCourses` filter. Escalation rule checks real DB role (`Program.stakeholder_id === instructorUserId` or `User.roles.includes('Program Head')`) → routes to **Dean** instead of Program Head. |
| **Academic Periods** (`academic_periods`) | Period 1: `1st Semester SY 2025-2026` (Closed, `midterm_exam: 2025-08-22`, `final_exam: 2025-10-24`). Period 2: `1st Semester SY 2026-2027` (Active, `midterm_exam: 2026-08-21`, `final_exam: 2026-10-23`). | Replaces hardcoded `season.js` / `CURRENT_TERM` fixtures. Drives period dropdown, active term, and default Midterm/Finals TOS deadlines (alongside `TermDeadlines`). |
| **Offerings & LP Approval** (`ProgramCourseOfferings` + `CourseOfferingAssignments`) | `BIT313L` (Offering #1 Approved SY 2025-2026; Offering #2 Draft SY 2026-2027 — Kristine); `BIT213L` (Rev 1 Approved SY 2025-2026; Rev 2 **Approved** SY 2026-2027); `BIT223L` (Returned twice for Edrian Lait). | Replaces standalone `courses` table. `learningPlanApproved = Boolean(offering.approved_at)`. TOS Midterm unlocks only when `approved_at IS NOT NULL`; Finals unlocks only when Midterm TOS is `approved`. |
| **COs & ILOs (COAEP)** (`CourseOutcomes`, `IntendedLearningOutcomes`) | 4 COs per offering (`CO1`–`CO4`). `CO1` has **1 orientation ILO (`is_orientation: true`, `assessment_tool: null`) + 3 graded ILOs (`is_orientation: false`)**; `CO2`–`CO4` each have **3 graded ILOs** with `hours`, `assessment_tool`, and `20 / 30 / 50` weights. | **CRITICAL RULE:** Filter `is_orientation = false` when loading ILOs into TOS! Map `CO1`–`CO2` → Midterm TOS, `CO3`–`CO4` → Finals TOS. Hours come from `IntendedLearningOutcomes.hours` (LP), `assessment_tool` from COAEP, and `percentage` is strictly fixed `20% / 30% / 50%`. |
| **Approved LP Topics** (`Weeks`, `Subtopics`, `Topics`) | Each `CourseOutcome` owns 4 `Weeks`; each `Week` has `Subtopics` (with `is_orientation`) pointing to `Topics`. | Derive each CO's `topics` array dynamically from `Weeks` → non-orientation `Subtopics` → grouped `Topic.title` (with subtopic list), eliminating standalone `topics.js` & `course_outcomes.topics` static JSON. |
| **Form Settings** (`FormSettings`) | `GET /api/form-settings` already exists (`learning-plan`, `syllabus`, `coaep`, `co-po`, `po-peo`). | Wire TOS `formSettings.js` directly to `/api/form-settings` (and seed optional `'tos'` form key) instead of `FORM_SETTINGS_ENDPOINT = null`. |
| **Notifications** (`Notifications`) | Unified table with `recipient_user_id`, `recipient_role`, `academic_period_id`, `type`, `title`, `message`, `link`, `offering_id`, `actor_role`, `is_read`. | Emit real unified notifications on TOS `Submit`, `Resubmit`, `Return`, and `Approve`. |

---

## 3. Complete Forensic File Inventory of `_ref_sources/tos-composition`

### 3.1 Backend Files (`backend/`)

| Source File | Role / Purpose | Disposition | Integration Notes |
|---|---|---|---|
| `backend/index.js` | Standalone Express entry + `sequelize.sync({ alter: true })` | **DROP** | Merged into unified `integrated-lpms/server/server.js` + `routes/index.js` (CommonJS). |
| `backend/config/env.js` | Loads root `.env` | **DROP** | Unified server already uses `dotenv` via `server/.env`. |
| `backend/config/season.js` | Hardcoded `ACTIVE_PERIOD`, `isLocked()`, hardcoded `overdueCourses` deadline offsets | **ADAPT** | Convert to CJS service (`services/tos/tosLockService.js`); derive LP approval from `ProgramCourseOfferings.approved_at`, exam deadlines from `academic_periods` (`midterm_exam`, `final_exam`) & `TermDeadlines`, and unlock Finals once Midterm TOS is `approved`. |
| `backend/middleware/lockGuard.js` | Guards PUT/POST/DELETE against Approved/Pending/Locked TOS | **ADAPT** | Convert to CJS (`middleware/tosLockGuard.js`), keyed by `pc_offering_id` + `examPeriod`, enforcing `requireAuth` + role/ownership + LP approval + Finals-after-Midterm lock + self-approval guard. |
| `backend/models/Course.js` | Standalone `courses` table (code PK, hardcoded instructor, `instructor_is_program_head`, `learning_plan_approved`) | **DROP / REPLACE** | Replaced by `integrated-lpms`'s `Courses` + `ProgramCourseOfferings` + `CourseOfferingAssignments` + `Programs`/`Users` (plus lightweight `TosOfferings` / `TosStatuses` metadata columns like `assessment_name` per offering+period). |
| `backend/models/CourseOutcome.js` | Standalone `course_outcomes` (co, description, `total_items`, `topics`) | **REPLACE + EXTEND** | Read CO description & topics from `integrated-lpms`'s `CourseOutcomes` + `Weeks`/`Topics`/`Subtopics`; store TOS-specific `total_items` per `(pc_offering_id, co_id, exam_period)` in additive `TosOutcomeConfigs` table (or `TosStatus` / `TosIloConfigs`) so M2 `CourseOutcomes` stays untouched! |
| `backend/models/IloItem.js` | Standalone `ilo_items` (`co_id`, `description`, `hours`, `percentage`, `items`, `assessment_tool`) | **REPLACE + EXTEND** | Read `description`, `hours`, `assessment_tool` from `integrated-lpms`'s `IntendedLearningOutcomes` (`is_orientation = false`); compute fixed `20/30/50%` & store TOS-specific `items` count in additive `TosIloConfigs` (or compute/store per `(pc_offering_id, ilo_id, exam_period)`). |
| `backend/models/TosStatus.js` | `tos_statuses` (`status`, `submitted_at`, `returned_at`, `approved_at`, `return_count`, `return_dates`) | **ADAPT (NEW TABLE)** | Additive migration `TosStatuses` keyed by `(pc_offering_id, exam_period)` + `assessment_name`, `reviewer_user_id`, `reviewed_by_role`, `deadline_override`. |
| `backend/models/AssessmentItem.js` | `assessment_items` (`source: 'file'|'builder'`, `item_type`, `details_json`, `instruction`, `points`, `span`, `cognitive_level`, `attachment_id`) | **ADAPT (NEW TABLE)** | Additive migration `TosAssessmentItems` keyed by `(pc_offering_id, exam_period, ilo_id)` referencing `ProgramCourseOfferings.pc_offering_id` & `IntendedLearningOutcomes.ilo_id`. |
| `backend/models/IloAttachment.js` | `ilo_attachments` (`filename`, `filepath`, `type`, `role`, `size`) | **ADAPT (NEW TABLE)** | Additive migration `TosIloAttachments` keyed by `(pc_offering_id, exam_period, ilo_id)`; store files under `integrated-lpms/server/storage/tos-uploads/`. |
| `backend/models/Comment.js` | `comments` (TOS review comments per CO/ILO/cognitiveLevel/itemNumber/returnNumber + `resolved`) | **ADAPT (NEW TABLE)** | Additive migration `TosComments` (separate from LP `Comments` table to avoid schema collision!) keyed by `(pc_offering_id, exam_period)` + `author_user_id`, `author_role`. |
| `backend/models/AlignmentResult.js` | `alignment_results` (persisted pre-submit AI alignment checks carried over read-only to PH/Dean) | **ADAPT (NEW TABLE)** | Additive migration `TosAlignmentResults` keyed by `(pc_offering_id, exam_period, ilo_id)`. |
| `backend/routes/courses.js` | `GET /`, `GET /:code`, `PUT /:code` | **ADAPT** | Port to CJS controller mounted at `/api/tos/courses` (+ `/:pcOfferingId`). Computes live LP approval, reviewer routing (`program-head` vs `dean`), open comment counts, academic period metadata, and deadlines from unified DB. |
| `backend/routes/outcomes.js` | `GET /:code/outcomes`, `PUT /:code/outcomes` | **ADAPT** | Port to CJS mounted at `/api/tos/courses/:pcOfferingId/:period/outcomes` (or `/:pcOfferingId/outcomes?period=...`). Strictly scopes Midterm=`CO1`–`CO2`, Finals=`CO3`–`CO4`, filters out `is_orientation=true`, derives LP `hours` & `topics` + COAEP `assessment_tool` + fixed `20/30/50%`, saves only TOS `total_items` / `items` (never mutates approved LP outcomes!). |
| `backend/routes/items.js` | `GET` & `PUT /:code/:period/items` (transactional save, clientId→DB id `rubricRef` remap, Bloom's validation) | **ADAPT** | Port to CJS mounted at `/api/tos/courses/:pcOfferingId/:period/items`. Preserves 100% of Bloom's validation, `rubricRef` remapping, and comment FK detachment. |
| `backend/routes/attachments.js` | `POST/GET/PUT/DELETE /:code/:period/attachments` + `GET /download/:filename` | **ADAPT** | Port to CJS mounted at `/api/tos/courses/:pcOfferingId/:period/attachments` + `/api/tos/attachments/download/:filename`. Stores files in `server/storage/tos-uploads/`, authenticates upload/replace/delete via `requireAuth` + `tosLockGuard`. |
| `backend/routes/status.js` | `GET/PUT /:code/:period/status` (state machine, server-side submit validation, unresolved comment check, return comment requirement, history log preservation) | **ADAPT** | Port to CJS mounted at `/api/tos/courses/:pcOfferingId/:period/status`. Adds role/escalation enforcement (cannot self-approve; PH reviews non-PH instructors, Dean reviews PH instructors) + writes unified `Notifications` on Submit/Resubmit/Return/Approve. |
| `backend/routes/comments.js` | `GET/POST/PATCH/DELETE /:code/:period/comments` | **ADAPT** | Port to CJS mounted at `/api/tos/courses/:pcOfferingId/:period/comments`. Stamps real authenticated `author_user_id` & `author_role`. |
| `backend/routes/ai.js` | `POST /suggest-items`, `POST /check-alignment`, `GET /alignment-results/:code/:period`, `POST /check-tos-alignment` (1,902 lines) | **ADAPT** | Port to CJS mounted at `/api/tos/ai/*`. Keeps all Gemini calls, fallback heuristics, PDF/DOCX/XLSX parsing, and `TosAlignmentResults` persistence intact. |
| `backend/utils/assessmentTool.js` | Objective vs non-objective COAEP tool classifier | **KEEP (CJS)** | Port verbatim to CommonJS (`utils/tos/assessmentTool.js`). |
| `backend/utils/fileParser.js` | Zero-dep DOCX/XLSX/PDF/Image/TXT extractor for AI | **KEEP (CJS)** | Port verbatim to CommonJS (`utils/tos/fileParser.js`). |
| `backend/utils/pdfGenerator.js` | Zero-dep PDF 1.4 generator for seeded assessment samples | **KEEP (CJS)** | Port verbatim to CommonJS (`utils/tos/pdfGenerator.js`) for seeding realistic sample attachments on approved offerings. |
| `backend/seed.js`, `seed_new_courses.js`, `seed_builder_items.js`, `seed_comments.js`, `topics.js`, `query.mjs` | Standalone 20-course seed & scratch scripts | **DROP / REPLACE** | Replaced by clean additive TOS seeder (`server/seeders/seedTosSamples.js`) called from `seedIntegratedMaster.js`, seeding realistic TOS states on real `integrated-lpms` offerings (e.g. Approved `BIT213L` Rev 2 + Approved `BIT313L` Rev 1, plus optional SCIS sample offering for regular Instructor → PH vs PH → Dean demo). |

### 3.2 Frontend Files (`src/`)

| Source File(s) | Purpose | Disposition | Integration Notes |
|---|---|---|---|
| `src/pages/Login.jsx`, `styles/Login.module.sass`, `constants/users.js` | Standalone demo login & hardcoded `Monica Norton` / `Jake Peralta` / `Sophia Sterling` | **DROP** | Replaced by `integrated-lpms` unified Login & `useAuth()` (`AuthContext.jsx`). |
| `src/pages/Dashboard.jsx`, `ProgramHeadDashboard.jsx`, `DeanDashboard.jsx` | Standalone role dashboards | **DROP** | Instructor uses existing `modules/composition/pages/Dashboard.jsx` (UI-frozen, live `MiniAssignedTOS` data wired); Program Head & Dean use existing `integrated-lpms` home pages + unified sidebar. |
| `src/layouts/Skeleton.jsx`, `components/Header.jsx`, `components/SideNavigation.jsx`, `components/CurrentTermCard.jsx`, `styles/SkeletonA.module.sass`, `styles/HeaderA.module.sass`, `styles/SideNavigation.module.sass` | Standalone shell chrome | **DROP / REPLACE** | Replaced by `integrated-lpms` unified shells (`CoreShell` with `scope="tos"` for PH/Dean; Instructor TOS shell wrapper using shared `NavRail` + `CoreSideNavigation` + Composition `Header` with `.lpms-tos-scope`). |
| `src/data/mockTosContent.js`, `src/data/tosFixtures.js`, `services/schoolCalendar.js`, `services/termCalendar.js`, `services/periodLabel.js` | Standalone mock fixtures & calendar helpers | **DROP / AUDIT** | Replaced by live DB data + `shared/period.jsx` (`usePeriod()` / `useTermFilter()`). Audit if any export helper references `mockTosContent.js` — remove all mock fallbacks! |
| `src/pages/AssignedTOS.jsx`, `ProgramHeadTOS.jsx`, `DeanTOS.jsx`, `TOS.jsx`, `AttachmentViewerPage.jsx` | Core TOS entry pages | **ADAPT** | Transplant to `client/src/modules/tos-composition/pages/`. Wrap with unified shells (`InstructorTosLayout` / `CoreShell scope="tos"`), read real `useAuth()` role & user instead of `constants/users.js` / `sessionStorage`. |
| `src/pages/TosPreview.jsx`, `TosSummary.jsx`, `AssessmentsStep.jsx` | Editor steps & preview/summary | **KEEP / ADAPT** | Transplant to `client/src/modules/tos-composition/pages/`. Update identifiers from `courseCode` to `pcOfferingId` (while keeping `courseCode` for display/export headers) and wire `api.js` to `/api/tos/*` with auth token. |
| `src/components/TOSCoursesTable.jsx`, `ProgramHeadTOSCoursesTable.jsx`, `DeanTOSCoursesTable.jsx` | Role-scoped TOS queues (Draft/Pending/Returned/Approved/Locked, Overdue, Resubmitted, Export) | **ADAPT** | Transplant to `modules/tos-composition/components/`. Remove `nortonCourses` & `PROGRAM_HEAD`/`DEAN` constants; integrate `usePeriod()` (`PeriodSelector`) for term filtering; route links to `/instructor/tos/:pcOfferingId`, `/program-head/tos/:pcOfferingId`, `/dean/tos/:pcOfferingId`. |
| `src/components/TosSections.jsx`, `AssessmentBuilder.jsx`, `AssessmentOutput.jsx`, `AiAlignmentPanel.jsx`, `AiSuggestModal.jsx`, `AttachmentPreviewModal.jsx`, `AutoResizeTextarea.jsx`, `ConfirmModal.jsx`, `DocumentViewer.jsx`, `DocumentViewerModal.jsx` | Core TOS workflow UI (builder, uploads, AI alignment/suggest, History Log dropdown, in-app per-ILO PDF download, Export TOS Report, DOCX/PDF viewer) | **KEEP / ADAPT** | Transplant verbatim to `modules/tos-composition/components/`, updating API calls to `/api/tos/*` and auth-aware attachment URLs. Preserves 100% of verified standalone polish! |
| `src/services/api.js` | TOS frontend API client | **ADAPT** | Transplant to `modules/tos-composition/services/tosApi.js`, built on `shared/api.js` (`getStoredToken`, `credentials: 'include'`, `Authorization: Bearer ...`, `X-LPMS-Role` header) targeting `/api/tos/*`. |
| `src/utils/*` (`assessmentTool.js`, `docPageHtml.js`, `exportTos.js`, `formInfo.js`, `formSettings.js`, `localAlignment.js`, `pdfExport.js`, `sanitize.js`, `sealDataUrl.js`, `tosMath.js`, `tosPdfHtml.js`, `useDialogFocus.js`) | TOS math, PDF/DOC export, alignment helpers, focus traps | **KEEP / ADAPT** | Transplant to `modules/tos-composition/utils/`. Wire `formSettings.js` to live `/api/form-settings`, and ensure `exportTos.js` uses real `pcOfferingId` + real Instructor / Program Head / Dean names from DB (not hardcoded names!). |
| `src/styles/*.module.sass` (excluding `Login`, `HeaderA`, `SideNavigation`, `SkeletonA`, `Dashboard`) | CSS Modules for all TOS pages/components | **KEEP VERBATIM** | Transplant to `modules/tos-composition/styles/`. All are CSS Modules (`.module.sass`), zero global leaks. |
| `src/index.css` | Global base styles (flex `table`, `.filter-container`, `.search-container`, `.fill`, `.actionLink`, `.x`, `.checkbox`) | **ADAPT (SCOPED)** | Add zero-specificity `:where(.lpms-tos-scope)` block in `integrated-lpms/client/src/index.css` (without `#1a1a1a` button background). Zero impact on M1/M2/M3 scopes. |
| `src/assets/unc-seal-official.png` | Official UNC seal for exported TOS Report PDF | **KEEP** | Copy to `modules/tos-composition/assets/unc-seal-official.png`. (`unclogo.png` already exists in `client/src/assets/`.) |

---

## 4. Key Architectural & Edge-Case Findings for Phase 2 Blueprint

1. **Primary Scope Key Migration (`courseCode` → `pc_offering_id`):**
   - In standalone TOS, courses were keyed by `courseCode` (e.g., `BSCS313L`), assuming one offering per course ever.
   - In `integrated-lpms`, the same course (`BIT313L`, `BIT213L`) has **multiple offerings across semesters/revisions** (`pc_offering_id = 1` for SY 2025-2026, `pc_offering_id = 2` for SY 2026-2027).
   - Therefore, ALL new TOS database tables (`TosStatuses`, `TosOutcomeConfigs`, `TosIloConfigs`, `TosAssessmentItems`, `TosIloAttachments`, `TosComments`, `TosAlignmentResults`) MUST be keyed by **`pc_offering_id` + `exam_period`** (never raw `course_code` alone), so historical terms and current terms never collide!
2. **Orientation ILO Exclusion (`is_orientation = false`):**
   - `integrated-lpms` stores an orientation ILO (`"Cite the value and relevance of the University's and the College's VMO..."`, `is_orientation: true`, `assessment_tool: null`) under `CO1`. TOS must strictly exclude `is_orientation = true` ILOs and `is_orientation = true` subtopics so every CO maps cleanly to its 3 graded ILOs (`20% / 30% / 50%`).
3. **CSS Flex-Table Discovery:**
   - Both `composition` AND standalone `tos-composition` rely on the same flex-based `table / thead tr / tbody / tr / th / td` base rules in `index.css` for `CoursesTable`! Putting those rules inside `:where(.lpms-tos-scope)` in `integrated-lpms/client/src/index.css` guarantees 100% visual fidelity on both Instructor and `CoreShell` (PH/Dean) views without affecting M1/M2/M3.
4. **Zero Extra Backend Packages Required:**
   - `tos-composition/backend` uses zero external packages beyond what `integrated-lpms/server/package.json` already includes (`fileParser.js` uses Node's built-in `zlib`, `pdfGenerator.js` is zero-dep, Gemini calls use native Node `fetch`). Only `docx-preview` needs to be added to `integrated-lpms/client/package.json`.
5. **Regular Instructor Test Account Observation:**
   - Currently `seedIntegratedMaster.js` has 6 `Users` (`Superuser`, `Kristine San Lorenzo [PH+Instructor]`, `Maria Santos [Library]`, `Roberto Cruz [Consultant]`, `Edrian Lait [Dean+Instructor]`, `Carlos Garcia [VPAA]`), while `Juan Dela Cruz` & `Elena Reyes` exist in `Faculty` without login `Users` rows yet. In Phase 2, we will design the seeder extension cleanly (confirming whether to keep existing 6 login accounts or also give `Juan Dela Cruz` an Instructor login + approved LP offering so BOTH `Regular Instructor → Program Head` AND `Program Head Instructor (Kristine) → Dean` can be tested live!).
