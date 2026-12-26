import { afterEach, expect, test, vi } from 'vitest';
import { beginning } from '../src/beginning.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const LENGTH = 5000;

test('a text that has room is shown to its end', () => {
  expect(beginning('', LENGTH)).toBe('');
  expect(beginning('7'.repeat(LENGTH), LENGTH)).toBe('7'.repeat(LENGTH));
  expect(beginning('7'.repeat(LENGTH + 1), LENGTH)).toMatch(/^7{4900,4999}$/);
});

test('the beginning ends with a line, or else after a space or a comma', () => {
  expect(beginning('  "name": "Maria Petrova",\n'.repeat(300), LENGTH)).toMatch(/Petrova",\n$/);
  expect(beginning('{"име":"Мария"},'.repeat(500), LENGTH)).toMatch(/"},$/);
  expect(beginning('الإيجار '.repeat(1000), LENGTH)).toMatch(/ $/);
  // The line end is so far back that nearly nothing of this line would be shown.
  expect(beginning(`{\n"image": "${'A'.repeat(2 * LENGTH)}`, LENGTH).length).toBeGreaterThan(LENGTH - 10);
  expect(beginning('\n'.repeat(LENGTH), 100)).toBe('\n'.repeat(99));
});

const ODD = {
  'a letter with its accent apart': 'e\u0301',
  'an emoji': '😀',
  'an emoji made of several': '👨‍👩‍👧',
  'a skin tone': '👍🏽',
  'a flag': '🇧🇬',
  'a syllable in Hindi': 'क्षि',
  'a syllable in Korean, letter by letter': '\u1112\u1161\u11ab',
  'a space with an accent of its own': ' \u0301',
  'a Chinese character in a rare form': '\u845b\u{e0100}',
};

test.each(Object.entries(ODD))('%s is never cut in two', (_, letter) => {
  // Each time another part of the letter stands where the beginning would end.
  for (let before = 0; before < letter.length; before++) {
    const start = beginning('7'.repeat(LENGTH - 200 + before) + letter.repeat(200), LENGTH);
    expect((start.length - LENGTH + 200 - before) % letter.length).toBe(0);
    expect(start.length).toBeGreaterThan(LENGTH - 50);
  }
});

test('the beginning always ends between two letters, whatever is in the text', () => {
  const some = ['{"a":', '1', ', ', ',', ' ', '\n', '\\n', '"', 'дума', 'كلمة', '名字', ...Object.values(ODD), '\u0301', '\u200d', '\ud83d', '\ude00', '\u0600'];
  // The same texts on every run.
  let seed = 1;
  const next = (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % below;
  };
  const segmenter = new Intl.Segmenter();
  for (let round = 0; round < 200; round++) {
    // With so few kinds of them there are long stretches without a line end, or without a space or a comma. The digit is there
    // because some of them, one after the other, are all one letter.
    const few = Array.from({ length: 1 + next(4) }, () => some[next(some.length)]!);
    const text = Array.from({ length: 60 }, () => `${Array.from({ length: 100 }, () => few[next(few.length)]).join('')}7`).join('');
    const start = beginning(text, LENGTH);
    expect(text.startsWith(start)).toBe(true);
    const { length } = start;
    expect(segmenter.segment(text).containing(length)?.index, JSON.stringify(text.slice(length - 20, length + 20))).toBe(length);
  }
});

test('of a letter that is longer than any letter something is shown all the same', () => {
  expect(beginning(`a${'\u0301'.repeat(3 * LENGTH)}`, LENGTH)).toMatch(/^a\u0301+$/);
});

test('a browser without a Segmenter does not cut an accent or half an emoji off either', async () => {
  vi.stubGlobal('Intl', Object.create(Intl, { Segmenter: { value: undefined } }));
  vi.resetModules();
  const { beginning } = await import('../src/beginning.ts');
  for (const letter of ['e\u0301', '😀']) {
    for (const before of ['', '7']) expect((beginning(before + letter.repeat(LENGTH), LENGTH).length - before.length) % 2).toBe(0);
  }
});
