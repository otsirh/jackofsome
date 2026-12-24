// @ts-expect-error The decoders come without types.
import { JpegImage } from 'pdfjs-dist/legacy/image_decoders/pdf.image_decoders.mjs';
import { expect, test } from 'vitest';
import { encodeGray } from '../src/engine/gray.ts';

/** The samples that a PDF reader gets out of a JPEG. */
function decode(jpeg: Uint8Array): { width: number; height: number; components: number; samples: Uint8Array } {
  const image = new JpegImage();
  image.parse(jpeg);
  const { width, height, numComponents: components } = image;
  return { width, height, components, samples: image.getData({ width, height, forceRGB: false, isSourcePDF: true }) };
}

const apart = (a: Uint8Array, b: Uint8Array) => a.reduce((sum, value, index) => sum + Math.abs(value - b[index]!), 0) / a.length;

/** A slope with some grain, at a size that does not divide into blocks of eight. */
const [WIDTH, HEIGHT] = [70, 45];
const slope = new Uint8Array(WIDTH * HEIGHT).map((_, at) => 40 + (at % WIDTH) * 2 + Math.floor(at / WIDTH) * 2 + ((at * 7) % 5));

test('a grey picture comes back from its JPEG as it went in, give or take what the quality allows', () => {
  const fine = decode(encodeGray(slope, WIDTH, HEIGHT, 0.9));
  expect(fine).toMatchObject({ width: WIDTH, height: HEIGHT, components: 1 });
  expect(fine.samples.length).toBe(slope.length);
  expect(apart(fine.samples, slope)).toBeLessThan(1);

  const rough = decode(encodeGray(slope, WIDTH, HEIGHT, 0.3));
  expect(apart(rough.samples, slope)).toBeGreaterThan(apart(fine.samples, slope));
  expect(apart(rough.samples, slope)).toBeLessThan(6);
});

test('lower quality takes fewer bytes', () => {
  const sizes = [0.9, 0.75, 0.6, 0.3].map((quality) => encodeGray(slope, WIDTH, HEIGHT, quality).length);
  expect(sizes).toEqual([...new Set(sizes)].sort((a, b) => b - a));
});

test('flat white and flat black stay flat, also past the edges of the last blocks', () => {
  for (const shade of [0, 255]) {
    const { samples } = decode(encodeGray(new Uint8Array(13 * 9).fill(shade), 13, 9, 0.6));
    expect([...new Set(samples)]).toEqual([shade]);
  }
});

test('every byte of noise survives the packing of bits', () => {
  // Noise uses the long codes and the runs of zeros that a smooth picture never reaches.
  let seed = 7;
  const noise = new Uint8Array(64 * 64).map(() => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 24);
  expect(apart(decode(encodeGray(noise, 64, 64, 1)).samples, noise)).toBeLessThan(1);
  expect(apart(decode(encodeGray(noise, 64, 64, 0.05)).samples, noise)).toBeLessThan(90);
});

test('a picture of a single dot is a picture too', () => {
  const dot = decode(encodeGray(new Uint8Array([200]), 1, 1, 0.9));
  expect([dot.width, dot.height, ...dot.samples]).toEqual([1, 1, 200]);
});
