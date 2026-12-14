import React, { useState } from 'react';
import { AlertTriangle, BookOpen, Upload } from 'lucide-react';
import { ScopedPeriodProvider } from '../../../../modules/course-assignment/services/period.jsx';
import { UniversityStatementsAPI } from '../../../../modules/course-assignment/services/api.js';
import { useCurrentUser } from '../../../../modules/course-assignment/services/currentUser.jsx';
import useVmgoVersions from '../../../../modules/course-assignment/components/vmgo/useVmgoVersions.js';
import {
  listChanged,
  same,
  stripItems,
  versionMeta,
  withKeys,
} from '../../../../modules/course-assignment/components/vmgo/vmgoUtils.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import {
  MobileHistoryTriggerButton,
  MobileVmgoEmptyState,
  MobileVmgoHistorySheet,
  MobileVmgoListEditor,
  MobileVmgoPickerSheet,
  MobileVmgoRestoreConfirm,
  MobileVmgoReviewSheet,
  MobileVmgoSkeleton,
  MobileVmgoVersionList,
  MobileVmgoVersionSheet,
} from '../components/MobileVmgoShared.jsx';
import ca from '../styles/CourseAssignmentMobile.module.css';
import vmStyles from '../styles/MobileVmgo.module.css';

const TEXT_SECTIONS = [
  { key: 'vision', label: 'Vision Statement', required: true },
  { key: 'mission', label: 'Mission Statement', required: true },
  { key: 'educational_policy', label: 'Educational Policy', required: false },
];

const LIST_SECTIONS = [
  { key: 'core_values', label: 'Core Values', numbered: true, noun: 'core value' },
  { key: 'graduate_attributes', label: 'Graduate Attributes', numbered: false, noun: 'graduate attribute' },
];

const LIST_KEYS = LIST_SECTIONS.map((s) => s.key);

function UniversityDocument({ doc }) {
  return (
    <div className={vmStyles.docCard}>
      <div className={vmStyles.docBanner}>
        <span>University of Nueva Caceres</span>
      </div>

      {TEXT_SECTIONS.map((s) => (
        <div key={s.key} className={vmStyles.docSection}>
          <div className={vmStyles.docSectionLabel}>{s.label}</div>
          {doc[s.key] ? (
            <p className={vmStyles.docBodyText}>{doc[s.key]}</p>
          ) : (
            <span className={vmStyles.docMuted}>Not provided</span>
          )}
        </div>
      ))}

      {LIST_SECTIONS.map((s) => {
        const items = doc[s.key] || [];
        const ListTag = s.numbered ? 'ol' : 'ul';
        return (
          <div key={s.key} className={vmStyles.docSection}>
            <div className={vmStyles.docSectionLabel}>{s.label}</div>
            {items.length === 0 ? (
              <span className={vmStyles.docMuted}>None listed</span>
            ) : (
              <ListTag className={s.numbered ? vmStyles.docOrderedList : vmStyles.docBulletList}>
                {items.map((it, i) => (
                  <li key={i}>
                    <span className={vmStyles.docListTitle}>{it.title}</span>
                    {it.description ? ` — ${it.description}` : ''}
                  </li>
                ))}
              </ListTag>
            )}
          </div>
        );
      })}
    </div>
  );
}

function MobileUniversityVmgoContent() {
  const { name } = useCurrentUser();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reviewTab, setReviewTab] = useState('edit'); // 'edit' | 'current'

  const vm = useVmgoVersions({
    api: UniversityStatementsAPI,
    listKeys: LIST_KEYS,
    userName: name,
    loadErrorText: 'Could not load the university statements.',
    toForm: (f, itemWarnings) => ({
      vision: f.vision || '',
      mission: f.mission || '',
      educational_policy: f.educational_policy || '',
      core_values: withKeys(f.core_values, itemWarnings.core_values),
      graduate_attributes: withKeys(f.graduate_attributes, itemWarnings.graduate_attributes),
    }),
    toPayload: (form, meta) => ({
      vision: form.vision.trim(),
      mission: form.mission.trim(),
      educational_policy: form.educational_policy.trim() || null,
      core_values: stripItems(form.core_values),
      graduate_attributes: stripItems(form.graduate_attributes),
      ...meta,
    }),
  });

  const canSave = Boolean(
    vm.form &&
      vm.form.vision.trim() &&
      vm.form.mission.trim() &&
      LIST_SECTIONS.every((s) => vm.form[s.key].every((it) => it.title.trim()))
  );

  return (
    <MobileShell
      title="University VMGO"
      topBarTitle="University VMGO"
      subtitle="Versioned University Vision, Mission, Educational Policy, Core Values, and Graduate Attributes."
    >
      <div className={ca.pageStack}>
        {/* Primary Actions */}
        {!vm.loading && !vm.loadError && (
          <div className={ca.actionRow}>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFlex}`}
              onClick={vm.openPicker}
            >
              <Upload size={16} aria-hidden="true" />
              <span>{vm.active ? 'Upload New Version' : 'Upload PDF'}</span>
            </button>
            {vm.active && (
              <MobileHistoryTriggerButton
                count={vm.history.length}
                onClick={() => setHistoryOpen(true)}
              />
            )}
          </div>
        )}

        {vm.loading && <MobileVmgoSkeleton sections={5} label="Loading university statements…" />}

        {!vm.loading && vm.loadError && (
          <div className={ca.stateCard} role="alert">
            <div className={`${ca.stateIcon} ${ca.stateIconError}`}>
              <BookOpen size={24} aria-hidden="true" />
            </div>
            <h2 className={ca.stateTitle}>Couldn&apos;t load University VMGO</h2>
            <p className={ca.stateText}>{vm.loadError}</p>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnSecondary}`}
              onClick={vm.refresh}
            >
              Try again
            </button>
          </div>
        )}

        {!vm.loading && !vm.loadError && !vm.active && (
          <MobileVmgoEmptyState
            title="No university statements uploaded yet"
            description="Upload the official University Vision & Mission PDF. You'll review and edit every extracted field before saving."
            onUpload={vm.openPicker}
          />
        )}

        {!vm.loading && !vm.loadError && vm.active && (
          <div className={vmStyles.tabletSplit}>
            <div className={ca.pageStack}>
              <div className={vmStyles.metaBanner}>
                <div className={vmStyles.metaBannerTop}>
                  <span style={{ fontSize: 14, fontWeight: 600, color: '#111827' }}>
                    Current Active Version
                  </span>
                  <span
                    className={ca.statusPill}
                    style={{ background: '#ECFDF5', color: '#047857' }}
                  >
                    Active
                  </span>
                </div>
                <div className={vmStyles.metaBannerText}>{versionMeta(vm.active)}</div>
              </div>

              <UniversityDocument doc={vm.active} />
            </div>

            {/* Tablet Landscape Inline History Sidebar */}
            <aside className={vmStyles.tabletHistoryPanel} aria-label="Previous versions">
              <div style={{ fontSize: 15, fontWeight: 700, color: '#111827' }}>
                Previous Versions ({vm.history.length})
              </div>
              <MobileVmgoVersionList
                history={vm.history}
                restoreError={vm.restoreError}
                toRestore={vm.toRestore}
                onView={vm.openVersion}
                onRestore={vm.askRestore}
              />
            </aside>
          </div>
        )}
      </div>

      {/* Version History Full-Screen Sheet (phones & tablet portrait) */}
      <MobileVmgoHistorySheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        history={vm.history}
        restoreError={vm.restoreError}
        toRestore={vm.toRestore}
        onView={vm.openVersion}
        onRestore={vm.askRestore}
      />

      {/* Step 1: Pick PDF */}
      <MobileVmgoPickerSheet vm={vm} title="Upload University VMGO" />

      {/* Steps 2 & 3: Review Extracted vs Current Active */}
      <MobileVmgoReviewSheet
        vm={vm}
        title="Review University VMGO"
        canSave={canSave}
        invalidHint="Vision, Mission, and every Core Value / Graduate Attribute title are required."
        doneTitle="University statements updated"
      >
        {vm.extracted && vm.form && (
          <div className={ca.pageStack}>
            {vm.extracted.sameAsActive && (
              <MobileAlert tone="info">
                This file matches the current version — nothing in the document has changed.
              </MobileAlert>
            )}
            {vm.extracted.general.map((w, i) => (
              <MobileAlert key={i} tone="warning">
                {w.message}
              </MobileAlert>
            ))}

            {vm.active && (
              <div className={ca.segmented} role="tablist" aria-label="Compare extracted with current">
                <button
                  type="button"
                  role="tab"
                  aria-selected={reviewTab === 'edit'}
                  className={`${ca.segmentBtn} ${reviewTab === 'edit' ? ca.segmentBtnActive : ''}`}
                  onClick={() => setReviewTab('edit')}
                >
                  From PDF (Editable)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={reviewTab === 'current'}
                  className={`${ca.segmentBtn} ${reviewTab === 'current' ? ca.segmentBtnActive : ''}`}
                  onClick={() => setReviewTab('current')}
                >
                  Current Active
                </button>
              </div>
            )}

            {reviewTab === 'current' && vm.active ? (
              <UniversityDocument doc={vm.active} />
            ) : (
              <div className={ca.formStack}>
                {TEXT_SECTIONS.map((s) => {
                  const val = vm.form[s.key];
                  const missing = s.required && !val.trim();
                  const changed = Boolean(vm.active && !same(val, vm.active[s.key]));
                  const warn = vm.extracted.fieldWarnings[s.key];
                  return (
                    <div key={s.key} className={ca.fieldGroup}>
                      <label htmlFor={`m-vmgo-${s.key}`} className={ca.fieldLabel}>
                        <span>
                          {s.label}
                          {s.required && <span className={ca.requiredStar}>*</span>}
                        </span>
                        {changed && <span className={vmStyles.changedTag}>Changed</span>}
                      </label>
                      <textarea
                        id={`m-vmgo-${s.key}`}
                        className={`${ca.textarea} ${missing ? ca.inputInvalid : ''}`}
                        value={val}
                        rows={4}
                        onChange={(e) =>
                          vm.setForm((f) => ({ ...f, [s.key]: e.target.value }))
                        }
                      />
                      {warn && (
                        <div className={ca.fieldError} style={{ color: '#92400E' }}>
                          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>{warn}</span>
                        </div>
                      )}
                      {missing && !warn && (
                        <span className={ca.fieldError}>{s.label} is required.</span>
                      )}
                    </div>
                  );
                })}

                {LIST_SECTIONS.map((s) => {
                  const items = vm.form[s.key];
                  const changed = Boolean(vm.active && listChanged(items, vm.active[s.key]));
                  const warn = vm.extracted.fieldWarnings[s.key];
                  return (
                    <div key={s.key} className={ca.fieldGroup}>
                      <div className={ca.fieldLabel}>
                        <span>
                          {s.label} ({items.length})
                        </span>
                        {changed && <span className={vmStyles.changedTag}>Changed</span>}
                      </div>
                      {warn && (
                        <MobileAlert tone="warning">{warn}</MobileAlert>
                      )}
                      <MobileVmgoListEditor
                        section={s}
                        items={items}
                        current={vm.active ? vm.active[s.key] : null}
                        onChange={(next) => vm.setForm((f) => ({ ...f, [s.key]: next }))}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </MobileVmgoReviewSheet>

      {/* View a Past Version */}
      <MobileVmgoVersionSheet
        vm={vm}
        renderDocument={(doc) => <UniversityDocument doc={doc} />}
      />

      {/* Restore Version Confirm Sheet */}
      <MobileVmgoRestoreConfirm vm={vm} subject="university statements" />
    </MobileShell>
  );
}

export default function MobileUniversityVmgoPage() {
  return (
    <ScopedPeriodProvider>
      <MobileUniversityVmgoContent />
    </ScopedPeriodProvider>
  );
}
