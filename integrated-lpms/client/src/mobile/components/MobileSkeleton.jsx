import React from 'react';
import '../styles/mobileTokens.css';
import styles from './MobileSkeleton.module.css';

/**
 * Shimmering skeleton primitives matching desktop UNC-LPMS (#edf0f3 -> #f6f8fa)
 * adapted for mobile and tablet geometry. Zero circular spinners.
 */
export function MBone({ w = '100%', h = 14, round = false, inline = false, radius, style }) {
  return (
    <span
      className={`${styles.bone} ${inline ? styles.boneInline : ''}`}
      aria-hidden="true"
      style={{
        width: w,
        height: h,
        borderRadius: radius != null ? radius : round ? '50%' : 8,
        ...style,
      }}
    />
  );
}

export function MLoading({ label = 'Loading…', children }) {
  return (
    <div role="status" aria-live="polite" className={styles.statusWrap}>
      <span className={styles.srOnly}>{label}</span>
      {children}
    </div>
  );
}

export function MShimmerBar({
  label = 'Working…',
  inline = false,
  tone = 'light',
  width,
  style,
}) {
  if (inline) {
    return (
      <span
        role="status"
        aria-live="polite"
        className={`${styles.progressInline} ${tone === 'dark' ? styles.progressInlineDark : ''}`}
        style={{ width: width ?? 36, ...style }}
      >
        <span className={styles.srOnly}>{label}</span>
        <span className={styles.progressInlineFill} aria-hidden="true" />
      </span>
    );
  }
  return (
    <MLoading label={label}>
      <div className={styles.progressBlock} style={style}>
        <div className={styles.progressTrack} aria-hidden="true">
          <div className={styles.progressTrackFill} />
        </div>
        {label && <div className={styles.progressLabel}>{label}</div>}
      </div>
    </MLoading>
  );
}

export function MCardSkeleton({ count = 3, label = 'Loading items…' }) {
  return (
    <MLoading label={label}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-hidden="true">
        {Array.from({ length: count }, (_, idx) => (
          <div key={idx} className={styles.cardSkeleton}>
            <div className={styles.rowBetween}>
              <MBone w={84} h={22} radius={9999} />
              <MBone w={72} h={13} />
            </div>
            <MBone w={idx % 2 === 0 ? '86%' : '74%'} h={16} />
            <MBone w={idx % 2 === 0 ? '58%' : '48%'} h={13} />
            <div className={styles.rowBetween} style={{ paddingTop: 4 }}>
              <MBone w={104} h={34} radius={10} />
              <MBone w={36} h={36} round />
            </div>
          </div>
        ))}
      </div>
    </MLoading>
  );
}

export function MAuthPageSkeleton() {
  return (
    <div className={`m-lpms-root ${styles.authScreen}`} role="status" aria-live="polite">
      <span className={styles.srOnly}>Loading authentication…</span>
      <div className={styles.authCard} aria-hidden="true">
        <MBone w={54} h={54} round />
        <MBone w="74%" h={20} />
        <MBone w="54%" h={13} />
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 14, marginTop: 8 }}>
          <MBone w={68} h={13} />
          <MBone w="100%" h={48} radius={12} />
          <MBone w={82} h={13} />
          <MBone w="100%" h={48} radius={12} />
          <MBone w="100%" h={48} radius={12} style={{ marginTop: 4 }} />
        </div>
      </div>
    </div>
  );
}

export function MRouteSkeleton() {
  return (
    <div className={`m-lpms-root ${styles.routeShell}`} role="status" aria-live="polite">
      <span className={styles.srOnly}>Loading page…</span>
      <div className={styles.routeTopBar} aria-hidden="true">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <MBone w={34} h={34} round />
          <MBone w={140} h={18} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <MBone w={36} h={36} round />
          <MBone w={36} h={36} round />
        </div>
      </div>
      <div className={styles.routeBody} aria-hidden="true">
        <MBone w={210} h={22} />
        <MBone w="100%" h={46} radius={12} />
        <MCardSkeleton count={3} label="Loading content…" />
      </div>
    </div>
  );
}

export default MBone;
