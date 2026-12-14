import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, Upload } from 'lucide-react';
import {
  ScopedPeriodProvider,
  usePeriod,
} from '../../../../modules/course-assignment/services/period.jsx';
import {
  DepartmentStatementsAPI,
  DepartmentsAPI,
} from '../../../../modules/course-assignment/services/api.js';
import { useCurrentUser } from '../../../../modules/course-assignment/services/currentUser.jsx';
import useVmgoVersions from '../../../../modules/course-assignment/components/vmgo/useVmgoVersions.js';
import {
  same,
  versionMeta,
} from '../../../../modules/course-assignment/components/vmgo/vmgoUtils.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import {
  MobileHistoryTriggerButton,
  MobileVmgoEmptyState,
  MobileVmgoHistorySheet,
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
  { key: 'vision', label: 'Vision' },
  { key: 'mission', label: 'Mission' },
];

const toForm = (f) => ({ vision: f.vision || '', mission: f.mission || '' });
const toPayload = (form, meta) => ({ vision: form.vision, mission: form.mission, ...meta });

function DepartmentDocument({ data }) {
  return (
    <div className={vmStyles.docCard}>
      <div className={vmStyles.docBanner}>
        <span>{String(data.department_name || data.department_code || 'Department').toUpperCase()}</span>
      </div>
      {TEXT_SECTIONS.map((s) => (
        <div key={s.key} className={vmStyles.docSection}>
          <div className={vmStyles.docSectionLabel}>{s.label}</div>
          {data[s.key] ? (
            <p className={vmStyles.docBodyText}>{data[s.key]}</p>
          ) : (
            <span className={vmStyles.docMuted}>Not provided</span>
          )}
        </div>
      ))}
    </div>
  );
}

function MobileDepartmentVmgoContent() {
  const { name, user } = useCurrentUser();
  const departmentCode = user?.departmentCode || 'SCIS';
  const { activeTerm, periodsLoaded } = usePeriod();
  const termId = activeTerm && activeTerm.id;
  const termsPending = !periodsLoaded && !termId;

  const [departments, setDepartments] = useState(null);
  const [deptError, setDeptError] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reviewTab, setReviewTab] = useState('edit');

  useEffect(() => {
    if (!termId) return undefined;
    let cancelled = false;
    setDeptError('');
    DepartmentsAPI.list(termId)
      .then((rows) => {
        if (!cancelled) {
          setDepartments((Array.isArray(rows) ? rows : []).filter((d) => d.status !== 'Unlisted'));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDepartments([]);
          setDeptError(err?.message || 'Could not load departments.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [termId]);

  const assigned = String(departmentCode || '').toUpperCase();
  const dept = departments && departments.find((d) => String(d.code).toUpperCase() === assigned);
  const code = dept ? assigned : '';
  const notAssigned = !assigned || (Boolean(departments) && !dept && !deptError);

  const api = useMemo(
    () => ({
      current: () => DepartmentStatementsAPI.current(code),
      history: () => DepartmentStatementsAPI.history(code),
      get: DepartmentStatementsAPI.get,
      extract: (file) => DepartmentStatementsAPI.extract(file, code),
      save: (fields) => DepartmentStatementsAPI.save(code, fields),
      restore: DepartmentStatementsAPI.restore,
    }),
    [code]
  );

  const vm = useVmgoVersions({
    api,
    scopeKey: code,
    enabled: Boolean(code),
    listKeys: [],
    toForm,
    toPayload,
    userName: name,
    loadErrorText: "Could not load the department's vision and mission.",
  });

  const loading = !departments || (Boolean(code) && vm.loading);
  const canSave = Boolean(vm.form && !vm.saving && vm.form.vision.trim() && vm.form.mission.trim());
  const deptName = dept ? dept.name : code;

  const mismatch = vm.extracted?.general?.find((w) => w.code === 'DEPARTMENT_MISMATCH') || null;
  const otherGeneral = vm.extracted ? vm.extracted.general.filter((w) => w !== mismatch) : [];
  const uploadTitle = `Upload Vision & Mission${code ? ` — ${code}` : ''}`;

  return (
    <MobileShell
      title="Vision & Mission"
      topBarTitle="Vision & Mission"
      subtitle={dept ? `${dept.name} (${code})` : 'Department Vision and Mission statements'}
    >
      <div className={ca.pageStack}>
        {!termId && !termsPending && (
          <MobileAlert tone="warning">No current academic term set yet.</MobileAlert>
        )}

        {deptError && <MobileAlert tone="error">{deptError}</MobileAlert>}

        {termId && notAssigned && (
          <MobileAlert tone="warning">
            {assigned
              ? `Your department (${assigned}) isn't listed in the current academic term.`
              : 'No department is assigned to your account yet.'}
          </MobileAlert>
        )}

        {!loading && code && !vm.loadError && (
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

        {(termId || termsPending) && loading && !notAssigned && !deptError && (
          <MobileVmgoSkeleton sections={2} label="Loading department vision & mission…" />
        )}

        {vm.loadError && (
          <div className={ca.stateCard} role="alert">
            <div className={`${ca.stateIcon} ${ca.stateIconError}`}>
              <BookOpen size={24} aria-hidden="true" />
            </div>
            <h2 className={ca.stateTitle}>Couldn&apos;t load Vision &amp; Mission</h2>
            <p className={ca.stateText}>{vm.loadError}</p>
            <button type="button" className={`${ca.btn} ${ca.btnSecondary}`} onClick={vm.refresh}>
              Try again
            </button>
          </div>
        )}

        {!loading && code && !vm.loadError && !vm.active && (
          <MobileVmgoEmptyState
            title={`No vision and mission for ${deptName} yet`}
            description="Upload the official PDF with your department's vision and mission. You'll review and edit every field before saving."
            onUpload={vm.openPicker}
          />
        )}

        {!loading && vm.active && (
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

              <DepartmentDocument data={vm.active} />
            </div>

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

      <MobileVmgoHistorySheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        history={vm.history}
        restoreError={vm.restoreError}
        toRestore={vm.toRestore}
        onView={vm.openVersion}
        onRestore={vm.askRestore}
      />

      <MobileVmgoPickerSheet vm={vm} title={uploadTitle} />

      <MobileVmgoReviewSheet
        vm={vm}
        title={uploadTitle}
        canSave={canSave}
        invalidHint="Vision and Mission are both required."
        doneTitle={`Vision and mission for ${deptName} saved`}
      >
        {vm.extracted && vm.form && (
          <div className={ca.pageStack}>
            {mismatch && (
              <MobileAlert tone="warning">
                <strong>{mismatch.message}</strong>
              </MobileAlert>
            )}
            {vm.extracted.sameAsActive && (
              <MobileAlert tone="info">This file matches the current version.</MobileAlert>
            )}
            {otherGeneral.map((w, i) => (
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
              <DepartmentDocument data={vm.active} />
            ) : (
              <div className={ca.formStack}>
                {TEXT_SECTIONS.map((s) => {
                  const value = vm.form[s.key];
                  const empty = !value.trim();
                  const changed = Boolean(vm.active && !same(value, vm.active[s.key]));
                  const warn = vm.extracted.fieldWarnings[s.key];
                  return (
                    <div key={s.key} className={ca.fieldGroup}>
                      <label htmlFor={`m-dept-vm-${s.key}`} className={ca.fieldLabel}>
                        <span>
                          {s.label}
                          <span className={ca.requiredStar}>*</span>
                        </span>
                        {changed && <span className={vmStyles.changedTag}>Changed</span>}
                      </label>
                      <textarea
                        id={`m-dept-vm-${s.key}`}
                        className={`${ca.textarea} ${empty ? ca.inputInvalid : ''}`}
                        value={value}
                        rows={5}
                        onChange={(e) => vm.setForm((f) => ({ ...f, [s.key]: e.target.value }))}
                      />
                      {warn && (
                        <div className={ca.fieldError} style={{ color: '#92400E' }}>
                          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>{warn}</span>
                        </div>
                      )}
                      {empty && <span className={ca.fieldError}>{s.label} is required.</span>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </MobileVmgoReviewSheet>

      <MobileVmgoVersionSheet
        vm={vm}
        renderDocument={(doc) => <DepartmentDocument data={doc} />}
      />

      <MobileVmgoRestoreConfirm vm={vm} subject={`vision and mission for ${deptName}`} />
    </MobileShell>
  );
}

export default function MobileDepartmentVmgoPage() {
  return (
    <ScopedPeriodProvider>
      <MobileDepartmentVmgoContent />
    </ScopedPeriodProvider>
  );
}
