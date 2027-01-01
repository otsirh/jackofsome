import { dirname, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { LANGS } from '../src/i18n.ts';
import { filesOf, ROOT } from './code.ts';

const folders = filesOf('{apps,packages,tools}/*/src/locales/en.ts').map((file) => dirname(file));

type Fill = (texts: (...args: unknown[]) => unknown) => string[];
/** With numbers and names that must show up in the result. */
const withValues: Fill = (texts) => {
  const args = Array.from({ length: texts.length }, (_, index) => index + 2);
  return [1, 2, 3, 5, 11, 21, 100].map((extra) => String(texts(...args.map((arg) => arg * 1000 + extra))));
};

/** Every text by its path. */
function flatten(value: unknown, fill = withValues, path = ''): Map<string, string[]> {
  if (typeof value === 'string') return new Map([[path, [value]]]);
  if (typeof value === 'function') return new Map([[path, fill(value as Parameters<Fill>[0])]]);
  return new Map(Object.entries(value as object).flatMap(([key, child]) => [...flatten(child, fill, `${path}/${key}`)]));
}
const numbers = (texts: string[]) => texts.map((text) => (text.replaceAll(/[\s.,\u00a0\u202f]/g, '').match(/\d{4,}/g) ?? []).sort().join());

test('there are texts to check', () => expect(folders.length).toBeGreaterThan(7));

describe.each(folders)('%s', (folder) => {
  test.each(Object.keys(LANGS))('%s', async (lang) => {
    const load = async (code: string) => flatten((await import(resolve(ROOT, folder, `${code}.ts`))).default);
    const [english, translated] = [await load('en'), await load(lang)];
    expect([...translated.keys()].sort()).toEqual([...english.keys()].sort());
    for (const [path, texts] of translated) {
      const original = english.get(path)!;
      expect(texts.every((text) => text.trim() !== '') || original[0] === '', `${path} is empty`).toBe(true);
      expect(numbers(texts), `${path} loses a value`).toEqual(numbers(original));
    }
  });
});

// The word has a form of its own for two of something. With the number in front of it, that would say "two two pages".
test.each(folders)('%s: Arabic says two only once', async (folder) => {
  const ofTwo: Fill = (texts) => [String(texts(...Array.from({ length: texts.length }, () => 2)))];
  const texts = [...flatten((await import(resolve(ROOT, folder, 'ar.ts'))).default, ofTwo).values()].flat();
  expect(texts.filter((text) => /(?<!\d)2 \p{L}+[اي]ن(?!\p{L})/u.test(text))).toEqual([]);
});
