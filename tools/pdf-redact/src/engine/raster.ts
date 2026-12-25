import { safeSize } from '@jackofsome/image';
import type { Rect, Size } from '../boxes.ts';
import type { Area } from './pixels.ts';

/** Pixels for an inch of the page, as an office scanner makes them: small print stays readable, on paper too. */
const DPI = 200;

/** The pixels that a page is drawn in, from edge to edge. */
export interface Raster extends Size {
  /**
   * Pixels for a point, across the page and down. Both sides are in whole pixels, and a long page is only a few hundred of
   * them wide, so the two differ. All that is put on the picture has to be measured by both: with one for the page and the
   * other for its boxes, a box would end up beside what it covers, and the further down, the more.
   */
  across: number;
  down: number;
}

export function rasterOf({ width, height }: Size): Raster {
  // A very large page gets fewer pixels for an inch: more than this, some browsers cannot draw.
  const size = safeSize({ width: Math.round((width * DPI) / 72), height: Math.round((height * DPI) / 72) });
  return { ...size, across: size.width / width, down: size.height / height };
}

/** Every pixel that a box touches, so that nothing shows through at its edge. */
export function pixelsUnder({ x, y, width, height }: Rect, raster: Raster): Area {
  return {
    left: Math.max(0, Math.floor(x * raster.across)),
    top: Math.max(0, Math.floor(y * raster.down)),
    right: Math.min(raster.width, Math.ceil((x + width) * raster.across)),
    bottom: Math.min(raster.height, Math.ceil((y + height) * raster.down)),
  };
}
