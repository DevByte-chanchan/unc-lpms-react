import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

const AutoResizeTextarea = React.forwardRef(({ value, onBlur, onChange, readOnly, style, ...props }, ref) => {
    const innerRef = useRef(null);

    const setRefs = useCallback((node) => {
        innerRef.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
    }, [ref]);

    const resize = useCallback(() => {
        const el = innerRef.current;
        if (!el) return;
        const prevAlign = el.style.alignSelf;
        const prevMin = el.style.minHeight;
        el.style.alignSelf = 'start';
        el.style.minHeight = '0px';
        el.style.height = 'auto';
        el.style.height = '0px';
        const borderDelta = Math.max(0, el.offsetHeight - el.clientHeight);
        const nextHeight = el.scrollHeight + borderDelta;
        if (nextHeight > 0) {
            el.style.height = `${nextHeight}px`;
        } else {
            el.style.height = '';
        }
        el.style.minHeight = prevMin;
        el.style.alignSelf = prevAlign;
    }, []);

    useLayoutEffect(() => {
        resize();
    }, [value, resize]);

    useEffect(() => {
        const el = innerRef.current;
        if (!el) return undefined;
        let rafId = window.requestAnimationFrame(resize);
        let ro = null;
        if (typeof ResizeObserver !== 'undefined') {
            let lastWidth = el.clientWidth;
            ro = new ResizeObserver(() => {
                if (el.clientWidth !== lastWidth) {
                    lastWidth = el.clientWidth;
                    resize();
                }
            });
            ro.observe(el);
        }
        return () => {
            window.cancelAnimationFrame(rafId);
            if (ro) ro.disconnect();
        };
    }, [resize]);

    const handleBlur = (e) => {
        if (!readOnly && typeof value === 'string' && typeof onChange === 'function') {
            const trimmed = value.replace(/[ \t\r\n]+$/, '');
            if (trimmed !== value) {
                onChange({ ...e, target: { ...e.target, value: trimmed } });
            }
        }
        if (onBlur) onBlur(e);
    };

    return (
        <textarea
            ref={setRefs}
            {...props}
            style={{ overflow: 'hidden', ...style }}
            readOnly={readOnly}
            value={value}
            onChange={onChange}
            onBlur={handleBlur}
        />
    );
});

AutoResizeTextarea.displayName = 'AutoResizeTextarea';

export default AutoResizeTextarea;
