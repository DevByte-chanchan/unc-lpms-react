# Course Assignment — Requirement Changes from the Initial Defense

**Module:** M1 Course Assignment (integrated LPMS)
**Branch:** `integrated-course-assignment` (from `origin/integrated-lpms`)
**Date:** 2026-11-29

This document lists every functional requirement the defense revisions add or change, worded as "The system shall…". Each section names the panel's concern, the requirements, and where they are enforced. Requirements marked **(changed)** replace an earlier one; all others are new.

---

## 1. Faculty ID

*Panel: each faculty member should be identified by their official Faculty ID.*

- **FR-CA-1.1** The system shall store a unique Faculty ID (up to 30 characters) on each faculty record, separate from the internal record number.
- **FR-CA-1.2** The system shall require a Faculty ID when a faculty member is added, and shall allow it to be edited later.
- **FR-CA-1.3** The system shall refuse a Faculty ID already used by another faculty member, with the message "This Faculty ID is already used by <name>."
- **FR-CA-1.4** The system shall show the Faculty ID on the Faculty list (first column after the name), in the faculty detail view, and in the Add/Edit form, and shall let users search the Faculty list by Faculty ID.

Enforced by: migration `004_faculty_no`, `facultyController` (400 when blank, 409 when taken).

## 2. Accounts made once, with a temporary password

*Panel: a faculty member gets an account the first time they are added; adding them again only gives them the new role; the email says "this is your account and temporary password, please log in".*

- **FR-CA-2.1** The system shall create a user account the first time a person is given a role: a faculty member added by the Dean or VPAA, a Dean set or invited by the VPAA, a Program Head set by the Dean, an industry consultant added by the Program Head, or an account created on the User Accounts page.
- **FR-CA-2.2** The system shall give each new account a random temporary password of at least 12 characters from a secure random generator, and shall never use a fixed or default password. **(changed: replaces the fixed passwords such as `Dean@2026`.)**
- **FR-CA-2.3** The system shall email the temporary password once, together with the person's name, their UNC email, the sign-in link, the note "You will be asked to change it when you sign in. It expires in 7 days.", and who added them.
- **FR-CA-2.4** When the person already has an account, the system shall only add the new role, shall not create a second account or change their password, and shall send a short "You now have the <role> role" email.
- **FR-CA-2.5** The system shall require a person who signs in with a temporary password to set their own password before they can use anything else; the server shall refuse every other request until then.
- **FR-CA-2.6** The system shall stop accepting a temporary password that has not been changed within 7 days.
- **FR-CA-2.7** The system shall let the Dean and VPAA (faculty), the VPAA (a department's Dean and the User Accounts page), the Dean (a program's Program Head) and the Program Head (industry consultants) send a new temporary password, only while the person has not yet set their own password, and at most 5 times per person per hour.
- **FR-CA-2.8** The system shall never log a password or `SMTP_PASS`, and shall never return a temporary password through the API.
- **FR-CA-2.9** The system shall send email according to `MAIL_MODE` (`off` logs only; `capture` sends to Mailpit; `live` sends through SMTP and, outside production, only to `MAIL_DEV_ALLOWLIST` addresses), and a failed send shall not stop the action that triggered it.

Enforced by: `services/accountService.js`, `services/mailer.js`, `middleware/auth.js` (403 `PASSWORD_CHANGE_REQUIRED`), `authController.login` (403 `TEMP_PASSWORD_EXPIRED`), migration `005_temp_password_issued_at`.

## 3. Only active faculty in the term's list

*Panel: a faculty member not teaching this semester should simply not be in this semester's list, and is added back when they teach again.*

- **FR-CA-3.1** The system shall classify faculty as Active (teaching this term), Inactive (not teaching this term) or Emeritus, and shall no longer offer "On Leave". **(changed: removes "On Leave".)**
- **FR-CA-3.2** The system shall show only Active faculty in the term's Faculty list, list Inactive and Emeritus faculty under View Archived, and let the Dean or VPAA bring someone back with "Set Active".
- **FR-CA-3.3** The system shall keep the account and history of an Inactive faculty member, who can still sign in to see past terms.
- **FR-CA-3.4** When a Lead Faculty stops being Active, the system shall make their current-term course assignments Unassigned, keep their name as "Previously: <name>", and record the change in the assignment history; past terms shall be unchanged.
- **FR-CA-3.5** The system shall mark a course assignment without a Lead as Unassigned, and as Active once a Lead is picked.

Enforced by: migration `006_remove_on_leave`, `services/facultyStatusService.js`.

## 4. Clear access labels

*Panel: "L", "Held" and "Invitation sent" were not understood.*

- **FR-CA-4.1** The system shall show each person's account access with one of these labels: **No account yet**, **Temporary password sent · date**, **Email not sent**, **Password expired**, **Account active**, **Disabled**. **(changed: replaces "Held", "Invitation sent", "Not invited yet" and single-letter labels.)**
- **FR-CA-4.2** The system shall show why an email was not sent when the user points at "Email not sent".
- **FR-CA-4.3** The system shall offer a "What do these mean?" legend beside every Access column, explaining each label.
- **FR-CA-4.4** The system shall compute the access state from the person's real account and email records on the server, on the Faculty, Departments, Programs, Industry Consultants and User Accounts lists.

Enforced by: `accountService.accessFor`, `components/AccessChip.jsx`.

## 5. An empty dashboard for a new term

*Panel: sample data appeared on the VPAA dashboard and in the submitted learning plan and TOS lists; a new school year must start empty.*

- **FR-CA-5.1** The system shall count only the selected term's real records on the VPAA dashboard charts, the department cards, and the submitted learning plan and TOS lists, with no hard-coded numbers, names or files.
- **FR-CA-5.2** The system shall show "No submissions yet for <term>." and zero on the charts when a term has no submissions.
- **FR-CA-5.3** The system shall keep seeded sample submissions only in the seeded demo terms, so a newly created term starts empty.

Enforced by: `GET /api/term-submission-counts` (`termDashboardController`); the hard-coded school-year fallbacks in M3 were removed. The database keeps no TOS records yet, so the TOS chart shows zero for every term.

## 6. Past terms in the archive

*Panel: the Dean (and the VPAA) should be able to open a past term and see its submissions.*

- **FR-CA-6.1** The system shall give the Dean's and the VPAA's views of submitted and approved learning plans a term selector listing the current term and past terms.
- **FR-CA-6.2** The system shall let users open and download a past term's approved learning plans, and shall refuse any change to them (past terms are read-only).
- **FR-CA-6.3** The system shall show a Dean only their own department's learning plans, in every term, and the VPAA all departments; the server shall apply the same scope to the list, to opening a plan, and to downloading it.
- **FR-CA-6.4** The system shall allow Course Assignment changes only in the current term.

Enforced by: `assignmentWorkflowController` (Dean scope, 403 `PAST_TERM_READ_ONLY`), `middleware/courseAuthorization.js`, `services/termGuard.js`.

## 7. Carry over the course assignments into a new term

- **FR-CA-7.1** **(changed)** ~~The system shall start each new term with a blank Course Assignment table.~~ → The system shall start each new term's Course Assignment with the assignments of the same semester in the previous school year, for the Program Head to review and confirm.
- **FR-CA-7.2** The system shall carry over, per program and only once per term: first the program's course offerings (when the new term has none yet), then each assignment's Lead Faculty, Contributors and sections.
- **FR-CA-7.3** The system shall skip a course that is not offered in the new term.
- **FR-CA-7.4** The system shall make a carried-over row Unassigned when its Lead is no longer Active, showing "Previously: <name>", and shall drop inactive Contributors, listing them on the row.
- **FR-CA-7.5** The system shall mark carried-over rows "Carried over" and record their source term in the assignment history.
- **FR-CA-7.6** The system shall show the Program Head "These assignments were carried over from <source term>. Review and confirm." with "Confirm all" and a per-row Confirm; editing a row shall also confirm it.
- **FR-CA-7.7** The system shall send no notification for carried-over rows until they are confirmed, and then notify each person on a confirmed row once (in the app and by email); an Unassigned row notifies no one.
- **FR-CA-7.8** When the same semester of the previous school year does not exist, the system shall start the table blank and offer "Copy from a previous term", letting the Program Head pick any past term of the same semester; the same rules apply.

Enforced by: `services/carryOverService.js`, migration `007_course_assignment_carry_over` (`term_carryovers`, carry-over columns), `courseOfferingAssignmentController` carry-over routes.

---

## Still waiting on official files (not in these revisions)

- Reading the official **faculty list** and **Program Head (program) list** files.
- Replacing the program list with the real **SCIS programs**.

Both need the official files, which are not available yet.
