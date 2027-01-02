import { expect, test } from 'vitest';
import { compare, type Line } from '../src/compare.ts';

const exact = { ignoreCase: false, ignoreSpaces: false };

/** A line with its marks in square brackets. Those with a character in them that has a name below the line are in curly ones. */
const show = (line: Line | null) => line && line.parts.map(({ text, changed, odd }) => (odd ? `{${text}}` : changed ? `[${text}]` : text)).join('');
/** What is said below the line. */
const named = (line: Line | null) => line?.odd?.map(({ character, kind }) => `${character} ${kind}`) ?? [];

/** Expects two lines to be shown as one changed line, marked and named like this, whichever of them is the new one. */
function expectMarks([one, ...namesOfOne]: string[], [other, ...namesOfOther]: string[], options = exact) {
  const bare = (line: string) => line.replace(/[[\]{}]/g, '');
  for (const [[left, namesOfLeft], [right, namesOfRight]] of [
    [[one!, namesOfOne], [other!, namesOfOther]],
    [[other!, namesOfOther], [one!, namesOfOne]],
  ] as const) {
    const { rows } = compare(bare(left), bare(right), options)!;
    expect(rows.map((row) => [row.kind, show(row.left), named(row.left), show(row.right), named(row.right)]))
      .toEqual([['changed', left, namesOfLeft, right, namesOfRight]]);
  }
}

// Odd characters are given by number wherever a reader of this file could not tell them apart.
test.each([
  ['a Cyrillic letter', ['B{\u0430}nk account', '\u0430 Cyrl'], ['B{a}nk account', 'a Latn']],
  ['a whole word of Cyrillic letters', ['{\u0421\u041e\u0420}', '\u0421 Cyrl', '\u041e Cyrl', '\u0420 Cyrl'], ['{COP}', 'C Latn', 'O Latn', 'P Latn']],
  ['a Cyrillic letter with an accent', ['caf{\u0435\u0301}', '\u0435 Cyrl'], ['caf{é}', 'e Latn']],
  ['a Greek letter', ['C{\u03bf}ntract', '\u03bf Grek'], ['C{o}ntract', 'o Latn']],
  ['a Cyrillic letter that looks like a digit', ['Чл. {\u0417}0', '\u0417 Cyrl'], ['Чл. [3]0']],
  ['a zero-width space', ['pass{\u200b}word', '\u200b unseen'], ['password']],
  ['a soft hyphen', ['agree{\u00ad}ment', '\u00ad unseen'], ['agreement']],
  ['a mark that turns the direction', ['Total{\u200e}: 500', '\u200e unseen'], ['Total: 500']],
  ['a byte order mark at the start', ['{\ufeff}Total', '\ufeff unseen'], ['Total']],
  ['a byte order mark next to a space', ['Total: {\ufeff}500', '\ufeff unseen'], ['Total: 500']],
  ['something invisible at the end', ['Total{\u2060}', '\u2060 unseen'], ['Total']],
  ['a joiner that has nothing to join', ['Ban{k\u200d}', '\u200d unseen'], ['Ban[k]']],
  ['a space that keeps two words in one row', ['10{\u00a0}kg', '\u00a0 noBreak'], ['10[ ]kg']],
  ['one of two spaces', ['10 {\u00a0}kg', '\u00a0 noBreak'], ['10 [ ]kg']],
  ['a tab in place of a space', ['Total{\t}500', '\t tab'], ['Total[ ]500']],
  ['a tab in place of four', ['{\t}return', '\t tab'], ['[    ]return']],
  ['a space as wide as a letter', ['甲方{\u3000}乙方', '\u3000 space'], ['甲方[ ]乙方']],
  ['wide digits', ['第{１２}条', '１ wide', '２ wide'], ['第[12]条']],
  ['wide letters', ['{ＰＤＦ}ファイル', 'Ｐ wide', 'Ｄ wide', 'Ｆ wide'], ['[PDF]ファイル']],
  ['narrow letters', ['{ﾃﾞｰﾀ}', 'ﾃ narrow', 'ｰ narrow', 'ﾀ narrow'], ['[データ]']],
  ['a hyphen that keeps two words in one row', ['e{\u2011}mail', '\u2011 other'], ['e[-]mail']],
  ['two letters drawn as one', ['{\ufb01}le', '\ufb01 other'], ['[fi]le']],
  ['a sign of physics', ['5 {\u212a}', '\u212a other'], ['5 [K]']],
  ['a Romanian letter from an old keyboard', ['{\u015f}i', '\u015f other'], ['[\u0219]i']],
  ['a character as Japanese names are written with', ['{\ufa19}田', '\ufa19 other'], ['[\u795e]田']],
  ['a Japanese letter that looks like a Chinese character', ['人{\u30ed}', '\u30ed Kana'], ['人{\u53e3}', '\u53e3 Hani']],
])('lines that look the same are one line that was changed, and it says why: %s', (_, one, other) => expectMarks(one, other));

test('a space between the words of Thai that nobody sees is marked where it is', () => {
  expectMarks(['ผู้เช่า{\u200b}ต้อง{\u200b}จ่าย', '\u200b unseen'], ['ผู้เช่าต้องจ่าย']);
});

test('a space that came alone says which one it is', () => {
  expectMarks(['10{\u00a0}%', '\u00a0 noBreak'], ['10%']);
  expectMarks(['{\t}return', '\t tab'], ['return']);
  expectMarks(['10[ ]%'], ['10%']);
});

test('a line that looks empty is an empty line that was changed', () => {
  // The mark is on the line between the two others.
  const shown = (line: string) => compare(`a\n${line}\nb`, 'a\n\nb', exact)!.rows.map((row) => [row.kind, show(row.left), named(row.left), show(row.right)]);
  expect(shown('\u00a0')).toEqual([['same', 'a', [], 'a'], ['changed', '{\u00a0}', ['\u00a0 noBreak'], ''], ['same', 'b', [], 'b']]);
  expect(shown('\u200b')[1]).toEqual(['changed', '{\u200b}', ['\u200b unseen'], '']);
  expect(shown('   ')[1]).toEqual(['changed', '[   ]', [], '']);
});

test.each([
  ['words', ['Наем: [500] лв.'], ['Наем: [600] лв.']],
  ['a word in another alphabet', ['See the [contract]'], ['See the [договор]']],
  ['words with a no-break space between them, where there were none', ['Rent [500\u00a0EUR ]due'], ['Rent due']],
  ['one more tab', ['[\t\t]return'], ['[\t]return']],
  ['quotation marks', ["the [']a[']"], ['the [‘]a[’]']],
  ['a raised digit', ['5 [m²]'], ['5 [m2]']],
  ['a joiner that makes a picture', ['Hello [👨\u200d👩\u200d👧]'], ['Hello [🎉]']],
  ['a joiner that keeps Persian letters apart', ['[می\u200cخواهم]'], ['[رفتم]']],
])('an ordinary change is only marked: %s', (_, one, other) => {
  // On a line of its own a change of all the words would be another line.
  expectMarks([`${one[0]} and the rest of it`], [`${other[0]} and the rest of it`]);
});

test('what nobody can see in a word that was changed anyway is not passed over', () => {
  expectMarks(['See the [pass]{\u200b}[word]', '\u200b unseen'], ['See the [key]']);
  expectMarks(['See the [old]{\u00a0}[key]', '\u00a0 noBreak'], ['See the [new door]']);
  // Whoever sees only that an "s" was added has not seen everything.
  expectMarks(['the [B]{\u0430}[nk]', '\u0430 Cyrl'], ['the [Banks]']);
  expectMarks(['сметка в [Б]{a}[нка]', 'a Latn'], ['сметка в [Банки]']);
});

test('of two differences side by side one can be invisible and the other not', () => {
  expectMarks(['Rent:{\u00a0}[500] EUR', '\u00a0 noBreak'], ['Rent:[ 600] EUR']);
});

test('the same letters in one piece and in several are the same, and it is said where', () => {
  const inPieces = 'Cafe\u0301\nBar\nМои\u0306 краи\u0306\n\u1112\u1161\u11ab\u1100\u116e\u11a8';
  const whole = 'Café\nBar\nМой край\n한국';
  for (const [left, right] of [[inPieces, whole], [whole, inPieces]] as const) {
    const result = compare(left, right, exact)!;
    expect(result.rows.map(({ kind }) => kind)).toEqual(['same', 'same', 'same', 'same']);
    expect(result.inPieces).toEqual({ letter: 'é', lines: [1, 3, 4] });
  }
  // Each version is still shown as it is.
  expect(compare(inPieces, whole, exact)!.rows.map((row) => show(row.left)).join('\n')).toBe(inPieces);
});

test('a letter that Unicode has twice, each time in one piece, is the same letter too', () => {
  for (const [one, other, letter] of [['κ\u1f71ποιος', 'κ\u03acποιος', 'ά'], ['f\u0340', 'f\u0300', 'f\u0300']] as const) {
    for (const [left, right] of [[one, other], [other, one]] as const) {
      expect(compare(left, right, exact)).toMatchObject({ changed: 0, added: 0, removed: 0, inPieces: { letter, lines: [1] } });
    }
  }
});

test('beside another change the letters in pieces are not marked, but they are counted', () => {
  const { rows, inPieces } = compare('first\nМои\u0306 край, 5', 'first\nadded\nМой край, 6', exact)!;
  expect(rows.map((row) => [show(row.left), show(row.right)])).toEqual([['first', 'first'], [null, 'added'], ['Мои\u0306 край, [5]', 'Мой край, [6]']]);
  expect(inPieces).toEqual({ letter: 'й', lines: [3] });
});

test('nothing is said of pieces where only what is ignored differs', () => {
  expect(compare('Café  Мой', 'café мой', { ignoreCase: true, ignoreSpaces: true })).toMatchObject({ changed: 0, inPieces: null });
  expect(compare('CAFE\u0301', 'café', { ignoreCase: true, ignoreSpaces: false })).toMatchObject({ changed: 0, inPieces: { letter: 'é', lines: [1] } });
});

test('the letter that is named is as it stands in the text, without what nobody can see from behind a marked word', () => {
  const { rows, inPieces } = compare('a\0aa\u00c0\u0de0aaa\u200c', 'a\0aaA\u0300 aa\u200c', exact)!;
  expect(rows.map(({ right }) => right!.parts.map(({ text, changed }) => (changed ? '[…]' : text)).join(''))).toEqual(['a\0aaA\u0300[…]\u200c']);
  expect(inPieces).toEqual({ letter: '\u00c0', lines: [1] });
});

test('characters that Unicode merely lets stand for each other are not called the same', () => {
  // A Greek question mark in place of a semicolon stops a program, and nobody sees why.
  expectMarks(['return x{\u037e}', '\u037e other'], ['return x[;]']);
  expectMarks(['5 k{\u2126}', '\u2126 other'], ['5 k[Ω]']);
});

test('a letter of another alphabet counts also where upper and lower case do not', () => {
  const ignoring = { ignoreCase: true, ignoreSpaces: false };
  expectMarks(['BANK {\u0410}CCOUNT', '\u0410 Cyrl'], ['bank {a}ccount', 'a Latn'], ignoring);
  expect(compare('ВХОД', 'вход', ignoring)).toMatchObject({ changed: 0, added: 0, removed: 0 });
});

const contract = Array.from({ length: 300 }, (_, index) => `Член ${index}. Наемателят плаща ${index * 7} лева`);

test('a text of any length whose every line differs in what nobody sees is compared line by line', () => {
  const { rows, ...counts } = compare(contract.join('\n'), contract.join('\n').replaceAll(' ', '\u00a0'), exact)!;
  expect(counts).toEqual({ changed: 300, added: 0, removed: 0, inPieces: null });
  expect(show(rows[7]!.right)).toBe('Член{\u00a0}7.{\u00a0}Наемателят{\u00a0}плаща{\u00a0}49{\u00a0}лева');
});

test('in such a text the lines with a real change are still found, and so are those that were put in', () => {
  const odd = contract.map((line) => line.replace(' ', '\t'));
  odd[200] = odd[200]!.replace('1400', '1500');
  odd.splice(100, 0, 'Нов ред');
  const { rows, changed, added, removed } = compare(contract.join('\n'), odd.join('\n'), exact)!;
  expect([changed, added, removed]).toEqual([300, 1, 0]);
  expect(rows[100]).toMatchObject({ kind: 'added', right: { number: 101 } });
  expect(show(rows[201]!.right)).toBe('Член{\t}200. Наемателят плаща [1500] лева');
});

test('a line as long as a book is compared in time, however many of its spaces are of another kind', () => {
  const words = Array.from({ length: 60_000 }, (_, index) => `дума${index}`);
  const start = performance.now();
  // More time than there is on the page: on a busy computer it is the work that counts, not where it was broken off.
  const { rows } = compare(words.join(' '), words.join('\u00a0').replace('дума30000\u00a0', 'друга\u00a0'), exact, 30_000)!;
  expect(performance.now() - start).toBeLessThan(8000);
  expect(rows).toHaveLength(1);
  const marks = rows[0]!.right!.parts.filter(({ changed }) => changed).map(({ text }) => text);
  expect([marks.length, marks.filter((text) => text === '\u00a0').length, marks.find((text) => text !== '\u00a0')]).toEqual([60_000, 59_999, 'друга']);
  expect(named(rows[0]!.right)).toEqual(['\u00a0 noBreak']);
});

// Each of these once took minutes or more, because every character was looked for among all the others.
test.each([
  ['characters that nobody can see', `a${'\u200b'.repeat(200_000)}`, `a${'\u200c'.repeat(200_000)}`],
  ['commas below one letter', `s${'\u0326'.repeat(200_000)}`, `s${'\u0327'.repeat(200_000)}`],
  ['letters that are drawn as one, and never end together', '\ufb00'.repeat(100_000), `f${'\ufb00'.repeat(99_999)}f`],
  ['letters of three alphabets in one word', 'дума '.repeat(60_000), `${'дума '.repeat(60_000)}${'аbвgдω'.repeat(20_000)}`],
])('a line with a hundred thousand %s is compared in time', (_, left, right) => {
  const start = performance.now();
  const { rows } = compare(left, right, exact)!;
  // It takes a second, or ten on a busy computer. If each were looked for among all the others, it would be many minutes.
  expect(performance.now() - start).toBeLessThan(30_000);
  expect(rows.map(({ kind }) => kind)).toEqual(['changed']);
}, 60_000);
