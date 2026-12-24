export interface Size {
  width: number;
  height: number;
}

/** The same proportions with the longer side at most `longest`. Never larger than the original. */
export function fitWithin({ width, height }: Size, longest: number): Size {
  const scale = Math.min(1, longest / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * The largest picture that every browser can draw and every format can hold.
 * Safari on an older iPhone stops at 4096 by 4096 pixels in all, and WebP at 16383 a side.
 */
const SAFE_AREA = 4096 * 4096;
const SAFE_SIDE = 16_383;

const isSafe = ({ width, height }: Size) => Math.max(width, height) <= SAFE_SIDE && width * height <= SAFE_AREA;

/** The same proportions, small enough to be drawn and written everywhere. */
export function safeSize(size: Size): Size {
  const { width, height } = fitWithin(size, SAFE_SIDE);
  const scale = Math.min(1, Math.sqrt(SAFE_AREA / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

/** The browser has no room for a picture this large. Phones give a page far less of it than computers do. */
export class CanvasLimitError extends Error {}

/**
 * The sizes to draw on the way down from one size to another. A browser shrinks by looking
 * only at the pixels nearest to each new one, which turns fine detail into noise. Halving
 * counts every pixel, so a large reduction goes by halves for as long as more is left after one.
 */
export function halvings(from: Size, to: Size): Size[] {
  const steps: Size[] = [];
  let step = from;
  while (step.width / 2 > to.width && step.height / 2 > to.height) {
    step = { width: Math.ceil(step.width / 2), height: Math.ceil(step.height / 2) };
    // A half that some browser cannot hold is left out: it would stay empty there, and so would all that is drawn from it.
    if (isSafe(step)) steps.push(step);
  }
  return steps;
}

/**
 * The image drawn at this size, over `background` if the result must not be see-through.
 * Throws `CanvasLimitError` if the browser cannot draw a picture this large.
 */
export function drawScaled(image: ImageBitmap, size: Size, background?: string): HTMLCanvasElement {
  let source: ImageBitmap | HTMLCanvasElement = image;
  try {
    for (const half of halvings(image, size)) {
      const canvas = draw(source, half);
      if (source instanceof HTMLCanvasElement) releaseCanvas(source);
      source = canvas;
    }
    return draw(source, size, background);
  } finally {
    if (source instanceof HTMLCanvasElement) releaseCanvas(source);
  }
}

function draw(source: ImageBitmap | HTMLCanvasElement, size: Size, background?: string): HTMLCanvasElement {
  const { width, height } = size;
  const canvas = document.createElement('canvas');
  try {
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No room for another canvas');
    if (!isSafe(size)) {
      // Past what every browser holds, a canvas may take drawing without a word and stay empty.
      context.fillRect(width - 1, height - 1, 1, 1);
      if (context.getImageData(width - 1, height - 1, 1, 1).data[3] !== 255) throw new Error('The canvas stays empty');
      context.clearRect(width - 1, height - 1, 1, 1);
    }
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);
    }
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, width, height);
    return canvas;
  } catch (error) {
    releaseCanvas(canvas);
    throw new CanvasLimitError('The browser cannot draw a picture this large', { cause: error });
  }
}

/** Gives the memory back now. Safari on a phone otherwise runs out of it after a few large canvases. */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = canvas.height = 0;
}

export type OutputType = 'image/jpeg' | 'image/png' | 'image/webp';

/** The longest side each format has room for. Given a longer one, Chrome writes the part that fits and says nothing. */
const LONGEST: Record<OutputType, number> = { 'image/jpeg': 65_500, 'image/png': Infinity, 'image/webp': 16_383 };

/**
 * Null when the browser cannot do it: the canvas is larger than it or the format can hold,
 * or it does not write this format.
 */
export function encode(canvas: HTMLCanvasElement, type: OutputType, quality?: number): Promise<Blob | null> {
  if (Math.max(canvas.width, canvas.height) > LONGEST[type]) return Promise.resolve(null);
  // Asked for a format it does not write, a browser quietly writes PNG.
  return new Promise<Blob | null>((resolve) => canvas.toBlob((blob) => resolve(blob?.type === type ? blob : null), type, quality))
    .catch(() => null); // Refusing by throwing means the same.
}

const writable = new Map<OutputType, Promise<boolean>>();

/** Whether this browser writes the format. Safari, for one, shows WebP but does not write it. */
export function canEncode(type: OutputType): Promise<boolean> {
  let answer = writable.get(type);
  if (!answer) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    writable.set(type, (answer = encode(canvas, type).then(Boolean)));
  }
  return answer;
}
