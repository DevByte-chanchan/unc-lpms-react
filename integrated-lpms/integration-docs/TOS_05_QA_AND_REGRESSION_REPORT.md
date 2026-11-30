# TOS PHASE 5 — Live End-to-End QA, Regression Audit & Cleanup Report

**Date:** 2026-11-30  
**Branch:** `integrated-lpms` (based on `a3d8226`, source `origin/feature/tos-management` @ `b19996b`)  
**Environment Verified:** Unified Express server (`http://localhost:5000`) + Vite dev server (`http://localhost:5173`) + MySQL 8.0 (`unc_lpms_integrated`, migrations `001`–`015` + idempotent master seed).

---

## 1. Live End-to-End Browser QA Results (All Flows Passed)

Verified live in browser across **Program Head**, **Instructor** (via unified header role switcher), and **Dean** accounts (`0` console errors, `0` failed authenticated HTTP requests):

| Role / Flow | Scenarios Verified | Status |
|---|---|---|
| **Login & Program Head (`kristine.sanlorenzo@unc.edu.ph`)** | Unified login, `Course Offerings` landing, M1 `Course Assignment`, M3 `Learning Plan Approval`, badge-free sidebar with `TOS Approval`. | **PASS** |
| **Program Head TOS Queue (`/program-head/tos`)** | `Pending` shows ONLY regular instructor **Juan Dela Cruz's `BIT205`** (`Data Structures and Algorithms`). Kristine's own `BIT202`, `BIT213L`, `BIT313L` are excluded (escalation & self-approval rule). | **PASS** |
| **Program Head TOS Review (`/program-head/tos/:id`)** | TOS Report renders cleanly (`CO1` 18 hrs/30 pts, `CO2` 20 hrs/30 pts, fixed `20/30/50%`, total 38 hrs/60 pts). Assessments tab shows carried-over pre-submission AI alignment badges read-only (`Aligned`), PDF attachments preview in new tab, and original file download succeeds (`4488` bytes). | **PASS** |
| **Role Switch (`Program Head` → `Instructor`)** | Unified header role switcher transitions cleanly to `/instructor/dashboard`. | **PASS** |
| **Instructor Dashboard UI Freeze (`/instructor/dashboard`)** | `Dashboard.jsx` & `Dashboard.module.sass` untouched. Both `Assigned Learning Plans` and `Assigned TOS` (`MiniAssignedTOS`) load live DB cards: `Draft` shows `BIT213L` (`Compose`) & `BIT313L` (`Locked`); `Pending` shows `BIT202` (`View`). | **PASS** |
| **Instructor Assigned TOS (`/instructor/assigned-tos`)** | `Draft` shows `BIT213L` (`Compose`) & `BIT313L` (`Locked: Learning Plan not approved`); `Pending` shows `BIT202` (`View` — read-only, no download). | **PASS** |
| **Instructor TOS Compose (`BIT213L` Draft)** | Outcome Overview shows live LP hours (`6/6/6 = 18` CO1, `6/7/7 = 20` CO2), real LP topics (8 topics under CO1), fixed `20/30/50%`, and clean Assessments tab (in-app builder, upload controls, `Suggest with AI`, `Check Alignment`). | **PASS** |
| **Past-Term Switch (`1st Semester SY 2025-2026`) & History Log / Export** | Card View & List View on `/instructor/assigned-tos` both render Approved `BIT213L` and `BIT313L` (`Approved by Edrian Lait`). History Log modal shows full-width dropdown & real DB return round + Dean Edrian Lait's resolved comments. Export PDF preview renders UNC form header (`UNC-FM-VPAA-06`), exact LP hours (`6/6/6 = 18`, `6/7/7 = 20`, total `38` hrs), fixed `20/30/50%`, `Prepared by: KRISTINE SAN LORENZO`, `Approved by: EDRIAN LAIT`. | **PASS** |
| **Dean Escalation (`edrian.lait@unc.edu.ph`)** | M1 `Faculty` & M3 `Learning Plan Approval` load cleanly; badge-free sidebar includes `TOS Approval`. `/dean/tos` `Pending` shows **Kristine San Lorenzo's escalated `BIT202`** (`Software Engineering`) and excludes Juan's `BIT205`. `BIT202` review renders TOS Report, Assessments, PDF attachments, and read-only carried-over AI alignment badges cleanly. | **PASS** |

---

## 2. Issues Caught & Fixed During Phase 5 QA

1. **Card-View Reviewer Reference (`TOSCoursesTable.jsx:301`):**
   - *Symptom:* Switching `/instructor/assigned-tos` to `1st Semester SY 2025-2026` (`Approved` tab) threw `ReferenceError: DEAN is not defined`.
   - *Fix:* Replaced the leftover card-view `DEAN.display : PROGRAM_HEAD.display` ternary with live DB `row.reviewerName || (row.reviewerRole === 'dean' ? row.deanName : row.programHeadName) || 'Reviewer'`.
   - *Re-verification:* Passed in both Card View and Table View with `0` console errors.
2. **Exported PDF Hours Alignment (`tosMath.js`):**
   - *Symptom:* Exported TOS Report PDF showed `4 / 6 / 10 = 20` hrs per CO (`40` total) instead of the approved Learning Plan's `6 / 6 / 6 = 18` (CO1) and `6 / 7 / 7 = 20` (CO2) (`38` total).
   - *Fix:* Updated `aggregateTos()` in `modules/tos-composition/utils/tosMath.js` to use live LP `ilo.hours` when present while keeping `FIXED_ILO_PERCENT = [20, 30, 50]`.
   - *Re-verification:* Confirmed exported `BIT313L` PDF preview now displays `6 / 6 / 6 = 18` (CO1), `6 / 7 / 7 = 20` (CO2), `Total = 38` hrs, `20 / 30 / 50` %.

---

## 3. Cleanup & Final Build Verification

- Removed read-only reference worktree cleanly: `git worktree remove integrated-lpms/_ref_sources/tos-composition --force` + `git worktree prune`; removed `integrated-lpms/_ref_sources/`.
- Added `server/storage/tos-uploads/*` + `!server/storage/tos-uploads/.gitkeep` to `integrated-lpms/.gitignore` (matching `signatures/`, `curriculum/`, and `calendars/`).
- Confirmed `integrated-lpms/server/.env` stays untracked/ignored.
- Confirmed final Vite production build (`npm run build` in `integrated-lpms/client/`): **`✓ 3445 modules transformed`**, **`✓ built in 34.27s`**, **0 errors**.
- **VPAA Approved TOS Integration (Completed & Live Verified):**
  - Ported `ApprovedFileTable.jsx` from `origin/feature/course-assignment` and created `modules/tos-composition/pages/VpaaApprovedTosPage.jsx` reusing `DepartmentRepositoryGrid`, `LogoUploadModal`, `TermBar`, `ScopedPeriodProvider`, and `DocumentViewerModal`.
  - Added university-wide `scope=vpaa` filtering to `server/services/tos/tosService.js` (returns approved Midterm/Finals TOS across all departments) and VPAA approval notifications in `server/controllers/tos/tosWorkflowController.js`.
  - Added badge-free `Approved TOS` (`/vpaa/approved-tos`) to `SIDEBAR_ITEMS.VPAA` and `App.jsx`.
  - Live browser QA as VPAA **Carlos Garcia** (`carlos.garcia@unc.edu.ph`) passed with `0` console errors and `0` failed HTTP requests across the 7-department grid, `1st Semester 2025–2026` term switch (`SCIS` → `2 files`), `ApprovedFileTable` drill-down (`BIT313L (Midterm)`, `BIT213L (Midterm)`), `DocumentViewerModal` UNC TOS Report preview (`UNC-FM-VPAA-06`, `38` hrs, `6/6/6` & `6/7/7`, `20/30/50%`, real signatories), and zero regression on `Approved Learning Plans` (`/vpaa/approved-plans`).
  - Final Vite production build (`npm run build` in `integrated-lpms/client/`): `✓ 3447 modules transformed`, `0` errors.
