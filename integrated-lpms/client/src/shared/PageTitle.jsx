import React from 'react';
import styles from './pageTitle.module.sass';

/**
 * A page's main title (and optional grey subtitle), in the one shared style.
 * Write the title in Title Case; nothing here changes its case.
 *
 *   <PageTitle title="Faculty" />
 *   <PageTitle title="User Accounts" subtitle="Every LPMS account…" />
 *
 * `as` picks the heading level (default h1). Use `titleClass` / `subtitleClass`
 * directly where a page builds its own title markup.
 */
export const titleClass = styles.title;
export const subtitleClass = styles.subtitle;

export default function PageTitle({ title, subtitle, as: Tag = 'h1', className = '', style }) {
  return (
    <div className={className} style={{ minWidth: 0, ...style }}>
      <Tag className={styles.title}>{title}</Tag>
      {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
    </div>
  );
}
