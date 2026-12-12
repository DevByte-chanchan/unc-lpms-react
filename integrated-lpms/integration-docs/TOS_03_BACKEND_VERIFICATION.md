# TOS PHASE 3 — Backend Integration & Verification Report

**Date:** 2026-11-30  
**Scope:** Additive CommonJS TOS backend integration into `integrated-lpms/server/`, Umzug migration `015`, idempotent seeder extension, and live API verification (with zero regressions to M1/M2/M3).

---

## 1. Files Created & Updated (`integrated-lpms/server/`)

### Additive Migration & Models
- `migrations/015_create_tos_tables.js` — Creates 7 isolated tables (`TosStatuses`, `TosOutcomeConfigs`, `TosIloConfigs`, `TosIloAttachments`, `TosAssessmentItems`, `TosComments`, `TosAlignmentResults`) keyed by `(pc_offering_id, exam_period)`. Zero edits to migrations `001`–`014`.
- `models/tosExtras.js` — CommonJS Sequelize definitions for all 7 TOS models.
- `models/index.js` — Registered `tosExtras` and additive associations with `ProgramCourseOffering`, `CourseOutcome`, and `IntendedLearningOutcome`.

### Services, Middleware, Utils, Controllers & Routes (100% CommonJS)
- `utils/tos/assessmentTool.js` — COAEP tool classifier (objective / rubric / mixed).
- `utils/tos/fileParser.js` — Zero-dependency DOCX/XLSX/PDF/Image/TXT extractor for AI inspection.
- `utils/tos/pdfGenerator.js` — Zero-dependency PDF 1.4 generator for seeded assessment documents.
- `services/tos/tosService.js` — Unified cross-module derivation service:
  - Strict CO split: `Midterm` = `CO1`–`CO2`, `Finals` = `CO3`–`CO4`.
  - Excludes `is_orientation = true` ILOs and subtopics.
  - Derives LP `hours` & `topics` from `IntendedLearningOutcomes`, `Weeks`, `Subtopics`, `Topics`; derives `assessmentTool` from COAEP; enforces fixed `[20, 30, 50]` ILO percentages.
  - Enforces LP approval lock (`ProgramCourseOfferings.approved_at IS NOT NULL`) and Finals sequential lock (`midtermStatus === 'approved'`).
  - Derives default Midterm/Finals TOS deadlines from `academic_periods` (`midterm_exam`, `final_exam`).
  - Resolves Program Head vs Dean escalation via `utils/reviewScope.js` (`headsOfProgram`, `deanOfDepartment`).
- `middleware/tosLockGuard.js` — Protects all mutating TOS routes against closed terms, unapproved LP, locked Finals, approved TOS, and pending TOS edits.
- `controllers/tos/tosCourseController.js` — `/api/tos/courses`, `/:pcOfferingId`, `/:pcOfferingId/:period/outcomes`.
- `controllers/tos/tosItemsController.js` — Transactional `/api/tos/courses/:pcOfferingId/:period/items` sync (Bloom's validation, `rubricRef` ID remapping, comment FK detachment).
- `controllers/tos/tosAttachmentsController.js` — Upload/list/replace/delete/authenticated inline & download stream stored in `server/storage/tos-uploads/`.
- `controllers/tos/tosWorkflowController.js` — State machine (`draft→pending`, `pending→returned|approved`, `returned→pending`), full server-side submit validation, strict self-approval block, comment CRUD with authenticated author stamping, and unified `Notifications` dispatch via `services/notifyService.js`.
- `routes/tosAiRoutes.js` — Full CommonJS port of Gemini `suggest-items`, `check-alignment`, `check-tos-alignment`, and `GET /alignment-results/:pcOfferingId/:period` carryover (zero leftover ESM syntax or legacy model names).
- `routes/index.js` — Mounted all additive routes cleanly under `/api/tos/*` behind `requireAuth`.

### Additive Seeder & Demo Auth Hint
- `seeders/seedTosSamples.js` — Idempotent seeder wired into `seeders/seedIntegratedMaster.js`:
  - `FormSetting` key `'tos'` (`UNC-FM-VPAA-06`).
  - Links Instructor login for seeded SCIS faculty `Juan Dela Cruz` (`juan.delacruz@unc.edu.ph` / `12345678`) + approved `BIT205` offering with **Pending Midterm TOS** (4 generated PDFs, in-app items, 6 persisted pre-submit AI alignment results) → routes to **Program Head Kristine San Lorenzo**.
  - Approved `BIT202` offering assigned to **Kristine San Lorenzo** (`Program Head + Instructor`) with **Pending Midterm TOS** → escalates to **Dean Edrian Lait**.
  - Existing `BIT213L` Rev 2 (Active Approved LP) → **Draft Midterm TOS** for Kristine; existing `BIT313L` Offering #2 (Active Draft LP) → **Locked (Learning Plan not approved)**; existing past-term `BIT313L` Offering #1 & `BIT213L` Rev 1 → **Approved Midterm TOS** (with real DB History Log return round & resolved Dean comments on `BIT313L`).
- `controllers/auth/authController.js` — Added `juan.delacruz@unc.edu.ph` to `DEMO_CREDENTIAL_HINTS`.

---

## 2. Database Migration, Idempotency & Live Smoke Test Results

### Environment & Migrations
- Installed `integrated-lpms/server` npm dependencies (`466` packages, zero new backend deps required for TOS).
- Provisioned local `integrated-lpms/server/.env` (untracked, never staged or logged) and created `unc_lpms_integrated` in local MySQL 8.0 (`lpms_mysql`).
- Ran `npm run db:migrate`: All 15 migrations (`001`–`015_create_tos_tables.js`) succeeded cleanly.
- Ran `npm run db:seed` twice back-to-back: First run seeded cleanly; second run passed idempotency checks with zero duplicate inserts.

### Automated API Verification Matrix (21/21 Passed)

| Category | Verification Check | Result |
|---|---|---|
| **M1 Regression** | `GET /api/academic-periods` returns 2 periods | **PASS** |
| **Auth** | `POST /api/auth/login` for Kristine (PH+Ins), Edrian (Dean), Juan (Ins) | **PASS** |
| **M2 Regression** | `GET /api/dashboard/summary` returns Instructor LP assignments | **PASS** |
| **M3 Regression** | `GET /api/assignments` & `GET /api/form-settings` (includes `tos`) | **PASS** |
| **Role Scoping** | Instructor Kristine sees `BIT202, BIT213L, BIT313L` (not Juan's `BIT205`) | **PASS** |
| **Role Scoping** | Program Head Kristine sees non-PH courses (`BIT205` Pending) & excludes her own courses | **PASS** |
| **Escalation** | Dean Edrian sees escalated PH-taught courses (`BIT202`, `BIT213L`, `BIT313L`) & not `BIT205` | **PASS** |
| **Role Scoping** | Regular Instructor Juan sees `BIT205` (Pending) | **PASS** |
| **CO Partitioning** | `Midterm` returns strictly `["CO1","CO2"]`; `Finals` returns strictly `["CO3","CO4"]` | **PASS** |
| **Data Derivation** | Orientation ILO excluded; fixed `[20,30,50]` %; live LP hours, LP topics, COAEP tools | **PASS** |
| **Lock Guard** | `PUT` on unapproved LP (`BIT313L` Draft) blocked with `403 Locked: Learning Plan not approved` | **PASS** |
| **Lock Guard** | `PUT` on `Finals` before Midterm approval blocked with `403 Locked: Midterm TOS must be approved first` | **PASS** |
| **Self-Approval Guard** | Program Head Kristine attempting to approve own `BIT202` blocked with `403` | **PASS** |
| **AI Carryover** | `GET /api/tos/ai/alignment-results/:id/Midterm` returns 6 persisted ILO results to PH (zero tokens used) | **PASS** |
| **Attachments** | List returns seeded PDFs; authenticated `/api/tos/attachments/download/:file?inline=1` streams valid `%PDF` | **PASS** |
| **Comments & History** | Pending comment create/delete with authenticated author stamping; past-term `BIT313L` returns 2 resolved History Log comments | **PASS** |
| **Unified Notifications** | Return transition dispatches real `Notifications` row (`TOS Returned: BIT205 (Midterm)`) visible on Juan's `/api/notifications` (restored cleanly afterward) | **PASS** |
