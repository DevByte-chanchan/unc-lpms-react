// Build the viewer's file object for one approved TOS: the generated
// TOS Report in the official UNC form layout (matching the OVPAA preview),
// plus an optional Assessment Instrument tab when in-app built items exist.
import { buildTosReportHtml, buildAssessmentInstrumentHtml } from './tosPdfHtml.js';
import { fetchFormInfo } from './formSettings.js';
import { getSealDataUrl } from './sealDataUrl.js';
import { downloadDocumentPdf } from './pdfExport.js';
import { PROGRAM_HEAD, DEAN } from '../constants/users.js';
import { fetchOutcomes, fetchItems, fetchAttachments, fetchStatus, fetchCourse } from '../services/api.js';
import { ACT222L_TOS } from '../data/tosFixtures.js';
import { buildMockTos, yearLevelFor } from '../data/mockTosContent.js';

export const NOT_APPROVED = "This TOS hasn't been approved yet.";

const fileCode = (s) => String(s || '').replace(/[^A-Za-z0-9-]+/g, '');

// "1st Semester 2026-2027" → "1st Semester SY 2026-2027" (the form's wording).
const withSY = (label) => String(label || '').replace(/^(.*?(?:Semester|Summer))\s+(?!SY\b)(\d{4}\s*-\s*\d{4})$/i, '$1 SY $2');

const normalizeSchoolYear = (raw) => {
  const s = String(raw || '').trim();
  if (!s) {
    const y = new Date().getFullYear();
    return `${y}-${y + 1}`;
  }
  const rangeMatch = s.match(/(\d{4})\s*-\s*(\d{4})/);
  if (rangeMatch) return `${rangeMatch[1]}-${rangeMatch[2]}`;
  const singleMatch = s.match(/^(\d{4})$/);
  if (singleMatch) {
    const y = Number(singleMatch[1]);
    return `${y}-${y + 1}`;
  }
  return s;
};

const formatInstructorName = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  const parts = raw.split(',').map((p) => p.trim()).filter(Boolean);
  const toTitle = (str) => str.toLowerCase().replace(/\b\w/g, (ch) => ch.toUpperCase());
  if (parts.length === 2) return `${toTitle(parts[1])} ${toTitle(parts[0])}`;
  return toTitle(raw.trim());
};

const toIsoDate = (val) => {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const htmlUrl = (html) => URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));

/**
 * { row?, courseCode?, courseName?, period?, logoDataUrl?, formInfo?, outcomes?, questions?, attachments?, semester?, schoolYear?, signatories?, instructorName?, submittedAt?, approvedAt?, includeInstrument? } → viewer file object
 *   { title, kicker, course_id, course_name, period_label, file_name, file_url, documents? }
 */
export async function buildTosExportFiles({
  row,
  courseCode,
  courseName,
  period,
  logoDataUrl,
  formInfo,
  outcomes,
  questions,
  attachments,
  semester,
  schoolYear,
  signatories,
  instructorName,
  approverName,
  submittedAt,
  approvedAt,
} = {}) {
  const code = (courseCode || row?.course_id || row?.code || 'ACT222L').trim();
  let name = (courseName || row?.course_name || row?.name || '').trim();
  const safeCode = code.replace(/\s+/g, '');
  const activeExamPeriod = period || row?.tos?.examPeriod || 'Midterm';

  let liveOutcomes = Array.isArray(outcomes) && outcomes.length ? outcomes : null;
  let liveQuestions = Array.isArray(questions) ? questions : null;
  let liveAttachments = Array.isArray(attachments) ? attachments : null;
  let resolvedInstructor = formatInstructorName(instructorName || row?.instructor || '');
  let resolvedApprover = approverName || ((row?.reviewerRole === 'dean' || row?.instructorIsProgramHead) ? DEAN.display : '');
  let resolvedSemester = semester || '';
  let resolvedSchoolYear = schoolYear ? normalizeSchoolYear(schoolYear) : '';
  let resolvedSubmittedAt = toIsoDate(submittedAt || row?.dateSubmitted || row?.midtermTos?.submittedAt || '');
  let resolvedApprovedAt = toIsoDate(approvedAt || row?.dateStatus || row?.midtermTos?.approvedAt || '');

  // Always hydrate real database data when called from list/card tables (no outcomes passed)
  if (!liveOutcomes && !(row && row.tos) && code && safeCode !== 'ACT222L') {
    try {
      const [dbCourse, dbOutcomes, dbItems, dbAtts, dbStatus] = await Promise.all([
        fetchCourse(code).catch(() => null),
        fetchOutcomes(code).catch(() => []),
        fetchItems(code, activeExamPeriod).catch(() => []),
        fetchAttachments(code, activeExamPeriod).catch(() => []),
        fetchStatus(code, activeExamPeriod).catch(() => null),
      ]);

      if (dbCourse?.name && !name) name = dbCourse.name;
      if (dbCourse?.instructor && !resolvedInstructor) resolvedInstructor = formatInstructorName(dbCourse.instructor);
      if (!resolvedApprover && (dbCourse?.reviewerRole === 'dean' || dbCourse?.instructorIsProgramHead)) {
        resolvedApprover = DEAN.display;
      }
      if (dbCourse?.semester && !resolvedSemester) resolvedSemester = dbCourse.semester;
      if (dbCourse?.schoolYear && !resolvedSchoolYear) resolvedSchoolYear = normalizeSchoolYear(dbCourse.schoolYear);
      if (dbStatus?.submittedAt) resolvedSubmittedAt = toIsoDate(dbStatus.submittedAt);
      if (dbStatus?.approvedAt) resolvedApprovedAt = toIsoDate(dbStatus.approvedAt);

      if (Array.isArray(dbOutcomes) && dbOutcomes.length > 0) {
        const lookup = {};
        const mapped = dbOutcomes.map((o) => ({
          dbId: o.id,
          co: o.co,
          description: o.description || '',
          totalHours: (o.ilos || []).reduce((s, i) => s + (Number(i.hours) || 0), 0),
          totalPercentage: (o.ilos || []).reduce((s, i) => s + (Number(i.percentage) || 0), 0),
          totalPoints: (o.ilos || []).reduce((s, i) => s + (Number(i.items) || 0), 0),
          ilos: (o.ilos || []).map((ilo, idx) => {
            lookup[ilo.id] = { co: o.co, iloLabel: `ILO${idx + 1}` };
            return {
              id: `ILO${idx + 1}`,
              iloDbId: ilo.id,
              description: ilo.description || '',
              hours: Number(ilo.hours) || 0,
              percentage: Number(ilo.percentage) || 0,
              items: Number(ilo.items) || 0,
              points: Number(ilo.items) || 0,
              assessmentTool: ilo.assessmentTool || ilo.assessment_tool || '',
            };
          }),
        }));

        const filtered = activeExamPeriod === 'Midterm'
          ? mapped.filter((co) => co.co === 'CO1' || co.co === 'CO2')
          : activeExamPeriod === 'Finals'
            ? mapped.filter((co) => co.co === 'CO3' || co.co === 'CO4')
            : mapped;
        liveOutcomes = filtered.length > 0 ? filtered : mapped;
        liveQuestions = (Array.isArray(dbItems) ? dbItems : []).map((q) => {
          const info = lookup[q.iloId] || {};
          return {
            ...q,
            co: info.co || q.iloItem?.outcome?.co || q.co || '',
            ilo: info.iloLabel || q.ilo || '',
          };
        });
        liveAttachments = Array.isArray(dbAtts) ? dbAtts : [];
      }
    } catch {
      // Fall through cleanly if backend unavailable
    }
  }

  name = name || 'Table of Specifications';
  resolvedSemester = resolvedSemester || '1st Semester';
  resolvedSchoolYear = normalizeSchoolYear(resolvedSchoolYear || schoolYear);

  let tosData;
  let source;

  if (row && row.tos) {
    source = row;
    tosData = row.tos;
  } else if (liveOutcomes && liveOutcomes.length) {
    // Ensure ILO points field is populated for tosMath.js
    const normalizedOutcomes = liveOutcomes.map((co) => ({
      ...co,
      ilos: (co.ilos || []).map((ilo) => ({
        ...ilo,
        points: ilo.points !== undefined && ilo.points !== null && ilo.points !== '' ? ilo.points : ilo.items,
      })),
    }));
    tosData = {
      status: 'approved',
      courseCode: code,
      courseName: name,
      examPeriod: activeExamPeriod,
      semester: resolvedSemester,
      schoolYear: resolvedSchoolYear,
      yearLevel: yearLevelFor(code) || 'SECOND YEAR',
      outcomes: normalizedOutcomes,
      questions: liveQuestions || [],
      attachments: liveAttachments || [],
      signatories: signatories || {
        preparedBy: { name: resolvedInstructor || '', date: resolvedSubmittedAt },
        approvedBy: { name: resolvedApprover || PROGRAM_HEAD.display, date: resolvedApprovedAt },
      },
    };
    source = {
      course_id: code,
      course_name: name,
      instructor_name: resolvedInstructor,
      submission_date: tosData.signatories.preparedBy.date,
      approved_date: tosData.signatories.approvedBy.date,
      period_label: `${tosData.semester} SY ${tosData.schoolYear}`,
      tos: tosData,
    };
  } else if (safeCode === 'ACT222L' || safeCode.includes('ACT222L')) {
    tosData = JSON.parse(JSON.stringify(ACT222L_TOS));
    tosData.yearLevel = 'SECOND YEAR';
    source = {
      course_id: 'ACT222L',
      course_name: 'Web Development II',
      instructor_name: '',
      submission_date: '2025-05-11',
      approved_date: '2025-05-16',
      period_label: '2nd Semester SY 2024-2025',
      tos: tosData,
    };
  } else {
    tosData = buildMockTos({
      courseId: code,
      courseName: name,
      dept: 'SCIS',
      instructor: resolvedInstructor || '',
      submitted: resolvedSubmittedAt || '2026-10-09',
      phAccepted: resolvedApprovedAt || '2026-10-16',
      coAssignId: 1,
    });
    tosData.semester = resolvedSemester;
    tosData.schoolYear = resolvedSchoolYear;
    tosData.signatories = {
      preparedBy: { name: resolvedInstructor || '', date: resolvedSubmittedAt },
      approvedBy: { name: resolvedApprover || PROGRAM_HEAD.display, date: resolvedApprovedAt },
    };
    source = {
      course_id: code,
      course_name: name,
      instructor_name: resolvedInstructor,
      submission_date: resolvedSubmittedAt,
      approved_date: resolvedApprovedAt,
      period_label: `${resolvedSemester} SY ${resolvedSchoolYear}`,
      tos: tosData,
    };
  }

  const [logo, forms] = await Promise.all([
    logoDataUrl ? Promise.resolve(logoDataUrl) : getSealDataUrl(),
    formInfo ? Promise.resolve(formInfo) : fetchFormInfo(),
  ]);

  const exam = period || tosData.examPeriod || 'Midterm';
  const rowTerm = source.period_label && source.period_label !== '—' ? withSY(source.period_label) : '';
  const ownTerm = tosData.semester ? `${tosData.semester} SY ${normalizeSchoolYear(tosData.schoolYear)}`.trim() : '';

  const finalTos = {
    ...tosData,
    courseCode: code,
    courseName: name,
    semester: tosData.semester || resolvedSemester,
    schoolYear: normalizeSchoolYear(tosData.schoolYear || resolvedSchoolYear),
    periodLabel: ownTerm || rowTerm,
    examPeriod: exam,
    faculty: source.instructor_name,
    submittedAt: source.submission_date,
    approvedAt: source.approved_date,
  };

  const fc = fileCode(code);
  const fe = fileCode(exam);
  const tosReportUrl = htmlUrl(buildTosReportHtml(finalTos, logo, { formInfo: forms }));
  const tosReportName = `TOS-Report_${fc}_${fe}.pdf`;

  return {
    title: `TOS ${code} — ${exam}`,
    kicker: 'Table of Specification · Approved',
    course_id: code,
    course_name: name,
    period_label: [finalTos.yearLevel, finalTos.periodLabel].filter(Boolean).join(' — '),
    file_name: tosReportName,
    file_url: tosReportUrl,
  };
}

/**
 * Bundles all in-app authored questions/tasks for a single ILO into 1 downloadable PDF file.
 */
export async function downloadIloInAppPdf({
  courseCode,
  courseName = '',
  period = 'Midterm',
  semester = '1st Semester',
  schoolYear = '',
  instructorName = '',
  approverName = '',
  submittedAt = '',
  approvedAt = '',
  co,
  ilo,
  items = [],
  attachments = [],
} = {}) {
  const code = String(courseCode || 'TOS').trim();
  const exam = String(period || 'Midterm').trim();
  const resolvedSemester = semester || '1st Semester';
  const resolvedSY = normalizeSchoolYear(schoolYear);
  const resolvedInstructor = formatInstructorName(instructorName);

  const [logo, forms] = await Promise.all([
    getSealDataUrl(),
    fetchFormInfo(),
  ]);

  const scopedTos = {
    status: 'approved',
    courseCode: code,
    courseName: courseName || '',
    examPeriod: exam,
    semester: resolvedSemester,
    schoolYear: resolvedSY,
    periodLabel: `${resolvedSemester} SY ${resolvedSY}`,
    yearLevel: yearLevelFor(code) || 'SECOND YEAR',
    outcomes: [
      {
        ...co,
        ilos: [
          {
            ...ilo,
            points: ilo?.points !== undefined && ilo?.points !== null && ilo?.points !== '' ? ilo.points : ilo?.items,
          },
        ],
      },
    ],
    questions: items,
    attachments,
    signatories: {
      preparedBy: { name: resolvedInstructor, date: toIsoDate(submittedAt) },
      approvedBy: { name: approverName || PROGRAM_HEAD.display, date: toIsoDate(approvedAt) },
    },
  };

  const fc = fileCode(code);
  const fco = fileCode(co?.co || 'CO');
  const filo = fileCode(ilo?.id || 'ILO');
  const fe = fileCode(exam);
  const fileName = `${fc}_${fco}_${filo}_${fe}.pdf`;
  const url = htmlUrl(buildAssessmentInstrumentHtml(scopedTos, logo, { formInfo: forms }));
  try {
    await downloadDocumentPdf({ file_url: url, file_name: fileName });
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Frees a viewer file object's generated document (its `file_url`, and any `documents`).
export function revokeExportFiles(file) {
  if (file && typeof file.file_url === 'string' && file.file_url.startsWith('blob:')) URL.revokeObjectURL(file.file_url);
  for (const d of (file && file.documents) || []) {
    if (d && typeof d.file_url === 'string' && d.file_url.startsWith('blob:')) URL.revokeObjectURL(d.file_url);
  }
}
