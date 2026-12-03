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

export default function TermBar({ children, right, style, enableNextTerm = false, compact = false }) {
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
    </>
  );
}
