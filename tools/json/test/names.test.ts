import { setApart } from '@jackofsome/kit';
import { expect, test } from 'vitest';
import { childPath, inList, inSentence, nameOf, shortNameOf } from '../src/names.ts';

// What nobody can see is given by its number. It could not be told apart here either.
test.each([
  ['nothing in it', '', '""'],
  ['a space at its end', 'a ', '"a "'],
  ['a space at its start', ' a', '" a"'],
  ['a line break', 'x\ny', String.raw`"x\ny"`],
  ['a tab', 'x\ty', String.raw`"x\ty"`],
  ['a space without any width', 'z\u200b', String.raw`"z\u200b"`],
  ['a space that keeps two words in one row', 'first\u00a0name', String.raw`"first\u00a0name"`],
  ['a byte order mark', '\ufeffid', String.raw`"\ufeffid"`],
  ['a mark that sets the direction', 'مبلغ\u200f', String.raw`"مبلغ\u200f"`],
  ['a mark that turns letters around', '\u202eabc', String.raw`"\u202eabc"`],
  ['a letter that is empty', 'a\u3164', String.raw`"a\u3164"`],
  ['a joiner that joins nothing', 'id\u200d', String.raw`"id\u200d"`],
  ['a joiner beside another character that is hidden', 'ид\u200b\u200dид', String.raw`"ид\u200b\u200dид"`],
  ['a wide space at its end', '氏名\u3000', String.raw`"氏名\u3000"`],
  ['half of an emoji', 'a\ud83d', String.raw`"a\ud83d"`],
  ['an invisible character with a high number', 'a\u{e0041}', String.raw`"a\udb40\udc41"`],
  ['a quotation mark at its start, as if it were written that way', '""', String.raw`"\"\""`],
])('a key with %s is called what JSON writes for it, also in a path', (_, key, name) => {
  expect(nameOf(key)).toBe(name);
  expect(childPath('list[0]', key)).toBe(`list[0][${name}]`);
  // It is still the same key.
  expect(JSON.parse(name)).toBe(key);
});

test.each([
  'id', 'first name', 'مبلغ', 'סכום 2', '2026', 'say "yes"', 'C:\\temp', 'e\u0301',
  // Here the characters that cannot be seen belong to the letters beside them: Persian, Hindi, emojis, and the wide space of Japanese.
  'می\u200cخواهم', 'क्\u200dष', '👨\u200d👩\u200d👧', '❤\ufe0f\u200d🔥', '1\ufe0f\u20e3', '氏名\u3000漢字',
  // The flag of England, and a name with a letter that Japan writes in two ways.
  '🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}', '葛\u{e0100}城',
])('a key that can be seen as it is keeps its name: %s', (key) => expect(nameOf(key)).toBe(key));

test('paths can be pasted into code', () => {
  expect(childPath(childPath(childPath('', 'users'), 0), 'first name')).toBe('users[0]["first name"]');
  expect(childPath('a', 'име')).toBe('a.име');
  expect(childPath('', 'مبلغ')).toBe('مبلغ');
  expect(childPath('a', 'שם')).toBe('a.שם');
  expect(childPath('a', 'العنوان الكامل')).toBe('a["العنوان الكامل"]');
  expect(childPath('a', 'say "yes"')).toBe(String.raw`a["say \"yes\""]`);
});

test('of a very long key only the beginning is in a sentence, and no letter is cut in two', () => {
  expect(shortNameOf('a'.repeat(100))).toBe('a'.repeat(100));
  expect(shortNameOf('a'.repeat(10_000))).toMatch(/^a{90,100}…$/);
  expect(shortNameOf('👨‍👩‍👧'.repeat(1000))).toMatch(/^(?:👨‍👩‍👧){10,}…$/u);
  expect(shortNameOf(`\u200b${'a'.repeat(10_000)}`)).toMatch(/^"\\u200ba{90,100}…"$/);
  expect(shortNameOf('')).toBe('""');
});

test('in a sentence an escape is read from the left also in an Arabic name, and no other name gets marks for that', () => {
  expect(inSentence('سطر\nسطر')).toBe(setApart('"سطر\u200e\\n\u200eسطر"'));
  for (const key of ['مبلغ', 'first name', 'x\ny', '']) expect(inSentence(key)).toBe(setApart(nameOf(key)));
});

test('of many keys only the first ones are in a sentence, and it says that there are more', () => {
  const keys = Array.from({ length: 11 }, (_, index) => `key${index}`);
  expect(inList(keys)).toBe(`${keys.slice(0, 10).map(setApart).join(', ')}, …`);
  expect(inList(keys.slice(1))).toBe(keys.slice(1).map(setApart).join(', '));
});
