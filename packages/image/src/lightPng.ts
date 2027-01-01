import { freeCanvas } from '@jackofsome/kit';
import { packPng } from './packPng.ts';
import { drawCanvas, encode, isBlank, readPixels } from './scale.ts';

/**
 * The canvas as a PNG for a file. A browser stores four numbers for each pixel, whatever is on the picture, and packs them in
 * haste. This is the same picture to the last bit, a screenshot in half as many bytes and a photo in two thirds. It takes
 * longer, so what goes to the clipboard, where every browser unpacks it and packs it anew, is for `encode()`.
 *
 * Null when the browser cannot write it. Rejects with `ReadBackError` like `encode()`, and with the signal's reason soon
 * after it is aborted. Until this answers, the canvas has to stay as it is. What would take more than `most` bytes may be
 * left unfinished, and then there is no more of it than about its `size`.
 */
export function lightPng(canvas: HTMLCanvasElement, signal?: AbortSignal): Promise<Blob | null>;
export function lightPng(canvas: HTMLCanvasElement, signal: AbortSignal, most: number): Promise<Blob | { size: number } | null>;
export async function lightPng(canvas: HTMLCanvasElement, signal?: AbortSignal, most = Infinity): Promise<Blob | { size: number } | null> {
  const context = canvas.getContext('2d')!;
  const wasBlank = isBlank(context);
  // In the file the colors are sRGB, and on a canvas without transparency Chromium reads others than it writes. None of the tools has such a one.
  const { alpha, colorSpace } = context.getContextAttributes?.() ?? {};
  const isUsual = alpha !== false && colorSpace !== 'display-p3';
  const file = (isUsual ? await packPng(canvas, (top, rows) => rowsForFile(context, top, rows), most, signal) : null) ?? await encode(canvas, 'image/png');
  // If the graphics card breaks down meanwhile, there is nothing left on the canvas, and the rest of the picture is empty.
  return isBlank(context) && !wasBlank ? null : file;
}

/**
 * Rows of a canvas with the very numbers that the browser writes into a file. Throws like `readPixels`.
 *
 * A canvas keeps a color times how solid it is. So where something can be seen through, what a page reads is the result of a
 * division, and it may be one beside what is in the file.
 */
function rowsForFile(context: CanvasRenderingContext2D, top: number, rows: number): Uint8ClampedArray<ArrayBuffer> {
  const image = readPixels(context, top, rows);
  const { data, width } = image;
  let isMixed = false;
  for (let at = 3; at < data.length && !isMixed; at += 4) isMixed = data[at]! > 0 && data[at]! < 255;
  if (!isMixed) return data;
  const isDown = roundsDown();
  const canvas = drawCanvas({ width, height: rows }, (copy) => {
    // With a graphics card Chromium rounds halves in another direction than in a file, and also those of a copy of the canvas.
    // But whichever of the two numbers it is: put on a canvas in memory, it is the same color again, and divided as for a file.
    if (!isDown) return copy.putImageData(image, 0, 0);
    // On black nothing is divided: what is left of a color there is all that the canvas has kept of it.
    copy.fillRect(0, 0, width, rows);
    copy.drawImage(context.canvas, 0, -top);
  }, { willReadFrequently: true });
  try {
    const kept = readPixels(canvas.getContext('2d')!).data;
    if (!isDown) return kept;
    for (let at = 0; at < data.length; at += 4) {
      const solid = data[at + 3]!;
      if (solid > 0 && solid < 255) for (let color = at; color < at + 3; color++) data[color] = Math.round((kept[color]! * 255) / solid);
    }
    return data;
  } finally {
    freeCanvas(canvas);
  }
}

/** Firefox rounds down whatever a page reads, and in a file it takes the nearest number. Here that is 64, and not 63.75. */
function roundsDown(): boolean {
  const canvas = drawCanvas({ width: 1, height: 1 }, (context) => context.putImageData(new ImageData(Uint8ClampedArray.of(63, 63, 63, 4), 1, 1), 0, 0));
  try {
    return readPixels(canvas.getContext('2d')!).data[0]! < 64;
  } finally {
    freeCanvas(canvas);
  }
}
