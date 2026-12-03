/**
 * TermBar — the Current Term row used under every page title, in all modules:
 * a full-width hairline, then the Current Term selector on the left (with any
 * filters that belong to it) and optional controls on the right
 * (e.g. View Archived).
 *
 *   <TermBar right={<ViewArchivedButton … />}>{optional filters}</TermBar>
 */
import React from 'react';
import PeriodSelector from './PeriodSelector.jsx';
import { usePeriod } from './period.jsx';

export default function TermBar({ children, right, style, enableNextTerm = false, compact = false }) {
  const { currentPeriod } = usePeriod();
  const planned = Boolean(currentPeriod && currentPeriod.status === 'Planned');
  return (
    <>
      <div aria-hidden="true" data-termbar-line style={{ height: 1, background: '#E5E7EB', margin: '0 0 14px' }} />
      <div style={{ marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', ...style }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
          <PeriodSelector prominent enableNextTerm={enableNextTerm} variant={compact ? 'compact' : 'label'} />
          {children}
        </div>
        {right ? <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{right}</div> : null}
      </div>
      {/* The Program Head's placeholder for the next term (status Planned): not yet a real term. */}
      {planned && (
        <div role="note" style={{ margin: '-4px 0 16px', padding: '10px 14px', borderRadius: 10, background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1E3A8A', fontSize: 13, lineHeight: 1.5 }}>
          <strong>Upcoming term, not yet set by the OVPAA.</strong> You can prepare offerings and assignments now; they'll apply when the OVPAA opens this term.
        </div>
      )}
    </>
  );
}
