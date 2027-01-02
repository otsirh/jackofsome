import { createCanvas, ImageData, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import sharp from 'sharp';
import { vi } from 'vitest';

/**
 * A page that draws and writes pictures for real, for promises about what comes out of them: with the engine that draws in Chrome
 * and Edge, and the reader and writer of JPEGs that all browsers but Safari have. `pageIn()` in `page.ts` is for how a page answers.
 */
export function drawForReal(): void {
  const made = new WeakSet<object>();
  const canvasOf = (width: number, height: number, paint?: (context: SKRSContext2D) => void): Canvas => {
    const canvas = createCanvas(width, height);
    paint?.(canvas.getContext('2d'));
    return canvas;
  };
  // An opened picture is a canvas here as well, but the page must not take it for one of its own and let go of it.
  vi.stubGlobal('HTMLCanvasElement', class {
    static [Symbol.hasInstance] = (value: object) => made.has(value);
  });
  vi.stubGlobal('ImageData', ImageData);
  vi.stubGlobal('document', { createElement: () => {
    const canvas = canvasOf(300, 150);
    made.add(canvas);
    return canvas;
  } });
  // A browser turns a photo the way the camera was held, whatever else it is asked for.
  vi.stubGlobal('createImageBitmap', async (file: Blob) => {
    const { data, info: { width, height } } = await sharp(await file.arrayBuffer(), { failOn: 'truncated' }).autoOrient().toColourspace('srgb').ensureAlpha().raw()
      .toBuffer({ resolveWithObject: true });
    return Object.assign(canvasOf(width, height, (context) => context.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)), { close() {} });
  });
}
