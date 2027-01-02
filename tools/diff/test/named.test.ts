import { BLANK, lookOf, UNSEEN } from '@jackofsome/kit';
import { afterEach, expect, test, vi } from 'vitest';
import { compare, type CompareOptions, type Line, type Row } from '../src/compare.ts';

const exact = { ignoreCase: false, ignoreSpaces: false };

const IS_UNSEEN = new RegExp(`^${UNSEEN}$`, 'u');
const IS_ODD = new RegExp(`^(?:${UNSEEN}|[${BLANK}])$`, 'u');
/** Every character that has nothing to show or is as empty as a space, but the two that end a line. */
const ALL = Array.from({ length: 0x110000 }, (_, code) => String.fromCodePoint(code)).filter((character) => IS_ODD.test(character) && !/[\n\r]/.test(character));
const without = (alike: RegExp) => ALL.filter((character, index) => !alike.test(character) || index % 50 === 0);
/** Thousands of them are halves of characters or stand for none, and one is like the next. A few of these are enough. */
const SOME = without(/[\p{Cs}\p{Cn}]/u);
/** Also without most of those that choose between the forms of a character, or stand behind a flag. */
const FEW = without(/[\p{Cs}\p{Cn}\p{VS}\u{e0000}-\u{e007f}]/u);

/** Where such a character can stand: the stroke is the place. */
const PLACES = [
  'He|llo big world', 'Hello| world', 'Hello |world', 'Hello world|.', '|Hello world', 'Hello world|', 'caf\u00e9| au lait', 'cafe\u0301| au lait', 'cafe|\u0301 au lait',
  'Здра|вей широк свят', 'Здравей| свят', 'Здравей |свят', 'Здравей свят|.', '|Здравей свят', 'Здравей свят|', 'мой| край', 'мои\u0306| край',
  'کت|اب خوب من', 'کتاب| من', 'کتاب |من', 'کتاب من|.', '|کتاب من', 'کتاب من|', 'كِ|تاب جديد هنا',
  'नम|स्ते मेरी दुनिया', 'नमस्|ते मेरी दुनिया', 'नमस्ते| दुनिया', 'नमस्ते |दुनिया', 'नमस्ते दुनिया|।', '|नमस्ते दुनिया', 'नमस्ते दुनिया|',
  '안|녕 우리 세상', '안녕| 세상', '안녕 |세상', '안녕 세상|.', '|안녕 세상', '안녕 세상|', '\u1112\u1161\u11ab| 국',
  '東京|都 渋谷区', '東京都|', 'ผู้|เช่าต้องจ่าย', '👩|💻', 'Total: 5|00 EUR', '|', ' | ',
];

/**
 * The row of each place, with one text put there in the old version and another one in the new. The lines between them are the
 * same, so each stands alone. Null if the two are not taken for one line that was changed.
 */
function rowsOf(one: string, other: string, options: CompareOptions = exact): (Row | null)[] {
  const all = (put: string) => PLACES.map((place, index) => `${place.replace('|', put)}\n= ${index} =`).join('\n');
  const found: Row[][] = PLACES.map(() => []);
  let place = 0;
  for (const row of compare(all(one), all(other), options)!.rows) {
    if (row.left && textOf(row.left) === `= ${place} =`) place++;
    else found[place]!.push(row);
  }
  expect(place).toBe(PLACES.length);
  return found.map((rows) => (rows.length === 1 ? rows[0]! : null));
}

const textOf = (line: Line) => line.parts.map(({ text }) => text).join('');
const sidesOf = ({ left, right }: Row): Line[] => [left, right].filter((line) => line !== null);
const names = (line: Line | null | undefined) => line?.odd?.map(({ character }) => character) ?? [];
/** Marks with nothing in them to see, and no word about what is there. */
const silent = (row: Row) => sidesOf(row).flatMap(({ parts }) => parts.filter(({ text, changed, odd }) => changed && !odd && lookOf(text) === ''));
/** Whether the line says that this character is in it. What is only empty is seen as well as an ordinary space. */
const isToldIn = (line: Line | null | undefined, character: string) =>
  names(line).includes(character) || (!IS_UNSEEN.test(character) && line?.parts.some(({ text, changed }) => changed && text.includes(character)));

const show = (text: string) => Array.from(text, (character) => `U+${character.codePointAt(0)!.toString(16)}`).join(' ');

test('there are characters to check', () => {
  for (const [list, least] of [[ALL, 6000], [SOME, 500], [FEW, 150]] as const) expect(list.length).toBeGreaterThan(least);
});

test('whatever nobody can see is called by its name where it is the only difference, wherever it stands', () => {
  const unnamed: string[] = [];
  for (const character of SOME) {
    for (const [one, other] of [[character, ''], ['', character]] as const) {
      for (const [index, row] of rowsOf(one, other).entries()) {
        const [line, bare] = one ? [row?.left, row?.right] : [row?.right, row?.left];
        const isTold = row?.kind === 'changed' && isToldIn(line, character) && names(bare).length === 0 && silent(row).length === 0;
        if (!isTold) unnamed.push(`${show(character)} in ${PLACES[index]}`);
      }
    }
  }
  expect(unnamed).toEqual([]);
});

test('where one of them stands in the place of another, both are called by their names', () => {
  const unnamed: string[] = [];
  for (const [index, character] of FEW.entries()) {
    for (const other of new Set([FEW[(index + 1) % FEW.length]!, '\u200c', '\u200d', '\u00a0', ' '])) {
      if (character === other) continue;
      for (const [place, row] of rowsOf(character, other).entries()) {
        const isTold = row?.kind === 'changed' && isToldIn(row.left, character) && isToldIn(row.right, other) && silent(row).length === 0;
        if (!isTold) unnamed.push(`${show(character)} and ${show(other)} in ${PLACES[place]}`);
      }
    }
  }
  expect(unnamed).toEqual([]);
});

test('it is named as well where something else does not count, and only what does not count is left out', () => {
  for (const options of [{ ignoreCase: true, ignoreSpaces: false }, { ignoreCase: false, ignoreSpaces: true }, { ignoreCase: true, ignoreSpaces: true }]) {
    const wrong = FEW.flatMap((character) => {
      const isLeftOut = options.ignoreSpaces && /[\s\u200b]/.test(character);
      return rowsOf('', character, options).flatMap((row, index) => {
        // An accent that has only a space to stand on is another sight than one on its letter.
        if (isLeftOut && PLACES[index]!.includes('|\u0301')) return [];
        const isRight = isLeftOut ? row?.kind === 'same' : row?.kind === 'changed' && isToldIn(row.right, character) && silent(row).length === 0;
        return isRight ? [] : [`${show(character)} in ${PLACES[index]}`];
      });
    });
    expect(wrong).toEqual([]);
  }
});

test.each([
  ['one of them twice', 'Hello\u200d world', 'Hello\u200d\u200d world', ['\u200d'], ['\u200d']],
  ['the same two in another order', 'Hello\u200d\ufe0f world', 'Hello\ufe0f\u200d world', ['\u200d', '\ufe0f'], ['\ufe0f', '\u200d']],
  ['one of them before an accent and after it', 'cafe\u200d\u0301', 'cafe\u0301\u200d', ['\u200d'], ['\u200d']],
  ['several of them after one letter', 'Hello\u200c\u200d\u034f world', 'Hello world', ['\u200c', '\u200d', '\u034f'], []],
  ['several of them on their own', '\u200b\u200d\ufe0f', '', ['\u200b', '\u200d', '\ufe0f'], []],
  ['one at the end of a word that was changed, too', 'Say hello\u200c now', 'Say goodbye now', ['\u200c'], []],
  ['one after spaces that came with it', 'Hello  \u200cworld', 'Hello world', ['\u200c'], []],
  ['one on a letter and in a word that was changed', 'Say hello\u200d now', 'Say goodbye now', ['\u200d'], []],
  // In Persian and in Hindi it belongs there. But a reader sees a narrow space on one side and a wide one on the other, if that.
  ['a joiner against a space', 'او می\u200cخواهد برود', 'او می خواهد برود', ['\u200c'], []],
  ['one of two joiners against a space', 'او نمی\u200cخواسته\u200cاند از خانه برود', 'او نمی خواسته\u200cاند از خانه برود', ['\u200c'], []],
  ['a joiner of Hindi against a space', 'यह क्\u200dष मेरा है', 'यह क् ष मेरा है', ['\u200d'], []],
])('each of them is named: %s', (_, one, other, namesOfOne, namesOfOther) => {
  const [row, turned] = [compare(`${one}\nend`, `${other}\nend`, exact)!.rows[0]!, compare(`${other}\nend`, `${one}\nend`, exact)!.rows[0]!];
  expect([names(row.left), names(row.right)]).toEqual([namesOfOne, namesOfOther]);
  expect([names(turned.right), names(turned.left)]).toEqual([namesOfOne, namesOfOther]);
});

test.each([
  ['the joiner in a Persian word', 'او می\u200cخواهد برود', 'او رفت برود'],
  ['the joiners of Hindi', 'यह क्\u200dष है', 'यह फल है'],
  ['a letter of Hindi that is kept apart', 'यह क्\u200cष है', 'यह फल है'],
  ['a family', 'Hello 👨\u200d👩\u200d👧 there', 'Hello 🎉 there'],
  ['a heart in red', 'Hello ❤\ufe0f there', 'Hello 🎉 there'],
  ['a rainbow flag', 'Hello 🏳\ufe0f\u200d🌈 there', 'Hello 🎉 there'],
  ['a figure on a key', 'Press 1\ufe0f\u20e3 now', 'Press it now'],
  ['the flag of England', 'Hello \u{1f3f4}\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f} there', 'Hello 🎉 there'],
  ['the form of a Chinese character', '明日は葛\u{e0100}城市に行きます', '明日は奈良市に行きます'],
])('what belongs to a word or a picture is not named where that is another one: %s', (_, one, other) => {
  for (const row of [compare(one, other, exact)!.rows[0]!, compare(other, one, exact)!.rows[0]!]) {
    expect(row.kind).toBe('changed');
    expect(sidesOf(row).flatMap(names)).toEqual([]);
    expect(sidesOf(row).some(({ parts }) => parts.some(({ changed, text }) => changed && lookOf(text) !== ''))).toBe(true);
  }
});

test('more of them than belong to a picture or a letter are named: a text can be hidden in them', () => {
  const hidden = '\u{e0100}\u{e0101}\u{e0102}';
  expect(names(compare(`Hello 😀\ufe0f${hidden} there`, 'Hello 🎉 there', exact)!.rows[0]!.left)).toEqual(Array.from(hidden));
  expect(names(compare(`او کتاب\u{e0068}\u{e0069} را`, 'او خانه را', exact)!.rows[0]!.left)).toEqual(['\u{e0068}', '\u{e0069}']);
});

afterEach(() => vi.restoreAllMocks());

test('a mark says what is there also where the time for finding it runs out', () => {
  const [left, right] = ['same\n\u200c\nHello\u200c world\nend', 'same\n\nHello world\nend'];
  const kinds = new Set<string>();
  // The clock is asked only now and then. After each of these questions it is too late.
  for (let inTime = 0; inTime < 12; inTime++) {
    let asked = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (asked++ < inTime ? 0 : 1e6));
    const result = compare(left, right, exact);
    for (const row of result?.rows ?? []) {
      kinds.add(row.kind);
      if (row.kind === 'changed') expect(silent(row)).toEqual([]);
    }
  }
  expect(kinds).toContain('changed');
});
