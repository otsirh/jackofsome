import { expect, test } from 'vitest';
import { inRuns } from '../src/usePageNumbers.ts';

test('pages are said as people count them, in order and once each', () => {
  expect(inRuns([2])).toEqual(['3']);
  expect(inRuns([6, 1, 1])).toEqual(['2', '7']);
});

test('of three or more in a row only the first and the last are said', () => {
  expect(inRuns([1, 2])).toEqual(['2', '3']);
  expect(inRuns([1, 2, 3])).toEqual(['2–4']);
  expect(inRuns([0, 4, 5, 6, 9, 10, 12])).toEqual(['1', '5–7', '10', '11', '13']);
  expect(inRuns(Array.from({ length: 300 }, (_, page) => page))).toEqual(['1–300']);
});
