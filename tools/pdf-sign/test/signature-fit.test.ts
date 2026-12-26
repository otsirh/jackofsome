import { expect, test } from 'vitest';
import { fit } from '../src/signature/fit.ts';
import type { Stroke } from '../src/signature/image.ts';

/** A signature that takes up this much of the pad, in several strokes. */
const signature = (left: number, top: number, right: number, bottom: number): Stroke[] => [
  [{ x: left, y: bottom }, { x: (left + right) / 2, y: top }],
  [{ x: right, y: (top + bottom) / 2 }],
];

/** Where the signature is on a pad of this size, and how large it is there. */
function shown(strokes: Stroke[], width: number, height: number) {
  const { scale, x, y } = fit(strokes, width, height);
  const points = strokes.flat().map((point) => ({ x: point.x * scale + x, y: point.y * scale + y }));
  const [across, down] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return { scale, left: Math.min(...across), right: Math.max(...across), top: Math.min(...down), bottom: Math.max(...down) };
}

test('what is on the pad stays where it was drawn', () => {
  for (const strokes of [[], signature(2, 2, 306, 196), signature(40, 60, 240, 120)]) {
    expect(fit(strokes, 308, 198)).toEqual({ scale: 1, x: 0, y: 0 });
    // There is more room than before.
    expect(fit(strokes, 516, 198)).toEqual({ scale: 1, x: 0, y: 0 });
  }
});

test('what does not fit gets smaller in proportion until all of it is on the pad', () => {
  for (const [strokes, width, height] of [
    [signature(20, 30, 500, 150), 308, 198],
    [signature(0, 0, 516, 198), 308, 198],
    [signature(20, 30, 500, 230), 516, 198],
    [signature(-30, -40, 500, 230), 200, 100],
    // A long line, straight across.
    [signature(5, 150, 511, 150), 308, 198],
  ] as const) {
    const { scale, left, right, top, bottom } = shown(strokes, width, height);
    expect(scale).toBeLessThan(1);
    // Not smaller than it has to be: it fills the pad in one of the two directions, and there is room at its ends to go on.
    expect(Math.min(left, width - right, top, height - bottom)).toBeGreaterThan(8);
    expect(Math.min(left + width - right, top + height - bottom)).toBeLessThan(40);
  }
});

test('what would fit is moved, and keeps its size', () => {
  // On a pad of another size, something may have been added on any side of what was there.
  for (const strokes of [signature(400, 60, 500, 120), signature(-40, 60, 60, 120), signature(40, 150, 140, 210), signature(40, -20, 140, 40)]) {
    const { scale, left, right, top, bottom } = shown(strokes, 308, 198);
    expect(scale).toBe(1);
    expect(Math.min(left, 308 - right, top, 198 - bottom)).toBeGreaterThan(8);
  }
});

test('a line at the very edge has its whole thickness on the pad too', () => {
  for (const strokes of [signature(1, 60, 100, 120), signature(200, 60, 307, 120), signature(40, 1, 140, 60), signature(40, 100, 140, 197)]) {
    const { scale, left, right, top, bottom } = shown(strokes, 308, 198);
    expect(scale).toBe(1);
    expect(Math.min(left, 308 - right, top, 198 - bottom)).toBeGreaterThan(8);
  }
});

test('what gets smaller stays on the line to sign on', () => {
  // It is drawn 48 pixels above the lower edge.
  const { bottom } = shown(signature(20, 30, 500, 150), 308, 198);
  expect(Math.abs(bottom - 150)).toBeLessThan(1);
});
