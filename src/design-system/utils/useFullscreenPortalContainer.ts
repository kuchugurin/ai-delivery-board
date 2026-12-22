// useFullscreenPortalContainer - shared Design-System overlay/portal utility.
//
// React Aria portals its Popover overlay into a default container (document.body / the nearest
// UNSTABLE_PortalProvider), which sits OUTSIDE `document.fullscreenElement`. When a region is presented via the
// browser Fullscreen API, only that subtree is rendered, so a popover portaled to document.body becomes
// invisible / non-interactive. Passing this element to a Popover's `UNSTABLE_portalContainer` keeps the overlay
// INSIDE the fullscreen subtree, so it stays visible and clickable in fullscreen.
//
// Behaviour:
//   - SSR/document-safe (guards `typeof document`);
//   - initial value = `document.fullscreenElement ?? undefined`;
//   - subscribes to the document `fullscreenchange` event (fires for BOTH the enter/exit button and Escape exit);
//   - returns the current fullscreen Element while in browser fullscreen, else `undefined`;
//   - removes the listener on unmount.
//
// It deliberately reflects ONLY the real browser Fullscreen API: the CSS/app `data-fullscreen` fallback is NOT
// browser fullscreen and is ignored, and `document.body` is never used as an explicit fallback. Returning
// `undefined` outside fullscreen preserves React Aria's default portal behaviour unchanged.

import { useEffect, useState } from 'react';

/** The active browser-fullscreen element to portal overlays into, or `undefined` when not in fullscreen. */
export function useFullscreenPortalContainer(): Element | undefined {
  const [container, setContainer] = useState<Element | undefined>(() =>
    typeof document === 'undefined' ? undefined : (document.fullscreenElement ?? undefined),
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => setContainer(document.fullscreenElement ?? undefined);
    sync(); // reconcile any transition between the lazy initial read and effect mount
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  return container;
}
