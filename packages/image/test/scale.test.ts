import { expect, test } from 'vitest';
import { fitWithin } from '../src/scale.ts';

test('the longer side comes down to the limit and the other follows', () => {
  expect(fitWithin({ width: 4032, height: 3024 }, 1600)).toEqual({ width: 1600, height: 1200 });
  expect(fitWithin({ width: 3024, height: 4032 }, 1600)).toEqual({ width: 1200, height: 1600 });
  expect(fitWithin({ width: 1000, height: 1000 }, 333)).toEqual({ width: 333, height: 333 });
});

test('an image is never enlarged', () => {
  expect(fitWithin({ width: 800, height: 600 }, 1600)).toEqual({ width: 800, height: 600 });
  expect(fitWithin({ width: 800, height: 600 }, 800)).toEqual({ width: 800, height: 600 });
});

test('a long thin image keeps at least one pixel across', () => {
  expect(fitWithin({ width: 10_000, height: 3 }, 100)).toEqual({ width: 100, height: 1 });
});
