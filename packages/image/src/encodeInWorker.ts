import { HAIR, writesRight } from './readback.ts';
import type { OutputType } from './scale.ts';

type Order = { id: number; bitmap: ImageBitmap; type: OutputType; quality: number };
type Answer = { id: number; file: Blob | null };

/** How long pictures wait for the worker to start. In some browsers an extension puts one in its place that never answers. */
const PATIENCE = 2000;

/** The worker, once it has shown that it writes what was drawn. */
let writer: Worker | null = null;
/** Over when it has shown that, or cannot, or has taken too long. */
let started: Promise<unknown> | undefined;
let lastId = 0;
const waiting = new Map<number, (file: Blob | null) => void>();

/**
 * The file that a worker makes of the canvas, which until then has to stay as it is.
 * Null if there is no such worker, or it cannot make this one. Then the page has to.
 */
export async function encodeInWorker(canvas: HTMLCanvasElement, type: OutputType, quality?: number): Promise<Blob | null> {
  await (started ??= start().catch(() => {}));
  return writer && ask(writer, canvas, type, quality);
}

/** Runs in the worker. It goes there as text, so it can use nothing from outside. */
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
  self.onmessage = async ({ data }: MessageEvent<Order>) => {
    self.postMessage({ id: data.id, file: await encode(data).catch(() => null) } satisfies Answer);
  };
}

async function start(): Promise<void> {
  // From a script made in the page, so it is under the page's policy, and there is no file that might not arrive.
  const script = new Blob([`(${encodeHere})()`], { type: 'text/javascript' });
  const worker = new Worker(URL.createObjectURL(script), { type: 'module' });
  let isBroken = false;
  const end = () => {
    isBroken = true;
    writer = null;
    worker.terminate();
    for (const answer of waiting.values()) answer(null);
  };
  worker.onmessage = ({ data: { id, file } }: MessageEvent<Answer>) => waiting.get(id)?.(file);
  worker.onerror = end;
  // If this takes too long, the pictures after that still find the worker there.
  const proof = writesRight((canvas) => ask(worker, canvas, 'image/png')).then((isRight) => {
    if (!isRight) end();
    else if (!isBroken) writer = worker;
  });
  await Promise.race([proof, new Promise((resolve) => setTimeout(resolve, PATIENCE))]);
}

/** Not told how good a JPEG has to be, a page takes 0.92, and a worker would take 1. */
async function ask(worker: Worker, canvas: HTMLCanvasElement, type: OutputType, quality = 0.92): Promise<Blob | null> {
  const id = ++lastId;
  const answer = new Promise<Blob | null>((resolve) => waiting.set(id, resolve));
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = copyOf(canvas, type);
    worker.postMessage({ id, bitmap, type, quality } satisfies Order, [bitmap]);
    return await answer;
  } catch {
    // Handed over, there would be nothing left of it here.
    bitmap?.close();
    return null;
  } finally {
    waiting.delete(id);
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
