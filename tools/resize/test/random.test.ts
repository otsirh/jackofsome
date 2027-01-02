import { drawScaled, encode, type OutputType, type Size } from '@jackofsome/image';
import { freeCanvas } from '@jackofsome/kit';
import sharp from 'sharp';
import { beforeAll, expect, vi } from 'vitest';
import { dice } from '../../../packages/image/test/files.ts';
import { drawForReal } from '../../../packages/image/test/realPage.ts';
import { any, promise, type Next } from '../../../packages/kit/test/promise.ts';
import { convert } from '../src/convert.ts';
import { BEST, fitBytes, FLOOR } from '../src/fit.ts';

beforeAll(() => {
  drawForReal();
  return () => void vi.unstubAllGlobals();
});

const { signal } = new AbortController();
const side = (next: Next) => 1 + next(any(next, [300, 300, 60, 8]));

/** A picture to begin with: smooth, with more or less grain on it, and some of it may be seen through, by halves or not at all. */
const makeUp = (next: Next) => ({
  width: side(next), height: side(next), grain: any(next, [4, 0, 40, 200]), clear: any(next, ['nothing', 'a part', 'all']), seed: next(1000),
  format: any(next, ['png', 'jpeg', 'webp', 'gif'] as const), turn: 1 + next(8), quality: 100 - next(60),
});
type Start = ReturnType<typeof makeUp>;

async function fileOf({ width, height, grain, clear, seed, format, turn, quality }: Start): Promise<File> {
  const roll = dice(seed + 1);
  const corners = Array.from({ length: 12 }, () => 20 + roll(216));
  const data = new Uint8Array(width * height * 4);
  for (let at = 0; at < data.length; at += 4) {
    const [u, v] = [((at / 4) % width) / width, Math.floor(at / 4 / width) / height];
    for (let part = 0; part < 3; part++) {
      const [a, b, c, d] = corners.slice(part * 4) as [number, number, number, number];
      data[at + part] = Math.min(255, Math.max(0, (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v + roll(grain + 1) - grain / 2));
    }
    // To the left of a slanted line, or all of it by a third.
    data[at + 3] = clear === 'all' ? 170 : clear === 'a part' && u + v < 0.8 ? 0 : 255;
  }
  const picture = sharp(data, { raw: { width, height, channels: 4 } }).withExif({ IFD0: { Orientation: String(format === 'jpeg' ? turn : 1) } });
  return new File([new Uint8Array(await picture.toFormat(format, { quality }).toBuffer())], `picture.${format}`);
}

/** The colours of a picture on white and on black paper, each of four by four parts as one. */
async function look(file: Blob): Promise<Size & { spots: number[] }> {
  const turned = await sharp(await file.arrayBuffer()).autoOrient().toBuffer();
  const papers = await Promise.all(['#fff', '#000'].map((background) => sharp(turned).flatten({ background }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true })));
  const { width, height } = papers[0]!.info;
  const spots = papers.flatMap(({ data }) => {
    const sums = Array<number>(4 * 4 * 3).fill(0);
    const counts = Array<number>(4 * 4 * 3).fill(0);
    data.forEach((value, at) => {
      const pixel = Math.floor(at / 3);
      const spot = (Math.floor((Math.floor(pixel / width) * 4) / height) * 4 + Math.floor(((pixel % width) * 4) / width)) * 3 + (at % 3);
      sums[spot]! += value;
      counts[spot]!++;
    });
    return sums.map((sum, at) => sum / counts[at]!);
  });
  return { width, height, spots };
}

promise('a picture keeps every limit, its proportions, and what it looks like, also where it can be seen through', {
  rounds: 180,
  make: (next) => ({
    ...makeUp(next), type: any(next, ['image/jpeg', 'image/png', 'image/webp'] as const satisfies OutputType[]),
    // No less than a thousand bytes can be asked for.
    maxBytes: next(3) === 0 ? null : 1000 + next(any(next, [1000, 10_000, 100_000])), maxSide: next(2) === 0 ? null : 1 + next(any(next, [300, 300, 30])),
  }),
  keep: async ({ type, maxBytes, maxSide, ...start }) => {
    const file = await fileOf(start);
    const before = await look(file);
    const { original, result, capped } = await convert(file, { type, maxBytes, maxSide }, false, signal);
    expect(original).toEqual({ width: before.width, height: before.height });
    expect(capped).toBe(false);
    const { blob, size } = result!;
    expect(blob.type).toBe(type);
    expect(blob.size).toBeLessThanOrEqual(maxBytes ?? Infinity);
    const after = await look(blob);
    expect({ width: after.width, height: after.height }).toEqual(size);
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(Math.min(maxSide ?? Infinity, Math.max(before.width, before.height)));
    // To a pixel: one scale gives both sides, and no side is less than one.
    const [least, most] = [[size.width, before.width], [size.height, before.height]].reduce(
      ([low, high], [now, then]) => [Math.max(low!, now === 1 ? 0 : (now! - 1) / then!), Math.min(high!, (now! + 1) / then!)], [0, 1 + 1e-9]);
    expect(least).toBeLessThanOrEqual(most!);
    // Where a part has only a few pixels, or there is nothing but grain, each is on its own. An edge may move by half a pixel.
    if (Math.min(size.width, size.height) < 16 || start.grain > 40) return;
    after.spots.forEach((now, at) => {
      // On black paper a JPEG is as it is on white: nothing can be seen through it.
      const then = before.spots[type === 'image/jpeg' ? at % (before.spots.length / 2) : at]!;
      expect(Math.abs(now - then), `spot ${at}`).toBeLessThan(start.clear === 'a part' ? 60 : 24);
    });
  },
});

promise('no pixel is given up before quality, and no quality that there is room for', {
  rounds: 70,
  make: (next) => ({
    ...makeUp(next), type: any(next, ['image/jpeg', 'image/webp'] as const satisfies OutputType[]),
    // So many bytes, or a byte more or less than what it takes at one of the two ends, where everything depends on that byte.
    bytes: 1000 + next(any(next, [1000, 10_000, 60_000])), near: any(next, [null, BEST, FLOOR]), off: next(3) - 1,
  }),
  keep: async ({ type, bytes, near, off, ...start }) => {
    const bitmap = await createImageBitmap(await fileOf(start));
    const full = { width: bitmap.width, height: bitmap.height };
    const tried: { size: Size; quality: number; bytes: number }[] = [];
    const render = async (size: Size, quality: number) => {
      const canvas = drawScaled(bitmap, size, '#fff');
      const blob = (await encode(canvas, type, quality))!;
      freeCanvas(canvas);
      tried.push({ size, quality, bytes: blob.size });
      return blob;
    };
    const hard = near === null ? bytes : Math.max(1000, (await render(full, near)).size + off);
    tried.length = 0;
    const { blob, size } = await fitBytes(full, true, { hard }, render);
    expect(blob.size).toBeLessThanOrEqual(hard);
    expect(tried.length).toBeLessThan(30);
    if (tried[0]!.bytes <= hard) expect(tried).toHaveLength(1);
    const isFull = size.width === full.width && size.height === full.height;
    // At the lowest quality every larger one was too heavy, and that one fits.
    const lowest = tried.filter(({ quality }) => quality === FLOOR);
    for (const one of lowest.slice(0, -1)) expect(one.bytes).toBeGreaterThan(hard);
    if (!isFull) expect(lowest[0]).toMatchObject({ size: full });
    // Nothing that was tried at this size and fitted was finer than what is handed over, and a fiftieth more would have been too much.
    const { quality } = tried.findLast((one) => one.size.width === size.width && one.size.height === size.height && one.bytes === blob.size)!;
    for (const one of tried) if (one.size.width === size.width && one.size.height === size.height && one.bytes <= hard) expect(one.quality).toBeLessThanOrEqual(quality);
    // A WebP takes a few bytes less at a higher quality now and then, and the search does not see that.
    if (quality < BEST - 0.02) expect((await render(size, quality + 0.02)).size).toBeGreaterThan(hard * 0.97);
  },
});
