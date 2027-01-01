import { unitOnSheet } from '@jackofsome/pdf/sheet';
import type { Picture } from './pictures.ts';
import type { Shown } from './shown.ts';

/** How hard the pictures are pressed: none keeps more pixels to an inch of the sheet than this, and all are saved at this quality. */
export interface Level {
  density: number;
  /** As a browser takes it, from 0 to 1. */
  quality: number;
}

/** Where the quality starts: hard to tell from the original. */
export const BEST = 0.9;
/** Below this the damage shows more than fewer pixels would. */
export const FLOOR = 0.6;
/** More pixels to an inch than this no printer shows, and no eye sees on a screen. */
export const FINEST = 300;
/** With fewer than this, small print on a scanned page can no longer be read. */
export const COARSEST = 72;
/** More pixels than this along one side do not fit into a JPEG, or not into one that every program reads. */
const LONGEST = 65_500;

/** In how many steps the quality goes from the best to the floor. */
const QUALITY_STEPS = 4;
/** What is left of the density after each step. A fifth fewer pixels, and about as many fewer bytes. */
const DENSITY_STEP = 0.89;

/**
 * The levels to try, from the mildest. Quality gives way first, down to where it starts to
 * show, and only then the pixels: a large picture saved a little roughly keeps more detail
 * than a small one saved finely. `densest` is what the sharpest picture in the file has now.
 */
export function levels(densest: number): Level[] {
  const top = Math.min(FINEST, densest);
  const all: Level[] = [];
  for (let step = 0; step <= QUALITY_STEPS; step++) all.push({ density: top, quality: BEST - ((BEST - FLOOR) * step) / QUALITY_STEPS });
  for (let density = top * DENSITY_STEP; density > COARSEST; density *= DENSITY_STEP) all.push({ density, quality: FLOOR });
  if (top > COARSEST) all.push({ density: COARSEST, quality: FLOOR });
  return all;
}

/**
 * How many pixels the picture has to an inch of the sheet, along the side where they are fewer.
 * One that was not found anywhere is taken to fill a sheet: hardly anything is shown larger than that.
 */
export function densityOf({ width, height }: Picture, shown: Shown | undefined): number {
  if (!shown || !(shown.width > 0 && shown.height > 0)) return 1 / unitOnSheet(width, height);
  return Math.min(width / shown.width, height / shown.height);
}

/**
 * The size at which a picture of this density has no more pixels to an inch than `most`. It never grows, and a rigid one keeps its size.
 * A page stretches a picture to its own measures, so a side that is too long for a JPEG can have fewer pixels alone.
 */
export function sizeAt({ width, height, rigid }: Picture, density: number, most: number): { width: number; height: number } {
  const scale = rigid ? 1 : Math.min(1, most / density);
  const side = (pixels: number) => Math.min(LONGEST, Math.max(1, Math.round(pixels * scale)));
  return { width: side(width), height: side(height) };
}
