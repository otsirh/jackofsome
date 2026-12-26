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

/** Draws them over the whole canvas, one above the other. */
function draw(context: CanvasRenderingContext2D): void {
  const { width, height } = context.canvas;
  const high = height / DRAWN.length;
  DRAWN.forEach(([red, green, blue], row) => {
    context.fillStyle = `rgb(${red} ${green} ${blue})`;
    context.fillRect(0, row * high, width, high);
  });
}

/** Whether they are what the page reads from the canvas. */
function isDrawn(context: CanvasRenderingContext2D): boolean {
  const { data } = context.getImageData(0, 0, context.canvas.width, context.canvas.height);
  const each = data.length / DRAWN.length;
  return data.every((value, at) => Math.abs(value - DRAWN[Math.floor(at / each)]![at % 4]!) <= HAIR);
}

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
    draw(context);
    return isDrawn(context);
  } catch {
    return false; // Refusing by throwing means the same.
  } finally {
    freeCanvas(canvas);
  }
}

/**
 * Whether files that are written in this way show what was drawn, for a way that does not read the canvas on the page.
 * What a browser hands over somewhere else may be other pixels than the ones it hands the page.
 */
export async function writesRight(write: (canvas: HTMLCanvasElement) => Promise<Blob | null>): Promise<boolean> {
  const canvas = document.createElement('canvas');
  // A canvas as small as the one above some browsers keep off the graphics card, and it is to go the way of a picture.
  canvas.width = canvas.height = 200;
  try {
    const context = canvas.getContext('2d');
    if (!context) return false;
    draw(context);
    const file = await write(canvas);
    if (!file) return false;
    const written = await createImageBitmap(file);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(written, 0, 0);
    written.close();
    return isDrawn(context);
  } catch {
    return false;
  } finally {
    freeCanvas(canvas);
  }
}

/** For right before every read, since the person can allow the reading, or stop allowing it, at any moment. */
export function assertReadsBack(): void {
  if (!readsBack()) throw new ReadBackError('The browser hands back other pixels than the ones drawn');
}
