import { expect, test } from 'vitest';
import { uncovered, type Area } from '../src/engine/pixels.ts';

const holds = ({ left, top, right, bottom }: Area, x: number, y: number) => x >= left && x < right && y >= top && y < bottom;

test('what is left of an area without the others is every pixel of it that none of them covers, once', () => {
  // The same row of numbers every time.
  let seed = 1;
  const upTo = (most: number) => (seed = (seed * 48271) % 2147483647) % (most + 1);
  const area = (): Area => {
    const [left, top] = [upTo(7), upTo(7)];
    return { left, top, right: left + 1 + upTo(7 - left), bottom: top + 1 + upTo(7 - top) };
  };
  for (let round = 0; round < 2000; round++) {
    const [whole, others] = [area(), Array.from({ length: upTo(4) }, area)];
    const pieces = uncovered(whole, others);
    for (let y = 0; y < 9; y++) {
      for (let x = 0; x < 9; x++) {
        const count = pieces.filter((piece) => holds(piece, x, y)).length;
        const isLeft = holds(whole, x, y) && !others.some((other) => holds(other, x, y));
        if (count !== (isLeft ? 1 : 0)) expect.fail(`${x}, ${y} is in ${count} pieces of ${JSON.stringify(whole)} without ${JSON.stringify(others)}`);
      }
    }
  }
});
