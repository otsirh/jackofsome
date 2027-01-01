import {
  aboutDrawing, barePicture, CanvasLimitError, drawScaled, encode, fitWithin, isAnimated, lightPng, openImage, safeSize, type Lacks, type OutputType,
  type Size,
} from '@jackofsome/image';
import { freeCanvas, orGivenUp, readBytes, realType } from '@jackofsome/kit';
import { fitBytes, type AsItIs } from './fit.ts';

export interface Settings {
  type: OutputType;
  /** Null for no limit. */
  maxBytes: number | null;
  maxSide: number | null;
}

export interface Converted {
  /** What the file is, whatever it is called. */
  from: string;
  /** Null for a drawing (SVG), which has no pixels of its own. */
  original: Size | null;
  /** The picture in the file moves. The result does not: it is the first frame. */
  animated: boolean;
  /** What is not in the result as it was meant, if the file is a drawing. */
  lacks?: Lacks;
  /** A small JPEG to show in the list, if one was asked for. */
  preview: Blob | null;
  /** Null when the browser could not write the picture, even at a size that every browser has room for. */
  result: { blob: Blob; size: Size } | null;
  /** The result is smaller than was asked for, because this browser has no room for more. */
  capped: boolean;
}

/** Longest side of the picture in the list: three screen pixels for each of its 64. */
const PREVIEW = 192;

/**
 * Draws the file again as the settings ask, or takes its picture out of it, if that is to stay as large as it is and would
 * lose by being saved anew. Either way the result carries nothing of what the camera wrote into the original, such as the
 * place it was taken. Rejects when the file cannot be opened, and with the signal's reason soon after it is aborted.
 */
export async function convert(file: File, settings: Settings, withPreview: boolean, signal: AbortSignal): Promise<Converted> {
  const { animated, from, bitmap } = await orGivenUp(() => open(file, settings.maxSide ?? undefined, signal), signal);
  const drawing = aboutDrawing(bitmap);
  const { type } = settings;
  const hard = settings.maxBytes ?? Infinity;
  const versions = renderer(bitmap, type, hard, signal);
  try {
    const original = { width: bitmap.width, height: bitmap.height };
    const preview = withPreview ? await thumbnail(bitmap, original) : null;

    const wanted = settings.maxSide ? fitWithin(original, settings.maxSide) : original;
    const asItIs = async (most: number) => {
      if (from !== type || animated || wanted.width !== original.width || wanted.height !== original.height) return null;
      // It is opened once more for this, and there may be no room for three of its size.
      versions.release();
      return barePicture(file, type, bitmap, most, signal);
    };

    const lossy = type !== 'image/png';
    // Saved again in the format it came in, a picture should not come out heavier.
    const soft = lossy && from === type ? file.size : undefined;
    const fit = async (size: Size, asItIs?: AsItIs): Promise<Converted['result']> => {
      try {
        const best = await fitBytes(size, lossy, { hard, soft }, versions.render, asItIs);
        // Only a version that is too heavy may be without its file.
        return best.blob instanceof Blob ? { blob: best.blob, size: best.size } : null;
      } catch (error) {
        if (error instanceof CanvasLimitError) return null;
        throw error;
      }
    };

    let result = await fit(wanted, asItIs);
    if (!result) {
      // What the browser has no room to draw may still be handed over as it is.
      const blob = await asItIs(hard);
      result = blob && { blob, size: wanted };
    }
    let capped = false;
    // A phone's browser holds fewer pixels than its camera takes. Rather than give up, save as many as any browser holds.
    const safe = safeSize(wanted);
    if (!result && safe.width * safe.height < wanted.width * wanted.height) {
      result = await fit(safe);
      // A byte limit may have made it smaller still, and then that limit is why, as it would be anywhere.
      capped = result?.size.width === safe.width && result.size.height === safe.height;
    }
    return { from, original: drawing ? null : original, animated: animated || Boolean(drawing?.moves), lacks: drawing?.lacks, preview, result, capped };
  } finally {
    versions.release();
    bitmap.close();
  }
}

async function open(file: File, longest: number | undefined, signal: AbortSignal) {
  // Read before it is opened: from then on all of its pixels are in memory, and there may be no room for the file as well.
  const animated = isAnimated(await readBytes(file));
  const from = await realType(file);
  // It may come long after it was given up, and by then another one is being worked on.
  signal.throwIfAborted();
  const bitmap = await openImage(file, undefined, longest);
  if (signal.aborted) bitmap.close();
  return { animated, from, bitmap };
}

async function thumbnail(bitmap: ImageBitmap, original: Size): Promise<Blob | null> {
  try {
    const canvas = drawScaled(bitmap, fitWithin(original, PREVIEW), '#fff');
    const blob = await encode(canvas, 'image/jpeg', 0.8);
    freeCanvas(canvas);
    return blob;
  } catch {
    return null; // The list does without it.
  }
}

/** Keeps the canvas of the last size drawn, because several qualities are tried at each size. `most` is how many bytes are not too many. */
function renderer(bitmap: ImageBitmap, type: OutputType, most: number, signal: AbortSignal) {
  let canvas: HTMLCanvasElement | null = null;
  const release = () => {
    if (canvas) freeCanvas(canvas);
    canvas = null;
  };
  return {
    release,
    async render(size: Size, quality: number): Promise<Blob | { size: number }> {
      signal.throwIfAborted();
      if (canvas?.width !== size.width || canvas.height !== size.height) {
        release();
        canvas = drawScaled(bitmap, size, type === 'image/jpeg' ? '#fff' : undefined); // JPEG has no transparency.
      }
      const version = type === 'image/png' ? await lightPng(canvas, signal, most) : await encode(canvas, type, quality);
      if (!version) throw new CanvasLimitError();
      return version;
    },
  };
}
