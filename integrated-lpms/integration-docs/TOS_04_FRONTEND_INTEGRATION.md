# TOS PHASE 4 — Frontend Integration, UI Isolation & Build Verification Report

**Date:** 2026-11-30  
**Scope:** Isolated frontend transplant into `integrated-lpms/client/src/modules/tos-composition/`, Instructor Dashboard live `MiniAssignedTOS` data wiring (zero visual/layout changes), unified shell/sidebar/routing integration, `.lpms-tos-scope` CSS isolation, and Vite production build verification.

---

## 1. Isolated Module Created (`client/src/modules/tos-composition/`)

- Installed `docx-preview` in `integrated-lpms/client/package.json` (the sole client package needed beyond existing M1/M2/M3 dependencies).
- Transplanted 44 reusable TOS files cleanly into `client/src/modules/tos-composition/` (`assets/`, `components/`, `layouts/`, `pages/`, `services/`, `styles/`, `utils/`).
- **Removed Standalone Artifacts (Replaced by `integrated-lpms` Unified Shell & Auth):**
  - `Login.jsx`, `Dashboard.jsx`, `ProgramHeadDashboard.jsx`, `DeanDashboard.jsx`
  - `Skeleton.jsx`, `Header.jsx`, `SideNavigation.jsx`, `CurrentTermCard.jsx`
  - `constants/users.js` (`Monica Norton`, `Jake Peralta`, `Sophia Sterling`), `data/mockTosContent.js`, `data/tosFixtures.js`, `nortonCourses`
  - Legacy reference audit: **`LEGACY_HITS = 0`** across all files in `modules/tos-composition/`.

### Key Adaptations
- **`services/api.js`:** Authenticated wrapper built on `shared/api.js` (`getStoredToken`, `credentials: 'include'`, `Authorization: Bearer ...`, `X-LPMS-Role`) targeting `/api/tos/*` and keyed by `(pcOfferingId, period)`.
- **`layouts/InstructorTosLayout.jsx`:** Shared Instructor shell reusing `shared/shell/NavRail.jsx`, `shared/shell/CoreSideNavigation.jsx`, and `modules/composition/components/Header.jsx` inside `.lpms-tos-scope`.
- **Entry Pages (`AssignedTOS.jsx`, `ProgramHeadTOS.jsx`, `DeanTOS.jsx`, `TOS.jsx`):**
  - Instructor pages render inside `InstructorTosLayout`.
  - Program Head & Dean pages render inside `CoreShell scope="tos"` (with live `user.departmentName` from `useAuth()`).
- **Queue Tables (`TOSCoursesTable.jsx`, `ProgramHeadTOSCoursesTable.jsx`, `DeanTOSCoursesTable.jsx`):**
  - Integrated app-wide `<PeriodSelector />` + `usePeriod()` (`currentPeriod.id` & `isCurrentTermActive`), replacing static year/semester dropdowns.
  - Enabled both `Midterm` and `Finals` period selection (respecting live backend LP-approval and Finals-after-Midterm lock states).
  - Wired links to `/instructor/tos/:pcOfferingId`, `/program-head/tos/:pcOfferingId`, `/dean/tos/:pcOfferingId` with `?period=Midterm|Finals`.
- **Workspace & Export (`TosSections.jsx`, `TosPreview.jsx`, `AssessmentsStep.jsx`, `AssessmentOutput.jsx`, `DocumentViewer.jsx`, `utils/exportTos.js`, `utils/formSettings.js`):**
  - All API calls and AI alignment checks (`checkAssessmentAlignment`, `checkTosAlignment`, `fetchAlignmentResults`) keyed by `pcOfferingId`.
  - Attachment preview/download paths updated to `/api/tos/attachments/download/...` and `/tos/preview-attachment`.
  - `formSettings.js` wired to live `GET /api/form-settings` (`form_key === 'tos'`).
  - `exportTos.js` hydrates live DB outcomes, items, attachments, and real DB Instructor / Program Head / Dean signatory names (zero mock fixtures or hardcoded names).
  - Added scope-change reset in `TosSections.jsx` so jumping between TOS notifications cleanly reloads the new `(pcOfferingId, examPeriod)`.

---

## 2. Minimal Existing Files Touched (6 Files Total — Zero Regressions)

| Existing File | Change Summary |
|---|---|
| `client/src/modules/composition/components/MiniAssignedTOS.jsx` | **Instructor Dashboard UI Freeze Honored:** `Dashboard.jsx` and `Dashboard.module.sass` are **100% untouched**. Replaced only static placeholder data (`BIT213L`) and `/assigned-courses` links with live `fetchCourses({ scope: 'instructor', academicPeriodId })` retrieval and live `/instructor/assigned-tos` & `/instructor/tos/:pcOfferingId` navigation (with `Locked` state when LP is unapproved). |
| `client/src/shared/CoreShell.jsx` | Mapped `scope="tos"` → `'lpms-tos-scope'`. |
| `client/src/shared/navConfig.js` | Added one badge-free sidebar item per role: `Table of Specifications` (`Instructor`), `TOS Approval` (`Program Head`), `TOS Approval` (`Dean`). VPAA unchanged (deferred to last per user request). |
| `client/src/shared/shell/CoreSideNavigation.jsx` | Added `table: Table2` (`lucide-react`) icon mapping. |
| `client/src/index.css` | Added zero-specificity `:where(.lpms-tos-scope)` base rules matching standalone TOS flex-tables & utilities with transparent button defaults. |
| `client/src/App.jsx` | Mounted `/instructor/assigned-tos`, `/instructor/tos/:pcOfferingId`, `/program-head/tos`, `/program-head/tos/:pcOfferingId`, `/dean/tos`, `/dean/tos/:pcOfferingId`, and `/tos/preview-attachment`. |

---

## 3. Production Build Verification

- Ran `npm run build` inside `integrated-lpms/client/`:
  - **`✓ 3445 modules transformed.`**
  - **`✓ built in 36.15s`** — **0 build/compilation/import errors**.
  - Verified `unc-seal-official.png` and all CSS modules bundled cleanly.
