import { isValidElement } from 'react';
import { expect, test } from 'vitest';
import { pieces } from '../src/pieces.tsx';

/** The end of the first piece and the start of the second one. */
function firstCut(text: string): string {
  const all = pieces(text);
  const parts = all.filter((part) => typeof part === 'string');
  // Between any two of them there is a mark that a row can end there.
  expect(all.map((part) => isValidElement(part) && part.type)).toEqual(all.map((_, index) => index % 2 === 1 && 'wbr'));
  expect(parts.join('')).toBe(text);
  expect(parts.length).toBeGreaterThan(3);
  expect(Math.max(...parts.map((part) => part.length))).toBeLessThan(5_100);
  return `${parts[0]!.slice(-3)}|${parts[1]!.slice(0, 3)}`;
}

test('a long text is cut where a row can end as well', () => {
  expect(firstCut('    "a",\n'.repeat(6000))).toBe('   |"a"');
  expect(firstCut('    750,\n'.repeat(6000))).toBe('   |750');
  expect(firstCut('iVBORw0KGgo=\n'.repeat(4000))).toBe('o=\n|iVB');
  expect(firstCut('{"name":"Мария Петрова"},'.repeat(2000))).toBe('ия |Пет');
  expect(firstCut('{"name":"Мария"},'.repeat(3000))).toBe('"},|{"n');
  expect(firstCut('[1,2],'.repeat(9000))).toBe('2],|[1,');
  expect(firstCut('"北京","上海",'.repeat(4000))).toMatch(/^,"[北上]\|[京海]",$/);
  expect(firstCut('كان هناك ملك عادل يحب شعبه. '.repeat(2000))).toMatch(/ \|\p{L}/u);
});

test('a text without such a place stays in one piece, as a short one does', () => {
  // No row begins with the sign that repeats the character before it.
  const long = ['iVBORw0KGgo'.repeat(5000), '"Ivan","Иван",'.repeat(4000), '0.25,-1,'.repeat(9000), '人々'.repeat(9000)];
  for (const text of [...long, 'a b '.repeat(1000), 'a']) expect(pieces(text)).toEqual([text]);
  expect(pieces('')).toEqual([]);
});

test('many megabytes without such a place are no trouble', () => {
  // A picture in a JSON file is one word as long as that.
  for (const word of ['iVBORw0KGgo', '"Ivan","Иван",', '👨‍👩‍👧']) {
    const text = word.repeat(16e6 / word.length);
    expect(pieces(text).length === 1 && pieces(text)[0] === text).toBe(true);
  }
});

test('no letter is cut in two', () => {
  // A space with an accent of its own, and a Chinese character in a rare form.
  for (const letter of [' \u0301', '\u845b\u{e0100}', '👨‍👩‍👧']) expect(pieces(letter.repeat(9000))).toEqual([letter.repeat(9000)]);
});
