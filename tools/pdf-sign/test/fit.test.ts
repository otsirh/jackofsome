import { breakLines } from '@jackofsome/kit';
import { describe, expect, test } from 'vitest';
import { ASCENT, DESCENT, fieldLineHeight, fitText, sizeToRedraw } from '../src/engine/text.ts';

/** Here every letter is half as wide as it is large. */
const halves = (line: string) => line.length / 2;
/** Both have 150 points of room across: 25 letters of 12 points, 60 of 5. In the second one five lines of 12 points have room. */
const field = { width: 153, height: 20, inset: 0, multiline: false, fontSize: 12 };
const area = { ...field, width: 156, height: 76, multiline: true };
const fit = (room: typeof field, text: string) => fitText(room, text, halves);
const sizeOf = (room: typeof field, text: string) => fit(room, text).size;
/** So many words of four letters. With their spaces, five go on a line of 25 letters. */
const words = (count: number) => Array(count).fill('абвг').join(' ');

describe('the letters of a field', () => {
  test('have the size that the form asks for as long as the text has room, and get smaller by a point at a time when it has not', () => {
    const sizes = [0, 25, 26, 27, 28, 30, 31, 33, 34, 60].map((length) => sizeOf(field, 'a'.repeat(length)));
    expect(sizes).toEqual([12, 12, 11, 11, 10, 10, 9, 9, 8, 5]);
    // The same text always gets the same size, so they are as large as before once there is room again.
    expect(sizeOf(field, 'a'.repeat(25))).toBe(12);
  });

  test('get smaller also in a field of several lines, when there are too many of them', () => {
    expect(sizeOf(area, words(25))).toBe(12);
    // Of 11 points, five words go on a line as well, and of 10 points six.
    expect(sizeOf(area, words(26))).toBe(10);
    expect(sizeOf(area, 'a\nb\nc\nd\ne')).toBe(12);
    expect(sizeOf(area, 'a\nb\nc\nd\ne\n')).toBe(10);
    // A number that is longer than a line goes on in the next one.
    expect(sizeOf(area, '0'.repeat(125))).toBe(12);
    expect(sizeOf(area, '0'.repeat(126))).toBe(11);
  });

  test('are 12 points large if the form leaves that open, 11 where there are several lines, and smaller in a low field', () => {
    expect(sizeOf({ ...field, fontSize: 0 }, 'a')).toBe(12);
    expect(sizeOf({ ...area, fontSize: 0 }, 'a')).toBe(11);
    expect(sizeOf({ ...field, fontSize: 0, height: 10 }, 'a')).toBe(6.5);
    expect(sizeOf({ ...field, fontSize: 0 }, 'a'.repeat(30))).toBe(10);
    expect(sizeOf({ ...area, fontSize: 0 }, words(100))).toBe(6);
  });

  test('do not get smaller than can be read on paper, and then it is known that the text is not whole', () => {
    expect(fit(field, 'a'.repeat(60))).toMatchObject({ size: 5, isWhole: true });
    expect(fit(field, 'a'.repeat(61))).toMatchObject({ size: 5, isWhole: false });
    // Lines of 5 points are 6 apart: eleven of them, of 60 letters each.
    expect(fit(area, '0'.repeat(660))).toMatchObject({ size: 5, isWhole: true });
    const { size, isWhole, paragraphs } = fit(area, `${'0'.repeat(660)}\nmore`);
    expect({ size, isWhole, lines: paragraphs.flat().length }).toEqual({ size: 5, isWhole: false, lines: 11 });
  });

  test('stay as small as they are in a field that is made for small letters', () => {
    expect(fit({ ...field, fontSize: 4 }, 'a'.repeat(75))).toMatchObject({ size: 4, isWhole: true });
    expect(fit({ ...field, fontSize: 4 }, 'a'.repeat(76))).toMatchObject({ size: 4, isWhole: false });
  });

  test('are as high as the field at most, frame not counted', () => {
    for (const room of [field, area]) {
      for (const [height, inset] of [[14, 0], [12, 0], [9, 0], [20, 4]] as const) {
        const size = sizeOf({ ...room, height, inset, fontSize: 14 }, 'a');
        expect(size * (ASCENT + DESCENT), `${height}, ${inset}`).toBeCloseTo(height - 2 * inset);
      }
      // Nothing can be read in a field as low as this. But its text is not too long for it.
      expect(fit({ ...room, height: 3 }, 'a')).toMatchObject({ size: 4, isWhole: true });
    }
  });
});

describe('the text', () => {
  test('keeps three points away from the edge, and gets closer to it before its letters get smaller', () => {
    expect(['a', 'a'.repeat(24), 'a'.repeat(25)].map((text) => fit(field, text).side)).toEqual([3, 3, 1.5]);
    expect(fit(area, 'a'.repeat(25)).side).toBe(3);
  });

  test('keeps a point away from a thick frame', () => {
    const framed = { ...field, inset: 3 };
    expect(['a'.repeat(24), 'a'.repeat(25)].map((text) => fit(framed, text))).toMatchObject([{ size: 12, side: 4 }, { size: 11, side: 4 }]);
    expect(fit({ ...area, inset: 3 }, 'a')).toMatchObject({ side: 4, top: 4 });
  });

  test('starts at the top if there can be several lines, and is in the middle if there is one', () => {
    expect(fit(area, 'a')).toMatchObject({ top: 3, lineHeight: 14 });
    // So it is, too, where even one line would not have three points above it.
    expect(fit({ ...area, height: 18 }, 'a')).toMatchObject({ size: 12, top: 2, lineHeight: 14 });
    expect(fit({ ...area, height: 13.5 }, 'a')).toMatchObject({ top: 0, lineHeight: 13.5 });
    const { top, lineHeight } = fit(field, 'a');
    expect(top + lineHeight / 2).toBeCloseTo(10);
  });

  test('has the lines that a text of its paragraphs is broken into', () => {
    expect(fit(area, `${words(6)}\n\n10`).paragraphs).toEqual([[words(5), words(1)], [''], ['10']]);
  });

  test('has the same lines on the screen, also in a browser that takes its letters for a little wider or narrower', () => {
    const text = 'a'.repeat(60);
    // Of the wider ones, 25 have just no room on a line.
    for (const letter of [0.5, 0.501]) {
      const { size, side, wider, paragraphs } = fitText(area, text, (line) => line.length * letter);
      const box = area.width - 2 * side + wider;
      for (const error of [-0.005, 0, 0.005]) {
        const seen = [...breakLines(text, box, (line) => line.length * letter * (1 + error) * size)];
        expect(seen, `letters of ${letter}, and ${error} more`).toEqual(paragraphs.flat());
      }
    }
  });
});

describe('Preview and Safari, which draw a field anew,', () => {
  /** What they leave empty above and below, and how many lines that are this far apart they show: measured on macOS 27. */
  const lines = (height: number, distance: number) => Math.floor((height - 2 * 3) / distance);

  test('have the lines as far apart', () => {
    const measured = { 4: 5, 5: 6, 6: 6, 7: 7, 8: 9, 9: 10, 10: 11, 11: 12, 12: 14, 13: 15, 14: 16, 16: 17, 18: 20, 20: 22, 24: 27 };
    for (const [size, distance] of Object.entries(measured)) expect(fieldLineHeight(Number(size)), size).toBe(distance);
    // They round the size first: to 6, 8, 8, 10 and 10.
    expect([5.5, 7.5, 8.3, 9.5, 10.4].map(fieldLineHeight)).toEqual([6, 9, 9, 11, 11]);
  });

  test('show every line of a text that has room, in whatever size', () => {
    for (let height = 12; height < 120; height += 0.5) {
      for (const count of [1, 2, 3, 5, 8, 13]) {
        const { size, isWhole } = fit({ ...area, height }, Array(count).fill('a').join('\n'));
        if (isWhole) expect(count, `${count} lines in ${height}`).toBeLessThanOrEqual(lines(height, fieldLineHeight(sizeToRedraw({ height, multiline: true }, size))));
        else expect(size).toBe(5);
      }
    }
  });

  // Two lines of 25 letters have room, of 11 points 27, and of 10 points 30. The second word is as long as the first, but
  // Preview ends lines in it, or next to it, where browsers do.
  test.each([
    ['a number with hyphens', '12-34', 'ab-cd', 22, 11],
    ['the quotation mark “ with what comes after it', '„б“', '„б”', 25, 10],
    ['the quotation mark « with what comes after it, as in French,', 'б«', 'б»', 25, 10],
    ['a sign with the word before it, also across a space', 'quoi ?', 'quoi x', 23, 11],
    ['a word in Korean', '가가가가가', '中中中中中', 23, 11],
  ])('keep %s in one line, so there has to be room for that', (_, kept, broken, letters, size) => {
    const sizeWith = (word: string) => sizeOf({ ...area, height: 34 }, `${'a'.repeat(20)} ${word} ${'b'.repeat(letters)}`);
    expect([kept, broken].map(sizeWith)).toEqual([size, 12]);
  });

  test('part a quotation mark that opens a word from the one before', () => {
    // Held together, "б“ c »ddd…" would be longer than a line and fill every line to its end, so three would seem to be enough.
    const text = `${'a'.repeat(21)} б“ c »${'d'.repeat(22)} ${'e'.repeat(21)}`;
    expect(sizeOf({ ...area, height: 48 }, text)).toBe(11);
  });

  test('end a line after a slash in a long address, so it can take a line more', () => {
    const sizeWith = (sign: string) => sizeOf({ ...area, height: 34 }, `${'a'.repeat(20)}${sign}${'b'.repeat(29)}`);
    expect(['/', '.'].map(sizeWith)).toEqual([10, 12]);
  });

  test('round a size up, so several lines have to have room in the larger one', () => {
    // Of 10.5 points there would be 28 letters on a line, and of 11 points there are 27.
    expect(sizeOf({ ...area, fontSize: 10.5 }, '0'.repeat(135))).toBe(10.5);
    expect(sizeOf({ ...area, fontSize: 10.5 }, '0'.repeat(136))).toBe(10);
  });

  test('cut the only line of a low field for several, unless they are told a smaller size', () => {
    expect([30, 20, 19, 18, 14, 12].map((height) => sizeToRedraw({ height, multiline: true }, 12))).toEqual([12, 12, 11, 11, 7, 6]);
    // One that is for a single line they fit in by themselves.
    expect(sizeToRedraw({ height: 12, multiline: false }, 12)).toBe(12);
  });
});
