import { expect, test } from 'vitest';
import { toSrgb } from '../src/displayP3.ts';

const turned = (...pixel: number[]) => {
  const pixels = Uint8ClampedArray.from(pixel);
  toSrgb(pixels);
  return [...pixels];
};

test('colors in Display P3 become the ones that a browser makes of them in sRGB', () => {
  // What Chromium, Firefox and WebKit draw for `color(display-p3 …)`, all three the same.
  for (const [p3, srgb] of [
    [[230, 30, 30], [251, 0, 0]], [[30, 200, 40], [0, 204, 0]], [[30, 50, 220], [23, 51, 229]], [[240, 150, 30], [255, 145, 0]],
    [[200, 120, 100], [213, 115, 95]], [[90, 160, 60], [61, 162, 39]], [[204, 102, 51], [219, 94, 31]],
  ] as const) {
    expect(turned(...p3, 255), `${p3}`).toEqual([...srgb, 255]);
  }
});

test('grays stay as they are, all 256 of them, and so does how solid a pixel is', () => {
  for (let step = 0; step < 256; step++) expect(turned(step, step, step, 255 - step)).toEqual([step, step, step, 255 - step]);
});

test('every pixel is turned, and only once', () => {
  expect(turned(240, 150, 30, 255, 30, 200, 40, 7)).toEqual([...turned(240, 150, 30, 255), ...turned(30, 200, 40, 7)]);
});
