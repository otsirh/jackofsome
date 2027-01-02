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

// Both are said of a list, such as "3" or "3 and 5". In these five languages the word stays the same with a number beside it.
const ALIKE = ['hi', 'ja', 'ko', 'tr', 'zh'];
const ofMany = (count: number): Fill => (texts) => (texts.length === 2 ? [String(texts('<list>', count))] : []);

test.each(folders)('%s: of several things every language speaks as of several', async (folder) => {
  const load = async (lang: string, count: number) => flatten((await import(resolve(ROOT, folder, `${lang}.ts`))).default, ofMany(count));
  const [one, several] = [await load('en', 1), await load('en', 3)];
  const differing = [...several.keys()].filter((path) => one.get(path)!.join() !== several.get(path)!.join());
  for (const lang of Object.keys(LANGS).filter((lang) => !ALIKE.includes(lang))) {
    const [ofOne, ofSeveral] = [await load(lang, 1), await load(lang, 3)];
    expect(differing.filter((path) => ofOne.get(path)!.join() === ofSeveral.get(path)!.join()), lang).toEqual([]);
  }
});

const SIGNS = {
  ar: '«»', bg: '„“', de: '„“', el: '«»', en: '“”', es: '“”', fr: '«»', hi: '“”', it: '“”', ja: '「」', ko: '“”', pl: '„”', pt: '“”', ro: '„”', ru: '«»',
  tr: '“”', uk: '«»', zh: '“”',
} satisfies Record<keyof typeof LANGS, string>;
/** What is said of every tool on the page that leads to it stands beside the tools. */
const beside = filesOf('tools/*/about.ts');

describe.each(Object.keys(LANGS) as (keyof typeof LANGS)[])('everything in %s', (lang) => {
  const load = async () => {
    const files = await Promise.all(folders.map(async (folder) => (await import(resolve(ROOT, folder, `${lang}.ts`))).default as unknown));
    const about = await Promise.all(beside.map(async (file) => Object.values(await import(resolve(ROOT, file))).map((said) => (said as Record<string, unknown>)[lang])));
    return [...files, ...about.flat()].flatMap((texts) => [...flatten(texts).values()].flat());
  };

  test('quotes with the same signs', async () => {
    const others = [...new Set(Object.values(SIGNS).join(''))].filter((sign) => !SIGNS[lang].includes(sign)).join('');
    // A plain one alone is the sign that JSON wants.
    const wrong = new RegExp(`[${others}‹›『』]|"[^"]+"`);
    expect((await load()).filter((text) => wrong.test(text))).toEqual([]);
  });

  test('keeps a number and its unit on one line', async () => {
    expect((await load()).filter((text) => /\d (?:[KMG]B|[KMG]o|[КМГ]Б|ميغابايت|كيلوبايت|dpi|px|%)/.test(text))).toEqual([]);
  });
});

test('no line in French begins with a sign that belongs to the word before it, or ends with one that opens', async () => {
  const texts = (await Promise.all(folders.map(async (folder) => [...flatten((await import(resolve(ROOT, folder, 'fr.ts'))).default).values()].flat()))).flat();
  expect(texts.filter((text) => /(?:^|[^\u00a0\u202f])[!?;»]|[^\u00a0\u202f]:(?= )|«(?![\u00a0\u202f])/.test(text))).toEqual([]);
});

// The word has a form of its own for two of something. With the number in front of it, that would say "two two pages".
test.each(folders)('%s: Arabic says two only once', async (folder) => {
  const ofTwo: Fill = (texts) => [String(texts(...Array.from({ length: texts.length }, () => 2)))];
  const texts = [...flatten((await import(resolve(ROOT, folder, 'ar.ts'))).default, ofTwo).values()].flat();
  expect(texts.filter((text) => /(?<!\d)2 \p{L}+[اي]ن(?!\p{L})/u.test(text))).toEqual([]);
});
