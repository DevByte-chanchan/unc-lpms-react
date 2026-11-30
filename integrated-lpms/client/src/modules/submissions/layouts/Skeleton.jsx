import React from 'react';
import CoreShell from '../../../shared/CoreShell.jsx';

/**
 * Unified Shell Adapter for verbatim Submissions Management detail/review pages.
 */
// `bleed`: a page with its own full-screen layout (the plan review) skips the shell's page margin.
const Skeleton = ({ content, children, bleed = false }) => (
  <CoreShell scope="submissions" bleed={bleed}>
    {content !== undefined ? content : children}
  </CoreShell>
);

export default Skeleton;
