export const ACTIVE_PERIOD = 'Midterm';
export const ENABLED_PERIODS = ['Midterm'];
const BASE = '/api/courses';

const cogLevelMap = {
    toBackend: {
        'Remembering': 'Remembering',
        'Understanding': 'Understanding',
        'Applying': 'Applying',
        'Analyzing': 'Analyzing',
        'Evaluating': 'Evaluating',
        'Creating': 'Creating'
    },
    toFrontend: {
        'Remembering': 'Remembering',
        'Understanding': 'Understanding',
        'Applying': 'Applying',
        'Analyzing': 'Analyzing',
        'Evaluating': 'Evaluating',
        'Creating': 'Creating'
    }
};

export function cogToBackend(val) { return cogLevelMap.toBackend[val] || val; }
export function cogToFrontend(val) { return cogLevelMap.toFrontend[val] || val; }

export async function fetchCourses() {
    const res = await fetch(BASE);
    if (!res.ok) throw new Error('API request failed');
    return await res.json();
}

export async function fetchCourse(courseCode) {
    const res = await fetch(`${BASE}/${courseCode}`);
    if (!res.ok) return null;
    return await res.json();
}

export async function updateCourse(courseCode, fields) {
    const res = await fetch(`${BASE}/${courseCode}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields)
    });
    if (!res.ok) throw new Error(`updateCourse failed: ${res.status}`);
    return await res.json();
}

export async function fetchOutcomes(courseCode) {
    const res = await fetch(`${BASE}/${courseCode}/outcomes`);
    if (!res.ok) return [];
    return await res.json();
}

export async function saveOutcomes(courseCode, outcomes) {
    const res = await fetch(`${BASE}/${courseCode}/outcomes`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(outcomes)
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

export async function fetchItems(courseCode, period) {
    const res = await fetch(`${BASE}/${courseCode}/${period}/items`);
    if (!res.ok) return [];
    const data = await res.json();
    return data.map(item => ({
        id: item.id,
        iloId: item.iloId,
        iloItem: item.iloItem || null,
        attachmentId: item.attachmentId ?? null,
        source: item.source === 'builder' ? 'builder' : 'file',
        itemType: item.itemType || null,
        details: parseDetailsJson(item.detailsJson),
        instruction: item.instruction || '',
        question: item.instruction || '',
        rubricItem: '',
        points: String(item.points || 0),
        span: item.span || 1,
        cognitiveLevel: cogToFrontend(item.cognitiveLevel) || '',
        
        rubricRows: (() => {
            const raw = (item.rubrics || []).map(r => ({
                id: r.id,
                name: r.criteria || '',
                description: r.description || '',
                weight: Number(r.weight) || 0,
                pts: 0,
                sortOrder: r.sortOrder || 0
            }));
            const total = Number(item.points) || 0;
            if (total && raw.length > 0) {
                const pRows = raw.map(r => ({ ...r, pts: Math.round((r.weight / 100) * total) }));
                const sum = pRows.reduce((s, r) => s + r.pts, 0);
                if (sum !== total) {
                    const last = pRows.length - 1;
                    pRows[last] = { ...pRows[last], pts: Math.max(0, total - (sum - pRows[last].pts)) };
                }
                return pRows.map(r => ({ ...r, pts: String(r.pts), weight: String(r.weight) }));
            }
            return raw.map(r => ({ ...r, weight: String(r.weight) }));
        })()
    }));
}

export async function saveItems(courseCode, period, items) {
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
            itemType: item.itemType || null,
            detailsJson: JSON.stringify(mergedDetails),
            instruction: item.instruction || item.question || '',
            points: parseInt(item.points) || 0,
            span: parseInt(item.span) || 1,
            cognitiveLevel: cogToBackend(item.cognitiveLevel) || null,
            
            rubrics: (item.rubricRows || []).map(r => ({
                criteria: r.name || '',
                description: r.description || '',
                weight: parseFloat(r.weight) || 0,
                sortOrder: r.sortOrder || 0
            }))
        };
    });
    const res = await fetch(`${BASE}/${courseCode}/${period}/items`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`saveItems failed: ${res.status}`);
    return await res.json();
}

export async function fetchStatus(courseCode, period) {
    const res = await fetch(`${BASE}/${courseCode}/${period}/status`);
    return await res.json();
}

export async function updateStatus(courseCode, period, status) {
    const res = await fetch(`${BASE}/${courseCode}/${period}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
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

export async function fetchComments(courseCode, period) {
    const res = await fetch(`${BASE}/${courseCode}/${period}/comments`);
    if (!res.ok) return [];
    return await res.json();
}

export async function createComment(courseCode, period, data) {
    const res = await fetch(`${BASE}/${courseCode}/${period}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error(`createComment failed: ${res.status}`);
    return await res.json();
}

export async function deleteComment(courseCode, period, id) {
    await fetch(`${BASE}/${courseCode}/${period}/comments/${id}`, {
        method: 'DELETE'
    });
}

export async function resolveComment(courseCode, period, id, resolved) {
    const res = await fetch(`${BASE}/${courseCode}/${period}/comments/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolved })
    });
    if (!res.ok) throw new Error(`resolveComment failed: ${res.status}`);
    return await res.json();
}

export const uploadAttachment = async (courseCode, period, iloId, file, role = 'assessment') => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('iloId', iloId);
    if (role) formData.append('role', role);

    const res = await fetch(`${BASE}/${courseCode}/${period}/attachments`, {
        method: 'POST',
        body: formData
    });
    if (!res.ok) {
        let errMsg = 'Upload failed';
        try {
            const errData = await res.json();
            if (errData?.error) errMsg = errData.error;
        } catch {
            // ignore
        }
        throw new Error(errMsg);
    }
    return res.json();
};

export const fetchAttachments = async (courseCode, period) => {
    const res = await fetch(`${BASE}/${courseCode}/${period}/attachments`);
    if (!res.ok) throw new Error('Failed to fetch attachments');
    return res.json();
};

export const replaceAttachment = async (courseCode, period, id, file) => {
    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch(`${BASE}/${courseCode}/${period}/attachments/${id}`, {
        method: 'PUT',
        body: formData
    });
    if (!res.ok) {
        let errMsg = 'Replace failed';
        try {
            const errData = await res.json();
            if (errData?.error) errMsg = errData.error;
        } catch {
            // ignore
        }
        throw new Error(errMsg);
    }
    return res.json();
};

export const deleteAttachment = async (courseCode, period, id) => {
    const res = await fetch(`${BASE}/${courseCode}/${period}/attachments/${id}`, {
        method: 'DELETE'
    });
    if (!res.ok) throw new Error('Failed to delete attachment');
    return res.json();
};

export async function suggestAssessmentItems(payload) {
    const res = await fetch('/api/ai/suggest-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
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
    const res = await fetch('/api/ai/check-alignment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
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

export async function fetchAlignmentResults(courseCode, period = ACTIVE_PERIOD) {
    const res = await fetch(`/api/ai/alignment-results/${encodeURIComponent(courseCode)}/${encodeURIComponent(period)}`);
    if (!res.ok) return { ilo: {}, files: {} };
    return await res.json();
}

export async function checkTosAlignment(payload) {
    const res = await fetch('/api/ai/check-tos-alignment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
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






