import { isSafe } from '@jackofsome/image';
import { describe, expect, test } from 'vitest';
import type { Rect, Size } from '../src/boxes.ts';
import { isEmpty } from '../src/engine/pixels.ts';
import { partsOf, pixelsUnder, pixelsWith, rastersOf, SPARE, type Raster } from '../src/engine/raster.ts';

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
      for (const raster of rastersOf(page)) {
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
    }
  });
});

test('what lies beyond an edge takes the pixels that it can reach, and only of the part that it belongs to', () => {
  // 200 pixels each way, for 72 points.
  const page = { x: 0, y: 0, width: 72, height: 72 };
  const [raster] = rastersOf(page) as [Raster];
  // Above the page, but for one point of it.
  const above = { x: 9, y: -35, width: 27, height: 36 };
  expect(pixelsWith({ hidden: above, seen: page }, raster, SPARE)).toEqual({ left: 23, top: 0, right: 102, bottom: 5 });
  // A part that begins in the middle of a pixel has a share in it. One that begins between two has none in the first.
  const reach = 200;
  expect(pixelsWith({ hidden: above, seen: { ...page, y: 0.18 } }, raster, reach)).toEqual({ left: 0, top: 0, right: 200, bottom: 200 });
  expect(pixelsWith({ hidden: above, seen: { ...page, y: 36, height: 18 } }, raster, reach)).toEqual({ left: 0, top: 100, right: 200, bottom: 150 });
  // Too far away.
  expect(isEmpty(pixelsWith({ hidden: { ...above, height: 34 }, seen: page }, raster, SPARE))).toBe(true);
});

describe('a page is drawn', () => {
  test('with 200 dots an inch, unless it would be more pixels than a large poster has', () => {
    const sizes: [page: Size, picture: Size][] = [
      [{ width: 595.28, height: 841.89 }, { width: 1654, height: 2339 }],
      // A chat that a phone has saved as one page, and the largest sheet of paper that there is a name for.
      [{ width: 390, height: 14_400 }, { width: 1083, height: 40_000 }],
      [{ width: 2383.94, height: 3370.39 }, { width: 6622, height: 9362 }],
      // As large as a page can be: 58 dots an inch.
      [{ width: 14_400, height: 14_400 }, { width: 11_585, height: 11_585 }],
    ];
    for (const [page, picture] of sizes) expect(rastersOf(page)[0]).toMatchObject(picture);
  });

  test('in parts that every browser can draw, and each goes on under the next', () => {
    for (const page of PAGES) {
      for (const [index, raster] of rastersOf(page).entries()) {
        const parts = partsOf(raster);
        const sides = ([['left', 'right', raster.width], ['top', 'bottom', raster.height]] as const).map(([from, to, length]) => {
          const cuts = [...new Map(parts.map((part) => [part[from], part[to]]))].sort(([one], [other]) => one - other);
          const starts = cuts.map(([, end], at) => (end === length ? null : end - cuts[at + 1]![0]));
          return { count: cuts.length, isWhole: Math.abs(cuts[0]![0]) === 0 && cuts.at(-1)![1] === length, under: starts.filter((by) => by !== 64 && by !== null) };
        });
        const isRight = parts.length === sides[0]!.count * sides[1]!.count && sides.every(({ isWhole, under }) => isWhole && under.length === 0)
          && parts.every(({ left, top, right, bottom }) => right > left && bottom > top && isSafe({ width: right - left, height: bottom - top }));
        if (!isRight) expect.fail(`${JSON.stringify(raster)}: ${JSON.stringify(parts)}`);
        // Only the first is in parts at all. The other is for a page with something on it that has to be drawn at once.
        if (index > 0 || isSafe(raster)) expect(parts).toHaveLength(1);
      }
    }
  });
});
