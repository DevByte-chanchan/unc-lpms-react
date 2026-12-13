import { API_BASE, getStoredToken } from '../../../shared/api.js';

export const ACTIVE_PERIOD = 'Midterm';
export const ENABLED_PERIODS = ['Midterm', 'Finals'];
const BASE = `${API_BASE}/api/tos/courses`;
const AI_BASE = `${API_BASE}/api/tos/ai`;
const ATT_BASE = `${API_BASE}/api/tos/attachments`;

const cogLevelMap = {
  toBackend: {
    Remembering: 'Remembering',
    Understanding: 'Understanding',
    Applying: 'Applying',
    Analyzing: 'Analyzing',
    Evaluating: 'Evaluating',
    Creating: 'Creating',
  },
  toFrontend: {
    Remembering: 'Remembering',
    Understanding: 'Understanding',
    Applying: 'Applying',
    Analyzing: 'Analyzing',
    Evaluating: 'Evaluating',
    Creating: 'Creating',
  },
};

export function cogToBackend(val) { return cogLevelMap.toBackend[val] || val; }
export function cogToFrontend(val) { return cogLevelMap.toFrontend[val] || val; }

function authHeaders(extra = {}, isFormData = false) {
  const token = getStoredToken();
  return {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

export function getTosAttachmentDownloadUrl(filepath, { inline = false, name = '' } = {}) {
  const params = new URLSearchParams();
  if (inline) params.set('inline', '1');
  if (name) params.set('name', name);
  const qs = params.toString();
  return `${ATT_BASE}/download/${encodeURIComponent(filepath || '')}${qs ? `?${qs}` : ''}`;
}

export async function fetchCourses({ scope, academicPeriodId, roleHeader } = {}) {
  const params = new URLSearchParams();
  if (scope) params.set('scope', scope);
  if (academicPeriodId) params.set('academic_period_id', String(academicPeriodId));
  const qs = params.toString();
  const headers = roleHeader ? { 'X-LPMS-Role': roleHeader } : {};
  const res = await fetch(`${BASE}${qs ? `?${qs}` : ''}`, {
    credentials: 'include',
    headers: authHeaders(headers),
  });
  if (!res.ok) throw new Error('Failed to load TOS courses');
  return await res.json();
}

export async function fetchCourseWithStatus(pcOfferingId, { roleHeader } = {}) {
  const headers = roleHeader ? { 'X-LPMS-Role': roleHeader } : {};
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}`, {
    credentials: 'include',
    headers: authHeaders(headers),
  });
  if (!res.ok) {
    let error = '';
    try {
      const errData = await res.json();
      if (errData?.error) error = errData.error;
    } catch { /* ignore */ }
    return { ok: false, status: res.status, data: null, error };
  }
  const data = await res.json();
  return { ok: true, status: res.status, data, error: '' };
}

export async function fetchCourse(pcOfferingId, { roleHeader } = {}) {
  const result = await fetchCourseWithStatus(pcOfferingId, { roleHeader });
  return result.ok ? result.data : null;
}

export async function updateCourse(pcOfferingId, fields) {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}`, {
    method: 'PUT',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify(fields || {}),
  });
  if (!res.ok) throw new Error(`updateCourse failed: ${res.status}`);
  return await res.json();
}

export async function fetchOutcomes(pcOfferingId, period = ACTIVE_PERIOD) {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/outcomes`, {
    credentials: 'include',
    headers: authHeaders(),
  });
  if (!res.ok) return [];
  return await res.json();
}

export async function saveOutcomes(pcOfferingId, outcomes, period = ACTIVE_PERIOD) {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/outcomes`, {
    method: 'PUT',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify(outcomes),
  });
  if (!res.ok) throw new Error(`saveOutcomes failed: ${res.status}`);
  return await res.json();
}

function parseDetailsJson(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function normalizeItemFromServer(item) {
  return {
    id: item.id,
    iloId: item.iloId,
    iloItem: item.iloItem || null,
    attachmentId: item.attachmentId ?? null,
    source: item.source === 'builder' ? 'builder' : 'file',
    modeBucket: item.modeBucket || (item.itemType === 'output_criterion' ? 'output' : 'written'),
    itemType: item.itemType || null,
    details: parseDetailsJson(item.detailsJson ?? item.details),
    instruction: item.instruction || '',
    question: item.instruction || '',
    rubricItem: '',
    points: String(item.points || 0),
    span: item.span || 1,
    cognitiveLevel: cogToFrontend(item.cognitiveLevel) || '',
    rubricRows: [],
  };
}

export async function fetchItems(pcOfferingId, period = ACTIVE_PERIOD) {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/items`, {
    credentials: 'include',
    headers: authHeaders(),
  });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data) ? data.map(normalizeItemFromServer) : [];
}

export async function saveItems(pcOfferingId, period, items) {
  const body = items.map((item, idx) => {
    const isBuilder = item.source === 'builder';
    const hasDbId = typeof item.id === 'number' && Number.isInteger(item.id) && item.id > 0;
    const baseDetails = item.details && typeof item.details === 'object'
      ? item.details
      : parseDetailsJson(item.detailsJson);
    const mergedDetails = { ...baseDetails, sortOrder: idx };
    return {
      ...(hasDbId ? { id: item.id } : (item.id !== undefined && item.id !== null ? { clientId: String(item.id) } : {})),
      iloId: item.iloId || null,
      ilo: item.ilo || null,
      attachmentId: isBuilder ? null : (item.attachmentId ?? null),
      source: isBuilder ? 'builder' : 'file',
      modeBucket: item.modeBucket || (item.itemType === 'output_criterion' ? 'output' : 'written'),
      itemType: item.itemType || null,
      detailsJson: JSON.stringify(mergedDetails),
      instruction: item.instruction || item.question || '',
      points: parseInt(item.points, 10) || 0,
      span: parseInt(item.span, 10) || 1,
      cognitiveLevel: cogToBackend(item.cognitiveLevel) || null,
    };
  });
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/items`, {
    method: 'PUT',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`saveItems failed: ${res.status}`);
  const saved = await res.json();
  return Array.isArray(saved) ? saved.map(normalizeItemFromServer) : [];
}

export async function fetchStatus(pcOfferingId, period = ACTIVE_PERIOD) {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/status`, {
    credentials: 'include',
    headers: authHeaders(),
  });
  if (!res.ok) return { status: 'draft' };
  return await res.json();
}

export async function updateStatus(pcOfferingId, period, status) {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/status`, {
    method: 'PUT',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify({ status }),
  });
  if (!res.ok) {
    let msg = `updateStatus failed: ${res.status}`;
    try {
      const errData = await res.json();
      if (errData?.error) msg = errData.error;
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  return await res.json();
}

export async function fetchComments(pcOfferingId, period = ACTIVE_PERIOD) {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/comments`, {
    credentials: 'include',
    headers: authHeaders(),
  });
  if (!res.ok) return [];
  return await res.json();
}

export async function createComment(pcOfferingId, period, data) {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/comments`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    let msg = `createComment failed: ${res.status}`;
    try {
      const errData = await res.json();
      if (errData?.error) msg = errData.error;
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  return await res.json();
}

export async function deleteComment(pcOfferingId, period, id) {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/comments/${id}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`deleteComment failed: ${res.status}`);
}

export async function resolveComment(pcOfferingId, period, id, resolved) {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/comments/${id}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify({ resolved }),
  });
  if (!res.ok) throw new Error(`resolveComment failed: ${res.status}`);
  return await res.json();
}

export const uploadAttachment = async (pcOfferingId, period, iloId, file, role = 'assessment', modeBucket = null) => {
  const formData = new FormData();
  formData.append('file', file);
  if (iloId !== null && iloId !== undefined && iloId !== '') {
    formData.append('iloId', iloId);
  }
  if (role) formData.append('role', role);
  if (modeBucket) formData.append('modeBucket', modeBucket);

  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/attachments`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders({}, true),
    body: formData,
  });
  if (!res.ok) {
    let errMsg = 'Upload failed';
    try {
      const errData = await res.json();
      if (errData?.error) errMsg = errData.error;
    } catch { /* ignore */ }
    throw new Error(errMsg);
  }
  return res.json();
};

export const fetchAttachments = async (pcOfferingId, period = ACTIVE_PERIOD) => {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/attachments`, {
    credentials: 'include',
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch attachments');
  return res.json();
};

export const replaceAttachment = async (pcOfferingId, period, id, file) => {
  const formData = new FormData();
  formData.append('file', file);

  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/attachments/${id}`, {
    method: 'PUT',
    credentials: 'include',
    headers: authHeaders({}, true),
    body: formData,
  });
  if (!res.ok) {
    let errMsg = 'Replace failed';
    try {
      const errData = await res.json();
      if (errData?.error) errMsg = errData.error;
    } catch { /* ignore */ }
    throw new Error(errMsg);
  }
  return res.json();
};

export const deleteAttachment = async (pcOfferingId, period, id) => {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/attachments/${id}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error('Failed to delete attachment');
  return res.json();
};

export async function suggestAssessmentItems(payload) {
  const res = await fetch(`${AI_BASE}/suggest-items`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let errMsg = 'Failed to generate AI suggestions';
    try {
      const errData = await res.json();
      if (errData?.error) errMsg = errData.error;
    } catch { /* ignore */ }
    throw new Error(errMsg);
  }
  return await res.json();
}

export async function checkAssessmentAlignment(payload) {
  const res = await fetch(`${AI_BASE}/check-alignment`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let errMsg = 'Failed to run alignment check';
    try {
      const errData = await res.json();
      if (errData?.error) errMsg = errData.error;
    } catch { /* ignore */ }
    throw new Error(errMsg);
  }
  return await res.json();
}

export async function fetchAlignmentResults(pcOfferingId, period = ACTIVE_PERIOD) {
  const res = await fetch(`${AI_BASE}/alignment-results/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}`, {
    credentials: 'include',
    headers: authHeaders(),
  });
  if (!res.ok) return { ilo: {}, files: {} };
  return await res.json();
}

export async function checkTosAlignment(payload) {
  const res = await fetch(`${AI_BASE}/check-tos-alignment`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let errMsg = 'Failed to run pre-submit alignment check';
    try {
      const errData = await res.json();
      if (errData?.error) errMsg = errData.error;
    } catch { /* ignore */ }
    throw new Error(errMsg);
  }
  return await res.json();
}

export async function suggestOutputRubric(payload) {
  const res = await fetch(`${AI_BASE}/suggest-output-rubric`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let errMsg = 'Failed to generate AI output rubric suggestions';
    try {
      const errData = await res.json();
      if (errData?.error) errMsg = errData.error;
    } catch { /* ignore */ }
    throw new Error(errMsg);
  }
  return await res.json();
}

export async function issueTosNte(pcOfferingId, period) {
  const res = await fetch(`${BASE}/${encodeURIComponent(pcOfferingId)}/${encodeURIComponent(period)}/issue-nte`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
  });
  if (!res.ok) {
    let errMsg = 'Failed to issue Notice to Explain';
    try {
      const errData = await res.json();
      if (errData?.error) errMsg = errData.error;
    } catch { /* ignore */ }
    throw new Error(errMsg);
  }
  return await res.json();
}
