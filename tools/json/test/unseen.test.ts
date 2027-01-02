import { expect, test } from 'vitest';
import { ordinarySpaces, parseJson } from '../src/parse.ts';

/** What is wrong with a text, as short as it can be said: the kind of mistake, where it is, and what is there. */
function wrong(source: string) {
  const result = parseJson(source);
  if (result.ok) return null;
  const { code, offset, found, needed } = result.problem;
  return needed === undefined ? [code, offset, found] : [code, offset, found, needed];
}

// Odd characters are given by number wherever a reader of this file could not tell them apart.
test.each([
  ['before a key', '{\u00a0"a": 1}', 1],
  ['before a value', '{"a":\u200b1}', 5],
  ['where a colon is expected', '{"a"\u00a0: 1}', 4],
  ['where a comma is expected', '[1\u00a0, 2]', 2],
  ['after a comma', '[1,\ufeff2]', 3],
  ['before the closing bracket', '[1\u3000]', 2],
  ['after the end', '{}\u200e', 2],
  ['at the start', '\u202f{}', 0],
  ['after the byte order mark that a file may have', '\ufeff\ufeff{}', 1],
  ['and nothing else', '\u00a0', 0],
  ['one that Unicode counts to the letters', '{\u3164"a": 1}', 1],
  ['one that ends a line only in other languages', '[1,\u2028 2]', 3],
  ['a control character', '[1,\u000b2]', 3],
  ['one that is stored as two', '[1,\u{e0020}2]', 3],
])('what cannot be seen is a mistake of its own: %s', (_, source, offset) => {
  expect(wrong(source)).toEqual(['odd-space', offset, String.fromCodePoint(source.codePointAt(offset)!)]);
});

test.each([
  ['a word', '[tr\u200bue]', 3, '\u200b'],
  ['a number', '[1.\u00ad5]', 3, '\u00ad'],
  ['a number, where another one could end', '[1\u200b2]', 2, '\u200b'],
  ['a number that begins at the start', '1\u2060\u200b.5', 1, '\u2060'],
])('what cannot be seen inside %s is pointed at, and not the first letter', (_, source, offset, found) => {
  expect(wrong(source)).toEqual(['unseen', offset, found]);
});

test.each([
  ['a Cyrillic letter in a word', '{"a": tru\u0435}', 9, '\u0435', 'e'],
  ['a Latin word in wide letters', '[\uff54\uff52\uff55\uff45]', 1, '\uff54', 't'],
  ['the colon of a Chinese keyboard', '{"a"\uff1a 1}', 4, '\uff1a', ':'],
  ['the comma of a Chinese keyboard', '[1\uff0c 2]', 2, '\uff0c', ','],
  ['the comma of a Japanese keyboard', '[1\u3001 2]', 2, '\u3001', ','],
  ['the comma of an Arabic keyboard', '{"a": 1\u060c "b": 2}', 7, '\u060c', ','],
  ['a wide bracket that opens', '\uff5b"a": 1}', 0, '\uff5b', '{'],
  ['a wide bracket that closes', '[1\uff3d', 2, '\uff3d', ']'],
  ['a wide bracket of an empty object', '{\uff5d', 1, '\uff5d', '}'],
  ['wide digits', '[\uff11\uff12]', 1, '\uff11', '1'],
  ['a wide digit after a plain one', '[1\uff12]', 2, '\uff12', '2'],
  ['the minus of a word processor', '[\u22125]', 1, '\u2212', '-'],
  ['a wide comma after a word that has a Cyrillic letter', '[tru\u0435\uff0c 1]', 4, '\u0435', 'e'],
])('what only looks right is pointed at, with what is needed there: %s', (_, source, offset, found, needed) => {
  expect(wrong(source)).toEqual(['look-alike', offset, found, needed]);
});

test('what looks like one word is read as one, and what is wrong with that is told as before', () => {
  expect(wrong('[true\u200bfalse]')).toEqual(['unexpected', 1, 't']);
  expect(wrong('[1\u200bx]')).toEqual(['bad-number', 1, '1']);
  // With a line between them, or a space of any kind, they are two.
  expect(wrong('[1\n2]')).toEqual(['missing-comma', 3, '2']);
  expect(wrong('[1\u200b\u00a02]')).toEqual(['odd-space', 2, '\u200b']);
});

test('what only looks like something else that would be wrong too is told as before', () => {
  expect(wrong('{"a": \u0442\u0435}')).toEqual(['unexpected', 6, '\u0442']);
  expect(wrong('{"a"\uff1b 1}')).toEqual(['missing-colon', 4, '\uff1b']);
  expect(wrong('[1 \uff12]')).toEqual(['missing-comma', 3, '\uff12']);
  expect(wrong('{\u0430: 1}')).toEqual(['unquoted-key', 1, '\u0430']);
  expect(wrong('{\uff02a\uff02: 1}')).toEqual(['single-quotes', 1, '\uff02']);
  expect(wrong('[😀]')).toEqual(['unexpected', 1, '😀']);
});

test('inside quotes all of these are letters like any other', () => {
  const source = '{"\u00a0a\u200b": "tru\u0435\uff0c\ufeff\u3000\uff1a"}';
  expect(parseJson(source)).toMatchObject({ ok: true });
  expect(ordinarySpaces(source)).toBeNull();
});

/** The text after the press that makes all spaces ordinary ones. */
function afterPress(source: string): string {
  const change = ordinarySpaces(source);
  if (!change) return source;
  return source.slice(0, change.start) + change.text + source.slice(change.end);
}

test('one press makes an ordinary space of everything that can only be meant as one', () => {
  const source = '\u202f{\n\u00a0\u00a0"name":\u00a0"Ivan",\u200b\t"list": [1,\ufeff2,\u{e0020}3]\n}\u2028';
  expect(afterPress(source)).toBe(' {\n  "name": "Ivan", \t"list": [1, 2, 3]\n} ');
  expect(parseJson(afterPress(source))).toMatchObject({ ok: true });
});

test('one press touches nothing before the first of them or after the last', () => {
  // Safari would leave out a line break at the end of what is put into the box.
  expect(ordinarySpaces('[1, \u00a0\n\u200b\n 2]')).toEqual({ start: 4, end: 7, text: ' \n ' });
  expect(ordinarySpaces('[1,\n\u{e0020}\n2]')).toEqual({ start: 4, end: 6, text: ' ' });
});

test('one press also finds it after millions of spaces', () => {
  // A browser can take so many in one go, but not one by one.
  expect(ordinarySpaces(`[1,${' '.repeat(2e7)}\u00a02]`)).toMatchObject({ text: ' ' });
});

test('one press changes nothing that is inside quotes', () => {
  const inside = '"a\u00a0b\u200b\\"\u00a0,\u00a0\\\\"';
  expect(afterPress(`{${inside}:\u00a0[${inside},\u00a0${inside}]}`)).toBe(`{${inside}: [${inside}, ${inside}]}`);
  expect(afterPress('\ufeff{\u00a0}')).toBe('\ufeff{ }');
});

test('after another mistake nobody can tell what is inside quotes, so one press goes only up to there', () => {
  expect(afterPress('[\u00a01,\u00a0"a"\u00a0"b\u00a0c",\u00a02]')).toBe('[ 1, "a" "b\u00a0c",\u00a02]');
  expect(afterPress('[\u00a0"a\u00a0\n,\u00a0"b"]')).toBe('[ "a\u00a0\n,\u00a0"b"]');
  // Nor is a word or a number cut in two that a reader takes for one.
  expect(afterPress('[\u00a0tr\u200bue,\u00a01]')).toBe('[ tr\u200bue,\u00a01]');
  expect(afterPress('[\u00a01\u200b2,\u00a03]')).toBe('[ 1\u200b2,\u00a03]');
});
