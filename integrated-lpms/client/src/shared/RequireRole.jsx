import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import { getDefaultRouteForRole } from './navConfig.js';

export default function RequireRole({ allowedRoles, children }) {
  const { isAuthenticated, activeRole, loading, user } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', color: '#4b5563' }}>
        Loading UNC-LPMS session...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // First sign-in with a temporary password: nothing else until it's changed.
  // (The server enforces the same rule on every API call.)
  if (user && user.must_change_password && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }

  if (Array.isArray(allowedRoles) && allowedRoles.length > 0 && !allowedRoles.includes(activeRole)) {
    return <Navigate to={getDefaultRouteForRole(activeRole)} replace />;
  }

  return children;
}
