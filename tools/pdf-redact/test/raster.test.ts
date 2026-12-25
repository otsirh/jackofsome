import { describe, expect, test } from 'vitest';
import type { Rect, Size } from '../src/boxes.ts';
import { pixelsUnder, rasterOf, SPARE } from '../src/engine/raster.ts';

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
  test('and a little more than a pixel on each side, on a page of any size, but less than two and a half', () => {
    // The numbers themselves are rounded, by far less than a millionth of a pixel.
    const [least, most] = [1.35 - 1e-6, 2.35 + 1e-6];
    for (const page of PAGES) {
      const raster = rasterOf(page);
      // The picture takes the place of the page, from edge to edge, so this is where its pixels come to lie. In points.
      const [pixelAcross, pixelDown] = [page.width / raster.width, page.height / raster.height];
      for (const box of boxesOn(page)) {
        const { left, top, right, bottom } = pixelsUnder(box, raster, SPARE);
        // How far the black goes beyond each side of the box, in pixels. Past the edge of the page there is nothing to cover.
        const beyond = {
          left: left === 0 ? null : box.x / pixelAcross - left,
          top: top === 0 ? null : box.y / pixelDown - top,
          right: right === raster.width ? null : right - (box.x + box.width) / pixelAcross,
          bottom: bottom === raster.height ? null : bottom - (box.y + box.height) / pixelDown,
        };
        const isWrong = Object.values(beyond).some((by) => by !== null && !(by >= least && by <= most));
        if (isWrong) expect.fail(`${JSON.stringify(box)} on ${JSON.stringify(page)}: ${JSON.stringify(beyond)}`);
      }
    }
  });
});
