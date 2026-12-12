import React from 'react';
import { ChevronDown } from 'lucide-react';
import s from './HeaderButton.module.sass';

/**
 * A page-header action button, in the Reference Library's style.
 *
 *   <HeaderActions>
 *     <HeaderButton variant="primary" icon={<Plus />} onClick={add}>Add</HeaderButton>
 *     <HeaderButton icon={<Upload />} onClick={upload}>Bulk Upload</HeaderButton>
 *     <HeaderButton variant="icon" icon={<Sliders />} aria-label="Reference rules" title="Reference rules" />
 *   </HeaderActions>
 *
 * variant: 'primary' (one per page: the main add / upload), 'secondary' (default)
 * or 'icon' (square, icon only: give it a title and an aria-label).
 * `chevron` adds the 16px down arrow of a button that opens a menu.
 * Every other prop (onClick, disabled, title, aria-*) goes to the <button>.
 */
const HeaderButton = React.forwardRef(function HeaderButton(
  { variant = 'secondary', icon = null, chevron = false, className = '', type = 'button', children, ...rest },
  ref,
) {
  const look = variant === 'primary' ? s.primary : variant === 'icon' ? s.iconOnly : s.secondary;
  return (
    <button ref={ref} type={type} className={`${s.btn} ${look} ${className}`.trim()} {...rest}>
      {icon && <span className={s.icon} aria-hidden="true">{icon}</span>}
      {variant !== 'icon' && children}
      {chevron && variant !== 'icon' && <ChevronDown className={s.chevron} aria-hidden="true" />}
    </button>
  );
});

export default HeaderButton;

/** The header's row of buttons: right-aligned, 8px apart, centred with the title. */
export const HeaderActions = ({ children, className = '', style }) => (
  <div className={`${s.actions} ${className}`.trim()} style={style}>{children}</div>
);
