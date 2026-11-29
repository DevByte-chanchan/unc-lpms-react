import { createContext, useContext } from 'react';

// The side navigation's open state (NavProvider in NavRail.jsx). Outside one: closed, no-op controls.
export const NavContext = createContext({ expanded: false, collapsed: true, open: () => {}, close: () => {}, toggle: () => {}, setLater: () => {}, available: false });
export const useNav = () => useContext(NavContext);
