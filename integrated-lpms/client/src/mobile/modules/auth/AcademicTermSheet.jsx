import React from 'react';
import { Calendar, ChevronRight } from 'lucide-react';
import { BottomSheet } from '../../components/BottomSheet.jsx';
import { MBone, MLoading } from '../../components/MobileSkeleton.jsx';
import { buildTermViewModel } from './termScheduleData.js';
import styles from './MobileAuth.module.css';

function TermScheduleBody({ term, loadingTerm }) {
  if (loadingTerm) {
    return (
      <MLoading label="Loading academic term schedule…">
        <div className={styles.termPanel} aria-hidden="true">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <MBone w="60%" h={28} />
            <MBone w="46%" h={14} />
            <MBone w="100%" h={6} radius={9999} style={{ marginTop: 6 }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <MBone w="44%" h={12} />
            <MBone w="100%" h={46} radius={12} />
            <MBone w="100%" h={46} radius={12} />
            <MBone w="100%" h={46} radius={12} />
          </div>
          <div className={styles.examGrid}>
            <MBone w="100%" h={62} radius={12} />
            <MBone w="100%" h={62} radius={12} />
            <MBone w="100%" h={62} radius={12} />
            <MBone w="100%" h={62} radius={12} />
          </div>
        </div>
      </MLoading>
    );
  }

  const vm = buildTermViewModel(term);
  if (!vm) {
    return (
      <div className={styles.termPanel}>
        <div className={styles.termHeader}>
          <h3 className={styles.termYear}>Academic Calendar</h3>
          <p className={styles.termRange}>
            No active academic term is currently published. Submission deadlines and examination
            dates will appear here once configured by the OVPAA.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.termPanel}>
      <div>
        <div className={styles.termTopRow}>
          <span className={styles.eyebrow}>Academic Term Schedule</span>
          <span className={`${styles.termPill} ${!vm.isActiveTerm ? styles.termPillMuted : ''}`}>
            {vm.isActiveTerm && <span className={styles.termDot} aria-hidden="true" />}
            {vm.isActiveTerm ? 'Active Term' : 'Latest Term'}
          </span>
        </div>

        <div className={styles.termHeader} style={{ marginTop: 12 }}>
          <div className={styles.termYearRow}>
            <h3 className={styles.termYear}>{vm.schoolYear}</h3>
            {vm.semester && <span className={styles.termSemester}>{vm.semester}</span>}
          </div>
          {vm.termRangeText && <p className={styles.termRange}>{vm.termRangeText}</p>}

          {vm.progress.label && (
            <div className={styles.progressMetaRow}>
              <span>Term Progress</span>
              <span>{vm.progress.label}</span>
            </div>
          )}
          <div
            className={styles.termProgressTrack}
            role="progressbar"
            aria-label={vm.progress.label ? `Term progress: ${vm.progress.label}` : 'Term progress'}
            aria-valuenow={vm.progress.percent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={styles.termProgressFill}
              style={{ width: `${vm.progress.percent}%` }}
            />
          </div>
        </div>
      </div>

      <div>
        <h4 className={styles.sectionLabel}>VPAA Submission Deadlines</h4>
        <div className={styles.deadlineList}>
          {vm.deliverables.map((item) => (
            <div key={item.key} className={styles.deadlineRow}>
              <span className={styles.deliverableName}>{item.name}</span>
              <span className={`${styles.dueDate} ${!item.formattedDue ? styles.dueDateMuted : ''}`}>
                {item.formattedDue || 'TBA'}
              </span>
            </div>
          ))}
        </div>
        {!vm.hasAnyDeliverableDate && (
          <p className={styles.calendarFootnote}>
            Submission dates will populate automatically once the OVPAA sets the term calendar dates.
          </p>
        )}
      </div>

      {vm.exams.length > 0 && (
        <div>
          <h4 className={styles.sectionLabel}>Examination Timeline</h4>
          <div className={styles.examGrid}>
            {vm.exams.map((ex) => (
              <div
                key={ex.key}
                className={`${styles.examCard} ${ex.state === 'next' ? styles.examCardNext : ''}`}
                title={`${ex.name}: ${ex.fullDate}`}
              >
                <div className={styles.examCardTop}>
                  <span className={styles.examName}>{ex.name}</span>
                  <span
                    className={`${styles.examDot} ${
                      ex.state === 'next'
                        ? styles.examDotNext
                        : ex.state === 'past'
                          ? styles.examDotPast
                          : ''
                    }`}
                    aria-hidden="true"
                  />
                </div>
                <span className={styles.examDate}>{ex.shortDate}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Compact mobile banner below the Auth Card that opens the AcademicTermSheet on tap.
 */
export function AcademicTermTriggerBanner({ term, loadingTerm, onOpen }) {
  const vm = buildTermViewModel(term);

  return (
    <button
      type="button"
      className={styles.termTriggerBtn}
      onClick={onOpen}
      aria-haspopup="dialog"
    >
      <div className={styles.termTriggerLeft}>
        <span className={styles.termTriggerIcon} aria-hidden="true">
          <Calendar size={20} />
        </span>
        {loadingTerm ? (
          <div className={styles.termTriggerText} style={{ width: '100%' }}>
            <MBone w={110} h={12} />
            <MBone w="78%" h={15} style={{ marginTop: 4 }} />
          </div>
        ) : vm ? (
          <div className={styles.termTriggerText}>
            <span
              className={`${styles.termTriggerEyebrow} ${
                !vm.isActiveTerm ? styles.termTriggerEyebrowMuted : ''
              }`}
            >
              {vm.isActiveTerm && <span className={styles.termDot} aria-hidden="true" />}
              {vm.isActiveTerm ? 'Active Term Schedule' : 'Latest Term Schedule'}
            </span>
            <span className={styles.termTriggerMain}>
              {vm.schoolYear}
              {vm.semester ? ` · ${vm.semester}` : ''}
            </span>
            <span className={styles.termTriggerSub}>
              Tap to view VPAA deadlines &amp; exam dates
            </span>
          </div>
        ) : (
          <div className={styles.termTriggerText}>
            <span className={`${styles.termTriggerEyebrow} ${styles.termTriggerEyebrowMuted}`}>
              Academic Calendar
            </span>
            <span className={styles.termTriggerMain}>No active term published</span>
          </div>
        )}
      </div>
      <ChevronRight size={20} color="#6B7280" style={{ flexShrink: 0 }} aria-hidden="true" />
    </button>
  );
}

/**
 * Inline Academic Term Schedule card shown on tablet viewports (768px - 1024px).
 */
export function AcademicTermSummaryCard({ term, loadingTerm }) {
  return (
    <section className={styles.termInlineCard} aria-label="Current Academic Term Schedule">
      <TermScheduleBody term={term} loadingTerm={loadingTerm} />
    </section>
  );
}

/**
 * Full Academic Term Schedule Bottom Sheet (phones <= 767px).
 */
export function AcademicTermSheet({ open, onClose, term, loadingTerm }) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Academic Term Schedule"
      subtitle="VPAA submission deadlines & examination timeline"
    >
      <TermScheduleBody term={term} loadingTerm={loadingTerm} />
    </BottomSheet>
  );
}

export default AcademicTermSheet;
