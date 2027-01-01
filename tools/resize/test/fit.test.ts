import { expect, test } from 'vitest';
import { BEST, fitBytes, FLOOR, type Render } from '../src/fit.ts';

const full = { width: 1000, height: 500 };

/** An encoder whose files grow with the pixels and with the quality, and never drop below `least`. */
function encoder(lossy: boolean, least = 0) {
  const calls: { width: number; height: number; quality: number }[] = [];
  const render: Render = async (size, quality) => {
    calls.push({ ...size, quality });
    return { size: least + Math.round(size.width * size.height * (lossy ? 0.2 + quality : 2) * 0.1) } as Blob;
  };
  return { calls, render };
}

// With this encoder the image takes 55,000 bytes at the best quality and 40,000 at the lowest.

test('an image that fits is saved once, whole and at the best quality', async () => {
  const { calls, render } = encoder(true);
  const result = await fitBytes(full, true, { hard: 60_000 }, render);
  expect(result).toEqual({ blob: { size: 55_000 }, size: full });
  expect(calls).toEqual([{ ...full, quality: BEST }]);

  expect((await fitBytes(full, true, {}, render)).blob.size).toBe(55_000);
});

test('quality gives way before the dimensions, and no further than needed', async () => {
  const { calls, render } = encoder(true);
  const result = await fitBytes(full, true, { hard: 50_000 }, render);
  expect(result.size).toEqual(full);
  expect(result.blob.size).toBeLessThanOrEqual(50_000);
  expect(result.blob.size).toBeGreaterThan(48_000);
  expect(calls.every((call) => call.width === 1000 && call.quality >= FLOOR && call.quality <= BEST)).toBe(true);
});

test('when the lowest quality is not enough the picture gets smaller, in the same proportions', async () => {
  const { calls, render } = encoder(true);
  const result = await fitBytes(full, true, { hard: 10_000 }, render);
  expect(result.size.width).toBeLessThan(1000);
  expect(result.size.width / result.size.height).toBeCloseTo(2, 1);
  expect(result.blob.size).toBeLessThanOrEqual(10_000);
  // Not smaller than it has to be either.
  expect(result.blob.size).toBeGreaterThan(8_500);
  expect(calls.length).toBeLessThan(12);
});

test('a format that keeps every pixel can only give up pixels', async () => {
  const { calls, render } = encoder(false);
  expect((await fitBytes(full, false, {}, render)).size).toEqual(full);

  const result = await fitBytes(full, false, { hard: 20_000 }, render);
  expect(result.blob.size).toBeLessThanOrEqual(20_000);
  expect(result.blob.size).toBeGreaterThan(15_000);
  expect(result.size.width).toBeLessThan(1000);
  expect(calls.length).toBeLessThan(6);
});

test('staying within the size of the original costs quality but never pixels', async () => {
  const within = await fitBytes(full, true, { soft: 45_000 }, encoder(true).render);
  expect(within.size).toEqual(full);
  expect(within.blob.size).toBeLessThanOrEqual(45_000);
  expect(within.blob.size).toBeGreaterThan(43_000);

  // Out of reach: the lowest quality is as close as it gets.
  const beyond = await fitBytes(full, true, { soft: 30_000 }, encoder(true).render);
  expect(beyond).toEqual({ blob: { size: 40_000 }, size: full });
});

test('of two limits the tighter one decides the quality, and only the firm one the size', async () => {
  const loose = await fitBytes(full, true, { hard: 500_000, soft: 30_000 }, encoder(true).render);
  expect(loose).toEqual({ blob: { size: 40_000 }, size: full });

  const tight = await fitBytes(full, true, { hard: 20_000, soft: 30_000 }, encoder(true).render);
  expect(tight.blob.size).toBeLessThanOrEqual(20_000);
  expect(tight.size.width).toBeLessThan(1000);
});

test('a limit that nothing fits ends the search instead of running forever', async () => {
  const { calls, render } = encoder(true, 700);
  const result = await fitBytes(full, true, { hard: 500 }, render);
  expect(result.size.width).toBeLessThan(20);
  expect(result.blob.size).toBeLessThan(750);
  expect(calls.length).toBeLessThan(20);
});

test('a limit holds even if every file starts with nearly as much', async () => {
  // Of a long strip a tenth less is hardly any less.
  const strip = { width: 16_000, height: 2 };
  const long = await fitBytes(strip, true, { hard: 1000 }, encoder(true, 900).render);
  expect(long.blob.size).toBeLessThanOrEqual(1000);
  expect(long.size.width).toBeGreaterThan(500);

  // And of a few pixels a tenth less may be as many.
  const few = await fitBytes({ width: 4, height: 4 }, false, { hard: 1000 }, encoder(false, 998).render);
  expect(few).toEqual({ blob: { size: 1000 }, size: { width: 3, height: 3 } });
});

test('what is in the file already is taken if it fits, and loses neither quality nor pixels', async () => {
  const { calls, render } = encoder(true);
  const own = (size: number) => async (most: number) => (size <= most ? ({ size } as Blob) : null);
  // Here it takes more bytes at the lowest quality.
  expect(await fitBytes(full, true, { hard: 39_000 }, render, own(39_000))).toEqual({ blob: { size: 39_000 }, size: full });
  expect(await fitBytes(full, true, { soft: 30_000 }, render, own(30_000))).toEqual({ blob: { size: 30_000 }, size: full });
  expect(await fitBytes(full, false, {}, encoder(false).render, own(90_000))).toEqual({ blob: { size: 90_000 }, size: full });
  expect(calls).toHaveLength(2);
});

test('it is not taken if the best version takes no more bytes than that, or if it does not fit itself', async () => {
  const { render } = encoder(true);
  const own = (size: number) => async (most: number) => (size <= most ? ({ size } as Blob) : null);
  expect((await fitBytes(full, true, { hard: 60_000 }, render, own(55_001))).blob.size).toBe(55_000);
  const { blob, size } = await fitBytes(full, true, { hard: 50_000 }, render, own(50_001));
  expect(blob.size).toBeLessThanOrEqual(50_000);
  expect(size).toEqual(full);
});
