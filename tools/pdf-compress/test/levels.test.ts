import { expect, test } from 'vitest';
import { BEST, COARSEST, densityOf, FINEST, FLOOR, levels, sizeAt } from '../src/engine/levels.ts';
import type { Picture } from '../src/engine/pictures.ts';

const sized = (width: number, height: number) => ({ width, height }) as Picture;

test('quality gives way first, and only then the pixels', () => {
  const all = levels(1200);
  expect(all[0]).toEqual({ density: FINEST, quality: BEST });
  expect(all.at(-1)).toEqual({ density: COARSEST, quality: FLOOR });

  const turn = all.findIndex((level) => level.density < FINEST);
  expect(all.slice(0, turn).map((level) => level.quality)).toEqual([0.9, 0.825, 0.75, 0.675, 0.6].map((quality) => expect.closeTo(quality, 6)));
  expect(all.slice(turn).every((level) => level.quality === FLOOR)).toBe(true);
  const densities = all.slice(turn - 1).map((level) => level.density);
  expect(densities).toEqual([...densities].sort((a, b) => b - a));
  // No step takes more than a quarter of the pixels, so the limit is never overshot by much.
  for (let at = 1; at < densities.length - 1; at++) expect((densities[at]! / densities[at - 1]!) ** 2).toBeGreaterThan(0.75);
  expect(all.length).toBeLessThan(25);
});

test('the levels start where the sharpest picture is, not above it', () => {
  expect(levels(150)[0]).toEqual({ density: 150, quality: BEST });
  expect(levels(150).at(-1)).toEqual({ density: COARSEST, quality: FLOOR });
  // Pictures that are coarse already lose no more pixels.
  expect(levels(60).map((level) => level.density)).toEqual([60, 60, 60, 60, 60]);
  expect(levels(60).at(-1)!.quality).toBeCloseTo(FLOOR);
});

test('a picture is as dense as its pixels are to the inches it is shown at', () => {
  expect(densityOf(sized(2480, 3508), { width: 8.27, height: 11.69 })).toBeCloseTo(300, 0);
  expect(densityOf(sized(4000, 3000), { width: 4, height: 3 })).toBe(1000);
  // Stretched one way, it is as coarse as its coarser side.
  expect(densityOf(sized(1000, 1000), { width: 10, height: 2 })).toBe(100);
});

test('a picture that is shown nowhere known is taken to fill a sheet', () => {
  expect(densityOf(sized(2480, 3508), undefined)).toBeCloseTo(300, 0);
  expect(densityOf(sized(3508, 2480), undefined)).toBeCloseTo(300, 0);
  expect(densityOf(sized(595, 842), { width: 0, height: 0 })).toBeCloseTo(72, 0);
});

test('a picture loses pixels down to the density asked for, and never gains any', () => {
  const scan = sized(2480, 3508);
  expect(sizeAt(scan, 300, 150)).toEqual({ width: 1240, height: 1754 });
  expect(sizeAt(scan, 300, 300)).toEqual({ width: 2480, height: 3508 });
  expect(sizeAt(scan, 300, 600)).toEqual({ width: 2480, height: 3508 });
  expect(sizeAt(sized(3, 2000), 3000, 1)).toEqual({ width: 1, height: 1 });
  expect(sizeAt({ ...scan, rigid: true }, 300, 150)).toEqual({ width: 2480, height: 3508 });
});

test('a side longer than a JPEG can have gets as long as it may, and the other one stays', () => {
  const log = sized(1700, 80_000);
  expect(sizeAt(log, 200, 200)).toEqual({ width: 1700, height: 65_500 });
  expect(sizeAt(log, 200, 100)).toEqual({ width: 850, height: 40_000 });
});
