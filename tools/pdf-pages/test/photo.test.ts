import { expect, test } from 'vitest';
import { paperFor, pixelsFor } from '../src/engine/photo.ts';

type Sides = [number, number];
const [UPRIGHT, ON_ITS_SIDE]: [Sides, Sides] = [[595, 842], [842, 595]];

test.each<[string, file: Sides, kept: Sides, paper: Sides]>([
  // What is seen whole is as sharp as a sheet of A4 needs it.
  ['a photo', [4032, 3024], [2200, 1650], ON_ITS_SIDE],
  ['a photo on its side', [3024, 4032], [1650, 2200], UPRIGHT],
  ['a scan of A4', [2480, 3508], [1555, 2200], UPRIGHT],
  ['a slide', [3840, 2160], [2200, 1238], ON_ITS_SIDE],
  ['a drawing that is smaller', [400, 300], [400, 300], ON_ITS_SIDE],
  // And so is every piece of what is read piece by piece.
  ['a whole chat', [1080, 24_000], [1080, 24_000], [595, 13_228]],
  ['a receipt that was scanned very finely', [3200, 16_000], [1598, 7990], [595, 2976]],
  ['a timeline', [40_000, 2000], [31_960, 1598], [11_906, 595]],
  // Between the two it loses less than what is seen whole, and fits on the sheet all the same.
  ['the screen of a phone', [1440, 3200], [1291, 2868], UPRIGHT],
])('%s keeps as many pixels as it takes to read it', (_, [width, height], kept, paper) => {
  const sides = ({ width, height }: { width: number; height: number }) => [width, height].map(Math.round);
  expect(sides(pixelsFor({ width, height }))).toEqual(kept);
  expect(sides(paperFor({ width, height }))).toEqual(paper);
});
