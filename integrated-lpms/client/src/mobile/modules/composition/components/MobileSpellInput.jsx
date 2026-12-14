import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCheck, SpellCheck2 } from 'lucide-react';
import {
  addToWhitelist,
  addWordsToWhitelist,
  checkSpelling,
  getSuggestions,
  subscribeWhitelist,
  tokenizeAndCheckText,
} from '../../../../modules/composition/utils/spellChecker.js';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import styles from '../styles/CompositionMobile.module.css';

/**
 * Touch-friendly mobile/tablet replacement for desktop right-click SpellCheckInput.
 * Renders a >= 16px native input/textarea and surfaces a compact tappable amber pill
 * when misspellings exist, opening a BottomSheet with 1-tap replacements & personal dictionary.
 */
export function MobileSpellInput({
  multiline = false,
  rows = 3,
  value = '',
  onChange,
  onBlur,
  placeholder = '',
  disabled = false,
  readOnly = false,
  spellCheckEnabled = true,
  fieldId,
  isHighlighted = false,
  isInvalid = false,
  ariaLabel,
  className = '',
  style,
}) {
  const [whitelistVersion, setWhitelistVersion] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => subscribeWhitelist(() => setWhitelistVersion((v) => v + 1)), []);

  const strVal = value == null ? '' : String(value);
  const active = Boolean(spellCheckEnabled && !disabled && !readOnly);

  const misspelledWords = useMemo(() => {
    void whitelistVersion;
    if (!active || !strVal.trim()) return [];
    return checkSpelling(strVal);
  }, [active, strVal, whitelistVersion]);

  useEffect(() => {
    if (sheetOpen && misspelledWords.length === 0) {
      setSheetOpen(false);
    }
  }, [sheetOpen, misspelledWords.length]);

  const emitText = (nextText) => {
    if (!onChange) return;
    onChange({ target: { value: nextText }, currentTarget: { value: nextText } });
  };

  const replaceWord = (targetWord, replacement) => {
    const tokens = tokenizeAndCheckText(strVal, { requireBoundaryAtEnd: false });
    const match = tokens.find(
      (t) =>
        t.isWord &&
        t.isMisspelled &&
        t.cleanWord.toLowerCase() === String(targetWord).toLowerCase()
    );
    if (!match) return;
    const prefix = strVal.slice(0, match.start);
    const suffix = strVal.slice(match.end);
    const cleanIdx = match.text.toLowerCase().indexOf(match.cleanWord.toLowerCase());
    const replacedToken =
      cleanIdx >= 0
        ? match.text.slice(0, cleanIdx) +
          replacement +
          match.text.slice(cleanIdx + match.cleanWord.length)
        : replacement;
    emitText(`${prefix}${replacedToken}${suffix}`);
  };

  const baseCls = multiline ? styles.textarea : styles.input;
  const controlClass = [
    baseCls,
    isInvalid ? styles.inputInvalid : '',
    isHighlighted ? styles.inputHighlight : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, width: '100%' }}>
      {multiline ? (
        <textarea
          rows={rows}
          className={controlClass}
          value={strVal}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={readOnly}
          aria-label={ariaLabel}
          data-spell-field-id={fieldId}
          spellCheck={false}
          style={style}
        />
      ) : (
        <input
          type="text"
          className={controlClass}
          value={strVal}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={readOnly}
          aria-label={ariaLabel}
          data-spell-field-id={fieldId}
          spellCheck={false}
          style={style}
        />
      )}

      {misspelledWords.length > 0 && (
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          style={{
            alignSelf: 'flex-start',
            minHeight: 34,
            padding: '4px 10px',
            borderRadius: 999,
            border: '1px solid #FCD34D',
            background: '#FFFBEB',
            color: '#92400E',
            fontSize: 12.5,
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            cursor: 'pointer',
            fontFamily: 'inherit',
          }}
        >
          <SpellCheck2 size={14} aria-hidden="true" />
          <span>
            {misspelledWords.length === 1
              ? `Spelling: "${misspelledWords[0]}" · Tap to fix`
              : `${misspelledWords.length} spelling issues · Tap to fix`}
          </span>
        </button>
      )}

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Fix Spelling"
        subtitle="Tap a suggestion to replace, or add domain terms to your dictionary"
        zIndex={3550}
        footer={
          <div className={styles.sheetFooterRow}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
              onClick={() => setSheetOpen(false)}
            >
              Done
            </button>
            {misspelledWords.length > 0 && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
                onClick={() => {
                  addWordsToWhitelist(misspelledWords);
                  setSheetOpen(false);
                }}
              >
                <CheckCheck size={15} aria-hidden="true" />
                <span>Accept All</span>
              </button>
            )}
          </div>
        }
      >
        <div className={styles.pageStack}>
          {misspelledWords.map((word) => {
            const suggestions = getSuggestions(word, 6);
            return (
              <div
                key={word}
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: '#F8FAFC',
                  border: '1px solid #E5E7EB',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div className={styles.panelHeader}>
                  <span className={`${styles.pill} ${styles.pillOverdue}`}>{word}</span>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSecondary}`}
                    style={{ minHeight: 38, padding: '4px 10px', fontSize: 13 }}
                    onClick={() => addToWhitelist(word)}
                  >
                    <BookOpen size={13} aria-hidden="true" />
                    <span>Add to Dictionary</span>
                  </button>
                </div>

                {suggestions.length > 0 ? (
                  <div className={styles.chipRow}>
                    {suggestions.map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => replaceWord(word, sug)}
                        className={`${styles.btn} ${styles.btnSecondary}`}
                        style={{ minHeight: 38, padding: '4px 12px', fontSize: 13.5 }}
                      >
                        {sug}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span style={{ fontSize: 13, color: '#64748B' }}>
                    No automatic suggestions — edit the field directly or add to dictionary.
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </BottomSheet>
    </div>
  );
}

export default MobileSpellInput;
