/**
 * VPAA dashboard: a small note when a Program Head is preparing the next term before the
 * OVPAA created it (status Planned, GET /academic-periods/planned), e.g.
 * "BSIT has prepared 1st Semester 2027–2028". Nothing when there is none.
 */
import React from 'react';
import { Info } from 'react-feather';
import { PeriodsAPI } from '../services/api.js';

const label = (p) => String(p.label || '').replace(/\bSY\s+/i, '').replace(/(\d{4})-(\d{4})/, '$1–$2');

export default function PlannedTermNote() {
  const [planned, setPlanned] = React.useState(null);
  React.useEffect(() => {
    let live = true;
    PeriodsAPI.planned().then((p) => { if (live) setPlanned(p || null); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!planned || !planned.programs || !planned.programs.length) return null;
  const who = planned.programs.length === 1 ? planned.programs[0] : planned.programs.slice(0, -1).join(', ') + ' and ' + planned.programs[planned.programs.length - 1];
  return (
    <div role="note" title="Creating this term (Update Term) keeps what they prepared." style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 12.5, color: '#1E3A8A' }}>
      <Info size={13} aria-hidden="true" />
      {who} {planned.programs.length === 1 ? 'has' : 'have'} prepared {label(planned)}
    </div>
  );
}
