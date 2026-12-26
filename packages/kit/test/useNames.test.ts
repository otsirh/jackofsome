import { expect, test } from 'vitest';
import { shorten } from '../src/useNames.ts';

const short = (...names: string[]) => shorten(names, (count) => `${count} more`).join(', ').replaceAll('\u00a0', ' ');

test('up to five names are all said, and of more than that the first four', () => {
  expect(short('a')).toBe('a');
  expect(short('a', 'b', 'c', 'd', 'e')).toBe('a, b, c, d, e');
  expect(short('a', 'b', 'c', 'd', 'e', 'f')).toBe('a, b, c, d, 2 more');
});

test('a name that several files have is said once, and none of the files is left out of the count', () => {
  expect(short('a', 'b', 'a', 'a')).toBe('a × 3, b');
  expect(short('a', 'a', 'a', 'a', 'a', 'a', 'a')).toBe('a × 7');
  expect(short('a', 'b', 'c', 'd', 'e', 'e', 'e', 'f', 'a')).toBe('a × 2, b, c, d, 4 more');
});
