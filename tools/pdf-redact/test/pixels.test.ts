import type { Area } from '@jackofsome/image';
import { describe, expect, test } from 'vitest';
import { common, isEmpty, mend, uncovered } from '../src/engine/pixels.ts';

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

describe('pixels that would tell something get the colour of the nearest one', () => {
  /** A picture of one letter for each pixel: `?` is one to mend, `#` one under a box, and the others are each a colour of their own. Of `seen` there may be several parts. */
  const mended = (rows: string[], ...seen: Area[]): string[] => {
    const width = rows[0]!.length;
    const parts = seen.length > 0 ? seen : [{ left: 0, top: 0, right: width, bottom: rows.length }];
    const data = new Uint8ClampedArray([...rows.join('')].flatMap((letter) => [letter.charCodeAt(0), 1, 2, 255]));
    const areas = (letter: string) => rows.flatMap((row, y) => [...row].flatMap((one, x): Area[] => (one === letter ? [{ left: x, top: y, right: x + 1, bottom: y + 1 }] : [])));
    mend(data, width, areas('?').flatMap((area) => parts.filter((seen) => !isEmpty(common(area, seen))).map((seen) => ({ area, seen }))), areas('#'));
    expect(data.filter((value, at) => at % 4 === 3 && value !== 255)).toHaveLength(0);
    const letters = String.fromCharCode(...data.filter((_, at) => at % 4 === 0)).replaceAll('\xff', ' ');
    return rows.map((_, y) => letters.slice(y * width, (y + 1) * width));
  };

  test('row by row from below at the head of a page, and from above at its foot', () => {
    expect(mended(['?????', '?????', 'abcde', 'fghij', '?????'])).toEqual(['abcde', 'abcde', 'abcde', 'fghij', 'fghij']);
  });

  test('from the side, where that is nearer', () => {
    expect(mended(['a???f', 'b???g', 'c???h', 'dxyze'])).toEqual(['aafff', 'bbygg', 'cxyzh', 'dxyze']);
  });

  test('but never that of a box, or of what lies beside the part that it belongs to', () => {
    expect(mended(['a?#?b', '??#??', 'cd#ef'])).toEqual(['aa#bb', 'cd#ef', 'cd#ef']);
    // A picture with the white of the page around it.
    expect(mended(['wwwwwww', 'w?????w', 'w?abc?w', 'w?def?w', 'w?????w', 'wwwwwww'], { left: 1, top: 1, right: 6, bottom: 5 }))
      .toEqual(['wwwwwww', 'waabccw', 'waabccw', 'wddeffw', 'wddeffw', 'wwwwwww']);
  });

  test('or that of the part next to theirs, if nothing is known of their own', () => {
    // Two gaps between the cells of a table, which are painted later. One goes on to where nothing is hidden, the other ends in it.
    expect(mended(['xx?x', 'xx?x', 'a???', 'xxxx'], { left: 0, top: 2, right: 4, bottom: 3 }, { left: 2, top: 0, right: 3, bottom: 2 })).toEqual(['xxax', 'xxax', 'aaaa', 'xxxx']);
  });

  test('and white, if there is nothing else', () => {
    expect(mended(['w?#', 'w??'], { left: 1, top: 0, right: 3, bottom: 2 })).toEqual(['w #', 'w  ']);
  });
});
