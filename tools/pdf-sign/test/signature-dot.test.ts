import { expect, test } from 'vitest';
import { isDot, signatureFromStrokes, type Stroke } from '../src/signature/image.ts';

/** So many points, each this far to the right of the one before it. */
const stroke = (points: number, step: number): Stroke => Array.from({ length: points }, (_, at) => ({ x: 100 + at * step, y: 60 }));

test.each<[string, Stroke, boolean]>([
  ['a click', stroke(1, 0), true],
  ['a click of a hand that is not quite still', stroke(4, 1), true],
  ['a short dash', stroke(5, 1), false],
  ['a small circle that ends where it began', [...stroke(4, 2), ...stroke(4, 2).reverse()], false],
])('whether it is a dot: %s', (_, stroke, expected) => {
  expect(isDot(stroke)).toBe(expected);
});

test('dots alone give no signature, however many there are', () => {
  expect(signatureFromStrokes([stroke(1, 0), stroke(4, 1), stroke(1, 0)], '#000000')).toBeNull();
});
