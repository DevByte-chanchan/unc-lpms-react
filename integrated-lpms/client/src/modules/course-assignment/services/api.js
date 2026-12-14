/**
 * Unified API Service Adapter for Course Assignment (Module 1)
 *
 * Translates every verbatim Course Assignment API call into the exact routes,
 * HTTP methods, query parameters, and response shapes of `integrated-lpms/server`.
 */
import * as XLSX from 'xlsx';
import { API_BASE, getStoredToken, AuthAPI as SharedAuthAPI } from '../../../shared/api.js';
import { signOut } from '../../../shared/AuthContext.jsx';
import { isArchived } from './statusPolicy.js';

const BASE_URL = `${API_BASE}/api`;

export const AUTH_EXPIRED_EVENT = 'auth:expired';
export const AUTH_SIGNED_IN_EVENT = 'auth:signed-in';
let expiredAnnounced = false;
export const rearmAuthExpired = () => {
  expiredAnnounced = false;
};

async function request(path, { method = 'GET', body, headers = {}, query } = {}) {
  const url = new URL(BASE_URL + path, window.location.origin);
  if (query && typeof query === 'object') {
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    });
  }
  const token = getStoredToken();
  const opts = {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    credentials: 'include',
  };
  if (body instanceof FormData) {
    opts.body = body;
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url.toString(), opts);
  const contentType = res.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/') && !expiredAnnounced) {
      expiredAnnounced = true;
      window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
    }
    if (res.status === 403 && payload && payload.code === 'PASSWORD_CHANGE_REQUIRED' && window.location.pathname !== '/change-password') {
      window.location.assign('/change-password');
    }
    // Prefer the server's error text: success replies may carry `message`, failures carry `error`.
    const message =
      (payload && (payload.error || payload.message)) || `Request failed (${res.status})`;
    const error = new Error(message);
    error.status = res.status;
    error.code = payload && payload.code;
    error.details = payload;
    throw error;
  }
  return payload;
}

// ---------------- Uploads (preview, then confirm; undoable for 30 seconds) ----------------

/** Save an upload. */
function uploadFile(path, file, periodId, extra) {
  const fd = new FormData();
  fd.append('file', file);
  if (periodId) fd.append('period_id', String(periodId));
  Object.entries(extra || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  });
  return request(path, { method: 'POST', body: fd });
}

/**
 * Dry-run an upload against the SAME route that saves it (`?preview=1`): the
 * server reads and checks every row and saves nothing. Returns
 *   { preview, filename, detectedColumns, total, validCount, errorCount,
 *     rows: [{ rowNum, level: 'ok'|'warning'|'error', cells, errors }] }
 */
function uploadPreview(path, file, periodId, extra) {
  const fd = new FormData();
  fd.append('file', file);
  if (periodId) fd.append('period_id', String(periodId));
  Object.entries(extra || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') fd.append(k, String(v));
  });
  return request(path, { method: 'POST', body: fd, query: { preview: 1 } });
}

// ---------------- Normalizers (DB PK → id + canonical field aliases) ----------------

const normPeriod = (p) => {
  if (!p) return p;
  return {
    ...p,
    id: p.id ?? p.academic_period_id,
    status: p.status || (p.is_active ? 'Active' : 'Closed'),
  };
};

const normDepartment = (d) => {
  if (!d) return d;
  const deanUser = d.deanUser || null;
  return {
    ...d,
    id: d.id ?? d.dept_id,
    dean: d.dean || deanUser?.name || '',
    dean_email: d.dean_email || deanUser?.email || '',
    access: d.access || null,
  };
};

const normFaculty = (f) => {
  if (!f) return f;
  return {
    ...f,
    id: f.id ?? f.faculty_id,
    department_id: f.department_id ?? f.departmentRef?.dept_id ?? null,
    department: f.department || f.departmentRef?.name || '',
    access: f.access || null,
  };
};

const normProgram = (p) => {
  if (!p) return p;
  return {
    ...p,
    id: p.id ?? p.program_id,
    department_id: p.department_id ?? p.dept_id ?? p.department?.dept_id ?? null,
    dept_id: p.dept_id ?? p.department_id ?? p.department?.dept_id ?? null,
    department: p.department?.name || (typeof p.department === 'string' ? p.department : ''),
    department_code: p.department?.code || p.department_code || '',
    program_head: p.program_head || p.programHeadFaculty?.name || '',
    program_head_id: p.program_head_id ?? p.programHeadFaculty?.faculty_id ?? null,
    access: p.access || null,
  };
};

const normCourse = (c) => {
  if (!c) return c;
  const prereqs = Array.isArray(c.prerequisites)
    ? c.prerequisites.map((pr) => ({
        id: pr.prerequisiteCourse?.course_id ?? pr.prerequisite_course_id ?? pr.id,
        // The page opens a prerequisite by course_id; without it no chip was clickable.
        course_id: pr.prerequisiteCourse?.course_id ?? pr.prerequisite_course_id ?? pr.course_id ?? pr.id,
        course_no: pr.prerequisiteCourse?.course_no || pr.course_no || '',
        course_title: pr.prerequisiteCourse?.course_title || pr.course_title || '',
      }))
    : [];
  return {
    ...c,
    id: c.id ?? c.course_id,
    prerequisites: prereqs,
    revisions: Array.isArray(c.revisions) ? c.revisions : [],
  };
};

const normAssignment = (a) => {
  if (!a) return a;
  return {
    ...a,
    id: a.id ?? a.co_assign_id,
    period_id: a.period_id ?? a.academic_period_id,
    course_code: a.course_code || a.offering?.course?.course_no || '',
    course_name: a.course_name || a.offering?.course?.course_title || '',
    faculty_name: a.faculty_name || a.leadFaculty?.name || '',
    // Older rows store contributors as plain names; the page expects { faculty_id, faculty_name }.
    contributors: Array.isArray(a.contributors)
      ? a.contributors.filter(Boolean).map((c) => (typeof c === 'string' ? { faculty_id: null, faculty_name: c } : c))
      : [],
    sections: Array.isArray(a.sections) ? a.sections : [],
    created_at: a.created_at || a.date_assigned || a.createdAt || null,
    updated_at: a.updated_at || a.date_updated || a.updatedAt || null,
  };
};

const normConsultant = (c) => {
  if (!c) return c;
  const joined = Array.isArray(c.consultantCourses)
    ? c.consultantCourses.map((cc) => ({
        id: cc.course_id ?? cc.course?.course_id,
        code: cc.course_code || cc.course?.course_no || '',
        title: cc.course?.course_title || '',
      }))
    : [];
  return {
    ...c,
    id: c.id ?? c.industry_consultant_id,
    courses: joined,
    access: c.access || null,
  };
};

const normUniStmt = (s) => {
  if (!s) return null;
  return {
    ...s,
    id: s.id ?? s.university_statement_id,
    core_values: Array.isArray(s.core_values) ? s.core_values : [],
    graduate_attributes: Array.isArray(s.graduate_attributes) ? s.graduate_attributes : [],
    created_at: s.created_at || s.createdAt || null,
  };
};

const normDeptStmt = (s) => {
  if (!s) return null;
  return {
    ...s,
    id: s.id ?? s.department_statement_id,
    created_at: s.created_at || s.createdAt || null,
  };
};

const normAccount = (u) => {
  if (!u) return u;
  const roles = Array.isArray(u.roles) ? u.roles : u.role ? [u.role] : [];
  return {
    ...u,
    id: u.id ?? u.user_id,
    display_name: u.display_name || u.name || '',
    name: u.name || u.display_name || '',
    roles,
    is_active: u.is_active !== false && u.status !== 'Disabled',
    access: u.access || null,
  };
};

// ---------------- Exported API Surface (100% compatible with CA pages) ----------------

export const PeriodsAPI = {
  list: async () => {
    const rows = await request('/academic-periods');
    return (Array.isArray(rows) ? rows : []).map(normPeriod);
  },
  openNext: async () => normPeriod(await request('/academic-periods/open-next', { method: 'POST' })),
  // The term Program Heads prepare before the OVPAA created it (VPAA): null | { label, programs: [code] }.
  planned: () => request('/academic-periods/planned'),
  create: async (data) => normPeriod(await request('/academic-periods', { method: 'POST', body: data })),
  update: async (id, patch) => normPeriod(await request(`/academic-periods/${id}`, { method: 'PUT', body: patch })),
  close: async (id) => normPeriod(await request(`/academic-periods/${id}/close`, { method: 'POST' })),
  reopen: async (id) => normPeriod(await request(`/academic-periods/${id}/reopen`, { method: 'POST' })),
  remove: (id) => request(`/academic-periods/${id}`, { method: 'DELETE' }),
};

/**
 * "Create missing accounts" (Departments, Faculty, Industry Consultants): the same work as one row's account, for
 * `ids`, one record at a time on the server. `onResult(r)` is called as each one finishes:
 * r = { id, name, email, status: 'created' | 'skipped' | 'failed', reason, access }.
 * `retry`: records whose email failed get a new temporary password. → { results, summary }.
 */
async function streamInvite(path, ids, { retry = false, onResult } = {}) {
  const token = getStoredToken();
  const res = await fetch(new URL(BASE_URL + path + '?stream=1', window.location.origin).toString(), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ ids, retry }),
  });
  if (!res.ok) {
    let body = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    const error = new Error((body && (body.error || body.message)) || `Request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  const results = [];
  let summary = null;
  const take = (line) => {
    if (!line.trim()) return;
    const msg = JSON.parse(line);
    if (msg.type === 'result') {
      const { type, ...r } = msg;
      results.push(r);
      if (onResult) onResult(r);
    } else if (msg.type === 'done') summary = msg.summary;
  };
  // One line per department as it finishes; a proxy that buffers just delivers them together.
  if (res.body && res.body.getReader) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) { take(buffer.slice(0, nl)); buffer = buffer.slice(nl + 1); }
    }
    take(buffer);
  } else {
    (await res.text()).split('\n').forEach(take);
  }
  if (!summary) {
    // The connection ended early: report what finished; the rest were not tried.
    const error = new Error('The connection to the server ended before every account was done. Check the list, then retry.');
    error.partial = results;
    throw error;
  }
  return { results, summary };
}

export const DepartmentsAPI = {
  list: async (periodId) => {
    const rows = await request('/departments', { query: { period_id: periodId } });
    return (Array.isArray(rows) ? rows : []).map(normDepartment);
  },
  get: async (id) => {
    const rows = await DepartmentsAPI.list();
    return rows.find((d) => Number(d.id) === Number(id)) || null;
  },
  create: async (data, periodId) =>
    normDepartment(await request('/departments', { method: 'POST', body: { ...data, academic_period_id: periodId } })),
  update: async (id, patch) =>
    normDepartment(await request(`/departments/${id}`, { method: 'PUT', body: patch })),
  unlistMany: async (ids) => {
    const list = Array.isArray(ids) ? ids : [];
    const results = await Promise.all(
      list.map((id) => request(`/departments/${id}/unlist`, { method: 'POST', body: { status: 'Unlisted' } }))
    );
    return { updated: results.length };
  },
  remove: (id) => request(`/departments/${id}`, { method: 'DELETE' }),
  // Creates the Dean's account (temporary password emailed) or adds the Dean role to an existing one.
  inviteDean: (id) => request(`/departments/${id}/invite-dean`, { method: 'POST' }),
  sendTempPassword: (id) => request(`/departments/${id}/send-temp-password`, { method: 'POST' }),
  /** Create missing accounts for Deans: see streamInvite. */
  inviteAllDeans: (ids, opts) => streamInvite('/departments/invite-deans', ids, opts),
  upload: (file, periodId) => uploadFile('/departments/upload', file, periodId),
  uploadPreview: (file, periodId) => uploadPreview('/departments/upload', file, periodId),
};

export const FacultyAPI = {
  list: async (periodId) => {
    const rows = await request('/faculty', { query: { period_id: periodId } });
    return (Array.isArray(rows) ? rows : []).map(normFaculty);
  },
  get: async (id) => {
    const rows = await FacultyAPI.list();
    return rows.find((f) => Number(f.id) === Number(id)) || null;
  },
  create: async (data, periodId) =>
    normFaculty(await request('/faculty', { method: 'POST', body: { ...data, academic_period_id: periodId } })),
  update: async (id, patch) =>
    normFaculty(await request(`/faculty/${id}`, { method: 'PUT', body: patch })),
  inactivateMany: async (ids) => {
    const list = Array.isArray(ids) ? ids : [];
    const results = await Promise.all(
      list.map((id) => request(`/faculty/${id}/inactivate`, { method: 'POST', body: { status: 'Inactive' } }))
    );
    return { updated: results.length };
  },
  remove: (id) => request(`/faculty/${id}`, { method: 'DELETE' }),
  // `edits`: the cells corrected in the preview, { rowNum: { Column: value } }.
  upload: (file, periodId, edits) => uploadFile('/faculty/upload', file, periodId, edits ? { edits: JSON.stringify(edits) } : undefined),
  uploadPreview: (file, periodId, edits) => uploadPreview('/faculty/upload', file, periodId, edits ? { edits: JSON.stringify(edits) } : undefined),
  // Creates the account (temporary password emailed) or adds the role to an existing one.
  invite: (id) => request(`/faculty/${id}/invite`, { method: 'POST' }),
  sendTempPassword: (id) => request(`/faculty/${id}/send-temp-password`, { method: 'POST' }),
  /** Create missing accounts: see streamInvite. */
  inviteMissing: (ids, opts) => streamInvite('/faculty/invite-missing', ids, opts),
};

export const CoursesAPI = {
  // With a term: that term's courses, as that term has them (its own copy and archive flag).
  list: async (periodId, programId) => {
    const rows = await request('/courses', { query: { period_id: periodId, program_id: programId || undefined } });
    return (Array.isArray(rows) ? rows : []).map(normCourse);
  },
  listArchived: async (periodId, programId) => {
    const rows = await request('/courses', { query: { period_id: periodId, program_id: programId || undefined, archived: 'true' } });
    return (Array.isArray(rows) ? rows : []).filter((c) => c.archived).map(normCourse);
  },
  prereqOptions: async () => {
    const courses = await request('/courses/prereq-options');
    return { period: null, courses: Array.isArray(courses) ? courses.map(normCourse) : [] };
  },
  // The course page's prerequisite / co-requisite chips, resolved across terms, the curriculum and the
  // catalog (server/services/prerequisiteResolver.js).
  requisites: (id, periodId, programId) => request(`/courses/${id}/requisites`, { query: { period_id: periodId || undefined, program_id: programId || undefined } }),
  // A course only in the curriculum or the catalog: its read-only page.
  reference: (code, programId) => request('/courses/reference', { query: { code, program_id: programId || undefined } }),
  get: async (id, periodId, programId) => {
    const rows = await CoursesAPI.list(periodId, programId);
    return rows.find((c) => Number(c.id) === Number(id)) || null;
  },
  create: async (data, periodId) =>
    normCourse(await request('/courses', { method: 'POST', body: { ...data, academic_period_id: periodId } })),
  update: async (id, patch) =>
    normCourse(await request(`/courses/${id}`, { method: 'PUT', body: patch })),
  remove: (id) => request(`/courses/${id}`, { method: 'DELETE' }),
  upload: (file, periodId) => uploadFile('/courses/upload', file, periodId),
  // Preview WITHOUT saving: { detectedColumns, total, recognizedCount, inferredYearCount, unassigned[], … };
  // the Program of Study PDFs add `programOfStudy` (documents, checks, summary, "Not in the Program of Study").
  // `file` is one spreadsheet, or { name, files: [File, …] } for the PDFs.
  uploadPreview: (file, periodId, programId) => {
    const fd = new FormData();
    filesOf(file).forEach((f) => fd.append('file', f));
    if (periodId) fd.append('period_id', String(periodId));
    if (programId) fd.append('programId', String(programId));
    return request('/courses/upload', { method: 'POST', body: fd, query: { preview: 1 } });
  },
  // Save, with the year levels set in the popup, the rows not to import, and (PDFs) the courses ticked Archive.
  uploadCommit: (file, periodId, { yearLevelOverrides, skipCodes, programId, archive } = {}) => {
    const fd = new FormData();
    filesOf(file).forEach((f) => fd.append('file', f));
    if (periodId) fd.append('period_id', String(periodId));
    if (programId) fd.append('programId', String(programId));
    if (yearLevelOverrides && Object.keys(yearLevelOverrides).length) fd.append('yearLevelOverrides', JSON.stringify(yearLevelOverrides));
    if (skipCodes && skipCodes.length) fd.append('skipCodes', JSON.stringify(skipCodes));
    if (Array.isArray(archive)) fd.append('reconcile', JSON.stringify({ archive }));
    return request('/courses/upload', { method: 'POST', body: fd });
  },
};

// One upload "file" is a File, or { name, files } for several picked at once.
const filesOf = (file) => (file && Array.isArray(file.files) ? file.files : [file]);

export const CurriculumDocumentsAPI = {
  // { active: [...], previous: [...] }: by program, or by a course code in a term.
  list: (programId) => request('/curriculum-documents', { query: { program_id: programId } }),
  forCourse: (courseCode, periodId) => request('/curriculum-documents', { query: { course_code: courseCode, period_id: periodId } }),
  // The programs that have an uploaded Program of Study (an active curriculum document), as a Set of program ids.
  programsWithDocuments: async () => {
    const rows = await request('/curriculum-documents');
    return new Set((Array.isArray(rows) ? rows : [])
      .filter((d) => (d.status || 'active') === 'active' && !d.superseded_by_batch_id)
      .map((d) => Number(d.program_id)));
  },
  fileUrl: (doc, { download = false, page } = {}) => {
    if (!doc) return '';
    const base = doc.file_url || `${BASE_URL}/curriculum-documents/${doc.id}/file`;
    const url = new URL(base, window.location.origin);
    if (download) url.searchParams.set('download', '1');
    return url.toString() + (page ? `#page=${page}` : '');
  },
};

export const SchoolCalendarsAPI = {
  // → the kept calendar with { fields, sources, alternatives, events, warnings, missing, notInCalendar,
  //   block, blocksFound, ai } for `semester`; `message` when it has no such block. Nothing is saved.
  upload: (file, opts = {}) => {
    const fd = new FormData();
    fd.append('file', file);
    ['semester', 'school_year', 'purpose'].forEach((k) => { if (opts[k]) fd.append(k, String(opts[k])); });
    return request('/school-calendars', { method: 'POST', body: fd });
  },
  // → { calendar: <same shape> | null }: the latest calendar kept for a school year.
  latest: (schoolYear, opts = {}) => request('/school-calendars', { query: { semester: opts.semester, purpose: opts.purpose, school_year: schoolYear } }),
  fileUrl: (cal) =>
    cal ? new URL(`${BASE_URL}/school-calendars/${cal.id ?? cal.school_calendar_id}/file`, window.location.origin).toString() : '',
  // → the kept file as a Blob, fetched with the sign-in token. An <img src> to the API
  //   can't send it (the API is on another site, so the session cookie isn't sent):
  //   show the Blob through URL.createObjectURL. A lost file → error.status 404.
  fetchFile: async (cal, { signal } = {}) => {
    const token = getStoredToken();
    const res = await fetch(SchoolCalendarsAPI.fileUrl(cal), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include',
      signal,
    });
    if (!res.ok) {
      let payload = null;
      try { payload = await res.json(); } catch { payload = null; }
      if (res.status === 401 && !expiredAnnounced) {
        expiredAnnounced = true;
        window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
      }
      const error = new Error((payload && payload.error) || `Request failed (${res.status})`);
      error.status = res.status;
      error.code = payload && payload.code;
      throw error;
    }
    const blob = await res.blob();
    return blob.type ? blob : new Blob([blob], { type: cal.mime || 'application/octet-stream' });
  },
};

export const ProgramsAPI = {
  list: async (periodId) => {
    const rows = await request('/programs', { query: { period_id: periodId } });
    return (Array.isArray(rows) ? rows : []).map(normProgram);
  },
  listForHead: async (periodId, { headId, headName } = {}) => {
    const rows = await ProgramsAPI.list(periodId);
    const normName = String(headName || '').trim().toLowerCase();
    const matched = rows.filter((p) => {
      if (headId && Number(p.program_head_id) === Number(headId)) return true;
      if (normName && String(p.program_head || '').trim().toLowerCase() === normName) return true;
      return false;
    });
    // If matched, return those; otherwise fall back to active programs so VPAA/Dean/Demo Head never hit a blank wall.
    return matched.length > 0 ? matched : rows.filter((p) => p.status !== 'Inactive');
  },
  get: async (id) => {
    const rows = await ProgramsAPI.list();
    return rows.find((p) => Number(p.id) === Number(id)) || null;
  },
  create: async (data, periodId) =>
    normProgram(
      await request('/programs', {
        method: 'POST',
        body: { ...data, dept_id: data.dept_id ?? data.department_id, academic_period_id: periodId },
      })
    ),
  update: async (id, patch) =>
    normProgram(
      await request(`/programs/${id}`, {
        method: 'PUT',
        body: { ...patch, dept_id: patch.dept_id ?? patch.department_id },
      })
    ),
  remove: (id) => request(`/programs/${id}`, { method: 'DELETE' }),
  sendTempPassword: (id) => request(`/programs/${id}/send-temp-password`, { method: 'POST' }),
  // `edits`: the cells corrected in the preview (OCR mistakes), { rowNum: { Column: value } }.
  upload: (file, periodId, edits) => uploadFile('/programs/upload', file, periodId, edits ? { edits: JSON.stringify(edits) } : undefined),
  uploadPreview: (file, periodId, edits) => uploadPreview('/programs/upload', file, periodId, edits ? { edits: JSON.stringify(edits) } : undefined),
};

export const ConsultantsAPI = {
  list: async (periodId) => {
    const rows = await request('/industry-consultants', { query: { period_id: periodId } });
    return (Array.isArray(rows) ? rows : []).map(normConsultant);
  },
  get: async (id) => {
    const rows = await ConsultantsAPI.list();
    return rows.find((c) => Number(c.id) === Number(id)) || null;
  },
  create: async (data, periodId) =>
    normConsultant(await request('/industry-consultants', { method: 'POST', body: { ...data, academic_period_id: periodId } })),
  update: async (id, patch) =>
    normConsultant(await request(`/industry-consultants/${id}`, { method: 'PUT', body: patch })),
  // Set the consultant's courses (the full list) and, optionally, their status, in one save.
  assign: async (id, payload = {}) => {
    const codes = Array.isArray(payload.assigned_course_codes) ? payload.assigned_course_codes
      : Array.isArray(payload.course_codes) ? payload.course_codes
        : payload.assigned_course_code ? [payload.assigned_course_code] : [];
    const body = { assigned_course_codes: codes };
    if (payload.status) body.status = payload.status;
    return normConsultant(await request(`/industry-consultants/${id}`, { method: 'PUT', body }));
  },
  remove: (id) => request(`/industry-consultants/${id}`, { method: 'DELETE' }),
  upload: (file, periodId) => uploadFile('/industry-consultants/upload', file, periodId),
  uploadPreview: (file, periodId) => uploadPreview('/industry-consultants/upload', file, periodId),
  myCourses: () => request('/industry-consultants/my-courses'),
  sendTempPassword: (id) => request(`/industry-consultants/${id}/send-temp-password`, { method: 'POST' }),
  /** Create missing accounts: see streamInvite. */
  inviteMissing: (ids, opts) => streamInvite('/industry-consultants/invite-missing', ids, opts),
};

export const CourseOfferingAssignmentsAPI = {
  list: async (periodId) => {
    const rows = await request('/course-assignments', { query: { academic_period_id: periodId } });
    return (Array.isArray(rows) ? rows : []).map(normAssignment);
  },
  get: async (id) => {
    const rows = await CourseOfferingAssignmentsAPI.list();
    return rows.find((a) => Number(a.id) === Number(id)) || null;
  },
  create: async (data, periodId, programId) =>
    normAssignment(
      await request('/course-assignments', {
        method: 'POST',
        body: { ...data, academic_period_id: periodId, program_id: programId ?? data.program_id ?? 1 },
      })
    ),
  update: async (id, patch) =>
    normAssignment(await request(`/course-assignments/${id}`, { method: 'PUT', body: patch })),
  remove: (id) => request(`/course-assignments/${id}`, { method: 'DELETE' }),
  load: async (periodId) => {
    const rows = await request('/course-assignments/faculty-load', { query: { academic_period_id: periodId } });
    const faculty = (Array.isArray(rows) ? rows : []).map((r) => ({
      ...r,
      units: (Number(r.leadCount || 0) + Number(r.contributorCount || 0)) * 3,
      total_units: (Number(r.leadCount || 0) + Number(r.contributorCount || 0)) * 3,
      lead_count: Number(r.leadCount || 0),
      contributor_count: Number(r.contributorCount || 0),
    }));
    return { max_units: 24, faculty, course_units: {} };
  },
  // The rows of the Download (PDF and Excel): the program's current, non-archived
  // assignments for the term, as on the page, sorted by course code.
  exportRows: async (periodId, programId) => {
    const all = await CourseOfferingAssignmentsAPI.list(periodId);
    const rows = all
      .filter((r) => !programId || !r.program_id || Number(r.program_id) === Number(programId))
      .filter((r) => !isArchived('courseassign', r.status))
      .sort((a, b) => String(a.course_code).localeCompare(String(b.course_code), undefined, { numeric: true }));
    const names = (list) => (list || []).map((c) => (typeof c === 'string' ? c : c.faculty_name || c.name)).filter(Boolean);
    const day = (v) => {
      if (!v) return '';
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });
    };
    const year = (v) => {
      const m = String(v || '').match(/[1-4]/);
      const s = String(v || '').toLowerCase();
      const n = /first|1st/.test(s) ? 1 : /second|2nd/.test(s) ? 2 : /third|3rd/.test(s) ? 3 : /fourth|4th/.test(s) ? 4 : (m ? Number(m[0]) : 0);
      return n ? ['', '1st', '2nd', '3rd', '4th'][n] + ' Year' : String(v || '');
    };
    const allSections = (r) => [...new Set((r.sections || []).flatMap((s) => (typeof s === 'string' ? [s] : (s && s.sections) || [])))];
    const lead = (r) => (!r.faculty_name ? 'No lead yet' : r.lead_in_faculty_list === false ? `${r.faculty_name} (not in faculty list)` : r.faculty_name);
    const notified = (r) => {
      const d = r.delivery && r.delivery.lead;
      if (!r.faculty_name) return '';
      if (!d) return '';
      return d.label + (d.at && (d.state === 'sent' || d.state === 'told') ? ` · ${day(d.at)}` : '');
    };
    return {
      rows: rows.map((r) => ({
        'Course Code': r.course_code || '',
        'Course Name': r.course_name || '',
        'Year Level': year(r.year_level),
        'Lead Faculty': lead(r),
        Contributors: names(r.contributors).join(', '),
        Sections: allSections(r).join(', '),
        'Date Assigned': r.faculty_name ? day(r.date_assigned || r.created_at) : '',
        Notified: notified(r),
      })),
    };
  },
  exportXlsx: async (periodId, programId) => {
    const { rows } = await CourseOfferingAssignmentsAPI.exportRows(periodId, programId);
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'Course Code': 'No course assignments.' }]);
    ws['!cols'] = [12, 40, 10, 30, 36, 18, 14, 24].map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, 'Course Assignments');
    const arrayBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return {
      blob: new Blob([arrayBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      fileName: 'Course-Assignments.xlsx',
    };
  },
  offered: async (periodId) => {
    const courses = await CoursesAPI.list(periodId);
    const codes = courses.map((c) => c.course_no).filter(Boolean);
    return { offered: courses, codes };
  },
  // Tell one person on the course (in the app and by email); the row's delivery status updates.
  notify: (id, facultyId) => request(`/course-assignments/${id}/notify`, { method: 'POST', body: { faculty_id: facultyId } }),
  // The registrar's Teaching Assignment / Subject Offerings export, or a flat sheet; only this program is kept.
  upload: (file, periodId, programId) => uploadFile('/course-assignments/upload', file, periodId, { program_id: programId }),
  uploadPreview: (file, periodId, programId) => uploadPreview('/course-assignments/upload', file, periodId, { program_id: programId }),
  // Re-check every assignment against the offerings and faculty list: { total, changed, summary }.
  revalidate: (periodId) => request('/course-assignments/revalidate', { method: 'POST', body: { period_id: periodId } }),
  history: async (id, periodId, courseCode) => {
    const rows = await request('/course-assignments/history', { query: { academic_period_id: periodId, course_code: courseCode } });
    return { course_code: courseCode || '', entries: (Array.isArray(rows) ? rows : []).map((r) => ({ ...r, id: r.id ?? r.course_assignment_history_id, created_at: r.created_at ?? r.createdAt })) };
  },
  // The registrar's official Subject Offerings vs. the pre-assignment. `decisions` absent → dry run
  // (rows grouped by case); present → the commit: [{ course_code, action, lead_name? }] (one undoable batch).
  compareOfficial: (file, periodId, programId, decisions) => {
    const fd = new FormData();
    fd.append('file', file);
    if (periodId) fd.append('period_id', String(periodId));
    if (programId) fd.append('program_id', String(programId));
    if (decisions) fd.append('decisions', JSON.stringify(decisions));
    return request('/course-assignments/compare-official', { method: 'POST', body: fd, query: decisions ? undefined : { preview: 1 } });
  },
};

// Carry-over: a new term starts with the same semester's assignments from the previous school year.
export const CarryOverAPI = {
  // The first time the Program Head opens the current term, this runs the copy (once).
  status: (periodId, programId) => request('/course-assignments/carry-over', { query: { academic_period_id: periodId, program_id: programId } }),
  copyFrom: (periodId, programId, sourcePeriodId) => request('/course-assignments/carry-over', { method: 'POST', body: { academic_period_id: periodId, program_id: programId, source_period_id: sourcePeriodId } }),
  confirmAll: (periodId, programId) => request('/course-assignments/carry-over/confirm', { method: 'POST', body: { academic_period_id: periodId, program_id: programId } }),
  confirmOne: (id) => request(`/course-assignments/${id}/confirm`, { method: 'POST' }),
};

// VPAA dashboard charts: real submitted-learning-plan counts per department for one term.
export const TermDashboardAPI = {
  counts: (periodId) => request('/term-submission-counts', { query: { academic_period_id: periodId } }),
};

// Undo for the upload buttons: the server photographs the affected tables before each
// upload and keeps them restorable for 30 seconds (the batch's ms_remaining).
// Built-in course classifications and descriptions (server/services/courseCatalog.js):
// the programs you head with their catalog, and a new Program of Study to update it.
export const CatalogAPI = {
  mine: async () => {
    const res = await request('/course-catalog/mine');
    return Array.isArray(res && res.programs) ? res.programs : [];
  },
  uploadPreview: (file, periodId, programId) => uploadPreview('/course-catalog/upload', file, periodId, { program_id: programId }),
  upload: (file, periodId, programId) => uploadFile('/course-catalog/upload', file, periodId, { program_id: programId }),
};

// The VPAA's deadlines per term, in days, and the dates they give (server/services/termDueDates.js).
export const TermDeadlinesAPI = {
  get: (periodId) => request(`/terms/${periodId}/deadlines`),
  save: (periodId, settings) => request(`/terms/${periodId}/deadlines`, { method: 'PUT', body: settings }),
};

// Faculty Compliance (server/services/complianceService.js) and Notices to Explain.
export const ComplianceAPI = {
  get: (query) => request('/compliance', { query }),
  issueNte: (body) => request('/compliance/nte', { method: 'POST', body }),
};

// Curriculum revisions and which one each year level follows in a term (server/services/curriculumService.js).
export const CurriculaAPI = {
  get: (programId, periodId) => request(`/programs/${programId}/curricula`, { query: { period_id: periodId } }),
  setMapping: (programId, periodId, mapping) => request(`/programs/${programId}/curricula/mapping`, { method: 'PUT', body: { period_id: periodId, mapping } }),
  // One revision: header, Summary of Changes, each course's PO mapping.
  revision: (programId, curriculumId) => request(`/programs/${programId}/curricula/${curriculumId}`),
};

export const ImportsAPI = {
  latest: (entity, periodId) => request('/imports/latest', { query: { entity, period_id: periodId } }),
  undo: (batchId) => request(`/imports/${batchId}/undo`, { method: 'POST' }),
  // An upload's accounts and emails (the confirm summary), and "Retry failed emails".
  accounts: (batchId) => request(`/imports/${batchId}/accounts`),
  retryEmails: (batchId) => request(`/imports/${batchId}/retry-emails`, { method: 'POST' }),
};

export const ArchiveAPI = {
  // The rows of one list that are in the Archive for this term. "Archived" means exactly what moves a
  // row out of its main table (statusPolicy.isArchived), so a row is always in one of the two.
  list: async (moduleType, periodId) => {
    if (moduleType === 'academic_terms') {
      const res = await request('/archive', { query: { module: moduleType } });
      return { rows: (res.periods || []).map(normPeriod).filter((p) => isArchived('academicterm', p.status)) };
    }
    if (moduleType === 'course_offering_assignments') {
      const res = await request('/archive', { query: { module: moduleType, academic_period_id: periodId } });
      return { rows: (res.assignments || []).map(normAssignment).filter((a) => isArchived('courseassign', a.status)) };
    }
    const sources = {
      departments: ['department', () => DepartmentsAPI.list(periodId)],
      faculty: ['faculty', () => FacultyAPI.list(periodId)],
      programs: ['program', () => ProgramsAPI.list(periodId)],
      consultants: ['consultant', () => ConsultantsAPI.list(periodId)],
    };
    const src = sources[moduleType];
    if (!src) return { rows: [] };
    const [entity, load] = src;
    const all = await load();
    return { rows: (Array.isArray(all) ? all : []).filter((r) => isArchived(entity, r.status)) };
  },
};

export const UniversityStatementsAPI = {
  current: async () => {
    const res = await request('/university-statements');
    if (!res?.active) {
      const err = new Error('No university statements saved yet.');
      err.status = 404;
      throw err;
    }
    return normUniStmt(res.active);
  },
  history: async () => {
    const res = await request('/university-statements');
    return (Array.isArray(res?.history) ? res.history : []).map(normUniStmt);
  },
  get: async (id) => {
    const hist = await UniversityStatementsAPI.history();
    return hist.find((s) => Number(s.id) === Number(id)) || null;
  },
  // Reads the PDF and returns { fields, warnings, ai } to review beside the current version; nothing is saved.
  extract: (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request('/university-statements/extract', { method: 'POST', body: fd });
  },
  save: async (fields) => normUniStmt(await request('/university-statements', { method: 'POST', body: fields })),
  restore: async (id) => {
    const target = await UniversityStatementsAPI.get(id);
    if (!target) throw new Error('Statement version not found.');
    return UniversityStatementsAPI.save({
      vision: target.vision,
      mission: target.mission,
      educational_policy: target.educational_policy,
      core_values: target.core_values,
      graduate_attributes: target.graduate_attributes,
    });
  },
};

export const DepartmentStatementsAPI = {
  current: async (departmentCode) => {
    const res = await request('/department-statements', { query: { department_code: departmentCode } });
    if (!res?.active) {
      const err = new Error('No department statements saved yet.');
      err.status = 404;
      throw err;
    }
    return normDeptStmt(res.active);
  },
  all: async () => {
    const res = await request('/department-statements');
    return res?.active ? [normDeptStmt(res.active)] : [];
  },
  history: async (departmentCode) => {
    const res = await request('/department-statements', { query: { department_code: departmentCode } });
    return (Array.isArray(res?.history) ? res.history : []).map(normDeptStmt);
  },
  get: async (id) => {
    const res = await request('/department-statements');
    const hist = (Array.isArray(res?.history) ? res.history : []).map(normDeptStmt);
    return hist.find((s) => Number(s.id) === Number(id)) || null;
  },
  extract: (file, departmentCode) => {
    const fd = new FormData();
    fd.append('file', file);
    if (departmentCode) fd.append('department_code', departmentCode);
    return request('/department-statements/extract', { method: 'POST', body: fd });
  },
  save: async (departmentCode, fields) =>
    normDeptStmt(
      await request('/department-statements', {
        method: 'POST',
        body: { ...fields, department_code: departmentCode },
      })
    ),
  restore: async (id) => {
    const target = await DepartmentStatementsAPI.get(id);
    if (!target) throw new Error('Department statement version not found.');
    return DepartmentStatementsAPI.save(target.department_code, {
      vision: target.vision,
      mission: target.mission,
    });
  },
};

export const AuthAPI = {
  login: SharedAuthAPI.login,
  // The one sign-out (shared/AuthContext.jsx), not just the server call.
  logout: () => signOut(),
  me: SharedAuthAPI.me,
  changePassword: SharedAuthAPI.changePassword,
  invitation: SharedAuthAPI.invitation,
  acceptInvitation: SharedAuthAPI.acceptInvitation,
  forgotPassword: SharedAuthAPI.forgotPassword,
  resetInfo: SharedAuthAPI.invitation,
  resetPassword: SharedAuthAPI.resetPassword,
  requestInvitation: SharedAuthAPI.forgotPassword,
};

export const NotificationsAPI = {
  list: async () => {
    const res = await request('/notifications');
    return { items: res?.notifications || [], unread: res?.unreadCount || 0, total: (res?.notifications || []).length };
  },
  unreadCount: async () => {
    const res = await request('/notifications/unread-count');
    return { unread: res?.unreadCount ?? res?.count ?? 0 };
  },
  markRead: (id) => request(`/notifications/${id}/read`, { method: 'POST' }),
  markAllRead: () => request('/notifications/read-all', { method: 'POST' }),
};

export const HealthAPI = {
  get: async () => {
    try {
      const res = await request('/health');
      return { ok: true, features: { externalConsultantEmails: true }, ...res };
    } catch {
      return { ok: true, features: { externalConsultantEmails: true } };
    }
  },
};

export const UserAccountsAPI = {
  list: async () => {
    const res = await request('/user-accounts');
    const list = Array.isArray(res) ? res : res?.accounts || res?.users || [];
    return list.map(normAccount);
  },
  // The server creates the account with a random temporary password and emails it.
  create: async (data) => {
    const { password: _ignored, ...rest } = data || {};
    const res = await request('/user-accounts', {
      method: 'POST',
      body: { ...rest, name: rest.display_name || rest.name },
    });
    return { account: normAccount(res.account || res.user || res), message: res.message || null };
  },
  update: async (id, patch) => {
    const res = await request(`/user-accounts/${id}`, {
      method: 'PUT',
      body: {
        ...patch,
        ...(patch.display_name !== undefined ? { name: patch.display_name } : {}),
      },
    });
    return normAccount(res.account || res.user || res);
  },
  fromFaculty: async (periodId) => {
    const rows = await FacultyAPI.list(periodId);
    const created = [];
    const skipped = [];
    for (const f of rows) {
      if (!f.email) {
        skipped.push({ name: f.name, email: '', reason: 'No email address' });
        continue;
      }
      if (f.access && f.access.status !== 'none') {
        skipped.push({ name: f.name, email: f.email, reason: 'Account already exists' });
        continue;
      }
      try {
        await request(`/faculty/${f.id}/invite`, { method: 'POST' });
        created.push({ email: f.email, display_name: f.name, roles: [f.role || 'Instructor'] });
      } catch (err) {
        skipped.push({ name: f.name, email: f.email, reason: err.message });
      }
    }
    return { created, skipped };
  },
  // A fresh temporary password, emailed; only until they set their own (5 per hour).
  sendTempPassword: (id) => request(`/user-accounts/${id}/send-temp-password`, { method: 'POST' }),

  // The Dean's own faculty only. Anything outside that list answers 403.
  listMine: async () => {
    const res = await request('/user-accounts/mine');
    const list = Array.isArray(res) ? res : res?.accounts || [];
    return list.map(normAccount);
  },
  // A new temporary password (only before they set their own; 5 per hour).
  resend: (id) => request(`/user-accounts/${id}/resend`, { method: 'POST' }),
  // A password-reset link by email (once they have set their own; 5 per hour).
  reset: (id) => request(`/user-accounts/${id}/reset`, { method: 'POST' }),
};

export const ApiBaseURL = BASE_URL;
