import React, { Suspense } from 'react';
import { useDeviceViewport } from '../hooks/useDeviceViewport.js';
import { MRouteSkeleton } from './MobileSkeleton.jsx';

/**
 * Zero-Touch Desktop Viewport Switcher.
 * - Desktop (>= 1025px): renders the exact untouched `desktop` element with zero wrapper DOM.
 * - Mobile & Tablet (<= 1024px): renders the code-split `mobile` element inside Suspense.
 */
export function ResponsiveView({ desktop, mobile, fallback }) {
  const { isCompact } = useDeviceViewport();

  if (!isCompact) {
    return desktop;
  }

  return (
    <Suspense fallback={fallback ?? <MRouteSkeleton />}>
      {mobile}
    </Suspense>
  );
}

export default ResponsiveView;
