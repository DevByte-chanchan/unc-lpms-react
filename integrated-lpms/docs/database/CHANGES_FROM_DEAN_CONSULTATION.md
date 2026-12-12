# Database changes from the Dean's consultation

Each revision the Dean asked for, the tables and columns that implement it, and the migration (in `server/migrations/`). Several revisions needed no schema change; the rule lives in code on existing columns, and that is stated.

All of these migrations are additive. They only create tables, add columns, or widen an ENUM, and each one checks first, so running it again changes nothing. No existing data is deleted or overwritten. Migration 023 also copies the courses already offered into a first curriculum revision, and 025 copies the existing program documents as version 1.

Diagram: [ERD.md](ERD.md) (Dean-revision tables and columns are marked `DEAN REVISION - 0NN`). Columns: [DATA_DICTIONARY.md](DATA_DICTIONARY.md).

## Summary

| Migration | Adds | For |
|---|---|---|
| `018_course_catalog_info.js` | table `course_catalog_info` | Built-in course classifications and descriptions |
| `019_program_registrar_codes.js` | table `program_registrar_codes` | Programs from the registrar's Course list |
| `020_upcoming_terms.js` | `academic_periods.status` gains `'Upcoming'` | Open the next term early |
| `021_term_due_dates.js` | table `term_due_dates` | The VPAA's deadlines in days |
| `022_nte_records.js` | table `nte_records` | Faculty Compliance and Notice to Explain |
| `023_program_curricula.js` | tables `program_curricula`, `curriculum_courses`, `curriculum_year_levels` | Curriculum revisions per year level |
| `024_description_edits.js` | `ProgramCourseOfferings.description_edited_by`, `description_edited_by_name`, `description_edited_at` | Course details fixed; only the description is editable |
| `025_program_document_versions.js` | table `program_document_versions` | Program documents final after upload, versions kept |
| `026_curriculum_workbook_details.js` | `program_curricula.doc_control_no`, `summary_of_changes`; `curriculum_courses.po_mapping`, `corequisites_text` | Read the whole Program of Study workbook |

## Each revision

### 1. Course classifications and descriptions come with the system

The Program Head no longer uploads classifications and descriptions for Course Offerings; they come from the registrar's Program of Study. A new revision is uploaded on Program Documents → Program of Study.

- **Table:** `course_catalog_info` (`program_code`, `course_code`, `classification`, `classification_group`, `description`, `source_file`, `revision`). Unique per (`program_code`, `course_code`). `program_code` is NULL for GE / PE / NSTP courses every program shares.
- **Read by:** Course Offerings, the learning plan's Course Details defaults.
- **Undo:** `import_batches` (entity `course_catalog`; the `courses` group also restores this table).
- **Migration:** `018_course_catalog_info.js`. Seeded by `seeders/seedCourseCatalog.js` (`npm run catalog:load`).

### 2. Dean uploads the registrar's Course list (programs) and the Faculty ID + Name list

- **Programs:** new table `program_registrar_codes` (`program_id`, `registrar_id` e.g. "OB", `registrar_course` e.g. "BSIT-4", unique). A section code such as `BIT213L-OBa` is matched to its program by the registrar ID. Migration `019_program_registrar_codes.js`.
- **Faculty:** no schema change. `faculty.faculty_no` (Faculty ID, migration `004_faculty_no.js`) and `faculty.email` hold the upload. An email the list doesn't have is generated from the name by one server-side rule. Account emails wait in `AccountInvitations` (existing).

### 3. One Program Head per program

No schema change. A program already has one Program Head link: `Programs.program_head_id` (faculty) and `Programs.stakeholder_id` (user account). `services/programHeadService.js` replaces the previous head (after confirming) and releases their role. `npm run ph:check` lists any program that still has two.

### 4. Open the next term early (Upcoming)

- **Column:** `academic_periods.status` ENUM gains `'Upcoming'` (`'Active','Closed','Upcoming'`).
- **Rule:** an Upcoming term has `is_active = FALSE` until the current term's `end_date`. Then the current term closes and the upcoming one becomes current (`services/termGuard.js`).
- **Migration:** `020_upcoming_terms.js`.

### 5. Deadlines set by the VPAA, in days, dated from the school calendar

- **Table:** `term_due_dates`, one row per term and item. Items: `learning_plan`, `tos_midterm`, `tos_final`, `questionnaire_midterm`, `questionnaire_final`, `program_head_review`.
- **Columns:** `days_before`, `anchor` (`start_of_classes` / `midterm` / `final`) and `due_date` = anchor date − days. The anchor dates are `academic_periods.classes_start` / `midterm_exam` / `final_exam` from the school calendar.
- **Named `term_due_dates`, not `term_deadlines`:** Submissions already has `TermDeadlines`, and on a case-insensitive MySQL the two names would be the same table.
- **Defaults:** 7 days for the learning plan, 14 for the TOS, 14 for the questionnaire.
- **Migration:** `021_term_due_dates.js`.

### 6. Faculty Compliance and Notice to Explain (NTE)

- **Table:** `nte_records`, one per term, offering, item and faculty member. The unique key `uq_nte_item` makes a second NTE for the same item impossible.
- **Columns:** the missed `due_date`, `nte_issued_at`, `issued_by` / `issued_by_name` (the Program Head) and `email_status` of the NTE email with its PDF.
- **Compliance status:** not stored. It is computed from `term_due_dates` and the learning-plan / TOS status.
- **Migration:** `022_nte_records.js`.

### 7. Setup order (each step says what the previous one is missing)

No schema change. The checks read existing tables: `academic_periods`, `Departments`, `faculty`, `Programs`, `ProgramCourseOfferings` and `CourseOfferingAssignments`.

### 8. Curriculum revisions side by side, per year level

- **`program_curricula`:** one row per program and revision (`revision`, `cmo`, `effective_term`, `source_file`), unique per (`program_id`, `revision`).
- **`curriculum_courses`:** the courses of a revision with `year_level`, `semester`, `credit`, `contact_hrs` and `prerequisites_text`.
- **`curriculum_year_levels`:** which revision each year level follows in a term, unique per (`program_id`, `academic_period_id`, `year_level`). For example, 1st Year on Rev 4 while 4th Year finishes Rev 3. A new revision starts at 1st Year and moves up one year level each school year.
- **Migration:** `023_program_curricula.js`. It also records the courses already offered as a first revision, so existing programs have one.

### 9. Course details fixed by the Program of Study; only the description is editable

- **Columns:** `ProgramCourseOfferings.description_edited_by`, `description_edited_by_name`, `description_edited_at`, recording who last edited the term's description.
- **Fixed fields:** title, units, hours, year level and prerequisites stay on `Courses` and the term's `ProgramCourseOfferings.course_snapshot` (migration 016), set only by the Program of Study upload.
- **Migration:** `024_description_edits.js`.

### 10. Program documents: final after upload, versions kept

- **Table:** `program_document_versions`, every version of a COAEP and CO–PO (per `pc_offering_id`) and of the PO–PEO table (per `program_id`).
- **Columns:** `version` 1, 2, 3 …; the file (`data`) or saved content (`content_json`); `uploaded_by` and `uploaded_at`.
- **Current version:** `CourseDocuments` and `ProgramOutcomes` still hold it, so the other modules read what they read before.
- **When it becomes final:** no new version is allowed once a learning plan of that course or program has been submitted, checked from `AssignmentWorkflowLogs` (`services/programDocumentPolicy.js`).
- **Migration:** `025_program_document_versions.js`. Existing documents become version 1.

### 11. The hours rule

No schema change. Contact hours are LEC + LAB × 3 per week (18-week semester). They are written into the existing `Courses.contact_hrs` / `curriculum_courses.contact_hrs` (e.g. "2 Hrs Lec, 3 Hrs Lab") by `utils/m1/courseNumbers.js`.

### 12. A Program Head reviewing their own plan is not blocked

No schema change. The review trail stays in `AssignmentWorkflowLogs`; only the rule changed (`controllers/submissions/assignmentWorkflowController.js`).

### 13. Read the whole Program of Study workbook in one upload

- **`program_curricula.doc_control_no`:** Doc. Control No., e.g. UNC-RG-CS-02.
- **`program_curricula.summary_of_changes`:** JSON of the (5) Summary of Changes sheet.
- **`curriculum_courses.po_mapping`:** JSON course → program outcomes from the (7A)/(7B) Course Mapping sheets, e.g. `{"PO1":"I","PO3":"E"}`. A course's own CO–PO alignment (`CourseDocuments`, `ProgramOutcomeAlignments`) is separate and not changed.
- **`curriculum_courses.corequisites_text`:** from the (2) sheet.
- **Migration:** `026_curriculum_workbook_details.js`.

## Demo data (`npm run db:reset`)

`seeders/seedDeanRevisions.js` (also `npm run seed:dean`) runs after the master seed and the catalog:

| Table | Seeded |
|---|---|
| `term_due_dates` | Current term: learning plan 7, TOS 14, questionnaire 14 days (Program Head review 7) |
| `course_catalog_info` | BSIT, BSCS, ACT, BLIS from `seeders/data/program-of-study` (147 rows) |
| `program_curricula`, `curriculum_courses`, `curriculum_year_levels` | BSIT from `Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx`: 31 BSIT courses with PO mapping, followed by all four year levels this term (the file's header says Revision 04, so it shows as "Rev 4") |
| `nte_records` | One NTE for an overdue learning plan in the current term |
| `program_document_versions` | The seeded COAEP / CO–PO documents and the BSIT PO–PEO table, each as version 1 |

## Note on migration numbers

Two files share the number 016: `016_course_offerings_per_term.js` and `016_document_locks.js`. This is harmless:

- Umzug sorts the files by full name and records the full file name in `SequelizeMeta`, so each runs exactly once, in a fixed order (`016_course…` before `016_document…`).
- The two are independent, and `017_drop_document_locks.js` drops the table `016_document_locks.js` creates.

Both already ran on every database, so they keep their names. Renaming them would make Umzug run them again. `migrate.js` now refuses any other repeated number before migrating anything (`checkMigrationNumbers`).
