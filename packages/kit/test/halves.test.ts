import { afterEach, describe, expect, test, vi } from 'vitest';
import { filesOf, read } from './code.ts';

afterEach(() => void vi.restoreAllMocks());

/** The characters as a browser reads them that finds half of one in a whole one, as Safari does up to version 17, or as any other. */
async function charactersIn({ isOld }: { isOld: boolean }) {
  vi.resetModules();
  if (isOld) {
    vi.spyOn(RegExp.prototype, 'test').mockImplementation(function (this: RegExp, text: string) {
      return this.source === String.raw`\p{Cs}` || this.exec(text) !== null;
    });
  }
  const known = { ...await import('../src/half.ts'), ...await import('../src/characters.ts') };
  vi.restoreAllMocks();
  return known;
}

describe.each([['in a browser of today', false], ['in Safari 16.4', true]])('half of a character %s', (_, isOld) => {
  test.each([
    ['the first half', 'a\ud83db', [1]],
    ['the second half', 'a\udc4db', [1]],
    ['one at either end', '\udc4da\ud83d', [0, 2]],
    ['several of the same', '\ud83d\ud83d \udc4d\udc4d', [0, 1, 3, 4]],
    ['one on either side of a whole character', '\ud83d👍\udc4d', [0, 3]],
    ['one between two whole characters', '𠮷\ud842𠮷', [2]],
    ['none in whole characters', '👍 𠮷野家 🇧🇬 👩‍💻 \u{e0041}\u{1ffff}', []],
  ])('is found only where it stands alone: %s', async (_, text, places) => {
    const { HALF } = await charactersIn({ isOld });
    expect(Array.from(text.matchAll(new RegExp(HALF, 'gu')), ({ index }) => index)).toEqual(places);
  });

  test('has nothing to show, and a whole character has', async () => {
    const { kindOf, lookOf, UNSEEN } = await charactersIn({ isOld });
    expect(lookOf('юг \ud83d👍\udc4d 𠮷野家')).toBe('юг 👍 𠮷野家');
    expect(['\ud83d', '\udc4d', '👍', '𠮷', '\u{e0041}'].map((character) => kindOf(character, ''))).toEqual(['unseen', 'unseen', null, 'Hani', 'unseen']);
    expect('a\ud83d\u200b👍\u{e0041}\udc4d'.replace(new RegExp(`${UNSEEN}+`, 'gu'), '.')).toBe('a.👍.');
  });
});

test('a browser that finds halves by itself is asked for them in one pair of brackets, which takes it the least time', async () => {
  const { orHalf } = await charactersIn({ isOld: false });
  expect(orHalf('a-f')).toBe(String.raw`[a-f\p{Cs}]`);
});

test('no pattern asks for half of a character by another name than HALF', () => {
  const half = /\\p\{(?:(?:gc|General_Category)=)?(?:Cs|Surrogate|C|Other)\}|\\u\{?d[89a-f][\da-f]{2}\b.*\/[dgimsy]*[uv]/i;
  const found = filesOf('{apps,packages,tools}/*/src/**/*.{ts,tsx}', ['packages/e2e/**']).filter((file) => file !== 'packages/kit/src/half.ts')
    // What fits anything else may leave them out by name.
    .flatMap((file) => read(file).replace(/\[\^(?:\\.|[^\]\\])*\]/g, '').split('\n').flatMap((line) => (half.test(line) ? [`${file}: ${line.trim()}`] : [])));
  expect(found, 'Safari up to version 17 finds half of a character in every whole one that takes two places, such as an emoji, and the '
    + 'whole one falls apart. HALF and orHalf() of the kit look whether the other half is there.').toEqual([]);
});
