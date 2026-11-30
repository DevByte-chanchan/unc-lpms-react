import React, { useLayoutEffect, useRef } from 'react';

const AutoResizeTextarea = React.forwardRef(({ value, onBlur, onChange, readOnly, ...props }, ref) => {
    const innerRef = useRef(null);
    const taRef = ref || innerRef;

    useLayoutEffect(() => {
        const el = taRef.current;
        if (!el) return;
        const prevAlign = el.style.alignSelf;
        const prevMin = el.style.minHeight;
        el.style.alignSelf = 'start';
        el.style.minHeight = '0px';
        el.style.height = '0px';
        const borderDelta = Math.max(0, el.offsetHeight - el.clientHeight);
        el.style.height = `${el.scrollHeight + borderDelta}px`;
        el.style.minHeight = prevMin;
        el.style.alignSelf = prevAlign;
    });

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
            ref={taRef}
            {...props}
            readOnly={readOnly}
            value={value}
            onChange={onChange}
            onBlur={handleBlur}
        />
    );
});

AutoResizeTextarea.displayName = 'AutoResizeTextarea';

export default AutoResizeTextarea;
