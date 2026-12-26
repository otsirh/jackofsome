import { expect, test } from 'vitest';
import { places } from '../src/places.ts';

test.each([
  ['one line', [7], '7'],
  ['lines in a row', [3, 4, 5], '3–5'],
  ['some here and some there', [1, 2, 4, 9, 10, 11], '1–2, 4, 9–11'],
  ['as many as anyone would look up', [1, 3, 5, 7, 9, 11, 13, 15, 17, 19], '1, 3, 5, 7, 9, 11, 13, 15, 17, 19'],
  ['more than that', [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21], '1, 3, 5, 7, 9, 11, 13, 15, 17, 19, …'],
])('the places of %s', (_, lines, said) => expect(places(lines)).toBe(`\u2068${said}\u2069`));
