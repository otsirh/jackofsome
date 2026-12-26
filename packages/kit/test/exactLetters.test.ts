import { describe, expect, test } from 'vitest';
import { broughtDown, lettersOf } from '../src/exactLetters.ts';

/** How large letters come out: the browser enlarges all of them, then draws none smaller than it may, and the box is brought down. */
const comesOut = (size: number, { least, zoom }: { least: number; zoom: number }) => {
  const { fontSize, larger } = lettersOf(size, { least, zoom });
  return Math.max(least, fontSize * zoom) / larger;
};

describe('letters that show what comes out', () => {
  test('are asked for as they are where the browser changes nothing', () => {
    expect(lettersOf(12, { least: 1, zoom: 1 })).toEqual({ fontSize: 12, larger: 1 });
    expect(broughtDown(1)).toEqual({});
  });

  test('come in a larger box where the browser would draw them larger', () => {
    expect(lettersOf(12, { least: 24, zoom: 1 })).toEqual({ fontSize: 24, larger: 2 });
    expect(broughtDown(2)).toEqual({ transform: 'scale(0.5)', transformOrigin: '0 0' });
    expect(broughtDown(2, '100% 0')).toMatchObject({ transformOrigin: '100% 0' });
  });

  test.each([
    ['as it comes', { least: 1, zoom: 1 }],
    ['none below 24', { least: 24, zoom: 1 }],
    ['all half as large again', { least: 1.5, zoom: 1.5 }],
    ['both', { least: 24, zoom: 1.5 }],
  ])('come out in every size: %s', (_, drawn) => {
    for (const size of [0.5, 3, 6.6, 12, 23.9, 24, 40, 96]) expect(comesOut(size, drawn)).toBeCloseTo(size, 9);
  });
});
