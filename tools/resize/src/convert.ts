import { drawScaled, encode, fitWithin, openImage, releaseCanvas, type OutputType, type Size } from '@handy/image';
import { fileType } from '@handy/kit';
import { fitBytes } from './fit.ts';

export interface Settings {
  type: OutputType;
  /** Null for no limit. */
  maxBytes: number | null;
  maxSide: number | null;
}

export interface Converted {
  original: Size;
  /** A small JPEG to show in the list, if one was asked for. */
  preview: Blob | null;
  /** Null when the browser could not write the picture: it has more pixels than a canvas here can hold. */
  result: { blob: Blob; size: Size } | null;
}

class TooLargeError extends Error {}

/** Longest side of the picture in the list: three screen pixels for each of its 64. */
const PREVIEW = 192;

/**
 * Draws the file again as the settings ask. Drawn from scratch, the result carries
 * nothing of what the camera wrote into the original, such as the place it was taken.
 * Rejects when the file cannot be opened, and with the signal's reason soon after it is aborted.
 */
export async function convert(file: File, settings: Settings, withPreview: boolean, signal: AbortSignal): Promise<Converted> {
  signal.throwIfAborted();
  const bitmap = await openImage(file);
  const { type } = settings;
  const versions = renderer(bitmap, type, signal);
  try {
    const original = { width: bitmap.width, height: bitmap.height };
    let preview: Blob | null = null;
    if (withPreview) {
      const canvas = drawScaled(bitmap, fitWithin(original, PREVIEW), '#fff');
      preview = await encode(canvas, 'image/jpeg', 0.8);
      releaseCanvas(canvas);
    }

    const lossy = type !== 'image/png';
    const result = await fitBytes(settings.maxSide ? fitWithin(original, settings.maxSide) : original, lossy, {
      hard: settings.maxBytes ?? undefined,
      // Saved again in the format it came in, a picture should not come out heavier.
      soft: lossy && fileType(file) === type ? file.size : undefined,
    }, versions.render).catch((error: unknown) => {
      if (error instanceof TooLargeError) return null;
      throw error;
    });
    return { original, preview, result };
  } finally {
    versions.release();
    bitmap.close();
  }
}

/** Keeps the canvas of the last size drawn, because several qualities are tried at each size. */
function renderer(bitmap: ImageBitmap, type: OutputType, signal: AbortSignal) {
  let canvas: HTMLCanvasElement | null = null;
  const release = () => {
    if (canvas) releaseCanvas(canvas);
    canvas = null;
  };
  return {
    release,
    async render(size: Size, quality: number): Promise<Blob> {
      signal.throwIfAborted();
      if (canvas?.width !== size.width || canvas.height !== size.height) {
        release();
        canvas = drawScaled(bitmap, size, type === 'image/jpeg' ? '#fff' : undefined); // JPEG has no transparency.
      }
      const blob = await encode(canvas, type, quality);
      if (!blob) throw new TooLargeError();
      return blob;
    },
  };
}
