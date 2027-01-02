import { freeCanvas, wholeBlob, withRoom } from '@jackofsome/kit';
import { encodeInWorker } from './encodeInWorker.ts';
import { assertReadsBack, HAIR } from './readback.ts';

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

/** Whether every browser can draw a picture of this size. */
export const isSafe = ({ width, height }: Size) => Math.max(width, height) <= SAFE_SIDE && width * height <= SAFE_AREA;

/** The same proportions, small enough to be drawn and written everywhere. */
export function safeSize(size: Size): Size {
  const { width, height } = fitWithin(size, SAFE_SIDE);
  const scale = Math.min(1, Math.sqrt(SAFE_AREA / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

/** Pixels of a picture: from `left` and `top` up to `right` and `bottom`, without those. */
export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where a picture is drawn in several parts, each begins so many pixels after the one before it. That is few enough at a time for
 * a phone. And it is a multiple of 16: a JPEG keeps its pixels in blocks of that size at most, and so the pixels that two parts
 * share come out the same in both.
 */
const STEP = 2800;

/**
 * By how many pixels a part goes on under the next one. If they only touched, a program that shows the page smaller would mix
 * the last pixels of both with the white of the paper, and a light line would run through.
 */
const UNDER = 64;

/** The parts that a picture on a page is drawn and saved in, each on top of the one before it. Only one, if every browser can draw all of it at once. */
export function partsOf({ width, height }: Size): Area[] {
  if (isSafe({ width, height })) return [{ left: 0, top: 0, right: width, bottom: height }];
  return cuts(height).flatMap(([top, bottom]) => cuts(width).map(([left, right]) => ({ left, top, right, bottom })));
}

const cuts = (length: number) =>
  Array.from({ length: Math.max(1, Math.ceil((length - UNDER) / STEP)) }, (_, index) => [index * STEP, Math.min(length, (index + 1) * STEP + UNDER)] as const);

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
      if (source instanceof HTMLCanvasElement) freeCanvas(source);
      source = canvas;
    }
    return draw(source, size, background);
  } finally {
    if (source instanceof HTMLCanvasElement) freeCanvas(source);
  }
}

function draw(source: ImageBitmap | HTMLCanvasElement, size: Size, background?: string): HTMLCanvasElement {
  const { width, height } = size;
  return drawCanvas(size, (context) => {
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);
    }
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, width, height);
  });
}

/**
 * A canvas of this size with what `paint` draws on it, for a picture that is to be saved.
 * Throws `CanvasLimitError` if the browser has no room for one this large.
 */
export function drawCanvas(
  { width, height }: Size, paint: (context: CanvasRenderingContext2D) => void, settings?: CanvasRenderingContext2DSettings,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  try {
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', settings);
    if (!context) throw new Error('No room for another canvas');
    // Without room for it, a canvas may take drawing without a word and stay empty.
    // Only nothing at all means that: Safari adds noise to what a page reads back, and a black pixel comes a little see-through.
    context.fillRect(width - 1, height - 1, 1, 1);
    if (!context.getImageData(width - 1, height - 1, 1, 1).data[3]) throw new Error('The canvas stays empty');
    context.clearRect(width - 1, height - 1, 1, 1);
    paint(context);
    return canvas;
  } catch (error) {
    freeCanvas(canvas);
    // Where the page may not read a canvas, what it has read says nothing about the room.
    assertReadsBack();
    throw new CanvasLimitError('The browser cannot draw a picture this large', { cause: error });
  }
}

/**
 * This size, or the safe one if the browser has no room for a canvas this large. For a canvas on the screen: past
 * the limit most browsers leave it blank, and in Firefox drawing on it throws, which takes the whole tool down.
 */
export function sizeThatFits(size: Size): Size {
  if (isSafe(size)) return size;
  try {
    freeCanvas(drawCanvas(size, () => {}));
    return size;
  } catch {
    return safeSize(size);
  }
}

export type OutputType = 'image/jpeg' | 'image/png' | 'image/webp';

/** The longest side each format has room for. Given a longer one, Chrome writes the part that fits and says nothing. */
const LONGEST: Record<OutputType, number> = { 'image/jpeg': 65_500, 'image/png': Infinity, 'image/webp': 16_383 };

/**
 * Whether the page would have to wait for a file of this format. Chromium, the only browser that has `userAgentData`, makes
 * the other two on the page and only while that has nothing else to do. A page that is busy, or in the background, waits a
 * second for each of them, and sometimes seven.
 */
const wouldWait = (type: OutputType) => type !== 'image/webp' && 'userAgentData' in navigator;

/**
 * Null when the browser cannot do it: the canvas is larger than it or the format can hold,
 * or it does not write this format. Rejects with `ReadBackError` rather than write other pixels than the ones drawn.
 * Until this answers, the canvas has to stay as it is.
 */
export async function encode(canvas: HTMLCanvasElement, type: OutputType, quality?: number): Promise<Blob | null> {
  if (Math.max(canvas.width, canvas.height) > LONGEST[type]) return null;
  const file = await withRoom(() => fileOf(canvas, type, quality));
  if (file !== undefined) return file;
  // There is no room for what the browser makes by itself. As a text it gives the same bytes, and for those there is another place.
  assertReadsBack();
  const address = canvas.toDataURL(type, quality);
  // With nothing in it, if the browser cannot write this one at all.
  if (!address.startsWith(`data:${type}`)) return null;
  const response = await fetch(address);
  return wholeBlob([await response.arrayBuffer()], type);
}

async function fileOf(canvas: HTMLCanvasElement, type: OutputType, quality?: number): Promise<Blob | null> {
  assertReadsBack();
  if (wouldWait(type)) {
    const file = await encodeInWorker(canvas, type, quality);
    if (file?.type === type) return file;
    // That took a while, and now it is the page that reads the canvas.
    assertReadsBack();
  }
  return write(canvas, type, quality);
}

function write(canvas: HTMLCanvasElement, type: OutputType, quality?: number): Promise<Blob | null> {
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
    // Not `encode`: a browser that writes the wrong pixels still writes the format.
    writable.set(type, (answer = write(canvas, type).then(Boolean)));
  }
  return answer;
}

/**
 * Every pixel of a canvas, or of so many `rows` of it from `top` on, a row after another: red, green, blue and how solid it is.
 * Throws `ReadBackError` if they would not be the ones drawn, and `CanvasLimitError` if there is no room for them.
 */
export function readPixels(context: CanvasRenderingContext2D, top = 0, rows = context.canvas.height - top): ImageData {
  assertReadsBack();
  try {
    return context.getImageData(0, top, context.canvas.width, rows);
  } catch (error) {
    throw new CanvasLimitError('No room to read the picture back', { cause: error });
  }
}

/**
 * Whether what is behind a canvas would show through it anywhere. Only the pixels say so: many a file has room for
 * that, and is solid all the same. Throws like `readPixels`.
 */
export const isSeeThrough = (context: CanvasRenderingContext2D) => hasPixel(context, 0, 254 - HAIR);

/** Whether there is nothing at all to see on a canvas. Throws like `readPixels`. */
export const isBlank = (context: CanvasRenderingContext2D) => !hasPixel(context, HAIR + 1, 255);

/** Whether any pixel is as solid as this: 0 is not there at all, and 255 hides whatever is behind it. */
function hasPixel(context: CanvasRenderingContext2D, from: number, to: number): boolean {
  const { width, height } = context.canvas;
  // Four megabytes at a time. All at once would take as much memory again as the picture itself, and a phone may not have it.
  const rows = Math.ceil(2 ** 20 / width);
  for (let top = 0; top < height; top += rows) {
    const { data } = readPixels(context, top, Math.min(rows, height - top));
    for (let at = 3; at < data.length; at += 4) if (data[at]! >= from && data[at]! <= to) return true;
  }
  return false;
}

/** The canvas as a PNG inside an address, for a picture that is kept as text. Throws `ReadBackError` like the rest. */
export function toPngUrl(canvas: HTMLCanvasElement): string {
  assertReadsBack();
  return canvas.toDataURL('image/png');
}
