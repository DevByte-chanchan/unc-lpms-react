import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronUp,
  Edit2,
  ExternalLink,
  RotateCcw,
  X,
} from 'lucide-react';
import { typeLabel } from '../../../../modules/submissions/utils/referenceCatalog.js';
import { isReferenceDeprecated } from '../../../../modules/submissions/utils/referenceDiscovery.js';
import { sanitizeUrl } from '../../../../modules/submissions/utils/sanitize.js';
import { buildReferenceCourseTarget } from '../../../../modules/submissions/utils/referenceCourseNavigation.js';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MBone } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/LibraryMobile.module.css';

const CURRENT_YEAR = new Date().getFullYear();

const YEAR_LABELS = {
  recent: 'Last 3 years',
  '2020s': '2020–2023',
  older: 'Before 2020',
  unknown: 'Unknown year',
};

/**
 * Full-screen mobile/tablet Reference Detail & Course Filing sheet (replaces Preview Drawer).
 */
export function MobileReferenceDetailSheet({
  open,
  reference,
  recencyYears,
  previewCourses,
  allCourses = [],
  courseToAdd,
  onCourseToAddChange,
  filing,
  onFileUnderCourse,
  courseAssignments,
  onEdit,
  onArchive,
  onRestore,
  onClose,
}) {
  if (!reference) return null;

  const statusText = reference.status || 'available';
  const fields = [
    ['Author(s)', reference.authors],
    ['Type', typeLabel(reference.type)],
    ['ISBN', reference.isbn],
    ['Publication Year', reference.year],
    ['Publisher', reference.publisher],
    ['Availability', statusText.charAt(0).toUpperCase() + statusText.slice(1)],
    ['Copies', reference.copies],
    ['Category', reference.category],
    ['Date Received', reference.received],
  ];
  const shown = fields.filter(([, v]) => v != null && String(v).trim() !== '');
  const missing = fields
    .filter(([, v]) => v == null || String(v).trim() === '')
    .map(([k]) => k);

  const safeLink = sanitizeUrl(reference.link);
  const outdated = isReferenceDeprecated(reference, CURRENT_YEAR, recencyYears);
  const availableCoursesToFile = allCourses.filter(
    (c) => !(previewCourses || []).some((f) => f.course_id === c.id)
  );

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="Reference Details"
      subtitle={reference.archived ? 'Archived record' : 'Active catalog record'}
      footer={
        <div style={{ display: 'flex', gap: 10, width: '100%' }}>
          {reference.archived ? (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              style={{ flex: 1 }}
              onClick={() => onRestore(reference)}
            >
              <RotateCcw size={16} aria-hidden="true" />
              <span>Restore</span>
            </button>
          ) : (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnDangerOutline}`}
              style={{ flex: 1 }}
              onClick={() => onArchive(reference)}
            >
              <Archive size={16} aria-hidden="true" />
              <span>Archive</span>
            </button>
          )}
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            style={{ flex: 1.2 }}
            onClick={() => onEdit(reference)}
          >
            <Edit2 size={16} aria-hidden="true" />
            <span>Edit</span>
          </button>
        </div>
      }
    >
      <div className={styles.pageStack}>
        <div className={styles.card}>
          <div className={styles.cardTopRow}>
            <div className={styles.refTitle} style={{ flex: 1 }}>
              {reference.title}
            </div>
            <span
              className={`${styles.pill} ${styles.pillNoWrap} ${
                reference.archived ? styles.pillNeutral : styles.pillGood
              }`}
            >
              {reference.archived ? 'Archived' : 'Active'}
            </span>
          </div>

          {outdated && (
            <MobileAlert tone="warning">
              This reference is {recencyYears} years old or older and may need review.
            </MobileAlert>
          )}

          <dl className={styles.metaList}>
            {shown.map(([k, v]) => (
              <div key={k} className={styles.metaPair}>
                <dt className={styles.metaTerm}>{k}</dt>
                <dd className={styles.metaVal}>{v}</dd>
              </div>
            ))}
            {safeLink && (
              <div className={styles.metaPair}>
                <dt className={styles.metaTerm}>Resource Link</dt>
                <dd className={styles.metaVal}>
                  <a
                    href={safeLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                    style={{ textDecoration: 'none', marginTop: 4 }}
                  >
                    <ExternalLink size={15} aria-hidden="true" />
                    <span>Open resource</span>
                  </a>
                </dd>
              </div>
            )}
          </dl>

          {missing.length > 0 && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnBlock}`}
              onClick={() => onEdit(reference)}
            >
              Add missing details ({missing.length})
            </button>
          )}
        </div>

        {/* Courses Filing & Used-In-Plans Card */}
        <section className={styles.card} aria-label="Courses">
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--m-ink)' }}>
            Filed Under Courses
          </div>

          <div className={styles.chipWrap}>
            {previewCourses === null ? (
              <>
                <MBone w={72} h={28} radius={9999} />
                <MBone w={84} h={28} radius={9999} />
              </>
            ) : previewCourses.length === 0 ? (
              <span className={styles.fieldHint}>Not filed under any course yet.</span>
            ) : (
              previewCourses.map((c) => (
                <span key={c.course_id} className={styles.courseTag} title={c.course_title}>
                  <span>{c.course_no}</span>
                  <button
                    type="button"
                    className={styles.courseTagRemove}
                    disabled={filing}
                    aria-label={`Remove from ${c.course_no}`}
                    onClick={() => onFileUnderCourse(c.course_id, true)}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </span>
              ))
            )}
          </div>

          {!reference.archived && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
              <select
                className={styles.selectInput}
                style={{ flex: 1 }}
                value={courseToAdd}
                onChange={(e) => onCourseToAddChange(e.target.value)}
                aria-label="Course to file this reference under"
              >
                <option value="">Select course to file…</option>
                {availableCoursesToFile.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                disabled={!courseToAdd || filing}
                onClick={() => onFileUnderCourse(Number(courseToAdd), false)}
              >
                Add
              </button>
            </div>
          )}

          <div
            style={{
              paddingTop: 10,
              borderTop: '1px solid var(--m-hairline)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--m-ink-soft)' }}>
              Used in Learning Plans
            </div>
            {(reference.usedInCourses || []).length === 0 ? (
              <span className={styles.fieldHint}>None yet</span>
            ) : (
              <div className={styles.chipWrap}>
                {reference.usedInCourses.map((courseCode) => {
                  if (courseAssignments === null) {
                    return (
                      <span key={courseCode} className={`${styles.pill} ${styles.pillNeutral}`}>
                        {courseCode}
                      </span>
                    );
                  }
                  const target = buildReferenceCourseTarget(courseCode, courseAssignments);
                  if (target.kind === 'reviewable') {
                    return (
                      <Link
                        key={courseCode}
                        to={target.href}
                        onClick={onClose}
                        className={`${styles.pill} ${styles.pillAccent}`}
                        style={{ textDecoration: 'none' }}
                      >
                        {courseCode}
                      </Link>
                    );
                  }
                  return (
                    <span
                      key={courseCode}
                      className={`${styles.pill} ${styles.pillNeutral}`}
                      title={target.message}
                    >
                      {courseCode}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </FullScreenSheet>
  );
}

/**
 * Mobile & Tablet Library Filters & Facets BottomSheet (replaces desktop Facet Rail).
 */
export function MobileLibraryFiltersSheet({
  open,
  onClose,
  tab,
  recentOnly,
  onChooseStatus,
  activeCount,
  recentCount,
  archivedCount,
  facets,
  filterType,
  onFilterTypeChange,
  filterYear,
  onFilterYearChange,
  filterCourse,
  onFilterCourseChange,
  courseTree = [],
  treeLoading,
  sort,
  onSortChange,
  onReset,
}) {
  const [openDept, setOpenDept] = useState('');
  const [openProgram, setOpenProgram] = useState('');

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Filters & Sorting"
      subtitle="Narrow references by status, type, year, or course"
      footer={
        <div style={{ display: 'flex', gap: 10, width: '100%' }}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary}`}
            style={{ flex: 1 }}
            onClick={onReset}
          >
            Reset all
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            style={{ flex: 1.3 }}
            onClick={onClose}
          >
            Done
          </button>
        </div>
      }
    >
      <div className={styles.pageStack}>
        {/* Sort Order */}
        <div className={styles.fieldGroup}>
          <label htmlFor="m-lib-sort" className={styles.fieldLabel}>
            Sort by
          </label>
          <select
            id="m-lib-sort"
            className={styles.selectInput}
            value={`${sort.sortKey}:${sort.sortDir}`}
            onChange={(e) => {
              const [sortKey, sortDir] = e.target.value.split(':');
              onSortChange({ sortKey, sortDir });
            }}
          >
            <option value="title:asc">Title (A → Z)</option>
            <option value="title:desc">Title (Z → A)</option>
            <option value="year:desc">Publication Year (Newest first)</option>
            <option value="year:asc">Publication Year (Oldest first)</option>
            <option value="authors:asc">Author (A → Z)</option>
            <option value="type:asc">Reference Type (A → Z)</option>
          </select>
        </div>

        {/* Record Status */}
        <div className={styles.fieldGroup}>
          <div className={styles.fieldLabel}>Record status</div>
          <div className={styles.sheetActionList}>
            {[
              { key: 'active', label: 'Active', count: activeCount, on: tab === 'active' && !recentOnly },
              { key: 'recent', label: 'Recent additions', count: recentCount, on: tab === 'active' && recentOnly },
              ...(archivedCount > 0 || tab === 'archived'
                ? [{ key: 'archived', label: 'Archived', count: archivedCount, on: tab === 'archived' }]
                : []),
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                className={`${styles.sheetActionItem} ${
                  item.on ? styles.sheetActionSelected : ''
                }`}
                onClick={() => onChooseStatus(item.key)}
              >
                <span>{item.label}</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span className={`${styles.pill} ${styles.pillNeutral}`}>{item.count}</span>
                  {item.on && <Check size={16} color="var(--m-crimson)" aria-hidden="true" />}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Reference Type */}
        <div className={styles.fieldGroup}>
          <div className={styles.fieldLabel}>Reference type</div>
          <div className={styles.chipWrap}>
            {(facets?.types || [])
              .filter((item) => item.count > 0 || filterType === item.value)
              .map((item) => {
                const on = filterType === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={on}
                    className={`${styles.activeFilterChip} ${on ? styles.healthChipOn : ''}`}
                    onClick={() => onFilterTypeChange(on ? '' : item.value)}
                  >
                    <span>{typeLabel(item.value)}</span>
                    <span>({item.count})</span>
                  </button>
                );
              })}
          </div>
        </div>

        {/* Publication Year */}
        <div className={styles.fieldGroup}>
          <div className={styles.fieldLabel}>Publication year</div>
          <div className={styles.chipWrap}>
            {(facets?.years || [])
              .filter((item) => item.count > 0 || filterYear === item.value)
              .map((item) => {
                const on = filterYear === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={on}
                    className={`${styles.activeFilterChip} ${on ? styles.healthChipOn : ''}`}
                    onClick={() => onFilterYearChange(on ? '' : item.value)}
                  >
                    <span>{YEAR_LABELS[item.value] || item.value}</span>
                    <span>({item.count})</span>
                  </button>
                );
              })}
          </div>
        </div>

        {/* Department / Program / Course Tree */}
        <div className={styles.fieldGroup}>
          <div className={styles.fieldLabel}>Department / Program / Course</div>
          {treeLoading ? (
            <MBone w="80%" h={32} />
          ) : courseTree.length === 0 ? (
            <span className={styles.fieldHint}>No courses available.</span>
          ) : (
            <div className={styles.sheetActionList}>
              {courseTree.map((dept) => {
                const deptExpanded = openDept === String(dept.id);
                return (
                  <div key={dept.id} className={styles.accordionCard}>
                    <button
                      type="button"
                      className={styles.accordionBtn}
                      aria-expanded={deptExpanded}
                      onClick={() => setOpenDept(deptExpanded ? '' : String(dept.id))}
                    >
                      <span>{dept.name}</span>
                      {deptExpanded ? (
                        <ChevronUp size={17} aria-hidden="true" />
                      ) : (
                        <ChevronDown size={17} aria-hidden="true" />
                      )}
                    </button>
                    {deptExpanded && (
                      <div className={styles.accordionBody}>
                        {dept.programs.map((prog) => {
                          const progExpanded = openProgram === String(prog.id);
                          return (
                            <div key={prog.id} className={styles.sectionBlock}>
                              <button
                                type="button"
                                className={styles.sheetActionItem}
                                style={{ minHeight: 44, padding: '8px 12px', fontSize: 14 }}
                                aria-expanded={progExpanded}
                                onClick={() => setOpenProgram(progExpanded ? '' : String(prog.id))}
                              >
                                <span>{prog.name}</span>
                                <span className={`${styles.pill} ${styles.pillNeutral}`}>
                                  {prog.courses.length}
                                </span>
                              </button>
                              {progExpanded && (
                                <div className={styles.chipWrap} style={{ paddingLeft: 8 }}>
                                  {prog.courses.map((course) => {
                                    const on = filterCourse?.id === course.id;
                                    return (
                                      <button
                                        key={course.id}
                                        type="button"
                                        aria-pressed={on}
                                        className={`${styles.activeFilterChip} ${
                                          on ? styles.healthChipOn : ''
                                        }`}
                                        onClick={() =>
                                          onFilterCourseChange(
                                            on ? null : { id: course.id, code: course.code }
                                          )
                                        }
                                      >
                                        <span>{course.code}</span>
                                        <span>({course.references})</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
