import { describe, expect, test } from 'vitest';
import type { Rect, Size } from '../src/boxes.ts';
import { pixelsUnder, rasterOf } from '../src/engine/raster.ts';

/** From less than a letter to the longest page there can be, in points, and in between sizes that come out in no whole number of pixels. */
const SIDES = [0.3, 3, 7.77, 58.1, 164.41, 390, 595.28, 841.89, 1700.79, 3370.4, 9000.3, 14_400];
const PAGES = SIDES.flatMap((width) => SIDES.map((height): Size => ({ width, height })));

/** Boxes in every corner of a page, along its edges and in the middle: large ones, small ones, and some that are thinner than a pixel. */
function boxesOn({ width, height }: Size): Rect[] {
  const places = (side: number) => [0, 0.001, side * 0.137, side / 2, side - Math.min(side, 7.3), side - Math.min(side, 0.05)];
  const lengths = (side: number) => [0.05, 0.37, 7.2, side / 3, side];
  return places(width).flatMap((x) => places(height).flatMap((y) =>
    lengths(width).flatMap((across) => lengths(height).map((down) => ({ x, y, width: across, height: down })))));
}

describe('a box covers all that it was drawn over', () => {
  test('on a page of any size, and never more than a pixel besides', () => {
    for (const page of PAGES) {
      const raster = rasterOf(page);
      for (const box of boxesOn(page)) {
        const { left, top, right, bottom } = pixelsUnder(box, raster);
        // The picture takes the place of the page, from edge to edge, so this is where its pixels come to lie. In points.
        const [pixelAcross, pixelDown] = [page.width / raster.width, page.height / raster.height];
        const [beforeX, beforeY] = [box.x - left * pixelAcross, box.y - top * pixelDown];
        const afterX = right * pixelAcross - Math.min(page.width, box.x + box.width);
        const afterY = bottom * pixelDown - Math.min(page.height, box.y + box.height);
        const least = Math.min(beforeX, beforeY, afterX, afterY);
        const most = Math.max(beforeX / pixelAcross, beforeY / pixelDown, afterX / pixelAcross, afterY / pixelDown);
        // A hundred millionth of a point is what the numbers themselves are rounded by.
        if (least < -1e-8 || most > 1 + 1e-6) expect.fail(`${JSON.stringify(box)} on ${JSON.stringify(page)}: ${JSON.stringify({ least, most })}`);
      }
    }
  });
});
