/**
 * PeriodSelector — the one "Current Term:" selector for every page in all
 * three modules.
 *
 *   Current Term: [ 1st Semester 2027–2028 ▾ ]   (Past term · view only)
 *
 * The list holds the real terms (academic periods): the current term first,
 * marked "Current", then past terms, newest first. The choice is app-wide
 * (shared/period.jsx), so it carries over to the next page. A past term is
 * view only: pages read usePeriod().isCurrentTermActive (or
 * useTermFilter().isPastTerm) to disable their edit and upload buttons.
 */
import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Calendar, AlertTriangle, Lock, ChevronDown, Check } from 'react-feather';
import { usePeriod, rankPeriod, termName } from './period.jsx';
import { useAuth } from './AuthContext.jsx';
import { termDatesPending } from '../modules/course-assignment/services/periodLabel.js';
import styles from './PeriodSelector.module.sass';

const TERMS_PAGE = '/vpaa/academic-terms';

const linkBtn = {
  background: 'transparent', border: 'none', padding: '4px 6px', fontFamily: 'inherit',
  fontSize: 12, fontWeight: 500, color: '#18191A', cursor: 'pointer', textDecoration: 'underline',
};

const PeriodSelector = ({ prominent = true }) => {
  const { periods, currentPeriod, activeTerm, isCurrentTermActive, setCurrentPeriodId } = usePeriod();
  const empty = !Array.isArray(periods) || periods.length === 0;
  const { activeRole } = useAuth() || {};
  const navigate = useNavigate();
  const location = useLocation();
  const isVpaa = activeRole === 'VPAA';
  const onTermsPage = location.pathname === TERMS_PAGE;

  // The current term first, then the rest newest → oldest.
  const ordered = React.useMemo(() => {
    if (!Array.isArray(periods)) return [];
    const rest = periods.filter((p) => !activeTerm || p.id !== activeTerm.id).sort((a, b) => rankPeriod(b) - rankPeriod(a));
    return activeTerm ? [activeTerm, ...rest] : rest;
  }, [periods, activeTerm]);

  const [open, setOpen] = React.useState(false);
  const wrapRef = React.useRef(null);
  const listId = React.useId();

  React.useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (id) => {
    setCurrentPeriodId(id);
    setOpen(false);
  };

  const buttonLabel = empty
    ? (isVpaa ? 'No terms yet' : "No terms yet — the OVPAA hasn't added one")
    : (currentPeriod ? termName(currentPeriod) : '— Select —');

  return (
    <div className={styles.wrapper} ref={wrapRef}>
      <span className={styles.label} style={prominent ? { fontWeight: 700, color: '#18191A' } : undefined}>
        <Calendar size={prominent ? 16 : 14} color="#374151" aria-hidden="true" />
        Current Term:
      </span>

      <div style={{ position: 'relative' }}>
        <button
          type="button"
          className={styles.select}
          onClick={() => !empty && setOpen((v) => !v)}
          disabled={empty}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-label={`Current Term: ${buttonLabel}`}
          style={prominent ? {
            display: 'inline-flex', alignItems: 'center', gap: 8,
            height: 40, padding: '0 14px',
            border: '1px solid #D1D5DB', background: '#F8FAFC',
            borderRadius: 9999, fontSize: 14, fontWeight: 600, color: '#18191A',
            cursor: empty ? 'not-allowed' : 'pointer',
            backgroundImage: 'none', maxWidth: 'none',
          } : {
            display: 'inline-flex', alignItems: 'center', gap: 6,
            border: '1px solid #D1D5DB', background: '#FFFFFF',
            fontSize: 13, color: '#18191A', cursor: empty ? 'not-allowed' : 'pointer',
            backgroundImage: 'none', paddingRight: 10, maxWidth: 'none',
          }}
        >
          <span>{buttonLabel}</span>
          <ChevronDown size={prominent ? 16 : 14} color="#374151" aria-hidden="true" />
        </button>

        {open && !empty && (
          <div
            id={listId}
            role="listbox"
            aria-label="Terms"
            style={{
              position: 'absolute', top: 'calc(100% + 4px)', left: 0,
              minWidth: '100%', maxWidth: 360, maxHeight: 260, overflowY: 'auto',
              background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: 8,
              boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: 4, zIndex: 80, whiteSpace: 'nowrap',
            }}
          >
            {ordered.map((p) => {
              const isSelected = Boolean(currentPeriod && p.id === currentPeriod.id);
              const isCurrent = Boolean(activeTerm && p.id === activeTerm.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => pick(p.id)}
                  title={isCurrent ? 'Current term' : 'Past term — view only'}
                  style={{
                    width: '100%', textAlign: 'left',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                    padding: '8px 10px', borderRadius: 6,
                    background: isSelected ? '#F3F4F6' : 'transparent',
                    border: 'none', cursor: 'pointer', fontSize: 13,
                    color: isCurrent ? '#18191A' : '#4B5563', fontWeight: isSelected ? 600 : 500,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {isSelected ? <Check size={14} aria-hidden="true" /> : <span style={{ width: 14 }} />}
                    {termName(p)}
                  </span>
                  {isCurrent ? (
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#166534', background: '#DCFCE7', borderRadius: 9999, padding: '1px 8px' }}>
                      Current{termDatesPending(p) ? ' · dates not set' : ''}
                    </span>
                  ) : (
                    <Lock size={13} color="#9CA3AF" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {currentPeriod && !isCurrentTermActive && (
        <span
          role="status"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#92400E', background: '#FEF3C7', border: '1px solid #FDE68A', borderRadius: 9999, padding: '2px 10px', fontSize: 12, fontWeight: 500 }}
        >
          <Lock size={12} aria-hidden="true" /> Past term · view only
        </span>
      )}

      {empty && isVpaa && !onTermsPage && (
        <button type="button" style={linkBtn} onClick={() => navigate(TERMS_PAGE)}>
          Create a term
        </button>
      )}

      {empty && !isVpaa && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#B45309', fontSize: 12, marginLeft: 4 }} title="No academic terms exist yet">
          <AlertTriangle size={14} /> setup needed
        </span>
      )}
    </div>
  );
};

export default PeriodSelector;
