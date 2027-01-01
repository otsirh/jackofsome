import { ownWorker, type Tell } from './ownWorker.ts';
import { HAIR, writesRight } from './readback.ts';
import type { OutputType } from './scale.ts';

type Order = { bitmap: ImageBitmap; type: OutputType; quality: number };
type Answer = { file: Blob | null };

// It gets pictures only once it has shown that it writes what was drawn.
const writer = /* @__PURE__ */ ownWorker<Answer>(encodeHere, (tell) => writesRight((canvas) => ask(tell, canvas, 'image/png')));

/**
 * The file that a worker makes of the canvas, which until then has to stay as it is.
 * Null if there is no such worker, or it cannot make this one. Then the page has to.
 */
export async function encodeInWorker(canvas: HTMLCanvasElement, type: OutputType, quality?: number): Promise<Blob | null> {
  const tell = await writer();
  return tell && ask(tell, canvas, type, quality);
}

/** Runs in the worker. */
function encodeHere(): void {
  async function encode({ bitmap, type, quality }: Order): Promise<Blob> {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('bitmaprenderer')!;
    try {
      context.transferFromImageBitmap(bitmap);
      return await canvas.convertToBlob({ type, quality });
    } finally {
      // This frees the memory at once, and not when the browser gets round to it. Without any size it would keep the picture.
      canvas.width = canvas.height = 1;
      context.transferFromImageBitmap(null);
    }
  }
  self.onmessage = async ({ data: { id, ...order } }: MessageEvent<Order & { id: number }>) => {
    self.postMessage({ id, file: await encode(order).catch(() => null) } satisfies Answer & { id: number });
  };
}

/** Not told how good a JPEG has to be, a page takes 0.92, and a worker would take 1. */
async function ask(tell: Tell<Answer>, canvas: HTMLCanvasElement, type: OutputType, quality = 0.92): Promise<Blob | null> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = copyOf(canvas, type);
    return (await tell({ bitmap, type, quality } satisfies Order, [bitmap]))?.file ?? null;
  } catch {
    // Handed over, there would be nothing left of it here.
    bitmap?.close();
    return null;
  }
}

/**
 * A copy of the picture in the memory of the page. The canvas may have it on the graphics card, and if that breaks down
 * before the worker has read it from there, the worker finds nothing, and writes an empty picture without a word.
 */
function copyOf(canvas: HTMLCanvasElement, type: OutputType): ImageBitmap {
  const settings = canvas.getContext('2d')!.getContextAttributes();
  // A PNG says whether its canvas had room for transparency, and the copy always has. None of the tools has one without.
  if (type === 'image/png' && !settings.alpha) throw new Error('This would not be the file that the page writes');
  // The colours stay as they are. Without room for transparency, a copy that is empty would look like a black picture.
  const inMemory = { ...settings, alpha: true, willReadFrequently: true };
  const copy = new OffscreenCanvas(canvas.width, canvas.height);
  copy.getContext('2d', inMemory)!.drawImage(canvas, 0, 0);
  const bitmap = copy.transferToImageBitmap();
  // Otherwise the memory stays taken until the browser gets round to collecting the canvas.
  copy.width = copy.height = 0;
  // The copy is empty if there was no room for it, or if the graphics card did not answer, and nobody says so. Made small,
  // it shows that. A picture with next to nothing on it looks the same then, and is left to the page as well.
  const small = new OffscreenCanvas(64, 64).getContext('2d', inMemory)!;
  small.drawImage(bitmap, 0, 0, 64, 64);
  if (small.getImageData(0, 0, 64, 64).data.some((value) => value > HAIR)) return bitmap;
  bitmap.close();
  throw new Error('Nothing of the picture came over');
}
