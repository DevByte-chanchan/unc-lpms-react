import React from 'react';
import dt from '../../../shared/table/DataTable.jsx';
import styles from '../styles/OutcomeOverviewTable.module.sass';

/**
 * TOS Outcome Overview table: each CO as a group row, followed by its ILOs, with hours, percentage
 * and points. Uses the app's shared table design (shared/table/DataTable), like the course lists.
 *   rows: [{ co, description, totalHours, totalPercentage, totalPoints, ilos: [{ id, description, hours, percentage, items }] }]
 */
export default function OutcomeOverviewTable({ rows = [] }) {
    const grandHours = rows.reduce((s, co) => s + (Number(co.totalHours) || 0), 0);
    const grandPoints = rows.reduce((s, co) => s + (Number(co.totalPoints) || 0), 0);

    return (
        <div className={`${dt.card} ${styles.card}`}>
            <table className={`${dt.table} ${styles.table}`}>
                <thead>
                <tr>
                    <th className={`${dt.cCode} ${styles.codeCol}`}>COs &amp; ILOs</th>
                    <th className={dt.cMain}>Description</th>
                    <th className={`${dt.cNum} ${styles.center} ${styles.hoursCol}`}>No. of hours</th>
                    <th className={`${dt.cNum} ${styles.center}`}>%</th>
                    <th className={`${dt.cNum} ${styles.center}`}>Points</th>
                </tr>
                </thead>
                <tbody>
                {rows.map((co) => (
                    <React.Fragment key={co.co}>
                        <tr className={styles.coRow}>
                            <td className={dt.cCode}>{co.co}</td>
                            <td className={dt.cMain}>{co.description}</td>
                            <td className={`${dt.cNum} ${styles.center} ${styles.hoursCol}`}>{co.totalHours}</td>
                            <td className={`${dt.cNum} ${styles.center}`}>{co.totalPercentage}%</td>
                            <td className={`${dt.cNum} ${styles.center}`}>{co.totalPoints}</td>
                        </tr>
                        {co.ilos.map((ilo) => (
                            <tr key={`${co.co}-${ilo.id}`} className={styles.iloRow}>
                                <td className={`${dt.cCode} ${styles.iloCode}`}>{ilo.id}</td>
                                <td className={`${dt.cMain} ${styles.iloText}`}>{ilo.description}</td>
                                <td className={`${dt.cNum} ${styles.center} ${styles.hoursCol} ${styles.muted}`}>{ilo.hours}</td>
                                <td className={`${dt.cNum} ${styles.center} ${styles.muted}`}>{ilo.percentage}%</td>
                                <td className={`${dt.cNum} ${styles.center}`}>{ilo.items}</td>
                            </tr>
                        ))}
                    </React.Fragment>
                ))}
                {rows.length > 0 && (
                    <tr style={{ background: '#F8FAFC', fontWeight: 700, borderTop: '2px solid #E2E8F0' }}>
                        <td className={dt.cCode} colSpan={2}>Total</td>
                        <td className={`${dt.cNum} ${styles.center} ${styles.hoursCol}`}>{Number(grandHours.toFixed(2))}</td>
                        <td className={`${dt.cNum} ${styles.center}`}>100%</td>
                        <td className={`${dt.cNum} ${styles.center}`}>{grandPoints}</td>
                    </tr>
                )}
                {rows.length === 0 && (
                    <tr>
                        <td colSpan={5} className={dt.empty}>No course outcomes for this exam period.</td>
                    </tr>
                )}
                </tbody>
            </table>
        </div>
    );
}
