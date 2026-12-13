/**
 * "Left out N courses that aren't BSIT courses (e.g. PE3K, MATH101; GEE-LITE is imported for SCIS programs)"
 * — the one preview line for the rows a program-only upload skipped, with the
 * full list behind a toggle. Renders nothing when nothing was left out.
 *
 *   leftOut: { program: 'BSIT', courses: [{ code, title }] }   (from the dry run)
 */
import React from 'react';
import { ChevronDown, Info } from 'react-feather';
import styles from '../styles/UploadPreviewFlow.module.sass';

const LeftOutCourses = ({ leftOut }) => {
  const [open, setOpen] = React.useState(false);
  const courses = (leftOut && Array.isArray(leftOut.courses)) ? leftOut.courses : [];
  if (!courses.length) return null;
  const program = (leftOut && leftOut.program) || 'program';
  const n = courses.length;
  const examples = courses.slice(0, 3).map((c) => c.code).join(', ');
  return (
    <div className={styles.leftOut}>
      <button
        type="button"
        className={styles.leftOutLine}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Info size={16} color="#6B7280" aria-hidden="true" />
        <span>
          Left out {n} {n === 1 ? 'course' : 'courses'} that {n === 1 ? "isn't a" : "aren't"} {program} {n === 1 ? 'course' : 'courses'} (e.g. {examples}{n > 3 ? ', …' : ''})
        </span>
        <ChevronDown size={16} className={styles.leftOutChevron} data-open={open ? 'true' : 'false'} aria-hidden="true" />
      </button>
      {open && (
        <ul className={styles.leftOutList}>
          {courses.map((c) => (
            <li key={c.code}>
              <span className={styles.leftOutCode}>{c.code}</span>
              {c.title ? <span className={styles.leftOutTitle}>{c.title}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default LeftOutCourses;
