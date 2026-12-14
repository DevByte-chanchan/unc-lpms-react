import { useEffect } from 'react';

let lockCount = 0;
let savedContainers = [];

function applyLock() {
  if (typeof document === 'undefined') return;
  const containers = Array.from(document.querySelectorAll('[data-m-scroll-container]'));
  savedContainers = containers.map((el) => ({
    el,
    overflowY: el.style.overflowY,
    touchAction: el.style.touchAction,
  }));
  for (const { el } of savedContainers) {
    el.style.overflowY = 'hidden';
    el.style.touchAction = 'none';
  }
  document.documentElement.dataset.mScrollLocked = 'true';
}

function releaseLock() {
  if (typeof document === 'undefined') return;
  for (const { el, overflowY, touchAction } of savedContainers) {
    if (el && el.isConnected) {
      el.style.overflowY = overflowY;
      el.style.touchAction = touchAction;
    }
  }
  savedContainers = [];
  delete document.documentElement.dataset.mScrollLocked;
}

/**
 * Ref-counted scroll lock for mobile bottom sheets & full-screen modals.
 * Locks dedicated mobile scroll containers ([data-m-scroll-container]) without
 * modifying any desktop CSS or interfering with nested dialogs.
 */
export function useScrollLock(active) {
  useEffect(() => {
    if (!active) return undefined;
    if (lockCount === 0) {
      applyLock();
    }
    lockCount += 1;

    return () => {
      lockCount = Math.max(0, lockCount - 1);
      if (lockCount === 0) {
        releaseLock();
      }
    };
  }, [active]);
}

export default useScrollLock;
