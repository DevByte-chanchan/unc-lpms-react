/**
 * Program Head — Curriculum (Courses).
 *
 * Master card grid of catalog courses (TOS card aesthetic, no logo).
 * Clicking a card opens a FULL-PAGE detail view (not a drawer) showing
 * the course meta, interactive prerequisite chips (click to navigate),
 * and the list of its Course Offerings (Program_Course_Offering rows,
 * each a curriculum revision + description).
 *
 * Powered by the global curriculum catalog: CoursesAPI (Course +
 * Prerequisite + Program_Course_Offering). Not period-scoped.
 *
 * Named "Courses" after the table it actually reads — the `course_offerings`
 * table was dissolved into `courses`. "Course Offerings" is still the label
 * users see (nav, title, route), and it remains the correct name for the
 * revisions subsection, which really is Program_Course_Offering data.
 */
import React from "react";
import SkeletonA from "../layouts/SkeletonA.jsx";
import HeaderA from "../components/HeaderA.jsx";
import TermBar from "../../../shared/TermBar.jsx";
import UndoUploadButton from "../components/UndoUploadButton.jsx";
import UploadPreviewFlow from "../components/UploadPreviewFlow.jsx";
import DialogShell from "../components/DialogShell.jsx";
import { ProgramOfStudyChip, ProgramOfStudyViewer } from "../components/ProgramOfStudy.jsx";
import CurriculumYearLevels from "../components/CurriculumYearLevels.jsx";
import { useProgramOfStudy } from "../services/programOfStudy.js";
import { ProgramOfStudyFiles, ProgramOfStudyReconcile } from "../components/ProgramOfStudyPreview.jsx";
import { Search, ArrowUp, ArrowDown, ArrowRight, ArrowLeft, Link2, Clipboard, Eye, Edit2, FileText, Upload, X, ChevronDown, Check, Layers, AlertTriangle, Archive, RotateCcw, Clock } from "react-feather";
import syllabusStyles from '../styles/SyllabusSections.module.sass';
import { CoursesAPI, ProgramsAPI } from '../services/api.js';
import { usePeriod } from '../services/period.jsx';
import { useCurrentUser } from '../services/currentUser.jsx';
import { courseSemesterOf, periodSemesterOf } from '../services/courseTerm.js';
import TermOpenNote from "../components/TermOpenNote.jsx";
import { Bone, Loading, ShimmerProgressBar } from "../components/LoadingSkeleton.jsx";
import { titleClass, subtitleClass } from '../../../shared/PageTitle.jsx';
import HeaderButton, { HeaderActions } from '../../../shared/HeaderButton.jsx';
import { confirmDialog } from '../../../shared/shell/AppDialog.jsx';

const ACCENT = '#B91C1C';
const SLATE9 = '#0F172A';
const SLATE7 = '#334155';
const SLATE5 = '#64748B';
const SLATE3 = '#CBD5E1';
const SLATE2 = '#E2E8F0';
const SLATE1 = '#F1F5F9';
const SLATE05 = '#F8FAFC';
// "1st Semester 2026–2027" (no "SY"), for the notes on a course opened from another term.
const termLabelOf = (p) => String((p && p.label) || '').replace(/\bSY\s+/i, '').replace(/(\d{4})-(\d{4})/, '$1–$2');

// The term's own description (edited or written by a learning plan), not the
// generated placeholder "Course learning plan for X — …".
const termDescription = (c) => {
  const t = c && c.course_description ? String(c.course_description).trim() : '';
  return t && !/^Course learning plan for \S+ — .*\.$/.test(t) ? t : '';
};

// Classification → a subtle colour chip. It comes from the built-in catalog (the
// registrar's Program of Study, server/services/courseCatalog.js), never an upload.
// Matched case-insensitively; anything unrecognised falls back to neutral gray.
const classificationColor = (raw) => {
  const s = String(raw || '').toLowerCase().trim();
  if (s.includes('core'))                          return { bg: '#EFF6FF', text: '#1D4ED8' }; // blue
  if (s.includes('professional'))                  return { bg: '#EEF2FF', text: '#4338CA' }; // indigo
  if (s.includes('elective'))                      return { bg: '#FFFBEB', text: '#B45309' }; // amber
  if (s.startsWith('ge') || s.includes('general')) return { bg: '#F0FDFA', text: '#0F766E' }; // teal
  return { bg: '#F3F4F6', text: '#374151' };                                                  // gray
};


// Sort options for the year-detail card grid. `short` is what the Sort button
// surfaces ("Sort: Code ↑"); `get` pulls the comparable value off a course.
const SORT_FIELDS = [
  { key: 'code',           label: 'Course Code',    short: 'Code',  get: (c) => c.course_no },
  { key: 'title',          label: 'Title',          short: 'Title', get: (c) => c.course_title },
  { key: 'classification', label: 'Classification', short: 'Class', get: (c) => c.classification },
];

// The catalog stores year as a label string ("THIRD YEAR"); the two-level
// view derives a 1–4 number from it. Anything unrecognised buckets to 0
// ("Unassigned") so no course is ever hidden.
const YEAR_DEFS = [
  { n: 1, label: '1st Year', long: 'FIRST YEAR' },
  { n: 2, label: '2nd Year', long: 'SECOND YEAR' },
  { n: 3, label: '3rd Year', long: 'THIRD YEAR' },
  { n: 4, label: '4th Year', long: 'FOURTH YEAR' },
];
const yearLevelNum = (yearLvl) => {
  const s = String(yearLvl || '').toLowerCase();
  if (s.includes('first')  || s.includes('1st') || s.trim() === '1') return 1;
  if (s.includes('second') || s.includes('2nd') || s.trim() === '2') return 2;
  if (s.includes('third')  || s.includes('3rd') || s.trim() === '3') return 3;
  if (s.includes('fourth') || s.includes('4th') || s.trim() === '4') return 4;
  return null;
};
const yearLabelOf = (n) => (YEAR_DEFS.find((y) => y.n === n) || {}).label || 'Unassigned';

// Credit / contact-hour columns are stored as single strings
// ("2 LEC, 1 LAB" / "2 Hrs Lec, 3 Hrs Lab"). splitLecLab parses the numeric
// lecture/lab parts out — used by the YearCard LEC/LAB/Units totals.
const splitLecLab = (str) => {
  const s = String(str || '');
  const lec = s.match(/(\d+(?:\.\d+)?)\s*(?:hrs?\s*)?lec/i);
  const lab = s.match(/(\d+(?:\.\d+)?)\s*(?:hrs?\s*)?lab/i);
  return { lec: lec ? lec[1] : '', lab: lab ? lab[1] : '' };
};

// Recombine edited lecture/lab hour inputs back into the contact-hours string
// the column stores ("2 Hrs Lec, 3 Hrs Lab"); blank parts are dropped.
const joinHours = (lec, lab) => {
  const parts = [];
  if (String(lec ?? '').trim() !== '') parts.push(String(lec).trim() + ' Hrs Lec');
  if (String(lab ?? '').trim() !== '') parts.push(String(lab).trim() + ' Hrs Lab');
  return parts.join(', ');
};
// Recombine lecture/lab credit units into the credit string ("2 LEC, 1 LAB").
const joinCredit = (lec, lab) => {
  const parts = [];
  if (String(lec ?? '').trim() !== '') parts.push(String(lec).trim() + ' LEC');
  if (String(lab ?? '').trim() !== '') parts.push(String(lab).trim() + ' LAB');
  return parts.join(', ');
};
// Numeric total of a credit/hours lec+lab pair (blank → 0).
const sumLecLab = (parts) => (Number(parts.lec) || 0) + (Number(parts.lab) || 0);

// Credit / units metadata pill — deliberately quieter than the colour-coded
// classification tag (plain outline + a small units icon) so the two don't
// read as the same kind of thing.
const CreditPill = ({ children, icon }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 8, background: '#FFFFFF', border: '1px solid ' + SLATE3, color: SLATE7, fontSize: 12.5, fontWeight: 500, whiteSpace: 'nowrap' }}>
    {icon || <Layers size={12} color={SLATE5} />} {children}
  </span>
);

// The course's worked-out numbers (server: utils/courseNumbers.js), each with
// the one line that says where it comes from. Nothing here is stored.
// The hours rule: lecture hrs/week = lecture units, lab hrs/week = lab units × 3;
// 1 unit = 18 hours a semester; exams take 10 hours with a lab, 6 without.
const numberRows = (n) => [
  { label: 'Credit units', value: n.credit_units, how: n.non_credit ? 'Non-credit course: its units don\'t count, its hours do' : n.lec + ' lecture + ' + n.lab + ' lab units' },
  { label: 'Hrs / week', value: n.hrs_per_week, how: n.hrs_source === 'program_of_study'
    ? ('From the Program of Study' + (n.hrs_mismatch ? ' (the units give ' + n.hrs_per_week_rule + ': ' + n.lec + ' + ' + n.lab + ' × 3)' : ': ' + n.lec + ' lecture + ' + n.lab + ' lab × 3'))
    : n.lec + ' lecture + ' + n.lab + ' lab × 3' },
  { label: 'Total hours', value: n.total_hours, how: n.hrs_per_week + ' hrs/week × ' + n.weeks_per_semester + ' weeks' },
  { label: 'Exam hours', value: n.exam_hours, how: n.lab > 0 ? 'With a lab: 5 midterm + 5 final' : 'Lecture only: 3 midterm + 3 final' },
  { label: 'Hours for topics', value: n.topic_hours, how: n.total_hours + ' total − ' + n.exam_hours + ' exam hours' },
];

const MetaLabel = ({ label, value }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
    <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: SLATE5 }}>{label}</span>
    <span style={{ fontSize: 14, fontWeight: 600, color: SLATE9 }}>{value === undefined || value === null || value === '' ? '—' : value}</span>
  </div>
);

const CourseCard = ({ course, onOpen }) => {
  const [hover, setHover] = React.useState(false);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(course.course_id)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(course.course_id); } }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        position: 'relative', cursor: 'pointer',
        background: '#FFFFFF',
        border: '1px solid ' + (hover ? ACCENT : SLATE2),
        borderRadius: 14, padding: 16,
        display: 'flex', flexDirection: 'column', gap: 12,
        boxShadow: hover ? '0 8px 22px rgba(24,25,26,0.10), 0 2px 4px rgba(15,23,42,0.04)' : '0 1px 3px rgba(15,23,42,0.05)',
        transform: hover ? 'translateY(-2px)' : 'translateY(0)',
        transition: 'border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease',
      }}
    >
      {course.classification && (() => {
        const cc = classificationColor(course.classification);
        return (
          <div title={course.classification_group ? course.classification_group + ' · ' + course.classification : course.classification}
            style={{ position: 'absolute', top: 16, right: 16, maxWidth: '55%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', background: cc.bg, color: cc.text, border: 'none', borderRadius: 9999, padding: '4px 11px', fontSize: 12, fontWeight: 600 }}>
            {course.classification}
          </div>
        );
      })()}
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', color: '#374151', textTransform: 'uppercase', marginBottom: 16, paddingRight: course.classification ? 90 : 0 }}>
          {course.course_no}
        </div>
        <div style={{ fontSize: 16, fontWeight: 600, color: SLATE9, lineHeight: 1.35, letterSpacing: '-0.01em', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', minHeight: '2.7em' }} title={course.course_title}>
          {course.course_title}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, minWidth: 0 }}>
          {course.credit && <CreditPill>{course.credit}</CreditPill>}
          {/* Worked out by the server from the credit / hours strings. */}
          {course.numbers && (
            <CreditPill icon={<Clock size={12} color={SLATE5} />}>
              {course.numbers.credit_units} unit{course.numbers.credit_units === 1 ? '' : 's'} · {course.numbers.hrs_per_week} hrs/wk
            </CreditPill>
          )}
        </div>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onOpen(course.course_id); }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 32, padding: '0 14px', borderRadius: 8, border: '1px solid ' + (hover ? ACCENT : SLATE2), background: hover ? '#FEF2F2' : '#FFFFFF', color: hover ? ACCENT : SLATE7, fontSize: 13, fontWeight: 600, cursor: 'pointer', flexShrink: 0, transition: 'border-color 0.15s ease, background 0.15s ease, color 0.15s ease' }}
        >
          <Eye size={15} /> View
        </button>
      </div>
    </div>
  );
};

const SectionTitle = ({ children, right }) => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
    <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: '0.03em', textTransform: 'uppercase', color: SLATE5 }}>{children}</div>
    {right}
  </div>
);

// One labelled stat tile inside a YearCard (e.g. "1st Sem → 6").
const YearStat = ({ label, value }) => (
  <div style={{ background: SLATE05, border: '1px solid ' + SLATE2, borderRadius: 10, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
    <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: SLATE5 }}>{label}</span>
    <span style={{ fontSize: 22, fontWeight: 600, color: SLATE9, lineHeight: 1 }}>{value}</span>
  </div>
);

// Level-1 year tile. Fixed identical layout/height for every year (so empty
// and full years line up): header (year) · a 2×2 labelled stat grid
// (Courses, Units, Lecture, Laboratory) · a clickable "View Curriculum"
// footer. Semester is NOT shown — the selected term already fixes it.
const YearCard = ({ label, count, summary, onOpen }) => {
  const [hover, setHover] = React.useState(false);
  const stats = [
    { label: 'Courses', value: count },
    { label: 'Units', value: summary.lec + summary.lab },
    { label: 'Hrs / Week', value: summary.hrs },
    { label: 'Lec / Lab Units', value: summary.lec + ' / ' + summary.lab },
  ];
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        cursor: 'pointer', height: 312,
        background: '#FFFFFF',
        border: '1px solid ' + (hover ? ACCENT : SLATE2),
        borderRadius: 14, overflow: 'hidden',
        display: 'flex', flexDirection: 'column',
        boxShadow: hover ? '0 8px 22px rgba(24,25,26,0.10), 0 2px 4px rgba(15,23,42,0.04)' : '0 1px 3px rgba(15,23,42,0.05)',
        transform: hover ? 'translateY(-2px)' : 'translateY(0)',
        transition: 'border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease',
      }}
    >
      {/* Body */}
      <div style={{ flex: '1 1 auto', padding: 22, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ fontSize: 22, fontWeight: 700, color: SLATE9, letterSpacing: '-0.01em' }}>{label}</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {stats.map((s) => <YearStat key={s.label} label={s.label} value={s.value} />)}
        </div>
      </div>

      {/* Footer call-to-action — whole card is clickable; this is the cue. */}
      <div
        style={{
          flexShrink: 0, borderTop: '1px solid ' + SLATE2,
          padding: '16px 22px', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: hover ? '#FEF2F2' : SLATE05,
          color: hover ? ACCENT : SLATE7, fontWeight: 500, fontSize: 14,
          transition: 'background 0.15s ease, color 0.15s ease',
        }}
      >
        <span>View Curriculum</span>
        <ArrowRight size={16} style={{ transform: hover ? 'translateX(2px)' : 'translateX(0)', transition: 'transform 0.18s ease' }} />
      </div>
    </div>
  );
};

// A prerequisite / co-requisite chip on the course page (items from GET /courses/:id/requisites).
//   course in a term, the curriculum or the catalog  → clickable (solid)
//   course nowhere in the system                     → dashed, "Not in the system"
//   text requirement ("3rd Year Standing")           → plain grey chip, not a link
// Loading shapes in the exact frames of the year cards and course cards, so the grids keep their size.
const YearCardSkeleton = () => (
  <div aria-hidden="true" style={{ height: 312, background: '#FFFFFF', border: '1px solid ' + SLATE2, borderRadius: 14, overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: '0 1px 3px rgba(15,23,42,0.05)' }}>
    <div style={{ flex: '1 1 auto', padding: 22, display: 'flex', flexDirection: 'column', gap: 18 }}>
      <Bone w={110} h={24} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} style={{ background: SLATE05, border: '1px solid ' + SLATE2, borderRadius: 10, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Bone w="60%" h={10} /><Bone w={40} h={20} />
          </div>
        ))}
      </div>
    </div>
    <div style={{ flexShrink: 0, borderTop: '1px solid ' + SLATE2, padding: '16px 22px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: SLATE05 }}>
      <Bone w={110} h={14} /><Bone w={16} h={16} />
    </div>
  </div>
);

const CourseCardSkeleton = () => (
  <div aria-hidden="true" style={{ background: '#FFFFFF', border: '1px solid ' + SLATE2, borderRadius: 14, padding: 16, display: 'flex', flexDirection: 'column', gap: 12, boxShadow: '0 1px 3px rgba(15,23,42,0.05)' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><Bone w={72} h={12} /><Bone w={70} h={22} style={{ borderRadius: 9999 }} /></div>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minHeight: '2.7em', marginTop: 4 }}><Bone w="85%" h={15} /><Bone w="55%" h={15} /></div>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
      <span style={{ display: 'flex', gap: 6 }}><Bone w={56} h={24} style={{ borderRadius: 9999 }} /><Bone w={110} h={24} style={{ borderRadius: 9999 }} /></span>
      <Bone w={72} h={32} style={{ borderRadius: 8 }} />
    </div>
  </div>
);

const RequisiteChip = ({ item, onOpen }) => {
  if (item.kind === 'text') {
    return (
      <span title="A requirement, not a course" style={{ display: 'inline-flex', alignItems: 'center', padding: '8px 14px', borderRadius: 9999, background: SLATE1, border: '1px solid ' + SLATE2, color: SLATE7, fontSize: 13, fontWeight: 500 }}>
        {item.label || item.code}
      </span>
    );
  }
  const clickable = item.source && item.source !== 'none';
  const where = item.source === 'other-term' && item.period ? item.period.label
    : item.source === 'curriculum' ? 'Program of Study'
    : item.source === 'catalog' ? (item.shared ? 'Shared course' : 'Catalog')
    : null;
  const tip = clickable
    ? 'Open ' + item.code + (item.title ? ' — ' + item.title : '') + (where ? ' (' + where + ')' : '')
    : item.code + ' isn’t in the system: no term, curriculum or catalog has it.';
  return (
    <button
      type="button"
      disabled={!clickable}
      onClick={clickable ? () => onOpen(item) : undefined}
      title={tip}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 9999, background: clickable ? SLATE1 : '#FFFFFF', border: '1px ' + (clickable ? 'solid ' : 'dashed ') + SLATE2, color: SLATE9, fontSize: 13, fontWeight: 600, cursor: clickable ? 'pointer' : 'not-allowed', opacity: clickable ? 1 : 0.75, transition: 'border-color 0.15s ease, background 0.15s ease' }}
      onMouseEnter={clickable ? (e) => { e.currentTarget.style.borderColor = ACCENT; e.currentTarget.style.background = '#FFFFFF'; } : undefined}
      onMouseLeave={clickable ? (e) => { e.currentTarget.style.borderColor = SLATE2; e.currentTarget.style.background = SLATE1; } : undefined}
    >
      <Link2 size={14} color={SLATE5} />
      <span style={{ color: SLATE5, fontWeight: 600 }}>{item.code}</span>
      {item.title && <><span style={{ color: SLATE3 }}>·</span>{item.title}</>}
      {item.credit && <span style={{ color: SLATE5, fontWeight: 500, fontSize: 12 }}>· {item.credit}</span>}
      {where && <span style={{ color: SLATE5, fontWeight: 500, fontSize: 12 }}>· {where}</span>}
      {!clickable && <span style={{ color: SLATE5, fontWeight: 500, fontSize: 12 }}>· Not in the system</span>}
    </button>
  );
};

const ProgramHeadCourses = () => {
  const { periods, apiReachable, currentPeriod, isCurrentTermActive, setCurrentPeriodId, periodsLoaded } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;

  const [courses, setCourses]   = React.useState([]);
  // Which term + program `courses` was last read for ("periodId|programId"): until it matches, the cards are skeletons.
  const [coursesFor, setCoursesFor] = React.useState(null);
  // The last course-list request failed (message), or null. A failed refresh keeps the list already shown.
  const [coursesError, setCoursesError] = React.useState(null);
  const coursesForRef = React.useRef(null);
  coursesForRef.current = coursesFor;
  const [selectedYear, setSelectedYear] = React.useState(null); // level-1 year (1–4, 0=unassigned) or null=overview
  const [selectedId, setSelectedId] = React.useState(null);   // full-page detail (course_id)
  const [detail, setDetail]     = React.useState(null);       // fetched course + prereqs + offerings
  const [detailFor, setDetailFor] = React.useState(null);     // which open course the detail was last read for
  const [sortOpen, setSortOpen]   = React.useState(false);
  const [sortField, setSortField] = React.useState('code'); // default: Code ↑
  const [sortDir, setSortDir]     = React.useState('asc');
  const [programMenuOpen, setProgramMenuOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [showUpload, setShowUpload]   = React.useState(false);
  const [pickedFile, setPickedFile]   = React.useState(null);
  // The file under review in the Preview & Confirm overlay. Nothing is written
  // while this is set — not by the overlay, and not by the year-level popup it
  // hands off to. The write is CoursesAPI.uploadCommit and nothing else.
  const [pendingFile, setPendingFile] = React.useState(null);
  const [uploading, setUploading]     = React.useState(false);
  const [uploadError, setUploadError] = React.useState(null);
  const [uploadResult, setUploadResult] = React.useState(null);
  const uploadInputRef = React.useRef(null);
  // "Set year levels" review step: the preview's unrecognized rows, plus the
  // per-course choice ('FIRST YEAR'.. | 'SKIP' | '' = undecided).
  const [resolveRows, setResolveRows] = React.useState(null);
  const [yearChoices, setYearChoices] = React.useState({});
  // Prerequisite options — LAST semester's courses (all programs). Used to
  // resolve a prereq code to its title for the read-only detail view's chips.
  const [prereqOptions, setPrereqOptions] = React.useState([]);
  // Archive: courses pulled from the program show in the "View Archived" panel
  // and can be restored. Archiving itself is done from the Edit modal.
  const [archiveOpen, setArchiveOpen] = React.useState(false);
  const [archivedCourses, setArchivedCourses] = React.useState([]);
  // "periodId|programId" the archived list belongs to: until it matches, the archive modal shows placeholders.
  const [archivedFor, setArchivedFor] = React.useState(null);
  const [archiveBusyId, setArchiveBusyId] = React.useState(null);

  // The signed-in Program Head (stubbed in CurrentUser until real auth).
  const { name: userName, facultyId, facultyLoaded } = useCurrentUser();

  // Bumped on every successful upload so the Undo button re-reads its batch.
  const [uploadCount, setUploadCount]         = React.useState(0);
  // Program of Study upload: Archive / Keep per course under "Not in the Program
  // of Study" (course_id → 'archive' | 'keep'; unset = the server's suggestion).
  const [posDecisions, setPosDecisions] = React.useState({});
  // The kept Program of Study viewer: null, or { part } to open on that part.
  const [posViewer, setPosViewer] = React.useState(null);

  // The program the page shows (set once the Program Head's programs load, below);
  // declared here because the course list is read per program.
  const [selectedProgramId, setSelectedProgramId] = React.useState(null);

  // Bumped by every refresh (upload, undo from either button) so the Program of
  // Study chip re-reads the kept PDFs too.
  const [refreshTick, setRefreshTick] = React.useState(0);
  const refresh = React.useCallback(() => {
    setRefreshTick((n) => n + 1);
    if (!periodId) { setCourses([]); setArchivedCourses([]); return; }
    const key = periodId + '|' + selectedProgramId;
    CoursesAPI.list(periodId, selectedProgramId)
      .then((rows) => { setCourses(Array.isArray(rows) ? rows : []); setCoursesFor(key); setCoursesError(null); })
      .catch((err) => {
        // Keep the list on screen when it is this term and program's (a refresh after an import or undo failed);
        // otherwise there is nothing to keep. Either way say it failed, rather than "No courses yet".
        if (coursesForRef.current !== key) setCourses([]);
        setCoursesFor(key);
        setCoursesError((err && err.message) || 'Could not load the courses.');
      });
    CoursesAPI.listArchived(periodId, selectedProgramId)
      .then((rows) => { setArchivedCourses(Array.isArray(rows) ? rows : []); setArchivedFor(key); })
      .catch(() => { setArchivedFor(key); });
  }, [periodId, selectedProgramId]);
  React.useEffect(() => { refresh(); }, [refresh]);

  // Prerequisite options come from LAST semester (the prior period with data),
  // across all programs — a prerequisite is a course taken in an earlier term.
  React.useEffect(() => {
    if (!periodId) { setPrereqOptions([]); return; }
    let cancelled = false;
    CoursesAPI.prereqOptions(periodId)
      .then((r) => { if (!cancelled) setPrereqOptions(Array.isArray(r && r.courses) ? r.courses : []); })
      .catch(() => { if (!cancelled) setPrereqOptions([]); });
    return () => { cancelled = true; };
  }, [periodId]);

  // "My program(s)" — the program(s) the signed-in user heads in the active
  // term, resolved by the Dean's assignment (program_head_id). No
  // hardcoded program code: a Dean reassignment flows straight through.
  const [myPrograms, setMyPrograms] = React.useState([]);
  const [programsLoaded, setProgramsLoaded] = React.useState(false);
  React.useEffect(() => {
    // Wait for the per-period faculty resolution so head_id is available.
    if (!periodId || !facultyLoaded) { setMyPrograms([]); setProgramsLoaded(false); return undefined; }
    let cancelled = false;
    setProgramsLoaded(false);
    ProgramsAPI.listForHead(periodId, { headId: facultyId, headName: userName })
      .then((rows) => { if (!cancelled) { setMyPrograms(Array.isArray(rows) ? rows : []); setProgramsLoaded(true); } })
      .catch(() => { if (!cancelled) { setMyPrograms([]); setProgramsLoaded(true); } });
    return () => { cancelled = true; };
  }, [periodId, facultyLoaded, facultyId, userName]);

  // Keep a valid selection as the program set changes (default to the first).
  React.useEffect(() => {
    setSelectedProgramId((prev) => (prev && myPrograms.some((p) => p.id === prev) ? prev : (myPrograms[0] ? myPrograms[0].id : null)));
  }, [myPrograms]);

  const currentProgram = React.useMemo(
    () => myPrograms.find((p) => p.id === selectedProgramId) || null,
    [myPrograms, selectedProgramId],
  );
  const hasMultiplePrograms = myPrograms.length > 1;
  // The program's kept Program of Study PDFs (header chip, viewer, Source line).
  const posState = useProgramOfStudy({ programId: selectedProgramId }, refreshTick);
  // Settled with zero assignments → the "not assigned" blocked state.
  const noProgramAssigned = !!periodId && facultyLoaded && programsLoaded && myPrograms.length === 0;

  // Still loading the page: the term list (shared/period.jsx periodsLoaded), the Program Head's programs, then that
  // program's courses. One flag, so the title, the Program of Study line and the cards appear together.
  const periodsPending = !periodsLoaded;
  const coursesPending = periodsPending || (!!periodId && (
    !facultyLoaded || !programsLoaded
    || (!noProgramAssigned && (!selectedProgramId || coursesFor !== periodId + '|' + selectedProgramId))
  ));

  // Page identity. The program code reads as the page's identity; null until a
  // program resolves (the plain "Course Offerings" title shows meanwhile).
  const programCode = currentProgram ? currentProgram.code : null;
  const programName = currentProgram ? currentProgram.name : null;
  const programLabel = currentProgram ? (currentProgram.code || 'your program') : 'your program';

  // Switching terms shows a different curriculum copy — return to the year
  // overview and drop any open detail so nothing from the previous term lingers.
  // A prerequisite chip that opens a course in ANOTHER term switches the term first
  // (jumpRef), then opens that course there instead of going back to the overview.
  const jumpRef = React.useRef(null);
  // "From 1st Semester 2026–2027": where a jump came from, with the way back.
  const [jumpNote, setJumpNote] = React.useState(null);
  React.useEffect(() => {
    const jump = jumpRef.current;
    if (jump && Number(jump.periodId) === Number(periodId)) {
      jumpRef.current = null;
      setSelectedId(jump.courseId);
      return;
    }
    setSelectedId(null); setSelectedYear(null); setJumpNote(null);
  }, [periodId]);

  // The open course's prerequisite / co-requisite chips, each resolved across this program's
  // terms, its curriculum and the catalog (GET /courses/:id/requisites).
  const [requisites, setRequisites] = React.useState(null);
  // The open course's key ("course|term|program"), and which key the requisites / the detail were last read for.
  const openKey = selectedId == null ? null : selectedId + '|' + periodId + '|' + selectedProgramId;
  const [requisitesFor, setRequisitesFor] = React.useState(null);
  React.useEffect(() => {
    if (selectedId == null) { setRequisites(null); return undefined; }
    let cancelled = false;
    const key = selectedId + '|' + periodId + '|' + selectedProgramId;
    setRequisites(null);
    CoursesAPI.requisites(selectedId, periodId, selectedProgramId)
      .then((r) => { if (!cancelled) setRequisites(r); })
      .catch(() => { if (!cancelled) setRequisites(null); })
      .finally(() => { if (!cancelled) setRequisitesFor(key); });
    return () => { cancelled = true; };
  }, [selectedId, periodId, selectedProgramId]);

  // A course only in the curriculum or the catalog (not offered in any term): its read-only page.
  const [reference, setReference] = React.useState(null);
  React.useEffect(() => { setReference(null); }, [selectedId, periodId]);

  // A chip's click: the same term opens the course; another term switches to that term and
  // opens it there (view only when past); curriculum / catalog only opens the read-only page.
  const openRequisite = async (item) => {
    if (!item || item.kind !== 'course') return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (item.source === 'term' && item.course_id) { setReference(null); setSelectedId(Number(item.course_id)); return; }
    if (item.source === 'other-term' && item.course_id && item.period) {
      const from = headerCourse ? { periodId, courseId: selectedId, code: headerCourse.course_no, label: currentPeriod ? termLabelOf(currentPeriod) : '' } : null;
      setJumpNote({ label: item.period.label, writable: item.period.writable, back: from });
      jumpRef.current = { periodId: item.period.id, courseId: Number(item.course_id) };
      setCurrentPeriodId(item.period.id);
      return;
    }
    if (['curriculum', 'catalog', 'course'].includes(item.source)) {
      try {
        const ref = await CoursesAPI.reference(item.code, selectedProgramId);
        if (ref) setReference({ ...ref, course_id: null });
      } catch { /* not in the system after all: nothing to open */ }
    }
  };
  const goBackFromJump = () => {
    if (!jumpNote || !jumpNote.back) return;
    const back = jumpNote.back;
    setJumpNote(null);
    jumpRef.current = { periodId: back.periodId, courseId: back.courseId };
    setCurrentPeriodId(back.periodId);
  };

  React.useEffect(() => {
    if (selectedId == null) { setDetail(null); return undefined; }
    let cancelled = false;
    const key = selectedId + '|' + periodId + '|' + selectedProgramId;
    setDetail(null);
    CoursesAPI.get(selectedId, periodId, selectedProgramId)
      .then((row) => { if (!cancelled) setDetail(row); })
      .catch(() => { if (!cancelled) setDetail(null); })
      .finally(() => { if (!cancelled) setDetailFor(key); });
    return () => { cancelled = true; };
  }, [selectedId, periodId, selectedProgramId]);

  // Instant header from the list while the detail loads.
  const headerCourse = reference || (selectedId != null ? (courses.find((c) => c.course_id === selectedId) || detail) : null);
  // Editing (Archive, the description) only on a term course of a writable term, never on a reference page.
  const canEditCourse = isCurrentTermActive && !reference;

  // The course description is the one editable detail (per term; the rest comes from
  // the Program of Study revision). The original stays visible under it.
  const [descEditing, setDescEditing] = React.useState(false);
  const [descDraft, setDescDraft] = React.useState('');
  const [descSaving, setDescSaving] = React.useState(false);
  const [descError, setDescError] = React.useState(null);
  React.useEffect(() => { setDescEditing(false); setDescError(null); }, [selectedId, periodId]);
  const saveDescription = async (course) => {
    setDescSaving(true); setDescError(null);
    try {
      await CoursesAPI.update(course.course_id, { course_description: descDraft, period_id: periodId, program_id: selectedProgramId });
      setDescEditing(false);
      refresh();
    } catch (err) {
      setDescError(err.message || 'The description was not saved.');
    } finally {
      setDescSaving(false);
    }
  };

  // Archive a course that's no longer offered by the program — it leaves the
  // catalog grid (and every page that reads it) but stays restorable from
  // "View Archived". Invoked from the Edit modal's "Archive course" action.
  // Course details are fixed by the Program of Study, so the only action left on
  // a course is Archive (asks first; restorable from "View Archived").
  const onArchiveCourse = async (course) => {
    if (!course) return;
    const termName = currentPeriod ? currentPeriod.label : 'this term';
    const ok = await confirmDialog(
      `Archive ${course.course_no}${course.course_title ? ' – ' + course.course_title : ''} from ${termName}? It leaves this term's course offerings; you can restore it from View Archived.`,
      { title: 'Archive course?', confirmLabel: 'Archive', danger: true },
    );
    if (!ok) return;
    // Archived in this term only: the course stays in every other term.
    await CoursesAPI.update(course.course_id, { archived: true, period_id: periodId, program_id: selectedProgramId });
    if (selectedId === course.course_id) { setSelectedId(null); setDetail(null); }
    refresh();
  };
  const onRestoreCourse = async (course) => {
    if (!course || archiveBusyId) return;
    setArchiveBusyId(course.course_id);
    try {
      await CoursesAPI.update(course.course_id, { archived: false, period_id: periodId, program_id: selectedProgramId });
      refresh();
    } finally {
      setArchiveBusyId(null);
    }
  };

  // Picking a file no longer previews-then-imports on its own — it hands the file
  // to the shared Preview & Confirm overlay, which runs the dry run and shows what
  // is in the file. The year-level popup still happens, but AFTER that step and
  // still BEFORE anything is written. Order is:
  //
  //   pick file → Preview & Confirm → year-level popup (if needed) → uploadCommit → undo toast
  const handleReviewFile = () => {
    if (!pickedFile) return;
    setShowUpload(false);
    setUploadError(null);
    setUploadResult(null);
    setPosDecisions({});
    setPendingFile(pickedFile);
  };

  // What the file picker / drop zone hands over: one spreadsheet, or the
  // Program of Study PDFs together as { name, files, isPdf } (both halves at once).
  const pickFiles = (list) => {
    const files = Array.from(list || []);
    if (!files.length) return;
    const pdfs = files.filter((f) => /\.pdf$/i.test(f.name));
    setUploadError(null);
    if (pdfs.length && pdfs.length !== files.length) {
      setUploadError('Pick either the Program of Study PDFs or one spreadsheet, not both.');
      return;
    }
    if (pdfs.length) {
      if (pdfs.length > 4) { setUploadError('Pick at most 4 PDFs.'); return; }
      setPickedFile({ name: pdfs.map((f) => f.name).join(' + '), files: pdfs, isPdf: true });
      return;
    }
    if (files.length > 1) { setUploadError('Pick one spreadsheet at a time.'); return; }
    setPickedFile(files[0]);
  };

  // Bridges the year-level popup, which is user-driven and lives in JSX, back to
  // the single promise UploadPreviewFlow is awaiting inside commit(). Resolved by
  // onConfirmResolve, rejected if the user backs out of the popup.
  const resolverRef = React.useRef(null);

  // The `commit` UploadPreviewFlow calls when the user clicks "Confirm & Import".
  // It receives the dry run's payload as its 2nd argument, which is what lets the
  // year-level popup open here without paying for a second preview request.
  //
  // Returning a promise is the whole trick: the overlay awaits it, so "commit"
  // can legitimately mean "ask the user some more questions, THEN write".
  const commitCourses = (f, preview) => new Promise((resolve, reject) => {
    // Program of Study PDFs: no year-level popup (the PDF names every year);
    // send the Archive / Keep choices made under "Not in the Program of Study".
    if (preview && preview.programOfStudy) {
      const archive = (preview.programOfStudy.reconcile || [])
        .filter((r) => (posDecisions[r.course_id] || r.decision) === 'archive')
        .map((r) => r.course_id);
      CoursesAPI.uploadCommit(f, periodId, { programId: selectedProgramId, archive }).then(resolve, reject);
      return;
    }
    const unresolved = (preview && Array.isArray(preview.unassigned)) ? preview.unassigned : [];

    // Every year level recognized — nothing left to ask, so write.
    if (unresolved.length === 0) {
      CoursesAPI.uploadCommit(f, periodId, { programId: selectedProgramId })
        .then(resolve, reject);
      return;
    }

    // Otherwise hand off to the existing reconciliation popup. Nothing is written
    // until it resolves; the overlay stays up behind it, showing "Importing…".
    const init = {};
    unresolved.forEach((u) => { init[u.course_no] = ''; });   // start undecided
    setYearChoices(init);
    setResolveRows(unresolved);
    resolverRef.current = { resolve, reject, file: f };
  });

  // The popup's "Confirm & Import" — turn the user's choices into the resolutions
  // the commit endpoint expects, write, and settle the promise the overlay holds.
  const onConfirmResolve = async () => {
    const pending = resolverRef.current;
    if (!pending || uploading || !resolveRows) return;
    const yearLevelOverrides = {};
    const skipCodes = [];
    resolveRows.forEach((u) => {
      const c = yearChoices[u.course_no];
      if (c === 'SKIP') skipCodes.push(u.course_no);
      else if (c) yearLevelOverrides[u.course_no] = c;
    });
    setUploading(true); setUploadError(null);
    try {
      const r = await CoursesAPI.uploadCommit(pending.file, periodId, {
        yearLevelOverrides,
        skipCodes,
        programId: selectedProgramId,   // default program for rows with no Program column
      });
      resolverRef.current = null;
      setResolveRows(null);
      setYearChoices({});
      pending.resolve(r);               // → UploadPreviewFlow closes and raises the undo toast
    } catch (err) {
      setUploadError(err.message || 'Upload failed');
      // Leave the popup open so the user can retry — the promise stays pending.
    } finally {
      setUploading(false);
    }
  };

  // Backing out of the year-level popup abandons the import (nothing was written)
  // and drops the user back to the Preview & Confirm step they came from, rather
  // than throwing the whole file away as the old flow did.
  const onCancelResolve = () => {
    if (uploading) return;
    const pending = resolverRef.current;
    resolverRef.current = null;
    setResolveRows(null);
    setYearChoices({});
    if (pending) pending.reject(new Error('Year levels not set — nothing was imported.'));
  };

  // "Confirm & Import" succeeded (via either branch above).
  const onUploadCommitted = async (result) => {
    refresh();
    setUploadCount((n) => n + 1);
    setPickedFile(null);
    if (uploadInputRef.current) uploadInputRef.current.value = '';
    // Re-open the upload modal on its RESULTS pane — the rich import summary
    // (year breakdown, prerequisites linked, unresolved programs) is this page's
    // own and the toast doesn't replace it.
    setUploadResult(result);
    setShowUpload(true);
  };

  // Undone — put the user back where they can pick the RIGHT file.
  const onUploadUndone = async () => {
    refresh();
    setUploadCount((n) => n + 1);
    setPendingFile(null);
    setUploadResult(null);
    setResolveRows(null);
    setYearChoices({});
    setPickedFile(null);
    if (uploadInputRef.current) uploadInputRef.current.value = '';
    setShowUpload(true);
  };

  // Bulk helper: assign a choice to every row that's still undecided.
  const setAllRemaining = (choice) => {
    setYearChoices((prev) => {
      const next = { ...prev };
      (resolveRows || []).forEach((u) => { if (!next[u.course_no]) next[u.course_no] = choice; });
      return next;
    });
  };

  const unresolvedCount = (resolveRows || []).filter((u) => !yearChoices[u.course_no]).length;

  // The dialog is two panes, and they are not the same thing: one asks for a file,
  // the other reports what the import did. It titled both "Upload Course
  // Offerings", which described the pane the user had already finished.
  const uploadTitle = uploadResult ? 'Import changes summary' : 'Upload Course Offerings';

  const closeUpload = () => {
    if (uploading) return;
    // Anything still waiting on the year-level popup is abandoned, not left
    // dangling — an unsettled promise would wedge the overlay on "Importing…".
    const pending = resolverRef.current;
    resolverRef.current = null;
    if (pending) pending.reject(new Error('Import cancelled.'));
    setShowUpload(false); setPickedFile(null); setUploadError(null); setUploadResult(null);
    setResolveRows(null); setYearChoices({}); setPendingFile(null);
  };

  // Only courses that actually belong to this academic term are shown: a
  // course's Term ("1st/2nd Semester …") must match the selected period's
  // semester. This drops rows that an earlier carry-forward/adoption swept
  // into a term they don't belong to (e.g. a 2nd-Sem course in a 1st-Sem term).
  const termSem = periodSemesterOf(currentPeriod);
  const termCourses = React.useMemo(
    () => courses.filter((c) => courseSemesterOf(c) === termSem),
    [courses, termSem],
  );
  // Archived courses for THIS term's semester — matches what the grid scopes to.
  const archivedInTerm = React.useMemo(
    () => archivedCourses.filter((c) => courseSemesterOf(c) === termSem),
    [archivedCourses, termSem],
  );

  // Bucket courses by derived year level (0 = Unassigned) for the overview,
  // plus a small per-year summary (LEC/LAB totals).
  const byYear = React.useMemo(() => {
    const m = { 0: [], 1: [], 2: [], 3: [], 4: [] };
    termCourses.forEach((c) => { const y = yearLevelNum(c.year_lvl) ?? 0; m[y].push(c); });
    return m;
  }, [termCourses]);
  // Units come from the credit string ("(2) LEC" — non-credit — reads as 0 units);
  // weekly hours from the server's worked-out numbers, which count non-credit hours.
  const summarizeYear = (list) => {
    let lec = 0, lab = 0, hrs = 0;
    list.forEach((c) => {
      const parts = splitLecLab(c.credit);
      lec += Number(parts.lec) || 0;
      lab += Number(parts.lab) || 0;
      hrs += (c.numbers && Number(c.numbers.hrs_per_week)) || 0;
    });
    return { lec, lab, hrs };
  };

  // Year-detail list: courses in the selected year, narrowed by search,
  // then ordered by the Sort control. (Semester is fixed by the term, so
  // there is no per-course semester filter.)
  const visibleCourses = React.useMemo(() => {
    let rows = termCourses.filter((c) => (yearLevelNum(c.year_lvl) ?? 0) === selectedYear);
    const q = searchQuery.trim().toLowerCase();
    if (q) rows = rows.filter((c) => [c.course_no, c.course_title, c.classification, c.classification_group].filter((v) => v != null).some((v) => String(v).toLowerCase().includes(q)));
    const field = SORT_FIELDS.find((f) => f.key === sortField) || SORT_FIELDS[0];
    rows = rows.slice().sort((a, b) => {
      const cmp = String(field.get(a) || '').localeCompare(String(field.get(b) || ''), undefined, { numeric: true, sensitivity: 'base' });
      return sortDir === 'desc' ? -cmp : cmp;
    });
    return rows;
  }, [termCourses, selectedYear, searchQuery, sortField, sortDir]);

  // Prerequisites to show: prefer the free-text column (it preserves codes that
  // aren't in the catalog), splitting it into chips. A code that DOES resolve to
  // a catalog course keeps its title + click-to-navigate; others show plain.
  // Fall back to the join array for courses that only have linked prerequisites.
  const prerequisites = React.useMemo(() => {
    const join = (detail && Array.isArray(detail.prerequisites)) ? detail.prerequisites : [];
    const text = detail && detail.prerequisites_text ? String(detail.prerequisites_text).trim() : '';
    if (!text) return join;
    // Title lookup for last-semester (cross-period) prereqs that don't resolve
    // to a current-term course but DO appear in the prerequisite options.
    // Codes are compared without spaces, dashes or dots and in any case, so
    // "BIT 111L", "bit-111l" and "BIT111L" all find the same course.
    const key = (v) => String(v || '').toLowerCase().replace(/[\s.\-_]+/g, '');
    const optByCode = new Map(prereqOptions.map((o) => [key(o.course_no), o]));
    return text.split(/[,;|/\n]+/).map((s) => s.trim()).filter(Boolean)
      .filter((code) => !/^(none|n\/?a|-+)$/i.test(code))
      .map((code) => {
      const lc = key(code);
      const m = join.find((p) => p.course_no && key(p.course_no) === lc);
      if (m) return { course_id: m.course_id ?? m.id ?? null, course_no: m.course_no, course_title: m.course_title };
      // Not linked, but a known course (e.g. last semester's): still open it.
      const o = optByCode.get(lc) || courses.find((c) => key(c.course_no) === lc);
      return { course_id: o ? (o.course_id ?? o.id ?? null) : null, course_no: code, course_title: o ? o.course_title : null };
    });
  }, [detail, prereqOptions, courses]);
  // Every program that offers this course — one offering per program, each with
  // its own description. A course with none is simply not offered by anyone yet.
  const offerings = (detail && Array.isArray(detail.offerings))
    ? detail.offerings.slice().sort((a, b) => {
        const ac = (a.program && a.program.code) || '';
        const bc = (b.program && b.program.code) || '';
        return ac.localeCompare(bc);
      })
    : [];

  /* ----------------------------- Page header --------------------------- */
  // Shared across both levels so PeriodSelector + Add/Upload stay reachable.
  const yearCount = byYear[selectedYear] ? byYear[selectedYear].length : 0;

  // Program switcher — shown only when the user heads more than one program.
  // Switching re-scopes the page (returns to the year overview).
  const programSwitcher = (
    <div style={{ position: 'relative' }}>
      <button onClick={() => setProgramMenuOpen((v) => !v)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 12px', background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: 8, color: SLATE7, fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
        <span>Program: <strong style={{ color: SLATE9 }}>{currentProgram ? currentProgram.code : '—'}</strong></span>
        <ChevronDown size={15} color={SLATE5} />
      </button>
      {programMenuOpen && (
        <>
          <div onClick={() => setProgramMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 4 }} />
          <div style={{ position: 'absolute', top: '110%', right: 0, background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', minWidth: 260, padding: 6, zIndex: 5 }}>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: SLATE5, padding: '6px 10px 4px' }}>Your programs</div>
            {myPrograms.map((p) => {
              const active = p.id === selectedProgramId;
              return (
                <button key={p.id} onClick={() => { setSelectedProgramId(p.id); setProgramMenuOpen(false); setSelectedYear(null); setSelectedId(null); setSearchQuery(''); }} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%', textAlign: 'left', background: active ? SLATE1 : 'transparent', border: 'none', cursor: 'pointer', padding: '8px 10px', borderRadius: 6 }}>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: SLATE9 }}>{p.code}</span>
                    <span style={{ fontSize: 12, color: SLATE5, marginLeft: 8 }}>{p.name}</span>
                  </span>
                  {active && <Check size={15} color={ACCENT} />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );

  const pageHeader = (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}>
        {/* Program identity — LINE 1 "BSIT: Course Offerings", LINE 2 full name. */}
        <div style={{ minWidth: 0, display: 'flex', gap: 12 }}>
          <div style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, background: '#18191A', flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <h1 className={titleClass}>{programCode ? `${programCode}: Course Offerings` : coursesPending ? <Bone w={320} h={30} /> : 'Course Offerings'}</h1>
            {programName ? (
              <div className={subtitleClass}>{programName}</div>
            ) : coursesPending && <div className={subtitleClass}><Bone w={260} h={14} style={{ marginTop: 4 }} /></div>}
            {!selectedProgramId && coursesPending && <div style={{ marginTop: 8 }}><Bone w={300} h={30} style={{ borderRadius: 9999 }} /></div>}
            {selectedProgramId && (
              <div style={{ marginTop: 8 }}>
                <ProgramOfStudyChip
                  state={posState}
                  onView={() => setPosViewer({ part: null })}
                  onUpload={isCurrentTermActive && periodId ? () => setShowUpload(true) : null}
                />
                {/* Which curriculum revision each year level follows in this term (and the Program Head's change). */}
                <CurriculumYearLevels programId={selectedProgramId} periodId={periodId} refreshKey={refreshTick} onChanged={refresh} />
              </div>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10, flexShrink: 0 }}>
          {/* Program switcher sits top-right on the year overview. */}
          {hasMultiplePrograms && selectedYear == null && programSwitcher}
          {/* Upload is available at BOTH the program overview (one file can
              populate all four year levels at once) and inside a year drilldown.
              It's the only way courses enter the catalog — the list is owned by
              the school's system, so the Program Head doesn't add/edit here. */}
          {isCurrentTermActive && (
            <HeaderActions>
              <HeaderButton variant="primary" onClick={() => setShowUpload(true)} disabled={!periodId} icon={<Upload />}
                title="Bulk upload the course offerings file" aria-label="Bulk upload the course offerings file">Bulk Upload</HeaderButton>
              <UndoUploadButton entity="courses" periodId={periodId} disabled={!periodId} refreshKey={uploadCount} onUndone={refresh} />
            </HeaderActions>
          )}
        </div>
      </div>


      {/* Drilled-in only: "← Back to Year Levels  |  <Year> (n courses)". */}
      {selectedYear != null && (
        // 18px under the Program of Study line so the two don't crowd each other.
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 18, marginBottom: 16 }}>
          <button
            onClick={() => { setSelectedYear(null); setSearchQuery(''); }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'transparent', border: 'none', color: SLATE7, fontSize: 14, fontWeight: 600, cursor: 'pointer', padding: 0 }}
          >
            <ArrowLeft size={18} /> Back to Year Levels
          </button>
          <span style={{ color: '#D1D5DB' }}>|</span>
          <span style={{ fontSize: 15 }}>
            <span style={{ fontWeight: 700, color: SLATE9 }}>{yearLabelOf(selectedYear)}</span>
            {coursesPending ? <Bone w={80} h={13} style={{ display: 'inline-block', marginLeft: 6 }} /> : <span style={{ fontWeight: 500, color: SLATE5 }}> ({yearCount} {yearCount === 1 ? 'course' : 'courses'})</span>}
          </span>
        </div>
      )}

      {/* Current-term selector row — term on the left, "View Archived" on the
          right (shown only when this term has archived courses). */}
      <TermBar compact enableNextTerm right={<>
        {periodId && archivedInTerm.length > 0 && (
          <button
            type="button"
            onClick={() => setArchiveOpen(true)}
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, height: 40, padding: '0 16px', background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: 9999, color: SLATE7, fontSize: 14, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}
          >
            <Archive size={16} color={SLATE7} /> View Archived ({archivedInTerm.length})
          </button>
        )}
      </>} />

      {!isCurrentTermActive && currentPeriod && (
        <div style={{ marginBottom: 12, padding: '10px 14px', background: '#FEF3C7', border: '1px solid #FCD34D', borderRadius: 8, color: '#92400E', fontSize: 13, lineHeight: '1.4' }}>
          <strong>Read-only:</strong> {currentPeriod.label} is not the current term. Switch to the current term to make changes.
        </div>
      )}
      <TermOpenNote what="this semester's course offerings" />
      {coursesError && termCourses.length > 0 && (
        <div role="alert" style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 8, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 13 }}>
          Couldn’t refresh the courses ({coursesError}). Showing the list as it was; reload the page to try again.
        </div>
      )}
    </>
  );

  // The course list could not be read (and there is none to keep): an error, not "No courses yet".
  const coursesErrorState = (
    <div role="alert" style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, textAlign: 'center' }}>
      <div style={{ width: 92, height: 92, borderRadius: 12, background: '#FEF2F2', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <AlertTriangle size={40} color="#B91C1C" />
      </div>
      <div style={{ fontSize: 18, fontWeight: 600, color: '#18191A' }}>Couldn’t load the courses</div>
      <div style={{ color: SLATE5, maxWidth: 420 }}>{coursesError} Reload the page to try again.</div>
    </div>
  );

  // Shared empty / no-term placeholder (year overview only).
  const emptyState = (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
      <div style={{ width: 92, height: 92, borderRadius: 12, background: '#F3F4F6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Clipboard size={40} color="#9CA3AF" />
      </div>
      <div style={{ fontSize: 18, fontWeight: 600, color: '#18191A' }}>{periodId ? ('No courses for ' + programLabel + ' yet') : 'No academic term selected'}</div>
      <div style={{ color: SLATE5, textAlign: 'center', maxWidth: 420 }}>{periodId ? 'Use Upload Course Offerings to import this term’s curriculum from the school’s system. Each term keeps its own courses — a new sem/term starts empty.' : 'Select an academic term to view its curriculum.'}</div>
    </div>
  );

  // Shown when the signed-in user heads NO program in this term — a friendly
  // blocked state instead of wrong/empty curriculum data.
  const blockedState = (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
      <div style={{ width: 92, height: 92, borderRadius: 12, background: '#FEF3C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <AlertTriangle size={40} color="#B45309" />
      </div>
      <div style={{ fontSize: 18, fontWeight: 600, color: '#18191A' }}>No program assigned for this term</div>
      <div style={{ color: SLATE5, textAlign: 'center', maxWidth: 440 }}>
        You're not set as a Program Head for any program in {currentPeriod ? currentPeriod.label : 'this term'}. Ask your Dean to assign you, or switch to a term where you're already assigned.
      </div>
    </div>
  );

  // Sort + Search controls for the year-detail level. The Sort button shows
  // the active field + direction (e.g. "Sort: Code ↑"); the menu lets you pick
  // the field and toggle ascending/descending.
  const sortFieldDef = SORT_FIELDS.find((f) => f.key === sortField) || SORT_FIELDS[0];
  const controlsBar = (
    <div className={syllabusStyles.header} style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <div className={syllabusStyles['section-select']} style={{ display: 'flex', alignItems: 'center', padding: '6px 12px', height: 40, borderRadius: 9999, background: 'transparent', border: '1px solid #D1D5DB', flex: '0 1 360px', minWidth: 220, maxWidth: 420 }}>
        <Search size={16} style={{ marginRight: 8, color: '#374151' }} />
        <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search courses" style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 14 }} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ position: 'relative' }}>
          <button onClick={() => setSortOpen((v) => !v)} style={{ height: 40, display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', background: 'transparent', border: '1px solid #D1D5DB', borderRadius: 9999, color: SLATE7, cursor: 'pointer', fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap' }}>
            <span>Sort: {sortFieldDef.short}</span>
            {sortDir === 'asc' ? <ArrowUp size={16} color={SLATE7} strokeWidth={3} /> : <ArrowDown size={16} color={SLATE7} strokeWidth={3} />}
          </button>
          {sortOpen && (
            <>
              {/* click-away backdrop */}
              <div onClick={() => setSortOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 4 }} />
              <div style={{ position: 'absolute', top: '110%', left: 0, background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', width: 210, padding: 6, zIndex: 5 }}>
                <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: SLATE5, padding: '6px 10px 4px' }}>Sort by</div>
                {SORT_FIELDS.map((f) => {
                  const active = sortField === f.key;
                  return (
                    <button key={f.key} onClick={() => setSortField(f.key)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', background: active ? SLATE1 : 'transparent', border: 'none', cursor: 'pointer', padding: '8px 10px', borderRadius: 6, color: '#18191A', fontSize: 14, fontWeight: active ? 600 : 500 }}>
                      <span>{f.label}</span>
                      {active && <Check size={15} color={ACCENT} />}
                    </button>
                  );
                })}
                <div style={{ height: 1, background: SLATE2, margin: '6px 4px' }} />
                <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: SLATE5, padding: '2px 10px 4px' }}>Order</div>
                <button onClick={() => setSortDir('asc')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', background: sortDir === 'asc' ? SLATE1 : 'transparent', border: 'none', cursor: 'pointer', padding: '8px 10px', borderRadius: 6, color: '#18191A', fontSize: 14 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><ArrowUp size={15} color="#374151" /> Ascending</span>
                  {sortDir === 'asc' && <Check size={15} color={ACCENT} />}
                </button>
                <button onClick={() => setSortDir('desc')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', background: sortDir === 'desc' ? SLATE1 : 'transparent', border: 'none', cursor: 'pointer', padding: '8px 10px', borderRadius: 6, color: '#18191A', fontSize: 14 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><ArrowDown size={15} color="#374151" /> Descending</span>
                  {sortDir === 'desc' && <Check size={15} color={ACCENT} />}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  /* --------------------- Level 1: year overview ------------------------ */
  const yearTiles = [
    ...YEAR_DEFS.map((y) => ({ n: y.n, label: y.label })),
    ...(byYear[0].length > 0 ? [{ n: 0, label: 'Unassigned' }] : []),
  ];
  const openYear = (n) => { setSearchQuery(''); setSelectedYear(n); };
  const yearOverview = (
    <>
      {pageHeader}
      {coursesPending ? (
        <div data-focus-inset style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', paddingTop: 8, paddingBottom: 4 }}>
          <Loading label="Loading the year levels">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(max(200px, (100% - 48px) / 4), 1fr))', gap: 16 }}>
              {YEAR_DEFS.map((y) => <YearCardSkeleton key={y.n} />)}
            </div>
          </Loading>
        </div>
      ) : !periodId ? emptyState
        : noProgramAssigned ? blockedState
        : termCourses.length === 0 ? (coursesError ? coursesErrorState : emptyState) : (
        <div data-focus-inset style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', paddingTop: 8, paddingBottom: 4 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(max(200px, (100% - 48px) / 4), 1fr))', gap: 16 }}>
            {yearTiles.map((y) => (
              <YearCard key={y.n} label={y.label} count={byYear[y.n].length} summary={summarizeYear(byYear[y.n])} onOpen={() => openYear(y.n)} />
            ))}
          </div>
        </div>
      )}
    </>
  );

  /* ---------------------- Level 2: year detail ------------------------- */
  // (yearCount + the program › year breadcrumb live in pageHeader above.)
  const yearDetail = (
    <>
      {pageHeader}
      {controlsBar}

      {coursesPending ? (
        <div data-focus-inset style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', paddingTop: 8, paddingBottom: 4 }}>
          <Loading label="Loading the courses">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(max(230px, (100% - 48px) / 4), 1fr))', gap: 16, alignItems: 'start' }}>
              {Array.from({ length: 8 }, (_, i) => <CourseCardSkeleton key={i} />)}
            </div>
          </Loading>
        </div>
      ) : visibleCourses.length > 0 ? (
        <div data-focus-inset style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', paddingTop: 8, paddingBottom: 4 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(max(230px, (100% - 48px) / 4), 1fr))', gap: 16, alignItems: 'start' }}>
            {visibleCourses.map((c) => <CourseCard key={c.course_id} course={c} onOpen={setSelectedId} />)}
          </div>
        </div>
      ) : (yearCount === 0 && coursesError) ? coursesErrorState : (
        <div style={{ flex: '1 1 auto', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: '40px 20px', textAlign: 'center' }}>
          <div style={{ width: 84, height: 84, borderRadius: 12, background: '#F3F4F6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {yearCount === 0 ? <Clipboard size={36} color="#9CA3AF" /> : <Search size={34} color="#9CA3AF" />}
          </div>
          {yearCount === 0 ? (
            <>
              <div style={{ fontSize: 17, fontWeight: 600, color: '#18191A' }}>No courses in {yearLabelOf(selectedYear)} yet</div>
              <div style={{ color: SLATE5, maxWidth: 420 }}>
                {isCurrentTermActive
                  ? 'Use Upload Course Offerings to import this year level’s curriculum from the school’s system.'
                  : 'This term is closed, so its curriculum can’t be edited.'}
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 17, fontWeight: 600, color: '#18191A' }}>No matching courses</div>
              <div style={{ color: SLATE5, maxWidth: 420 }}>Nothing matches “{searchQuery}”. Try a different search.</div>
            </>
          )}
        </div>
      )}
    </>
  );

  /* --------------------------- Detail view -----------------------------
     Full-page, read-only. Header card + Prerequisites are always shown; the
     Course Offerings (revisions) sit behind a reveal button so the page stays
     focused on the course info until the user asks for the revision history. */
  const detailView = headerCourse && (
    <div data-focus-inset style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', paddingBottom: 8 }}>
      {/* Back */}
      <button
        onClick={() => (reference ? setReference(null) : setSelectedId(null))}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'transparent', border: 'none', color: SLATE7, fontSize: 14, fontWeight: 600, cursor: 'pointer', padding: '4px 0', marginBottom: 14 }}
      >
        <ArrowLeft size={18} /> {reference && selectedId != null && detail ? 'Back to ' + detail.course_no : 'Back to Course Offerings'}
      </button>

      {/* Opened from a prerequisite in another term: where it is, and the way back. */}
      {!reference && jumpNote && (
        <div role="note" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14, padding: '8px 12px', borderRadius: 10, background: SLATE05, border: '1px solid ' + SLATE2, fontSize: 13, color: SLATE7 }}>
          <Clock size={14} color={SLATE5} />
          <span>From <strong style={{ color: SLATE9 }}>{jumpNote.label}</strong>{jumpNote.writable ? '' : ' · view only'}</span>
          {jumpNote.back && (
            <button type="button" onClick={goBackFromJump}
              style={{ marginLeft: 'auto', padding: 0, border: 'none', background: 'transparent', font: 'inherit', fontWeight: 600, color: SLATE9, textDecoration: 'underline', cursor: 'pointer' }}>
              Back to {jumpNote.back.code}{jumpNote.back.label ? ' (' + jumpNote.back.label + ')' : ''}
            </button>
          )}
        </div>
      )}

      {/* A course only in the curriculum or the catalog: read-only, from where it was found. */}
      {reference && (
        <div role="note" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 14, padding: '8px 12px', borderRadius: 10, background: SLATE05, border: '1px solid ' + SLATE2, fontSize: 13, color: SLATE7 }}>
          <FileText size={14} color={SLATE5} />
          {reference.source === 'curriculum'
            ? <span>Not offered in any term yet · from the Program of Study{reference.revision ? ' Rev ' + String(reference.revision).replace(/^0+(?=\d)/, '') : ''} · view only</span>
            : reference.shared
              ? <span>Shared course (GE / PE / NSTP) · from the built-in catalog · view only</span>
              : <span>Another program's course · from the built-in catalog · view only</span>}
        </div>
      )}

      {/* Header card — read-only. Course details are owned by the school's
          system and imported via Upload, so there's no edit affordance — only
          Archive, for a course that's no longer offered by the program. */}
      <div style={{ border: '1px solid ' + SLATE2, borderRadius: 14, padding: 22, background: '#FFFFFF', boxShadow: '0 1px 3px rgba(15,23,42,0.05)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'inline-block', fontSize: 12, fontWeight: 600, color: '#18191A', background: SLATE1, border: '1px solid ' + SLATE2, padding: '3px 10px', borderRadius: 9999, marginBottom: 10 }}>
              {headerCourse.course_no}
            </div>
            <h2 style={{ margin: 0, fontSize: 24, fontWeight: 600, color: SLATE9, letterSpacing: '-0.01em' }}>{headerCourse.course_title}</h2>
          </div>
          {canEditCourse && (
            <button
              type="button"
              onClick={() => onArchiveCourse(headerCourse)}
              title="Remove this course from this term's offerings (restorable from View Archived)"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 38, padding: '0 16px', flexShrink: 0, background: '#FFFFFF', border: '1px solid #FCA5A5', borderRadius: 8, color: '#B91C1C', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
            >
              <Archive size={15} /> Archive
            </button>
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 18, marginTop: 20 }}>
          <MetaLabel label="Credit" value={headerCourse.credit} />
          <MetaLabel label="Contact Hrs" value={headerCourse.contact_hrs} />
          <MetaLabel label="Classification" value={headerCourse.classification_group ? headerCourse.classification + ' (' + headerCourse.classification_group + ')' : headerCourse.classification} />
          <MetaLabel label="CMO" value={headerCourse.cmo} />
          <MetaLabel label="Year Level" value={headerCourse.year_lvl} />
          <MetaLabel label="Term" value={headerCourse.term} />
        </div>
        {/* Where this course's numbers came from — only for courses a kept
            Program of Study lists (not hand- or spreadsheet-added ones). */}
        {!reference && detail && detail.source && (
          <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid ' + SLATE2, fontSize: 13, color: SLATE7, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <FileText size={14} color={SLATE5} />
            <span>Source: Program of Study{detail.source.revision ? ' Rev ' + detail.source.revision : ''}</span>
            {detail.source.part_label && <span>· <strong style={{ color: SLATE9 }}>{detail.source.part_label}</strong></span>}
            <span>·</span>
            <button type="button" onClick={() => setPosViewer({ part: detail.source.part_label })}
              disabled={!posState.data}
              style={{ padding: 0, border: 'none', background: 'transparent', font: 'inherit', fontWeight: 700, color: SLATE9, textDecoration: 'underline', cursor: posState.data ? 'pointer' : 'default' }}>
              View
            </button>
          </div>
        )}
      </div>

      {/* Description — the registrar's, from the built-in catalog (Program Documents updates it). */}
      <div style={{ marginTop: 24 }}>
        <SectionTitle right={canEditCourse && !descEditing ? (
          <button type="button" onClick={() => { setDescDraft(termDescription(headerCourse) || headerCourse.catalog_description || ''); setDescEditing(true); }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 12px', borderRadius: 8, border: '1px solid ' + SLATE3, background: '#FFFFFF', color: SLATE9, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            <Edit2 size={13} /> Edit description
          </button>
        ) : null}>Description</SectionTitle>
        <div style={{ border: '1px solid ' + SLATE2, borderRadius: 12, padding: 16, background: '#FFFFFF', fontSize: 14, lineHeight: 1.6, color: SLATE7 }}>
          {descEditing ? (
            <>
              <textarea value={descDraft} onChange={(e) => setDescDraft(e.target.value)} rows={6} maxLength={4000} aria-label="Course description"
                style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #D1D5DB', borderRadius: 8, padding: 10, font: 'inherit', fontSize: 14, lineHeight: 1.6, resize: 'vertical' }} />
              <div style={{ fontSize: 12, color: SLATE5, marginTop: 6 }}>Keep it within the CHED-approved context. Saved for {currentPeriod ? currentPeriod.label : 'this term'} only.</div>
              {descError && <div role="alert" style={{ color: '#B91C1C', fontSize: 13, marginTop: 6 }}>{descError}</div>}
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button type="button" onClick={() => saveDescription(headerCourse)} disabled={descSaving}
                  style={{ height: 32, padding: '0 14px', borderRadius: 8, border: 'none', background: '#18191A', color: '#FFFFFF', fontWeight: 600, fontSize: 13, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 }}>{descSaving && <ShimmerProgressBar inline width={28} label="Saving the description" />}{descSaving ? 'Saving…' : 'Save'}</button>
                <button type="button" onClick={() => setDescEditing(false)} disabled={descSaving}
                  style={{ height: 32, padding: '0 14px', borderRadius: 8, border: '1px solid ' + SLATE3, background: '#FFFFFF', color: SLATE9, fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>Cancel</button>
              </div>
            </>
          ) : (
            termDescription(headerCourse) || headerCourse.catalog_description || <span style={{ color: SLATE5, fontStyle: 'italic' }}>The Program of Study has no description for this course yet.</span>
          )}
          {!descEditing && headerCourse.description_edited_at && (
            <div style={{ marginTop: 10, fontSize: 12, color: SLATE5 }}>
              <span style={{ display: 'inline-block', fontWeight: 600, color: '#1D4ED8', background: '#EFF6FF', borderRadius: 9999, padding: '1px 8px', marginRight: 6 }}>Edited</span>
              by {headerCourse.description_edited_by_name || 'someone'} · {new Date(headerCourse.description_edited_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
            </div>
          )}
          {!descEditing && headerCourse.catalog_description && termDescription(headerCourse) && termDescription(headerCourse) !== headerCourse.catalog_description && (
            <details style={{ marginTop: 10 }}>
              <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600, color: SLATE7 }}>Original description (Program of Study)</summary>
              <div style={{ marginTop: 6, color: SLATE5 }}>{headerCourse.catalog_description}</div>
            </details>
          )}
        </div>
      </div>

      {/* While the detail loads: the Numbers boxes' shape. */}
      {!reference && openKey && detailFor !== openKey && (
        <div style={{ marginTop: 24 }}>
          <SectionTitle>Numbers</SectionTitle>
          <Loading label="Loading the course's numbers">
            <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 240px), 1fr))', gap: 10 }}>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} style={{ border: '1px solid ' + SLATE2, borderRadius: 10, padding: '10px 12px', background: SLATE05, display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <Bone w="45%" h={10} /><Bone w={50} h={18} /><Bone w="80%" h={11} />
                </div>
              ))}
            </div>
          </Loading>
        </div>
      )}

      {/* Numbers — every value implied by LEC / LAB / Hrs per week. */}
      {!reference && detail && detail.numbers && (
        <div style={{ marginTop: 24 }}>
          <SectionTitle>Numbers</SectionTitle>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 240px), 1fr))', gap: 10 }}>
            {numberRows(detail.numbers).map((r) => (
              <div key={r.label} style={{ border: '1px solid ' + SLATE2, borderRadius: 10, padding: '10px 12px', background: SLATE05, minWidth: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: SLATE5 }}>{r.label}</div>
                <div style={{ fontSize: 18, fontWeight: 700, color: SLATE9, marginTop: 2 }}>{r.value}</div>
                <div style={{ fontSize: 12, color: SLATE5, marginTop: 2, lineHeight: 1.4 }}>{r.how}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Prerequisites and co-requisites: each code resolved across this program's terms, its
          curriculum and the catalog (GET /courses/:id/requisites). Text requirements ("3rd Year
          Standing") are plain grey chips; a code that resolves nowhere is dashed. */}
      <div style={{ marginTop: 24 }}>
        <SectionTitle>Prerequisites</SectionTitle>
        {(() => {
          // A reference page lists its curriculum's text, not resolved; a term course uses the resolver
          // (falling back to the old list while it loads).
          const items = reference
            ? String(reference.prerequisites_text || '').split(/[,;|/\n]+/).map((t) => t.trim()).filter((t) => t && !/^(none|n\/?a|-+)$/i.test(t)).map((t) => ({ kind: 'text', code: t, label: t }))
            : (requisites ? requisites.prerequisites : prerequisites.map((p) => ({ kind: 'course', code: p.course_no, title: p.course_title, course_id: p.course_id, source: p.course_id != null ? 'term' : 'none' })));
          // Nothing to show yet (the old list is empty too): chip-shaped placeholders, not "No prerequisites".
          if (!reference && openKey && requisitesFor !== openKey && !items.length) {
            return (
              <Loading label="Loading prerequisites">
                <div aria-hidden="true" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {[96, 128, 84].map((w) => <Bone key={w} w={w} h={36} style={{ borderRadius: 9999 }} />)}
                </div>
              </Loading>
            );
          }
          const coreqs = reference
            ? String(reference.corequisites_text || '').split(/[,;|/\n]+/).map((t) => t.trim()).filter(Boolean).map((t) => ({ kind: 'text', code: t, label: t }))
            : (requisites ? requisites.corequisites : []);
          if (!items.length && !coreqs.length) {
            return <div style={{ fontSize: 14, color: SLATE5, fontStyle: 'italic' }}>No prerequisites</div>;
          }
          return (
            <>
              {items.length > 0
                ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{items.map((p, i) => <RequisiteChip key={p.code + i} item={p} onOpen={openRequisite} />)}</div>
                : <div style={{ fontSize: 14, color: SLATE5, fontStyle: 'italic' }}>No prerequisites</div>}
              {coreqs.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: SLATE7 }}>Co-requisite{coreqs.length === 1 ? '' : 's'}:</span>
                  {coreqs.map((p, i) => <RequisiteChip key={'co' + p.code + i} item={p} onOpen={openRequisite} />)}
                </div>
              )}
            </>
          );
        })()}
      </div>

    </div>
  );

  const content = (
    <div style={{ background: '#FFFFFF', height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Full-width body so the card grids use all available horizontal space
          (the search input is independently capped, so it won't stretch). */}
      <div style={{ width: '100%', flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {(selectedId != null || reference) ? (detailView || (openKey && detailFor !== openKey && (
          // A course opened from another term has no list entry for the header: its shape until the detail arrives.
          <Loading label="Loading the course">
            <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingTop: 4 }}>
              <Bone w={190} h={18} />
              <div style={{ border: '1px solid ' + SLATE2, borderRadius: 14, padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <Bone w={90} h={12} /><Bone w="50%" h={26} /><Bone w="80%" h={14} /><Bone w="65%" h={14} />
              </div>
            </div>
          </Loading>
        ))) : (selectedYear == null ? yearOverview : yearDetail)}
      </div>

      {/* Both panes of this dialog — pick a file, and the import summary that
          Preview & Confirm hands back to. DialogShell gives it the same fade +
          scale as every other dialog, and it shares the one app backdrop, so the
          preview can fade out into this without the dim blinking between them. */}
      <DialogShell
        open={showUpload}
        onBackdropClick={closeUpload}
        ariaLabel={uploadTitle}
        panelStyle={{ width: 'min(560px, 94vw)', maxHeight: '90vh', overflowY: 'auto', background: '#FFFFFF', borderRadius: 10, padding: 24, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 10px 30px rgba(0,0,0,0.15)' }}
      >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: 20, fontWeight: 600, color: '#18191A' }}>{uploadTitle}</div>
              <button onClick={closeUpload} disabled={uploading} style={{ background: 'transparent', border: 'none', cursor: uploading ? 'not-allowed' : 'pointer', padding: 0, lineHeight: 0, display: 'inline-flex', alignItems: 'center' }}><X size={22} color="#18191A" /></button>
            </div>

            {!uploadResult ? (
              <>
                <div
                  onClick={() => uploadInputRef.current && uploadInputRef.current.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); pickFiles(e.dataTransfer.files); }}
                  style={{ border: '2px dashed #D1D5DB', borderRadius: 8, padding: 28, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, cursor: 'pointer', textAlign: 'center' }}
                >
                  <Upload size={36} color="#9CA3AF" />
                  <div style={{ fontWeight: 600, color: '#18191A', overflowWrap: 'anywhere' }}>{pickedFile ? pickedFile.name : 'Drag & drop file(s) here'}</div>
                  <div style={{ color: SLATE5, fontSize: 13 }}>The Program of Study workbook (.xlsx) or curriculum (.docx), the Program of Study PDFs (pick both at once), or one .xlsx, .xls or .csv course list</div>
                  <input type="file" multiple ref={uploadInputRef} accept=".pdf,.csv,.xlsx,.xls,.docx" onChange={(e) => pickFiles(e.target.files)} style={{ display: 'none' }} />
                </div>
                <div style={{ fontSize: 12, color: SLATE5, lineHeight: 1.5, background: SLATE05, border: '1px solid ' + SLATE2, borderRadius: 8, padding: '10px 12px' }}>
                  <strong>Program of Study workbook</strong> (recommended): the registrar’s “Rev … PROGRAM OF STUDY.xlsx”. Every sheet is read: the curriculum (year, semester, units, hours, prerequisites), the classifications, the descriptions and the course → PO mapping. Each semester’s courses go to that semester’s term. The PDFs (1st–2nd Year, 3rd–4th Year) work too.
                </div>
                <div style={{ fontSize: 12, color: SLATE5, lineHeight: 1.5, background: SLATE05, border: '1px solid ' + SLATE2, borderRadius: 8, padding: '10px 12px' }}>
                  <strong>Spreadsheet:</strong> needs a <strong>Course No.</strong> and <strong>Course Title</strong> column. Optional: Units, Contact Hours, CMO, Year Level, Prerequisites. Existing courses are updated. Classification and description are built in (from the Program of Study), so the file doesn't need them.
                </div>
                {uploadError && <div style={{ color: '#B91C1C', fontSize: 13 }}>{uploadError}</div>}
                <div style={{ display: 'flex', gap: 12 }}>
                  <button disabled={uploading} onClick={closeUpload} style={{ flex: 1, height: 40, background: '#FFFFFF', border: '1px solid #18191A', borderRadius: 8, color: '#18191A', cursor: uploading ? 'not-allowed' : 'pointer', fontWeight: 500 }}>Cancel</button>
                  <button disabled={!pickedFile} onClick={handleReviewFile} style={{ flex: 1, height: 40, background: '#18191A', border: 'none', borderRadius: 8, color: '#FFFFFF', cursor: pickedFile ? 'pointer' : 'not-allowed', fontWeight: 500, opacity: pickedFile ? 1 : 0.6 }}>Review file</button>
                </div>
              </>
            ) : (
              <>
                <div style={{ fontSize: 14, color: SLATE7, lineHeight: 1.6 }}>
                  <div><strong style={{ color: '#047857' }}>{uploadResult.inserted}</strong> added · <strong style={{ color: '#1D4ED8' }}>{uploadResult.updated}</strong> updated · <strong style={{ color: '#92400E' }}>{uploadResult.skipped}</strong> skipped</div>
                  {/* Where each semester's courses went (a file can cover both semesters). */}
                  {uploadResult.termSummary && <div style={{ marginTop: 4 }}>{uploadResult.termSummary}</div>}

                  {/* WHICH courses were added / updated — lists the actual rows so
                      the user can see exactly what changed, not just the counts. */}
                  {['added', 'updated'].map((kind) => {
                    const items = kind === 'added' ? uploadResult.addedCourses : uploadResult.updatedCourses;
                    if (!Array.isArray(items) || items.length === 0) return null;
                    const color = kind === 'added' ? '#047857' : '#1D4ED8';
                    const label = kind === 'added' ? 'Added' : 'Updated';
                    return (
                      <div key={kind} style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid ' + SLATE2 }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: SLATE7, marginBottom: 6 }}>
                          {label} course{items.length === 1 ? '' : 's'} <span style={{ color }}>({items.length})</span>
                        </div>
                        <div style={{ maxHeight: 168, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4, paddingRight: 4 }}>
                          {items.map((c, i) => (
                            <div key={c.code + '-' + i} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 12.5 }}>
                              <span style={{ fontWeight: 700, color: SLATE9, minWidth: 70, flexShrink: 0 }}>{c.code}</span>
                              <span title={c.title || ''} style={{ color: SLATE7, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.title}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}

                  {/* Resolutions chosen in the "Set year levels" review step. */}
                  {(uploadResult.assignedViaPopup > 0 || uploadResult.notImported > 0) && (
                    <div style={{ marginTop: 4 }}>
                      {uploadResult.assignedViaPopup > 0 && (
                        <><strong style={{ color: '#7C3AED' }}>{uploadResult.assignedViaPopup}</strong> year level{uploadResult.assignedViaPopup === 1 ? '' : 's'} set via review</>
                      )}
                      {uploadResult.assignedViaPopup > 0 && uploadResult.notImported > 0 && ' · '}
                      {uploadResult.notImported > 0 && (
                        <><strong style={{ color: '#92400E' }}>{uploadResult.notImported}</strong> not imported</>
                      )}
                    </div>
                  )}

                  {/* Per-year distribution — shows how the uploaded courses routed
                      across the four year levels, plus any that couldn't be
                      matched (Unassigned), so the user can spot rows to fix. */}
                  {uploadResult.yearBreakdown && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid ' + SLATE2 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: SLATE7, marginBottom: 6 }}>Distribution by year level</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {YEAR_DEFS.map((y) => (
                          <span key={y.n} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 9999, background: SLATE05, border: '1px solid ' + SLATE2, fontSize: 12.5, color: SLATE7 }}>
                            {y.label} <strong style={{ color: SLATE9 }}>{uploadResult.yearBreakdown[y.long] || 0}</strong>
                          </span>
                        ))}
                        {/* With the review step, Unassigned is normally 0 — show
                            the chip only if any slipped through (e.g. an API
                            import that bypassed the popup). */}
                        {(uploadResult.yearBreakdown.unassigned || 0) > 0 && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 9999, background: '#FEF3C7', border: '1px solid #FCD34D', fontSize: 12.5, color: '#92400E' }}>
                            Unassigned <strong style={{ color: '#92400E' }}>{uploadResult.yearBreakdown.unassigned}</strong>
                          </span>
                        )}
                      </div>
                      {uploadResult.yearBreakdown.unassigned > 0 && (
                        <div style={{ marginTop: 6, fontSize: 11.5, color: SLATE5 }}>
                          Re-upload with a recognizable year level to place these courses.
                        </div>
                      )}
                      {uploadResult.inferredYearCount > 0 && (
                        <div style={{ marginTop: 6, fontSize: 11.5, color: SLATE5 }}>
                          {uploadResult.inferredYearCount} year level{uploadResult.inferredYearCount === 1 ? '' : 's'} inferred from the course code.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Per-program distribution — shows which program each course
                      was tied to (from a Program column, or the program you're
                      viewing). */}
                  {uploadResult.programBreakdown && Object.keys(uploadResult.programBreakdown).length > 0 && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid ' + SLATE2 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: SLATE7, marginBottom: 6 }}>Distribution by program</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {Object.entries(uploadResult.programBreakdown).map(([code, n]) => {
                          const isUn = code === 'Unassigned';
                          return (
                            <span key={code} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 9999, background: isUn ? '#FEF3C7' : SLATE05, border: '1px solid ' + (isUn ? '#FCD34D' : SLATE2), fontSize: 12.5, color: isUn ? '#92400E' : SLATE7 }}>
                              {code} <strong style={{ color: isUn ? '#92400E' : SLATE9 }}>{n}</strong>
                            </span>
                          );
                        })}
                      </div>
                      {Array.isArray(uploadResult.unresolvedPrograms) && uploadResult.unresolvedPrograms.length > 0 && (
                        <div style={{ marginTop: 6, fontSize: 11.5, color: '#92400E' }}>
                          Program{uploadResult.unresolvedPrograms.length === 1 ? '' : 's'} not found in this term (left Unassigned): {uploadResult.unresolvedPrograms.join(', ')}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Program of Study import: what was archived (and where its
                      links went), and the kept PDFs. */}
                  {uploadResult.programOfStudy && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid ' + SLATE2 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: SLATE7, marginBottom: 6 }}>
                        Program of Study · {uploadResult.programOfStudy.semesterLabel}
                      </div>
                      {uploadResult.programOfStudy.archived.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
                          <div>Archived <strong>{uploadResult.programOfStudy.archived.length}</strong> (restore from View Archived):</div>
                          {uploadResult.programOfStudy.archived.map((a) => {
                            const m = uploadResult.programOfStudy.merged.find((x) => x.from === a.code);
                            const moved = m ? [m.assignments && m.assignments + ' assignment(s)', m.consultants && m.consultants + ' consultant link(s)'].filter(Boolean) : [];
                            return (
                              <div key={a.code} style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 700, color: SLATE9, minWidth: 70 }}>{a.code}</span>
                                <span style={{ color: SLATE7 }}>{a.reason}{moved.length ? ' · moved ' + moved.join(', ') + ' to ' + m.to : ''}</span>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div style={{ fontSize: 12.5, color: SLATE5 }}>No courses archived.</div>
                      )}
                      {uploadResult.programOfStudy.documents && (
                        <div style={{ marginTop: 6, fontSize: 12.5, color: SLATE5 }}>
                          PDFs kept: {uploadResult.programOfStudy.documents.stored}
                          {uploadResult.programOfStudy.documents.superseded > 0 && ' · ' + uploadResult.programOfStudy.documents.superseded + ' older file(s) moved to Previous versions'}
                          {' · '}open them from “Program of Study · View” under the title.
                        </div>
                      )}
                    </div>
                  )}

                  {uploadResult.prerequisitesLinked > 0 && (
                    <div style={{ marginTop: 4 }}>
                      <strong style={{ color: '#7C3AED' }}>{uploadResult.prerequisitesLinked}</strong> prerequisite link{uploadResult.prerequisitesLinked === 1 ? '' : 's'} created
                    </div>
                  )}
                  {Array.isArray(uploadResult.unresolvedPrereqs) && uploadResult.unresolvedPrereqs.length > 0 && (
                    <div style={{ marginTop: 6, fontSize: 13, color: '#92400E' }}>
                      Unmatched prerequisite codes (skipped): {uploadResult.unresolvedPrereqs.join(', ')}
                    </div>
                  )}
                  {Array.isArray(uploadResult.errors) && uploadResult.errors.length > 0 && (
                    <ul style={{ margin: '10px 0 0', paddingLeft: 18, color: SLATE5, fontSize: 13 }}>
                      {uploadResult.errors.slice(0, 8).map((e, i) => (<li key={i}>Row {e.row}: {e.message}</li>))}
                      {uploadResult.errors.length > 8 && <li>…and {uploadResult.errors.length - 8} more</li>}
                    </ul>
                  )}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button onClick={closeUpload} style={{ height: 40, padding: '0 20px', background: '#18191A', border: 'none', borderRadius: 8, color: '#FFFFFF', cursor: 'pointer', fontWeight: 500 }}>Done</button>
                </div>
              </>
            )}
      </DialogShell>

      {/* "Set year levels" review step. Opens only when the dry run found courses
          whose year level we couldn't recognize, and now runs AFTER the Preview &
          Confirm overlay rather than instead of it. Confirm stays disabled until
          every row has a year or is marked "Don't import" (so nothing is silently
          imported as Unassigned).

          z-index 120/121, not 6/7: it now opens ON TOP of UploadPreviewFlow's
          backdrop (z-index 70). At 6 it would render behind it — present in the
          DOM, invisible on screen, and the import would hang forever waiting on a
          popup the user cannot see.

          Backing out (X / Cancel / backdrop) returns to the preview step via
          onCancelResolve; it no longer throws the whole file away. */}
      {resolveRows && (
        <>
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 120 }} onClick={onCancelResolve} />
          <div role="dialog" aria-modal="true" style={{ position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: 'min(720px, 96vw)', maxHeight: '90vh', background: '#FFFFFF', borderRadius: 12, zIndex: 121, display: 'flex', flexDirection: 'column', boxShadow: '0 20px 48px rgba(0,0,0,0.22)' }}>
            {/* Header + bulk helper */}
            <div style={{ padding: '18px 20px 14px', borderBottom: '1px solid ' + SLATE2 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 18, fontWeight: 700, color: SLATE9 }}>Set year levels</div>
                  <div style={{ fontSize: 13, color: SLATE5, marginTop: 4, lineHeight: 1.5 }}>
                    {resolveRows.length} course{resolveRows.length === 1 ? '' : 's'} had a year level we couldn’t recognize. Choose a year for each, or mark it <strong>Don’t import</strong>. Nothing is saved until you confirm.
                  </div>
                </div>
                <button onClick={onCancelResolve} disabled={uploading} aria-label="Close" style={{ background: 'transparent', border: 'none', cursor: uploading ? 'not-allowed' : 'pointer', padding: 4, lineHeight: 0, color: SLATE5, flexShrink: 0 }}><X size={20} /></button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: SLATE7 }}>Set all remaining to:</span>
                {YEAR_DEFS.map((y) => (
                  <button key={y.n} type="button" onClick={() => setAllRemaining(y.long)} style={{ height: 28, padding: '0 10px', borderRadius: 9999, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', border: '1px solid ' + SLATE3, background: '#FFFFFF', color: SLATE7 }}>{y.label.replace(' Year', ' Yr')}</button>
                ))}
                <button type="button" onClick={() => setAllRemaining('SKIP')} style={{ height: 28, padding: '0 10px', borderRadius: 9999, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', border: '1px solid ' + SLATE3, background: '#FFFFFF', color: SLATE5 }}>Don’t import</button>
              </div>
            </div>

            {/* Per-course rows */}
            <div style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '4px 20px' }}>
              {resolveRows.map((u) => {
                const choice = yearChoices[u.course_no] || '';
                return (
                  <div key={u.course_no} style={{ padding: '12px 0', borderBottom: '1px solid ' + SLATE2 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
                      <div style={{ minWidth: 0 }}>
                        <span style={{ fontWeight: 700, color: SLATE9 }}>{u.course_no}</span>
                        <span style={{ color: SLATE7 }}> — {u.course_title}</span>
                      </div>
                      <div style={{ fontSize: 12, color: SLATE5, whiteSpace: 'nowrap' }}>
                        Found: <span style={{ fontStyle: 'italic' }}>{u.raw_year_level ? '“' + u.raw_year_level + '”' : '(blank)'}</span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                      {YEAR_DEFS.map((y) => {
                        const sel = choice === y.long;
                        return (
                          <button key={y.n} type="button" onClick={() => setYearChoices((p) => ({ ...p, [u.course_no]: y.long }))}
                            style={{ height: 32, padding: '0 14px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer', border: '1px solid ' + (sel ? ACCENT : SLATE3), background: sel ? ACCENT : '#FFFFFF', color: sel ? '#FFFFFF' : SLATE7 }}>
                            {y.label.replace(' Year', ' Yr')}
                          </button>
                        );
                      })}
                      <button type="button" onClick={() => setYearChoices((p) => ({ ...p, [u.course_no]: 'SKIP' }))}
                        style={{ height: 32, padding: '0 14px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer', border: '1px solid ' + (choice === 'SKIP' ? SLATE7 : SLATE3), background: choice === 'SKIP' ? SLATE7 : '#FFFFFF', color: choice === 'SKIP' ? '#FFFFFF' : SLATE5 }}>
                        Don’t import
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '14px 20px', borderTop: '1px solid ' + SLATE2 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: unresolvedCount > 0 ? '#92400E' : '#047857' }}>
                {unresolvedCount > 0 ? (unresolvedCount + ' still need' + (unresolvedCount === 1 ? 's' : '') + ' a choice') : 'All set'}
              </div>
              {uploadError && <div style={{ color: '#B91C1C', fontSize: 13, flex: '1 1 auto', textAlign: 'center', minWidth: 0 }}>{uploadError}</div>}
              <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                <button onClick={onCancelResolve} disabled={uploading} style={{ height: 40, padding: '0 16px', borderRadius: 6, fontSize: 14, fontWeight: 500, background: '#FFFFFF', color: SLATE7, border: '1px solid ' + SLATE3, cursor: uploading ? 'not-allowed' : 'pointer' }}>Cancel</button>
                <button onClick={onConfirmResolve} disabled={uploading || unresolvedCount > 0}
                  style={{ height: 40, padding: '0 18px', borderRadius: 6, fontSize: 14, fontWeight: 600, border: 'none', background: (uploading || unresolvedCount > 0) ? '#E5E7EB' : ACCENT, color: (uploading || unresolvedCount > 0) ? '#9CA3AF' : '#FFFFFF', cursor: (uploading || unresolvedCount > 0) ? 'not-allowed' : 'pointer' }}>
                  {uploading && <ShimmerProgressBar inline width={28} label="Importing the courses" style={{ marginRight: 8 }} />}
                  {uploading ? 'Importing…' : 'Confirm & Import'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Archived courses panel — restore brings a course back into the catalog
          (and, in turn, the Industry Consultant picker + Course Assignment). */}
      {archiveOpen && (
        <>
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 70 }} onClick={() => setArchiveOpen(false)} />
          <div role="dialog" aria-modal="true" style={{ position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: 'min(640px, 96vw)', maxHeight: '90vh', background: '#FFFFFF', borderRadius: 12, zIndex: 71, display: 'flex', flexDirection: 'column', boxShadow: '0 20px 48px rgba(0,0,0,0.22)' }}>
            <div style={{ padding: '18px 20px 14px', borderBottom: '1px solid ' + SLATE2 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 18, fontWeight: 700, color: SLATE9 }}>
                    <Archive size={18} color={SLATE7} /> Archived courses
                  </div>
                  <div style={{ fontSize: 13, color: SLATE5, marginTop: 4, lineHeight: 1.5 }}>
                    No longer offered by the program — hidden from the catalog, the Industry Consultant picker &amp; Course Assignment. Restore one to bring it back{currentPeriod ? ' for ' + currentPeriod.label : ''}.
                  </div>
                </div>
                <button onClick={() => setArchiveOpen(false)} aria-label="Close" style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4, lineHeight: 0, color: SLATE5, flexShrink: 0 }}><X size={20} /></button>
              </div>
            </div>

            <div style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '6px 20px 12px' }}>
              {archivedFor !== periodId + '|' + selectedProgramId ? (
                <Loading label="Loading the archived courses">
                  <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 8 }}>
                    {[0, 1, 2].map((i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderBottom: '1px solid #F1F5F9' }}>
                        <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}><Bone w="40%" h={13} /><Bone w="65%" h={11} /></span>
                        <Bone w={84} h={30} />
                      </div>
                    ))}
                  </div>
                </Loading>
              ) : archivedInTerm.length === 0 ? (
                <div style={{ padding: '28px 0', textAlign: 'center', color: SLATE5, fontSize: 14 }}>No archived courses for this term.</div>
              ) : (
                archivedInTerm.map((c) => {
                  const yl = yearLabelOf(yearLevelNum(c.year_lvl) ?? 0);
                  const busy = archiveBusyId === c.course_id;
                  return (
                    <div key={c.course_id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderBottom: '1px solid ' + SLATE2 }}>
                      <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                        <div style={{ minWidth: 0 }}>
                          <span style={{ fontWeight: 700, color: SLATE9 }}>{c.course_no}</span>
                          <span style={{ color: SLATE7 }}> — {c.course_title}</span>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                          <span style={{ fontSize: 11.5, color: SLATE5, background: SLATE05, border: '1px solid ' + SLATE2, borderRadius: 9999, padding: '2px 8px' }}>{yl}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRestoreCourse(c)}
                        disabled={!isCurrentTermActive || busy}
                        title={!isCurrentTermActive ? 'This term is closed — switch to an Active term to restore.' : undefined}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 34, padding: '0 14px', borderRadius: 6, fontSize: 13, fontWeight: 600, flexShrink: 0, border: '1px solid ' + ((!isCurrentTermActive || busy) ? SLATE2 : SLATE3), background: '#FFFFFF', color: (!isCurrentTermActive || busy) ? '#9CA3AF' : SLATE7, cursor: (!isCurrentTermActive || busy) ? 'not-allowed' : 'pointer' }}
                      >
                        {busy ? <ShimmerProgressBar inline width={28} label="Restoring the course" /> : <RotateCcw size={14} />} {busy ? 'Restoring…' : 'Restore'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '14px 20px', borderTop: '1px solid ' + SLATE2 }}>
              <button onClick={() => setArchiveOpen(false)} style={{ height: 40, padding: '0 20px', background: '#18191A', border: 'none', borderRadius: 8, color: '#FFFFFF', cursor: 'pointer', fontWeight: 500 }}>Done</button>
            </div>
          </div>
        </>
      )}

      {/* The kept Program of Study, one tab per part ("1st–2nd Year", …). */}
      {posViewer && posState.data && (
        <ProgramOfStudyViewer data={posState.data} initialPart={posViewer.part} page={posViewer.part ? 1 : undefined} onClose={() => setPosViewer(null)} />
      )}

      {/* Preview & Confirm → year-level popup → commit → undo toast.
          `commit` here is the handoff: it opens the existing reconciliation popup
          and only writes once the user has resolved every year level. Re-keyed on
          the program, because `commit` closes over selectedProgramId while the dry
          run only re-runs when the FILE changes — switching program mid-review
          would otherwise import against a program the preview never saw. */}
      <UploadPreviewFlow
        key={'courses-preview-' + String(selectedProgramId)}
        file={pendingFile}
        entity="courses"
        periodId={periodId}
        title="Upload Course Offerings"
        preview={(f) => CoursesAPI.uploadPreview(f, periodId, selectedProgramId)}
        commit={commitCourses}
        fileKindHint="Check that the files are the Program of Study PDFs, or a .xlsx, .xls or .csv spreadsheet, then try again."
        renderBefore={(data) => <ProgramOfStudyFiles data={data} files={pendingFile && pendingFile.files} />}
        renderAfter={(data) => (
          <ProgramOfStudyReconcile data={data} decisions={posDecisions}
            onDecide={(id, d) => setPosDecisions((p) => ({ ...p, [id]: d }))} />
        )}
        onBack={() => { setPendingFile(null); setShowUpload(true); }}
        onCancel={() => { setPendingFile(null); setPickedFile(null); if (uploadInputRef.current) uploadInputRef.current.value = ''; }}
        onCommitted={onUploadCommitted}
        onUndone={onUploadUndone}
      />
    </div>
  );

  return (
    <SkeletonA
      header={<HeaderA />}
      content={content}
    />
  );
};

export default ProgramHeadCourses;
