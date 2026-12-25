import { freeCanvas } from '@jackofsome/kit';

/**
 * How far off, of 255, a colour may come back from a canvas and still be the one that was drawn.
 * So that a page cannot tell one computer from another by its drawings, some browsers change what
 * it reads by a hair: Brave by 1, Firefox and Safari by up to 3. No eye sees that in a picture.
 */
export const HAIR = 3;

/** The browser hands the page other pixels than the ones on its canvas. A picture made of them would be a wrong one. */
export class ReadBackError extends Error {}

/** Two colours, because a canvas of only one gives no computer away, and a browser may leave it alone. */
const DRAWN = [[40, 120, 200, 255], [200, 60, 20, 255]] as const;

/**
 * Whether the browser lets the page read what it has drawn. Firefox with `privacy.resistFingerprinting`,
 * Tor Browser and others like them hand it noise instead, without a word, until the person allows the reading.
 * Firefox puts the question to the person by itself, but only if this is asked right in a click.
 */
export function readsBack(): boolean {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = DRAWN.length;
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return false;
    DRAWN.forEach(([red, green, blue], row) => {
      context.fillStyle = `rgb(${red} ${green} ${blue})`;
      context.fillRect(0, row, 4, 1);
    });
    const { data } = context.getImageData(0, 0, 4, DRAWN.length);
    // A row is four pixels of four values each.
    return data.every((value, at) => Math.abs(value - DRAWN[Math.floor(at / 16)]![at % 4]!) <= HAIR);
  } catch {
    return false; // Refusing by throwing means the same.
  } finally {
    freeCanvas(canvas);
  }
}

/** For right before every read, since the person can allow the reading, or stop allowing it, at any moment. */
export function assertReadsBack(): void {
  if (!readsBack()) throw new ReadBackError('The browser hands back other pixels than the ones drawn');
}
