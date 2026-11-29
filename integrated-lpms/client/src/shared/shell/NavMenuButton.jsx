import { Menu, X } from 'lucide-react';
import { useNav } from './NavContext.js';
import styles from './NavMenuButton.module.sass';

/**
 * The header's menu button for touch screens and phones, where hover doesn't
 * exist: it opens and closes the side navigation. Hidden where the device can
 * hover (the nav opens on hover there).
 */
export default function NavMenuButton() {
  const nav = useNav();
  if (!nav.available) return null;
  return (
    <button
      type="button"
      data-nav-menu-button
      className={styles.button}
      onClick={nav.toggle}
      aria-label={nav.expanded ? 'Close menu' : 'Open menu'}
      aria-expanded={Boolean(nav.expanded)}
    >
      {nav.expanded ? <X size={20} /> : <Menu size={20} />}
    </button>
  );
}
