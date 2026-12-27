import { emptyBox, readText, type Lang, type TextBox } from '@jackofsome/kit';
import { expect, test } from 'vitest';
import { compare } from '../src/compare.ts';
import { otherEnds, versionsOf } from '../src/files.ts';

const exact = { ignoreCase: false, ignoreSpaces: false };
const MARK = [0xef, 0xbb, 0xbf];
const utf8 = (text: string) => [...new TextEncoder().encode(text)];
const utf16 = (text: string) => [0xff, 0xfe, ...[...text].flatMap((character) => [character.charCodeAt(0) & 0xff, character.charCodeAt(0) >> 8])];

/** A box with a file in it. */
async function file(bytes: number[], lang: Lang = 'bg'): Promise<TextBox> {
  const from = new File([Uint8Array.from(bytes)], 'prices.csv');
  return { ...emptyBox, text: await readText(from, lang, { keepLineEnds: true }), from };
}
/** One that something was typed or pasted into. */
const typed = (text: string): TextBox => ({ ...emptyBox, text, edited: true });
const edited = (box: TextBox, text = box.text): TextBox => ({ ...box, text, edited: true });

const price = 'Цена;5\n';
const inOld = [0xd6, 0xe5, 0xed, 0xe0, 0x3b, 0x35, 0x0a]; // Windows-1251
const isSame = { left: price, right: price, filesDiffer: false, marked: undefined, encodings: undefined };

test.each([
  ['the same file twice', () => file(utf8(price)), () => file(utf8(price)), {}],
  ['a mark in both', () => file([...MARK, ...utf8(price)]), () => file([...MARK, ...utf8(price)]), {}],
  ['a mark in one of them', () => file([...MARK, ...utf8(price)]), () => file(utf8(price)), { filesDiffer: true, marked: 'left' }],
  ['a mark against a text that was pasted', () => typed(price), () => file([...MARK, ...utf8(price)]), { marked: 'right' }],
  // What was copied with its mark has it as the first character, and so both begin with the same.
  ['a mark against a text that was pasted with one', () => file([...MARK, ...utf8(price)]), () => typed(`\ufeff${price}`), {}],
  ['a second mark, which is in the text', () => file([...MARK, ...MARK, ...utf8(price)]), () => typed(`\ufeff${price}`), { left: `\ufeff${price}` }],
  ['a mark that was pasted against a file without one', () => file(utf8(price)), () => typed(`\ufeff${price}`), { right: `\ufeff${price}` }],
  ['another encoding', () => file(inOld), () => file(utf8(price)), { filesDiffer: true, encodings: ['Windows-1251', 'UTF-8'] }],
  ['another encoding and a mark', () => file(inOld), () => file([...MARK, ...utf8(price)]), { filesDiffer: true, marked: 'right', encodings: ['Windows-1251', 'UTF-8'] }],
  // Every file in UTF-16 has a mark. With the encoding all is said.
  ['UTF-16', () => file(utf8(price)), () => file(utf16(price)), { filesDiffer: true, encodings: ['UTF-8', 'UTF-16LE'] }],
  ['UTF-16 against a mark', () => file([...MARK, ...utf8(price)]), () => file(utf16(price)), { filesDiffer: true, encodings: ['UTF-8', 'UTF-16LE'] }],
  ['another encoding, once something was typed into a box', async () => edited(await file(inOld)), () => file(utf8(price)), { filesDiffer: true, encodings: ['Windows-1251', 'UTF-8'] }],
  ['a file against a text that was pasted', () => file(inOld), () => typed(price), {}],
  ['two texts that were typed', () => typed(price), () => typed(price), {}],
] as const)('what is not seen in the texts is known about their files: %s', async (_, left, right, found) => {
  const [one, other] = [await left(), await right()];
  expect(versionsOf(one, other)).toMatchObject({ ...isSame, ...found });
  // The same with the two in each other's place.
  const { left: ofLeft = price, right: ofRight = price, marked, encodings, filesDiffer = false } = found as Partial<ReturnType<typeof versionsOf>>;
  expect(versionsOf(other, one)).toMatchObject({
    left: ofRight, right: ofLeft, filesDiffer, marked: marked && (marked === 'left' ? 'right' : 'left'), encodings: encodings && [encodings[1], encodings[0]],
  });
});

test('of a file with nothing but plain letters nobody can tell the encoding, and it is not said that there is another one', async () => {
  const [plain, old, wide] = [await file(utf8('a;5\n')), await file(inOld), await file(utf16('a;5\n'))];
  expect(versionsOf(plain, old)).toMatchObject({ encodings: undefined, filesDiffer: true });
  expect(versionsOf(plain, wide)).toMatchObject({ encodings: ['UTF-8', 'UTF-16LE'], filesDiffer: true });
});

test('a file that was read in two ways, because the language of the page was changed in between, is not said to be in two encodings', async () => {
  const [bulgarian, greek] = [await file(inOld, 'bg'), await file(inOld, 'el')];
  expect(greek.text).not.toBe(bulgarian.text);
  expect(versionsOf(bulgarian, greek)).toMatchObject({ encodings: undefined, filesDiffer: false });
});

test('two files with the same text and other bytes in them are not called the same', async () => {
  const [cutOff, whole] = [await file(utf8('Цена 5 лв').slice(0, -1)), await file(utf8('Цена 5 л\ufffd'))];
  expect(cutOff.text).toBe(whole.text);
  expect(versionsOf(cutOff, whole)).toMatchObject({ filesDiffer: true, marked: undefined, encodings: undefined });
  // Whoever has made two texts the same in the boxes knows that the files are not.
  expect(versionsOf(await file(utf8('Цена 6')), edited(await file(utf8('Цена 5')), 'Цена 6')).filesDiffer).toBe(false);
});

/** The lines with other line ends that are named beside other differences. */
const ends = (left: string, right: string) => otherEnds(left, right, compare(left, right, exact)!.rows);

test('where something else differs too, the lines are known that end in another way', () => {
  // All of them, also the one that is only in the new version. Without it there would be a gap, as if that line were like the old ones.
  expect(ends('one\r\ntwo\r\nthree\r\n', 'one\n2\nthree\n')).toEqual([1, 2, 3]);
  expect(ends('one\ntwo\nthree\n', 'one\r\n2\r\nthree\r\n')).toEqual([1, 2, 3]);
  expect(ends('one\rtwo\rthree', 'one\r\ntwo\r\n3')).toEqual([1, 2]);
  expect(ends('one\ntwo', 'one\r\ntwo\r\nthree\r\n')).toEqual([1, 2, 3]);
  // By their numbers in the new version.
  expect(ends('one\r\ntwo\r\nthree\r\nfour\r\n', 'zero\none\nthree\r\nfour\n')).toEqual([1, 2, 4]);
  expect(ends('one\r\n\r\nthree', 'one\r\n\n3')).toEqual([2]);
});

test('where only one of the texts ends with a line end, its last line is known as well', () => {
  expect(ends('one\ntwo\nthree\n', '1\ntwo\nthree')).toEqual([3]);
  expect(ends('one\ntwo\nthree', '1\ntwo\nthree\n')).toEqual([3]);
  expect(ends('one\r\ntwo\r\nthree\r\n', '1\ntwo\nthree')).toEqual([1, 2, 3]);
  // The line that was the last one has an end now because another one follows it. That is no difference between line ends.
  expect(ends('one\ntwo', 'one\ntwo\nthree')).toEqual([]);
  expect(ends('one\ntwo\n', 'one\ntwo\nthree')).toEqual([3]);
});

test('nothing is said of line ends that are the same', () => {
  expect(ends('one\r\ntwo\r\n', 'one\r\n2\r\n')).toEqual([]);
  expect(ends('one\ntwo\n', 'one\n2\n')).toEqual([]);
  expect(ends('one\r\ntwo', 'one\r\n2')).toEqual([]);
  expect(ends('one', 'two')).toEqual([]);
  // The old version has lines that end like the new one.
  expect(ends('one\r\nthree\n', 'one\r\ntwo\nthree\n')).toEqual([]);
});

test('whoever makes all marked lines the same has the same text, unless it is said that line ends differ too', () => {
  let seed = 3;
  const random = (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % below;
  };
  const found = { said: 0, same: 0 };
  for (let round = 0; round < 5000; round++) {
    // Mostly as one program writes it: with the same line ends everywhere.
    const text = () => {
      const usual = ['\n', '\r\n', '\r'][random(3)]!;
      const lines = Array.from({ length: 1 + random(6) }, () => `the line with number ${random(9)}${random(20) === 0 ? '\n' : usual}`).join('');
      return random(4) === 0 ? lines.trimEnd() : lines;
    };
    const [left, right] = [text(), text()];
    const { rows } = compare(left, right, exact)!;
    const ofLeft: string[] = left.match(/\r\n?|\n/g) ?? [];
    // A new line gets the line end that the old version has. Without one, or with several, nobody could say which one that is.
    if (new Set(ofLeft).size !== 1) continue;
    const mended = rows.flatMap(({ left: old, right }) => (right ? right.parts.map((part) => part.text).join('') + ((old && ofLeft[old.number - 1]) ?? ofLeft[0]!) : [])).join('');
    const isSaid = otherEnds(left, right, rows).length > 0;
    expect((/[\r\n]$/.test(left) ? mended : mended.trimEnd()) === right, JSON.stringify([left, right])).toBe(!isSaid);
    found[isSaid ? 'said' : 'same']++;
  }
  for (const [what, count] of Object.entries(found)) expect(count, what).toBeGreaterThan(500);
});

test('the line ends of a long text are compared in time', () => {
  const lines = Array.from({ length: 200_000 }, (_, index) => `row ${index}`);
  const rows = compare(lines.join('\r\n'), lines.with(100, 'other').join('\n'), exact, 30_000)!.rows;
  const start = performance.now();
  expect(otherEnds(lines.join('\r\n'), lines.with(100, 'other').join('\n'), rows)).toHaveLength(199_999); // All but the last, which has none in both.
  expect(performance.now() - start).toBeLessThan(2000);
});
