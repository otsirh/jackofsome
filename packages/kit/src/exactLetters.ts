import { useSyncExternalStore, type CSSProperties } from 'react';

/*
 * Whoever sees badly can tell the browser how small letters may be, or have it enlarge nothing on a page but the letters. It
 * does so wherever there are letters, also in a text on a document or on a picture. There they show what comes out: larger
 * than in the file, they would lie over what is next to them. So the browser is asked for letters that it leaves as they are,
 * in a box that is as many times larger, and the box is made smaller again as a whole.
 */

export interface ExactLetters {
  /** What to ask the browser for. */
  fontSize: number;
  /** How many times larger than they should be the letters come out then. All that their box measures has to be, too. */
  larger: number;
}

/** What the browser makes of letters. */
export interface Drawn {
  /** Letters of this size, in pixels, are large enough for it. */
  least: number;
  /** How many times larger than asked for it draws all of them. */
  zoom: number;
}

export function lettersOf(size: number, { least, zoom }: Drawn): ExactLetters {
  const larger = Math.max(1, least / size);
  return { fontSize: (size * larger) / zoom, larger };
}

/** Makes a box as small again as it should be. This corner of it stays where it is. */
export const broughtDown = (larger: number, corner: '0 0' | '100% 0' = '0 0'): CSSProperties =>
  (larger === 1 ? {} : { transform: `scale(${1 / larger})`, transformOrigin: corner });

/** No setting touches letters as large as this. */
const LARGE = 1000;

let drawn: Drawn | undefined;
const listeners = new Set<() => void>();

function lookAt(): Drawn {
  if (drawn) return drawn;
  const place = document.createElement('div');
  place.style.cssText = 'position: absolute; top: 0; left: 0; width: 0; height: 0; overflow: hidden; visibility: hidden; font-family: monospace';
  // Ten letters grow with what the browser draws, while an em stays as large as it was asked for, unless all are enlarged.
  const probes = [['10ch', 1], ['10ch', LARGE], ['1em', LARGE]].map(([width, size]) => {
    const probe = place.appendChild(document.createElement('div'));
    probe.style.cssText = `width: ${width}; font-size: ${size}px`;
    return probe;
  });
  document.body.append(place);

  const measure = (): Drawn => {
    const [small, large, em] = probes.map((probe) => probe.getBoundingClientRect().width) as [number, number, number];
    const zoom = em / LARGE;
    // A tenth more than it has to be, because many a screen has the widths of small letters in whole pixels.
    return { least: (1.1 * LARGE * zoom * small) / large, zoom: Math.abs(zoom - 1) < 0.01 ? 1 : zoom };
  };
  drawn = measure();
  // The settings can be changed while the page is open. In Safari the smallest size also depends on the zoom, and in Firefox
  // on the language of the page.
  const observer = new ResizeObserver(() => {
    const now = measure();
    if (now.least === drawn!.least && now.zoom === drawn!.zoom) return;
    drawn = now;
    for (const listener of listeners) listener();
  });
  for (const probe of probes) observer.observe(probe);
  return drawn;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** How to ask for letters that come out just as large as they should be, whatever is set in the browser. */
export function useExactLetters(): (size: number) => ExactLetters {
  const drawn = useSyncExternalStore(subscribe, lookAt);
  return (size) => lettersOf(size, drawn);
}
