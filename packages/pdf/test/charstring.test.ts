import { expect, test } from 'vitest';
import { inOnePiece } from '../src/fonts/charstring.ts';

/** Calls the first of the shared pieces. */
const CALL = [32, 10];

test('a letter gets what it shares with others put in its place', () => {
  // Its width, a piece that moves to the side, lines to the side, up and back, and the end.
  const { commands, width, box } = inOnePiece(Uint8Array.from([149, ...CALL, 159, 169, 119, 6, 14]), [Uint8Array.from([144, 22, 11])], []);
  expect([...commands]).toEqual([144, 22, 159, 169, 119, 6, 14]);
  expect([width, box]).toEqual([10, [5, 0, 25, 30]]);
});

test('a letter that is made of pieces within pieces without an end is given up', () => {
  // Each piece has the next one in it forty times, and the last one is empty.
  const pieces = Array.from({ length: 10 }, (_, index) => Uint8Array.from(Array.from({ length: index < 9 ? 40 : 0 }, () => [index + 33, 10]).flat()));
  expect(() => inOnePiece(Uint8Array.from(CALL), pieces, [])).toThrow('This letter has no end');
});
