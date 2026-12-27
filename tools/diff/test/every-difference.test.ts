import { emptyBox, lookOf, readText, type Lang, type TextBox } from '@jackofsome/kit';
import { expect, test } from 'vitest';
import { compare, type CompareOptions, type Line } from '../src/compare.ts';
import { versionsOf } from '../src/files.ts';

// Whoever compares two texts goes by what the tool says. So if they differ, at least one difference is seen or named, and if
// they are called exactly the same, they are: down to the last character, and two files down to the last byte.

let seed = 7;
const random = (below: number) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 16) % below;
};
const any = <T>(list: ArrayLike<T>): T => list[random(list.length)]!;

/** Whatever two texts can differ in without looking different, among letters and signs of all kinds. */
const PIECES = [
  'Hello', 'world', 'Банка', 'کتاب', 'می\u200cخواهم', 'नमस्ते', 'क्\u200dष', '안녕', '東京', 'ผู้เช่า', '5', '500', '.', ',', ' ', ' ', ' ', '  ',
  'a', 'а', 'e', 'é', 'e\u0301', 'ё', 'е\u0308', 'ά', '\u1f71', '한', '\u1112\u1161\u11ab', 'ﬁ', 'fi', 'Ａ', 'ｶ', 'カ', '\u212a', 'K', '\u037e', ';', '神', '\ufa19',
  '👩', '👩\u200d💻', '❤\ufe0f', '❤', '1\ufe0f\u20e3', '🇧🇬', '👍🏽', '葛\u{e0100}', '葛',
  '\u00a0', '\t', '\u2009', '\u3000', '\u2800', '\u202f', '\u0301', '\u0326', '-', '\u2011', '\u2013', "'", '\u2019',
];
const UNSEEN = [
  '\0', '\x1f', '\x7f', '\x85', '\u00ad', '\u034f', '\u061c', '\u115f', '\u1160', '\u17b4', '\u180b', '\u180e', '\u200b', '\u200c', '\u200d', '\u200e', '\u200f',
  '\u2028', '\u2029', '\u202e', '\u2060', '\u2063', '\u206f', '\u3164', '\ufe00', '\ufe0f', '\ufeff', '\uffa0', '\ufff9', '\ufffc', '\uffff', '\ud800', '\udc00',
  '\u{1bca0}', '\u{1d173}', '\u{e0001}', '\u{e0061}', '\u{e0100}', '\u{1fffe}',
];
const LINE_ENDS = ['\n', '\n', '\r\n', '\r'];

const piece = () => (random(3) === 0 ? any(UNSEEN) : any(PIECES));
const line = () => Array.from({ length: random(7) }, piece);
/** The same line with a few changes, most of them small. */
const edited = (line: string[]) => line.flatMap((old) => [[], [piece()], [old, any(UNSEEN)], [any(UNSEEN), old], [old.normalize('NFD')], [old.normalize('NFC')]][random(18)] ?? [old]);
type Text = { line: string[]; end: string }[];
const write = (text: Text) => text.map(({ line, end }, index) => line.join('') + (index === text.length - 1 && random(2) ? '' : end)).join('');

const textOf = (line: Line) => line.parts.map(({ text }) => text).join('');
const linesOf = (text: string) => text.split(/\r\n|\r|\n/);
const OPTIONS: CompareOptions[] = [{ ignoreCase: false, ignoreSpaces: false }, { ignoreCase: true, ignoreSpaces: false }, { ignoreCase: false, ignoreSpaces: true }];

test('where two texts differ, at least one difference is seen or named, and every mark is', () => {
  const found = { changed: 0, named: 0, stored: 0, ends: 0, same: 0 };
  for (let round = 0; round < 4000; round++) {
    const old: Text = Array.from({ length: 1 + random(3) }, () => ({ line: line(), end: any(LINE_ENDS) }));
    const isMixed = random(2) === 0;
    const [left, right] = [write(old), write(old.map(({ line, end }) => ({ line: random(2) ? edited(line) : line, end: isMixed ? any(LINE_ENDS) : end })))];
    for (const options of OPTIONS) {
      const { rows, inPieces } = compare(left, right, options)!;
      const said = JSON.stringify([left, right, options]);
      for (const { kind, left: one, right: other } of rows) {
        if (!one || !other) continue;
        const parts = [one, other].flatMap(({ parts }) => parts.filter(({ changed }) => changed));
        if (kind === 'same') {
          expect(parts, said).toEqual([]);
          // Nothing is seen of it in the line, so it is said above all of them.
          if (options === OPTIONS[0] && textOf(one) !== textOf(other)) expect(inPieces?.lines, said).toContain(other.number);
          continue;
        }
        found.changed++;
        expect(parts.length, said).toBeGreaterThan(0);
        // A mark has something in it to see, if only the room of a space, or it says what is there.
        expect(parts.filter(({ text, odd }) => !odd && lookOf(text) === ''), said).toEqual([]);
        const names = [one, other].flatMap(({ odd = [] }) => odd);
        if (names.length > 0) found.named++;
        // Whoever sees the same line twice is told why it is marked.
        if (lookOf(textOf(one)) === lookOf(textOf(other))) expect(names.length, said).toBeGreaterThan(0);
      }
      if (inPieces) found.stored++;
      if (rows.some(({ kind }) => kind !== 'same') || inPieces || options !== OPTIONS[0]) continue;
      // The tool says that the texts differ in their line ends only, or that they are the same. Both of it is true.
      found[left === right ? 'same' : 'ends']++;
      const [one, other] = [linesOf(left), linesOf(right)];
      expect(one.at(-1) === '' ? one.slice(0, -1) : one, said).toEqual(other.at(-1) === '' ? other.slice(0, -1) : other);
    }
  }
  // Each of the cases has come up, and often.
  for (const [what, count] of Object.entries(found)) expect(count, what).toBeGreaterThan(100);
});

const utf8 = (text: string) => [...new TextEncoder().encode(text)];
const utf16 = (text: string, isLittle: boolean) => Array.from(text, (_, index) => text.charCodeAt(index)).flatMap((unit) => (isLittle ? [unit & 0xff, unit >> 8] : [unit >> 8, unit & 0xff]));
/** Cyrillic in the encoding of old Windows, and what is the same in every encoding. */
const old = (text: string) => Array.from(text, (letter) => (letter > '\x7f' ? letter.codePointAt(0)! - 0x350 : letter.charCodeAt(0)));

test('two files are called the same only if they are, down to the last byte', async () => {
  const found = { same: 0, marked: 0, encodings: 0, onlyBytes: 0 };
  const read = async (bytes: number[], lang: Lang): Promise<TextBox> => {
    const from = new File([Uint8Array.from(bytes)], 'a.txt');
    return { ...emptyBox, text: await readText(from, lang, { keepLineEnds: true }), from };
  };
  for (let round = 0; round < 3000; round++) {
    const text = Array.from({ length: 1 + random(6) }, () => any(['Цена', 'а', 'б', ' ', '5', ';', '\n', '\r\n', 'лв'])).join('');
    /** As different programs save the same text. A few of them break a letter, or lose the last byte. */
    const save = (): number[] => [
      () => utf8(text), () => utf8(text), () => [0xef, 0xbb, 0xbf, ...utf8(text)], () => [0xef, 0xbb, 0xbf, ...utf8(`\ufeff${text}`)], () => utf8(`\ufeff${text}`),
      () => [0xff, 0xfe, ...utf16(text, true)], () => [0xfe, 0xff, ...utf16(text, false)], () => old(text),
      () => [...utf8(`Цена ${text}`), any([0xd0, 0xd1, 0xc3])], () => utf8(`Цена ${text}\ufffd`), () => [0xff, 0xfe, ...utf16(text, true), any([1, 2])],
    ][random(11)]!();
    const lang = any(['bg', 'ru', 'en'] as const);
    const [left, right] = [save(), save()];
    const [one, other] = [await read(left, lang), await read(right, lang)];
    const versions = versionsOf(one, other);
    const said = JSON.stringify([left, right, lang]);
    const areSame = left.length === right.length && left.every((byte, index) => byte === right[index]);
    if (areSame) expect(versions, said).toMatchObject({ left: one.text, right: other.text, filesDiffer: false, marked: undefined, encodings: undefined });
    if (versions.left !== versions.right) continue;
    expect(versions.filesDiffer, said).toBe(!areSame);
    found[areSame ? 'same' : versions.encodings ? 'encodings' : versions.marked ? 'marked' : 'onlyBytes']++;
  }
  for (const [what, count] of Object.entries(found)) expect(count, what).toBeGreaterThan(20);
});
