import type { Size } from '@jackofsome/image';

/** Where a format that loses detail starts when nothing forces it lower: hard to tell from the original. */
export const BEST = 0.9;
/** Below this the damage shows more than a smaller picture would. */
export const FLOOR = 0.6;

export interface Limits {
  /** Bytes the result must fit in, with fewer pixels if nothing else helps. */
  hard?: number;
  /** Bytes it should fit in, as far as quality alone can take it. */
  soft?: number;
}

/** One version of the image. `quality` means nothing to a format that keeps every pixel. */
export type Render = (size: Size, quality: number) => Promise<Blob>;

/** How many times the quality in between is halved. Four land within a fiftieth of the best one that fits. */
const STEPS = 4;
/** How many smaller sizes are tried. Each is at most nine tenths of the last, so this is plenty. */
const ROUNDS = 12;

/**
 * The best-looking version of an image within the limits. Quality gives way first, down to
 * where it starts to show, and only then the dimensions: a large picture saved a little
 * roughly keeps more detail than a small one saved finely.
 */
export async function fitBytes(full: Size, lossy: boolean, limits: Limits, render: Render): Promise<{ blob: Blob; size: Size }> {
  const hard = limits.hard ?? Infinity;
  const wish = Math.min(hard, limits.soft ?? Infinity);

  const best = await render(full, BEST);
  if (best.size <= wish) return { blob: best, size: full };

  let size = full;
  let smallest = lossy ? await render(size, FLOOR) : best;
  if (lossy && smallest.size <= wish) return { blob: await finest(size, wish, smallest, render), size };

  let scale = 1;
  for (let round = 0; smallest.size > hard && round < ROUNDS; round++) {
    // Bytes go roughly with the number of pixels. A little is taken off, since it is only roughly.
    scale *= Math.min(0.9, Math.sqrt(hard / smallest.size) * 0.95);
    const next = { width: Math.max(1, Math.round(full.width * scale)), height: Math.max(1, Math.round(full.height * scale)) };
    if (next.width === size.width && next.height === size.height) break;
    size = next;
    smallest = await render(size, FLOOR);
    if (lossy && smallest.size <= hard) return { blob: await finest(size, hard, smallest, render), size };
  }
  return { blob: smallest, size };
}

/** The highest quality at this size that fits, given that the lowest one does. */
async function finest(size: Size, limit: number, lowest: Blob, render: Render): Promise<Blob> {
  let fits = lowest;
  let [low, high] = [FLOOR, BEST];
  for (let step = 0; step < STEPS; step++) {
    const quality = (low + high) / 2;
    const blob = await render(size, quality);
    if (blob.size <= limit) [fits, low] = [blob, quality];
    else high = quality;
  }
  return fits;
}
