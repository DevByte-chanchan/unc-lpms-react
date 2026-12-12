# TOS PHASE 0 — Safe Extraction, `integrated-lpms` Baseline & Stack Comparison

**Date:** 2026-11-30  
**Target Branch:** `integrated-lpms` (commit `a3d8226`, tracking `origin/integrated-lpms`)  
**Source Branch (Read-Only):** `origin/feature/tos-management` (commit `b19996b`)  
**Read-Only Reference Worktree:** `integrated-lpms/_ref_sources/tos-composition` (detached HEAD, untouched, to be removed cleanly in Phase 5)  
**Scope:** Read-only discovery & baseline audit (zero application code changes made in Phase 0).

---

## 1. Git & Workspace Verification

- Checked out `integrated-lpms` cleanly without altering `feature/tos-management` or any existing branch history.
- Mounted `origin/feature/tos-management` (`b19996b`) via `git worktree add --detach integrated-lpms/_ref_sources/tos-composition origin/feature/tos-management`.
- Existing workspace environment status:
  - `integrated-lpms/server/.env`: **Not present yet** (`.env.example` exists; must be provisioned locally before Phase 3 DB migration/seeding, never staged or committed).
  - `integrated-lpms/server/node_modules`: **Not installed yet** (install in Phase 3).
  - `integrated-lpms/client/node_modules`: **Not installed yet** (install in Phase 4 along with `docx-preview`).
  - MySQL 8.0 service (`127.0.0.1:3306`): Running locally.
  - Note: `.gitignore` covers `.env` and `node_modules/`. `integrated-lpms/_ref_sources/` is untracked and will never be staged; it will be removed with `git worktree remove` in Phase 5.

---

## 2. `integrated-lpms/` Baseline Architecture (Ground Truth)

### 2.1 Directory & Module Structure
- **Frontend (`integrated-lpms/client/src/`):**
  - `shared/` — Unified Login (`LoginPage.jsx`), `AuthContext.jsx` (JWT + `X-LPMS-Role` + `switchRole` + multi-role session sync), `PeriodContext` (`period.jsx`), `api.js`, `navConfig.js`, `CoreShell.jsx`, `shell/CoreSkeleton.jsx`, `shell/CoreSideNavigation.jsx`, `shell/CoreHeader.jsx`, `shell/CoreNotificationBell.jsx`, `shell/NavRail.jsx`, `shell/SignOutDialog.jsx`.
  - `modules/course-assignment/` — Module 1 (VPAA, Dean, Program Head academic periods, departments, faculty, programs, course offerings, course assignments, industry consultants, statements).
  - `modules/composition/` — Module 2 (Instructor Learning Plan Composition, `Skeleton.jsx`, `Dashboard.jsx`, `AssignedCourses.jsx`, `Syllabus.jsx`, topic/TLA/reference forms).
  - `modules/submissions/` — Module 3 (LP Submissions review queues, COAEP/CO-PO/PO-PEO program documents, Reference Library, review comments, term deadlines, consultant signoffs).
  - `modules/tos-composition/` — *[Planned in Phase 4]* Dedicated isolated namespace for all TOS Composition pages, components, services, styles, and utils.
- **Backend (`integrated-lpms/server/`):**
  - Single unified CommonJS Express 5 server (`server.js`), Umzug migrations (`migrate.js`, currently `001`–`014`), Sequelize models (`models/index.js`, `coreOrg.js`, `syllabusCore.js`, `courseAssignmentExtras.js`, `submissionsExtras.js`), modular controllers (`controllers/auth/`, `controllers/courseAssignment/`, `controllers/composition/`, `controllers/submissions/`), single route registry (`routes/index.js` mounted at `/api`), and master idempotent seeder (`seeders/seedIntegratedMaster.js`).

### 2.2 Dual-Skeleton Shell & Unified Navigation Contract
- **ONE shared sidebar component (`CoreSideNavigation.jsx`)** renders `SIDEBAR_ITEMS[activeRole]` from `client/src/shared/navConfig.js` across **both** shells:
  - **Instructor Shell:** `modules/composition/layouts/Skeleton.jsx` (`.lpms-composition-scope`, overlay hover-expand `NavRail` + `CoreSideNavigation` + Composition `Header` with role switcher & notifications).
  - **All Non-Instructor Roles** (`Program Head`, `Dean`, `VPAA`, `Director of Libraries`, `Industry Consultant`, `Superuser`): `shared/CoreShell.jsx` → `CoreSkeleton.jsx` (collapsible light rail + `CoreSideNavigation` + `CoreHeader` with role switcher, Profile/E-Signature, `CoreNotificationBell`).
- **Role Switching (`switchRole`):**
  - Already built into `AuthContext.jsx` + `POST /api/auth/switch-role` + `X-LPMS-Role` header.
  - Seeded user `Kristine San Lorenzo` (`user_id = 2`) has `roles: ['Program Head', 'Instructor']` (BSIT Program Head in SCIS).
  - Seeded user `Edrian Lait` (`user_id = 5`) has `roles: ['Dean', 'Instructor']` (SCIS Dean).
  - Program Head does **not** render TOS Composition inside the Program Head reviewer shell because dual-role users switch to `Instructor` via the built-in role switcher.

### 2.3 Critical CSS Isolation Finding
- `integrated-lpms/client/src/index.css` uses zero-specificity `:where(...)` base rules per module scope:
  - `.lpms-composition-scope`
  - `.lpms-ca-scope`
  - `.lpms-submissions-scope`
- **Important Conflict Discovered:** `:where(.lpms-composition-scope, .composition-scope) table` sets `display: flex; flex-direction: column;` (and `thead tr { display: flex; }`, `tbody { display: flex; flex-direction: column; }`).
- Because TOS uses standard HTML `<table>` layouts (`TOSComposition`, `TOSPreview`, `DocumentViewerModal`, `CoursesTable`), TOS Instructor pages must **not** inherit `.lpms-composition-scope table` flex rules. In Phase 2/4 we will design a dedicated `.lpms-tos-scope` (supported in both `CoreShell` via `scope="tos"` and an Instructor TOS layout wrapper using `NavRail` + `CoreSideNavigation` + Composition `Header` without `.lpms-composition-scope` on the TOS table container).

### 2.4 Existing Unified Database Entities Available for TOS Wiring
From `02_UNIFIED_ARCHITECTURE_AND_SCHEMA.md`, `models/index.js`, and `seedIntegratedMaster.js`:
- **Periods & Exam Dates:** `academic_periods` (`academic_period_id`, `label`, `school_year`, `semester`, `is_active`, `start_date`, `end_date`, `classes_start`, `prelim_exam`, `midterm_exam`, `semifinal_exam`, `final_exam`).
- **Deadlines:** `TermDeadlines` (`program_id`, `school_year`, `semester`, `syllabus_due`, `remind_before`, `overdue_every`, `set_by`).
- **Identity & Org:** `Users` (`user_id`, `name`, `email`, `role`, `roles`, `active_role`, `faculty_id`, e-signature columns), `Faculty`, `Departments` (`dept_id`, `code`, `name`, `dean`, `stakeholder_id`), `Programs` (`program_id`, `code`, `name`, `dept_id`, `program_head`, `program_head_id`, `stakeholder_id`).
- **Courses, Offerings & LP Approval Truth:** `Courses`, `ProgramCourseOfferings` (`pc_offering_id`, `course_id`, `program_id`, `dept_id`, `academic_period_id`, **`approved_at`**), `CourseOfferingAssignments` (`co_assign_id`, `pc_offering_id`, `stakeholder_id`, `faculty_id`, `contributors`).
- **COAEP & Learning Plan Curriculum:**
  - `CourseOutcomes` (`co_id`, `pc_offering_id`, `co_description`)
  - `IntendedLearningOutcomes` (`ilo_id`, `co_id`, `description`, `hours`, `weeks`, `assessment_tool`, COAEP weights/targets)
  - `Weeks` (`week_id`, `co_id`, `hours`), `Topics`, `Subtopics`
- **Unified Notifications:** `Notifications` (`recipient_user_id`, `recipient_role`, `type`, `title`, `message`, `link`, `offering_id`, `is_read`).

---

## 3. Side-by-Side Stack Comparison

| Dimension | `integrated-lpms/` (Target) | `_ref_sources/tos-composition/` (Source) | Integration Action |
|---|---|---|---|
| **Backend Module System** | **CommonJS** (no `"type": "module"`) | ESM (`"type": "module"`) | Port all TOS backend models, services, controllers, routes, and migrations to **CommonJS** (`require` / `module.exports`). |
| **Backend Runtime / Port** | Express `5.2.1`, Port `5000`, `/api` | Express `5.2.1`, Port `3001`, `/api` | Mount TOS routes on unified Express server at port `5000` under `/api/tos/*` (zero route collisions). |
| **ORM & Migrations** | Sequelize `6.37.8`, `mysql2` `3.22.6`, Umzug `3.8.2` (`001`–`014`) | Sequelize `6.37.8`, `mysql2` `3.22.3`, raw `sync()` / scripts | Author additive Umzug migrations (`015_+`) in `server/migrations/`; never use `sync({ force: true })`. |
| **Database** | MySQL 8.0 (`unc_lpms_integrated`) | MySQL 8.0 (`unc_lpms_tos`) | Single unified database `unc_lpms_integrated`; additive TOS tables referencing `ProgramCourseOfferings`, `Users`, `AcademicPeriod`, `IntendedLearningOutcomes`. |
| **Backend Dependencies** | Already has `@google/genai`, `multer`, `pdfjs-dist`, `xlsx`, `exceljs`, `bcryptjs`, `jsonwebtoken`, `helmet`, `cors`, `cookie-parser`, `dotenv`, `umzug`, `sequelize`, `mysql2` | `@google/genai`, `multer`, `pdfjs-dist`, `mammoth` (verify in Phase 1), `express`, `sequelize`, `mysql2`, `cors`, `dotenv` | Verify exact backend-only packages (e.g. `mammoth` if used for `.docx` AI text extraction) in Phase 1; install only missing packages. |
| **Frontend Build / Port** | Vite `7.1.7`, React `19.1.1`, React Router `7.9.6`, Sass `1.93.2`, Port `5173` (proxies `/api` → `:5000`) | Vite `7.1.7`, React `19.1.1`, React Router `7.9.6`, Sass `1.93.2`, Port `5173` | Identical versions! Zero React/Vite/Router version mismatch. |
| **Frontend Dependencies** | Already has `html2canvas`, `jspdf`, `lucide-react`, `pdf-lib`, `pdfjs-dist`, `react-feather`, `react-router-dom`, `xlsx` | Same + **`docx-preview` (`^0.4.1`)** | Install `docx-preview` in `integrated-lpms/client/` in Phase 4. |
| **Fonts** | Google Fonts: `Poppins` + `Manrope` (`client/index.html`) | `Poppins` / system sans | Already covered in `client/index.html`. |
| **AI Env Vars** | `.env.example` already defines `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_PROVIDER_ORDER` | `GEMINI_API_KEY`, `GEMINI_MODEL` | Reuse existing `GEMINI_API_KEY` env contract in `server/.env`. |

---

## 4. User-Confirmed Domain & Integration Rules (Locked for Phases 1–5)

1. **Strict 2-TOS-Per-Semester CO Rule:**
   - **Midterm TOS:** Strictly `CO1`–`CO2`.
   - **Finals TOS:** Strictly `CO3`–`CO4`.
   - Midterm comes first; **Finals TOS remains locked until Midterm TOS is approved**.
2. **Learning Plan Approval Lock:**
   - TOS composition for a course offering stays **locked** until its Learning Plan is approved (`ProgramCourseOfferings.approved_at IS NOT NULL`).
3. **Cross-Module Data Derivation (No Standalone Hardcoded Seeds):**
   - **Users, Login, Role Switcher, Departments, Programs, Courses, Offerings, Assignments:** Derived from `integrated-lpms` unified tables (`Users`, `Faculty`, `Departments`, `Programs`, `Courses`, `ProgramCourseOfferings`, `CourseOfferingAssignments`). Remove standalone `Login.jsx`, hardcoded `users.js` names, `nortonCourses`, and standalone 20-course seed.
   - **COs, ILOs & Assessment Type/Tool:** Derived from COAEP (`CourseOutcomes`, `IntendedLearningOutcomes`).
   - **Hours & Topics:** Derived from the **approved Learning Plan** (`Weeks`, `Topics`, `Subtopics`).
   - **ILO Percentage Weighting:** **Fixed 20% / 30% / 50%** split remains enforced.
   - **Semester, School Year, Term & Deadlines:** Derived from `academic_periods` / `TermDeadlines` / calendar dates.
4. **Approval Workflow & Escalation:**
   - Regular Instructor → **Program Head**
   - Instructor who is ALSO a Program Head (e.g., `Kristine San Lorenzo`) → **Dean** (and blocked/hidden from self-approval in PH queue).
   - **VPAA** (receives approved TOS) → **Explicitly deferred to last** per user request.
5. **Unified Notifications:**
   - TOS workflow events (`Submit`, `Resubmit`, `Return`, `Approve`) write into `integrated-lpms`'s unified `Notifications` table so they appear in `CoreNotificationBell` / Instructor `NotificationBell`.
6. **AI Features Preserved:**
   - Keep Gemini `Suggest with AI`, `Check Alignment`, and persisted pre-submission alignment checks carried over read-only to Program Head & Dean (zero extra Gemini token calls on reviewer screens).
7. **Instructor Dashboard UI Freeze:**
   - Existing `modules/composition/pages/Dashboard.jsx` visual layout & CSS remain **100% untouched**; only the static Assigned TOS section is wired to live database retrieval & TOS navigation links in Phase 4.
