import React from 'react';
import CoreSkeleton from './shell/CoreSkeleton.jsx';
import CoreSideNavigation from './shell/CoreSideNavigation.jsx';
import CoreHeader from './shell/CoreHeader.jsx';
import { titleClass, subtitleClass } from './PageTitle.jsx';

/**
 * ONE unified authentic light layout shell shared by all non-Instructor roles
 * (VPAA, Dean, Program Head, Director of Libraries, Industry Consultant).
 *
 * Pass `scope="course-assignment"` (adds `lpms-ca-scope`) or
 * `scope="submissions"` (adds `lpms-submissions-scope`) so each module's
 * zero-specificity base rules stay cleanly isolated.
 */
export default function CoreShell({
  department = '',
  scope = '',
  padded = false,
  title = '',
  subtitle = '',
  actions = null,
  bleed = false,
  children,
}) {
  const scopeClass =
    scope === 'course-assignment'
      ? 'lpms-ca-scope'
      : scope === 'submissions'
        ? 'lpms-submissions-scope'
        : scope === 'tos'
          ? 'lpms-tos-scope'
          : '';

  const content = padded ? (
    // The page margin comes from the shell (CoreSkeleton); this only lays out the title row.
    <div style={{ width: '100%' }}>
      {(title || actions) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 16,
            flexWrap: 'wrap',
            marginBottom: 16,
          }}
        >
          <div>
            {title && <h1 className={titleClass}>{title}</h1>}
            {subtitle && (
              <p className={subtitleClass}>{subtitle}</p>
            )}
          </div>
          {actions && <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{actions}</div>}
        </div>
      )}
      {children}
    </div>
  ) : (
    children
  );

  return (
    <CoreSkeleton
      scopeClass={scopeClass}
      nav={<CoreSideNavigation />}
      header={<CoreHeader department={department} />}
      content={content}
      bleed={bleed}
    />
  );
}
