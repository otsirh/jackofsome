import { expect, test } from 'vitest';
import { isDot, paintStrokes, signatureFromStrokes, type Stroke } from '../src/signature/image.ts';

/** So many points, each this far to the right of the one before it. */
const stroke = (points: number, step: number): Stroke => Array.from({ length: points }, (_, at) => ({ x: 100 + at * step, y: 60 }));

/** What is drawn for a stroke. */
function drawn(stroke: Stroke): string[] {
  const done: string[] = [];
  const context = { beginPath() {}, arc() {}, fill: () => done.push('a dot'), moveTo() {}, quadraticCurveTo() {}, lineTo() {}, stroke: () => done.push('a line') };
  paintStrokes(context as unknown as CanvasRenderingContext2D, [stroke], '#000000');
  return done;
}

test.each<[string, Stroke, boolean]>([
  ['a click', stroke(1, 0), true],
  ['a click of a hand that is not quite still', stroke(4, 1), true],
  ['a quick line, of which the page was told only the two ends', stroke(2, 30), false],
  ['a short dash', stroke(5, 1), false],
  ['a small circle that ends where it began', [...stroke(4, 2), ...stroke(4, 2).reverse()], false],
])('whether it is a dot, and drawn as one: %s', (_, stroke, expected) => {
  expect(isDot(stroke)).toBe(expected);
  expect(drawn(stroke)).toEqual([expected ? 'a dot' : 'a line']);
});

test('dots alone give no signature, however many there are', () => {
  expect(signatureFromStrokes([stroke(1, 0), stroke(4, 1), stroke(1, 0)], '#000000')).toBeNull();
});
