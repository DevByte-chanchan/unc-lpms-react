import { useEffect, useState } from 'react';

const MOBILE_QUERY = '(max-width: 767px)';
const TABLET_QUERY = '(min-width: 768px) and (max-width: 1024px)';

function getSnapshot() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return {
      viewport: 'desktop',
      isMobile: false,
      isTablet: false,
      isCompact: false,
      isDesktop: true,
    };
  }
  const isMobile = window.matchMedia(MOBILE_QUERY).matches;
  const isTablet = !isMobile && window.matchMedia(TABLET_QUERY).matches;
  const isCompact = isMobile || isTablet;
  return {
    viewport: isMobile ? 'mobile' : isTablet ? 'tablet' : 'desktop',
    isMobile,
    isTablet,
    isCompact,
    isDesktop: !isCompact,
  };
}

/**
 * Reactive viewport detection hook for the Zero-Touch Mobile & Tablet suite.
 * - Mobile:  <= 767px
 * - Tablet:  768px – 1024px
 * - Desktop: >= 1025px (always renders untouched existing desktop views)
 */
export function useDeviceViewport() {
  const [state, setState] = useState(getSnapshot);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }

    const mobileMql = window.matchMedia(MOBILE_QUERY);
    const tabletMql = window.matchMedia(TABLET_QUERY);

    const update = () => {
      setState((prev) => {
        const next = getSnapshot();
        if (
          prev.viewport === next.viewport &&
          prev.isMobile === next.isMobile &&
          prev.isTablet === next.isTablet
        ) {
          return prev;
        }
        return next;
      });
    };

    const bind = (mql) => {
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', update);
        return () => mql.removeEventListener('change', update);
      }
      mql.addListener(update);
      return () => mql.removeListener(update);
    };

    const unbindMobile = bind(mobileMql);
    const unbindTablet = bind(tabletMql);
    window.addEventListener('orientationchange', update);
    update();

    return () => {
      unbindMobile();
      unbindTablet();
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return state;
}

export default useDeviceViewport;
