import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { BLOOM_ORDER, getAllowedCognitiveLevels } from '../../../../modules/tos-composition/utils/bloomUtils.js';
import styles from '../styles/TosMobile.module.css';

export default function MobileTosSummaryTab({ rows = [], activeQuestions = [] }) {
  const [selectedCo, setSelectedCo] = useState('ALL');

  const aggregated = useMemo(() => {
    const map = {};
    rows.forEach((co) => {
      map[co.co] = {};
      (co.ilos || []).forEach((ilo) => {
        map[co.co][ilo.id] = {};
        BLOOM_ORDER.forEach((lvl) => {
          map[co.co][ilo.id][lvl] = 0;
        });
      });
    });
    (activeQuestions || []).forEach((q) => {
      if (q.co && q.ilo && q.cognitiveLevel && map[q.co]?.[q.ilo]?.[q.cognitiveLevel] !== undefined) {
        map[q.co][q.ilo][q.cognitiveLevel] += Number(q.points) || 0;
      }
    });
    return map;
  }, [rows, activeQuestions]);

  const totals = useMemo(() => {
    let hours = 0;
    let targetPts = 0;
    let allocatedPts = 0;
    const perLevel = Object.fromEntries(BLOOM_ORDER.map((lvl) => [lvl, 0]));

    rows.forEach((co) => {
      hours += Number(co.totalHours) || 0;
      (co.ilos || []).forEach((ilo) => {
        targetPts += Number(ilo.items) || 0;
        BLOOM_ORDER.forEach((lvl) => {
          const pts = aggregated[co.co]?.[ilo.id]?.[lvl] || 0;
          perLevel[lvl] += pts;
          allocatedPts += pts;
        });
      });
    });

    return { hours, targetPts, allocatedPts, perLevel };
  }, [rows, aggregated]);

  const visibleCos = useMemo(
    () => (selectedCo === 'ALL' ? rows : rows.filter((co) => co.co === selectedCo)),
    [rows, selectedCo]
  );

  const isBalanced = totals.targetPts > 0 && totals.allocatedPts === totals.targetPts;

  return (
    <section className={styles.sectionBlock} aria-label="TOS Summary">
      {/* Overall Totals Card */}
      <div className={styles.heroCard}>
        <div className={styles.heroTopRow}>
          <div>
            <h3 className={styles.heroTitle}>TOS Point Distribution</h3>
            <p className={styles.heroSubtitle}>
              {totals.hours} total hours · {rows.length} Course {rows.length === 1 ? 'Outcome' : 'Outcomes'}
            </p>
          </div>
          <span className={`${styles.pill} ${isBalanced ? styles.pillApproved : styles.pillReturned}`}>
            {isBalanced ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
            <span>{totals.allocatedPts} / {totals.targetPts} pts</span>
          </span>
        </div>

        <div className={styles.bloomGrid}>
          {BLOOM_ORDER.map((lvl) => {
            const pts = totals.perLevel[lvl] || 0;
            return (
              <div
                key={lvl}
                className={`${styles.bloomTile} ${pts > 0 ? styles.bloomTileActive : ''}`}
              >
                <span className={styles.bloomName}>{lvl}</span>
                <span className={styles.bloomPts}>{pts > 0 ? `${pts} pts` : '—'}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* CO Filter Chips */}
      {rows.length > 1 && (
        <div className={styles.chipRail} role="tablist" aria-label="Filter summary by CO">
          <button
            type="button"
            role="tab"
            aria-selected={selectedCo === 'ALL'}
            className={`${styles.tabChip} ${selectedCo === 'ALL' ? styles.tabChipActive : ''}`}
            onClick={() => setSelectedCo('ALL')}
          >
            All COs
          </button>
          {rows.map((co) => (
            <button
              key={co.co}
              type="button"
              role="tab"
              aria-selected={selectedCo === co.co}
              className={`${styles.tabChip} ${selectedCo === co.co ? styles.tabChipActive : ''}`}
              onClick={() => setSelectedCo(co.co)}
            >
              {co.co}
            </button>
          ))}
        </div>
      )}

      {/* Per-CO & ILO Cards */}
      {visibleCos.map((co) => (
        <div key={co.co} className={styles.coCard}>
          <div className={styles.coCardHeader} style={{ cursor: 'default' }}>
            <div className={styles.coHeaderLeft}>
              <div className={styles.coBadgeLine}>
                <span className={styles.coTag}>{co.co}</span>
                <span className={styles.statChip}>{co.totalHours || 0} hrs</span>
                <span className={styles.statChip}>{co.totalPoints || 0} pts target</span>
              </div>
              {co.description && <span className={styles.coDesc}>{co.description}</span>}
            </div>
          </div>

          <div className={styles.iloList}>
            {(co.ilos || []).map((ilo) => {
              const allowed = getAllowedCognitiveLevels(ilo);
              const iloMap = aggregated[co.co]?.[ilo.id] || {};
              const allocated = BLOOM_ORDER.reduce((s, lvl) => s + (iloMap[lvl] || 0), 0);
              const target = Number(ilo.items) || 0;
              const matched = target > 0 && allocated === target;

              return (
                <div key={ilo.iloDbId || ilo.id} className={styles.iloRow}>
                  <div className={styles.iloTop}>
                    <div className={styles.codeGroup}>
                      <span className={styles.courseCode}>{ilo.id}</span>
                      <span className={styles.statChip}>{ilo.hours || 0} hrs · {ilo.percentage || 0}%</span>
                    </div>
                    <span className={`${styles.pill} ${matched ? styles.pillApproved : styles.pillReturned}`}>
                      {allocated} / {target} pts
                    </span>
                  </div>

                  {ilo.description && <div className={styles.coDesc}>{ilo.description}</div>}

                  <div className={styles.bloomGrid}>
                    {BLOOM_ORDER.map((lvl) => {
                      const pts = iloMap[lvl] || 0;
                      const isAllowed = allowed.includes(lvl);
                      return (
                        <div
                          key={lvl}
                          className={`${styles.bloomTile} ${
                            pts > 0 ? styles.bloomTileActive : !isAllowed ? styles.bloomTileDim : ''
                          }`}
                        >
                          <span className={styles.bloomName}>{lvl}</span>
                          <span className={styles.bloomPts}>{pts > 0 ? pts : '—'}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
