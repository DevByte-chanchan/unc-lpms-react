import React, { useRef, useState } from 'react';
import { useAuth } from '../../shared/AuthContext.jsx';
import { MobileConfirmSheet } from './MobileConfirmSheet.jsx';

/**
 * Mobile & tablet sign-out confirmation bottom sheet.
 * Preserves exact behavior of desktop SignOutDialog (double-click protected,
 * focus starts on Cancel, invokes useAuth().logout()).
 */
export function MobileSignOutSheet({ open, onCancel, onBeforeSignOut }) {
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const handleConfirm = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (onBeforeSignOut) onBeforeSignOut();
      await logout();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <MobileConfirmSheet
      open={open}
      title="Sign out?"
      message="Are you sure you want to sign out of the Learning Plan Management System?"
      confirmLabel="Sign out"
      busyLabel="Signing out…"
      cancelLabel="Cancel"
      tone="danger"
      busy={busy}
      focusCancel
      onCancel={onCancel}
      onConfirm={handleConfirm}
    />
  );
}

export default MobileSignOutSheet;
