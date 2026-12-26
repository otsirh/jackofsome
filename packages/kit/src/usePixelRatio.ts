import { useSyncExternalStore } from 'react';

/**
 * How many pixels the screen has for one of the page. It changes when the window is dragged to another screen or the
 * browser zooms, and what is on a canvas then stays blurred until it is drawn anew.
 */
export function usePixelRatio(): number {
  return useSyncExternalStore(onPixelRatio, () => window.devicePixelRatio);
}

/** Who is to hear of a change, and what ends the listening once there is nobody left. */
const listeners = new Set<() => void>();
let listening: AbortController;

/**
 * Calls back whenever the pixel ratio has changed. Apart from the hook, so that it can be tested without a page.
 *
 * However many listen, the browser is asked once, and tells them all in one go. If every page of a document asked by itself,
 * React would go through the whole document anew after each of them: with 3000 pages nothing moved for three seconds, and
 * from the 50th on they were not drawn, because React takes that for a loop without an end.
 */
export function onPixelRatio(changed: () => void): () => void {
  if (listeners.size === 0) listen();
  listeners.add(changed);
  return () => {
    listeners.delete(changed);
    if (listeners.size === 0) listening.abort();
  };
}

/** Until the ratio changes. Then it begins anew, because a browser only tells whether the screen is still the one that it was asked about. */
function listen(): void {
  listening = new AbortController();
  const { signal } = listening;
  const ratio = window.devicePixelRatio;
  const look = () => {
    if (window.devicePixelRatio === ratio) return;
    listening.abort();
    listen();
    // Zooming gives what is on the page another size as well, and that is told only after this. With both known, all is drawn once
    // and not twice.
    setTimeout(() => listeners.forEach((changed) => changed()));
  };
  // Measured in macOS 27.3: Safari counts its zoom in the ratio, but not when it is asked about the screen. So zoomed, it is asked
  // about what there is in screens, and it tells of the zoom only by the new size of the page.
  const screen = [ratio, 1, 2, 3].map((dots) => window.matchMedia(`(resolution: ${dots}dppx)`)).find(({ matches }) => matches);
  screen?.addEventListener('change', look, { signal });
  window.addEventListener('resize', look, { signal });
}
