import { describe, expect, test } from 'vitest';
import { fontSize } from '../src/shapes.ts';
import { sizesOf, sizingAfterCrop, sizingOf, type Sizing } from '../src/sizes.ts';

// The three sizes of a mark go by what is seen of the picture. That a mark keeps its own is in `e2e/after-crop.spec.ts`.

/** How wide a picture can be in a window on a computer, and on a phone held upright and on its side. */
const [COMPUTER, UPRIGHT, ON_ITS_SIDE] = [1240, 350, 804];
/** This much of both sides of a photo of 12 megapixels. */
const photo = (share = 1) => ({ width: 4000 * share, height: 3000 * share });
/** How high medium letters are on the screen, on that much of the photo. */
const lettersOn = (room: number, share: number, sizing: Sizing) => fontSize({ size: sizesOf(sizing)[1]! }) * Math.min(1, room / photo(share).width);

test('on a small screen medium letters can be read, however large the picture is', () => {
  for (const share of [1, 0.5, 0.05]) expect(lettersOn(UPRIGHT, share, sizingOf(photo(share), UPRIGHT))).toBeCloseTo(17);
  expect(sizesOf(sizingOf(photo(), COMPUTER))[1]).toBeCloseTo((4 * 4000) / 1200);
});

describe('after a crop', () => {
  test.each([['a computer', COMPUTER], ['a phone', UPRIGHT]])('marks are as large as on a picture of that size, on %s', (_, room) => {
    for (const share of [0.7, 0.5, 0.2, 0.05]) expect(sizingAfterCrop(photo(share), room, sizingOf(photo(), room))).toEqual(sizingOf(photo(share), room));
  });

  test('they stay as large as they were if only a little was cut off', () => {
    const before = sizingOf(photo(), COMPUTER);
    expect(sizingAfterCrop(photo(0.8), COMPUTER, before)).toEqual(before);
    expect(sizingAfterCrop({ width: 4000, height: 500 }, COMPUTER, before)).toEqual(before);
  });

  test('a little that is cut off many times counts as much as if it had been cut off at once', () => {
    let sizing = sizingOf(photo(), COMPUTER);
    for (let share = 1; share > 0.25; share *= 0.9) {
      sizing = sizingAfterCrop(photo(share), COMPUTER, sizing);
      const tooLarge = sizing.unit / sizingOf(photo(share), COMPUTER).unit;
      expect(tooLarge).toBeGreaterThanOrEqual(1);
      expect(tooLarge).toBeLessThan(4 / 3);
    }
  });

  test('it is not for the phone having been turned that they are larger or smaller', () => {
    const opened = sizingOf(photo(), UPRIGHT);
    expect(sizingAfterCrop(photo(0.9), ON_ITS_SIDE, opened)).toEqual(opened);
    expect(sizingAfterCrop(photo(0.2), ON_ITS_SIDE, opened)).toEqual(sizingAfterCrop(photo(0.2), UPRIGHT, opened));
  });

  test('on a picture that was opened with the phone on its side, letters can be read upright, and then stay so', () => {
    const cropped = sizingAfterCrop(photo(0.2), UPRIGHT, sizingOf(photo(), ON_ITS_SIDE));
    expect(lettersOn(UPRIGHT, 0.2, cropped)).toBeCloseTo(17);
    expect(sizingAfterCrop(photo(0.18), ON_ITS_SIDE, cropped)).toEqual(cropped);
  });
});
