/**
 * Loading the kept Program of Study PDFs (components/ProgramOfStudy.jsx draws them).
 *
 *   useProgramOfStudy({ programId } | { courseCode, periodId }, refreshKey)
 *     → { data: { active, previous, program_id } | null, loading, error, loaded }
 *   `loading` starts true when there is something to fetch, so a caller never shows "No Program of Study" before the
 *   first answer; `loaded` turns true after the first answer (success or error) and stays true across refreshes.
 *   shortEffectivity("1st Semester SY 2022-2023") → "1st Sem SY 2022–2023"
 */
import React from 'react';
import { CurriculumDocumentsAPI } from './api.js';

export const shortEffectivity = (s) => String(s || '').replace(/\bSemester\b/i, 'Sem').replace(/(\d{4})-(\d{4})/, '$1–$2');

export function useProgramOfStudy({ programId, courseCode, periodId } = {}, refreshKey = 0) {
  const key = programId ? 'p:' + programId : (courseCode && periodId ? 'c:' + courseCode + '|' + periodId : null);
  const [state, setState] = React.useState({ data: null, loading: Boolean(key), error: null, loaded: !key, key: null });
  React.useEffect(() => {
    let cancelled = false;
    const ask = programId ? CurriculumDocumentsAPI.list(programId)
      : (courseCode && periodId ? CurriculumDocumentsAPI.forCourse(courseCode, periodId) : null);
    // Nothing to fetch: nothing to wait for either.
    if (!ask) { setState({ data: null, loading: false, error: null, loaded: true, key: null }); return undefined; }
    setState((s) => ({ ...s, loading: true, error: null }));
    ask
      .then((data) => { if (!cancelled) setState({ data, loading: false, error: null, loaded: true, key }); })
      .catch((err) => { if (!cancelled) setState({ data: null, loading: false, error: err.message || 'Could not load the Program of Study.', loaded: true, key }); });
    return () => { cancelled = true; };
  }, [programId, courseCode, periodId, refreshKey, key]);
  // Asking about a different program / course than the last answer: loading, and nothing to show yet (not the
  // previous program's documents, and not "none uploaded") until its own answer arrives. A refresh of the same one
  // keeps showing the current answer.
  if (key && state.key !== key) return { data: null, loading: true, error: null, loaded: false };
  const { key: _answeredFor, ...rest } = state;
  return rest;
}
