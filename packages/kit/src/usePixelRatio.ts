import { useSyncExternalStore } from 'react';

/**
 * How many pixels the screen has for one of the page. It changes when the window is dragged to another screen or the
 * browser zooms, and what is on a canvas then stays blurred until it is drawn anew.
 */
export function usePixelRatio(): number {
  return useSyncExternalStore(onPixelRatio, () => window.devicePixelRatio);
}

/** Calls back whenever the pixel ratio has changed. Apart from the hook, so that it can be tested without a page. */
export function onPixelRatio(changed: () => void): () => void {
  const stop = new AbortController();
  const listen = () => {
    // A browser only tells whether the ratio is still the one that was asked about. So after each change it is asked about the new one.
    window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => {
      listen();
      changed();
    }, { once: true, signal: stop.signal });
  };
  listen();
  return () => stop.abort();
}
