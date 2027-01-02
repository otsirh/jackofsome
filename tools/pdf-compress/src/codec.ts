import { CanvasLimitError, drawCanvas, drawScaled, encode, ReadBackError, readPixels, safeSize, type Size } from '@jackofsome/image';
import { breathe, freeCanvas, isWhole, wholeBlob } from '@jackofsome/kit';
import type { Recode } from './engine/compress.ts';
import { encodeJpeg } from './engine/encode.ts';
import type { Pixels } from './engine/pictures.ts';
import { shrink } from './engine/shrink.ts';

/**
 * Stores a picture again with what the browser has: its JPEG reader, its canvas for making
 * pictures smaller, and its JPEG writer for colour. What it has not, for bare samples, grey and
 * inks, is done here. Whatever goes wrong, the answer is null and the picture stays as it is in
 * the file. Only `ReadBackError` is passed on: no picture can be stored again then, and the
 * person can do something about it.
 */
export const recode: Recode = async (pixels, size, quality, least) => {
  try {
    if (pixels.form === 'samples') {
      // Nothing on this way waits for the browser, and a scan of many pages would hold the page still from the first to the last.
      await breathe();
      return await store(pixels, size, quality, least);
    }
    // What is seen through a mask is made smaller only where it is known how much of each pixel shows.
    const canvas = await draw(pixels, pixels.mask ? pixels : size, least);
    if (!canvas) return null;
    try {
      if (pixels.components === 3 && !pixels.mask) return await write(canvas, quality);
      pixels = samplesOn(canvas, pixels);
    } finally {
      freeCanvas(canvas);
    }
    return await store(pixels, { width: Math.min(size.width, pixels.width), height: Math.min(size.height, pixels.height) }, quality, least);
  } catch (error) {
    if (error instanceof ReadBackError) throw error;
    console.error(error);
    return null;
  }
};

/** A JPEG on a canvas of this size. Null if the browser makes something else of it than the file describes: a picture of another size, or a turned one. */
async function draw({ bytes, width, height }: Pixels, size: Size, least: Size): Promise<HTMLCanvasElement | null> {
  // The samples are the file's own, in whatever colours it means by them. The browser is not to read them as any colours of its own.
  const open = (file: Blob) => createImageBitmap(file, { colorSpaceConversion: 'none' });
  const file = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' });
  const bitmap = await open(file).catch(async (error: unknown) => {
    // Only now, because there may be thousands of pictures in a file, and hardly ever no room for one.
    if (await isWhole(file)) throw error;
    return open(await wholeBlob([bytes as Uint8Array<ArrayBuffer>], file.type));
  });
  try {
    return bitmap.width === width && bitmap.height === height ? asLargeAs(size, least, (fitting) => drawScaled(bitmap, fitting)) : null;
  } finally {
    bitmap.close();
  }
}

/**
 * What is made at the size asked for, or at the largest that every browser has room for if this one has none for that. Of a
 * long picture that may be a strip that nobody can read, so this does not go below `least`. Throws if there is no room for that either.
 */
function asLargeAs(size: Size, least: Size, make: (size: Size) => HTMLCanvasElement): HTMLCanvasElement {
  try {
    return make(size);
  } catch (error) {
    const safe = safeSize(size);
    const fitting = safe.width < least.width || safe.height < least.height ? least : safe;
    if (!(error instanceof CanvasLimitError) || fitting.width * fitting.height >= size.width * size.height) throw error;
    return make(fitting);
  }
}

/** The picture on the canvas as bare samples. */
function samplesOn(canvas: HTMLCanvasElement, { components, mask }: Pixels): Pixels {
  const { width, height } = canvas;
  const context = canvas.getContext('2d')!;
  const bytes = new Uint8Array(width * height * components);
  // Four megabytes at a time. All at once would take as much memory again as the picture itself.
  const rows = Math.ceil(2 ** 20 / width);
  let to = 0;
  for (let top = 0; top < height; top += rows) {
    const { data } = readPixels(context, top, Math.min(rows, height - top));
    // Grey is drawn as equal parts of red, green and blue, so the first one of them is the grey.
    for (let from = 0; from < data.length; from += 4) for (let part = 0; part < components; part++) bytes[to++] = data[from + part]!;
  }
  return { width, height, components, form: 'samples', bytes, mask };
}

/** Bare samples as a JPEG of this size. */
async function store(pixels: Pixels, size: Size, quality: number, least: Size): Promise<Uint8Array | null> {
  // A browser writes JPEGs in red, green and blue only.
  if (pixels.components !== 3) return encodeJpeg(shrink(pixels, size), size.width, size.height, pixels.components, quality);
  const canvas = asLargeAs(size, least, ({ width, height }) => drawCanvas({ width, height }, (context) => {
    const samples = shrink(pixels, { width, height });
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let from = 0, to = 0; from < samples.length; to++) for (let part = 0; part < 3; part++) data[to * 4 + part] = samples[from++]!;
    context.putImageData(new ImageData(data, width, height), 0, 0);
  }));
  try {
    return await write(canvas, quality);
  } finally {
    freeCanvas(canvas);
  }
}

async function write(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array | null> {
  const blob = await encode(canvas, 'image/jpeg', quality);
  return blob && new Uint8Array(await blob.arrayBuffer());
}
