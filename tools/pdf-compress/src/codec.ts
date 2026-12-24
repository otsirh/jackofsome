import { CanvasLimitError, drawScaled, encode, safeSize, type Size } from '@handy/image';
import { freeCanvas } from '@handy/kit';
import type { Recode } from './engine/compress.ts';
import { encodeGray } from './engine/gray.ts';
import type { Pixels } from './engine/pictures.ts';

/**
 * Stores a picture again with what the browser has: its JPEG reader, its canvas for making
 * pictures smaller, and its JPEG writer for colour. Whatever goes wrong, the answer is null
 * and the picture stays as it is in the file.
 */
export const recode: Recode = async (pixels, size, quality) => {
  // Grey samples that keep their size need no drawing at all.
  if (pixels.form === 'samples' && pixels.components === 1 && size.width === pixels.width && size.height === pixels.height) {
    // Nothing on this way waits for the browser, and a scan of many pages would hold the page still from the first to the last.
    await breath();
    return encodeGray(pixels.bytes, size.width, size.height, quality);
  }
  if (!readsBack()) return null;
  let bitmap: ImageBitmap | null = null;
  let canvas: HTMLCanvasElement | null = null;
  try {
    bitmap = await open(pixels);
    // Opened at another size, or turned, it is not the picture that the file describes.
    if (bitmap.width !== pixels.width || bitmap.height !== pixels.height) return null;
    canvas = draw(bitmap, size);
    bitmap.close();
    bitmap = null;
    if (pixels.components === 3) {
      const blob = await encode(canvas, 'image/jpeg', quality);
      return blob && new Uint8Array(await blob.arrayBuffer());
    }
    // A browser writes JPEGs in colour only. Grey is drawn as equal parts of red, green and blue, so any one of them is the grey.
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const gray = new Uint8Array(canvas.width * canvas.height);
    for (let at = 0; at < gray.length; at++) gray[at] = data[at * 4]!;
    return encodeGray(gray, canvas.width, canvas.height, quality);
  } catch (error) {
    console.error(error);
    return null;
  } finally {
    bitmap?.close();
    if (canvas) freeCanvas(canvas);
  }
};

/**
 * A moment for the page to draw where the work has got to, and to take a click. Not a timer:
 * in a tab that is not looked at a timer waits a second, and a message does not.
 */
function breath(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

/**
 * Whether the browser lets a page read what it has drawn. Some hand it noise instead, so that
 * it cannot tell one computer from another by it, and a picture made of that would be noise too.
 * Asked every time, since the user can allow the reading at any moment.
 */
function readsBack(): boolean {
  const colour = [40, 120, 200, 255];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 4;
  const context = canvas.getContext('2d');
  if (!context) return false;
  context.fillStyle = `rgb(${colour.slice(0, 3).join()})`;
  context.fillRect(0, 0, 4, 4);
  // A little off is a milder guard against the same, and does a picture no harm.
  const truthful = context.getImageData(0, 0, 4, 4).data.every((value, at) => Math.abs(value - colour[at % 4]!) <= 4);
  freeCanvas(canvas);
  return truthful;
}

function open({ form, bytes, width, height, components }: Pixels): Promise<ImageBitmap> {
  // The samples are the file's own, in whatever colours it means by them. The browser is not to read them as any colours of its own.
  const asTheyAre: ImageBitmapOptions = { colorSpaceConversion: 'none' };
  if (form === 'jpeg') return createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }), asTheyAre);
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let from = 0, to = 0; to < rgba.length; to += 4) {
    rgba[to] = bytes[from]!;
    rgba[to + 1] = bytes[components === 3 ? from + 1 : from]!;
    rgba[to + 2] = bytes[components === 3 ? from + 2 : from]!;
    rgba[to + 3] = 255;
    from += components;
  }
  return createImageBitmap(new ImageData(rgba, width, height), asTheyAre);
}

/** At the size asked for, or at the largest that every browser has room for if this one has none for that. */
function draw(bitmap: ImageBitmap, size: Size): HTMLCanvasElement {
  try {
    return drawScaled(bitmap, size);
  } catch (error) {
    const safe = safeSize(size);
    if (!(error instanceof CanvasLimitError) || safe.width * safe.height >= size.width * size.height) throw error;
    return drawScaled(bitmap, safe);
  }
}
