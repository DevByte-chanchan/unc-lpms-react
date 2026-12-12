import { createContext, useContext } from 'react';

// The side navigation's open state (NavProvider in NavRail.jsx). Outside one: closed, no-op controls.
// The side navigation's open state lives in a small store (NavProvider in NavRail.jsx); this value never changes
// on hover, so nothing re-renders through it. Outside a NavProvider: no store, no-op controls.
export const NavContext = createContext({ store: null, open: () => {}, close: () => {}, toggle: () => {}, available: false });
export const useNav = () => useContext(NavContext);
