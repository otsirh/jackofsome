import { globSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { LANGS } from '../src/i18n.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const folders = globSync('{apps,packages,tools}/*/src/locales/en.ts', { cwd: ROOT }).map((file) => dirname(file));

/** Every text by its path. Functions are called with numbers and names that must show up in the result. */
function flatten(value: unknown, path = ''): Map<string, string[]> {
  if (typeof value === 'string') return new Map([[path, [value]]]);
  if (typeof value === 'function') {
    const args = Array.from({ length: value.length }, (_, index) => index + 2);
    const samples = [1, 2, 3, 5, 11, 21, 100].map((extra) => String(value(...args.map((arg) => arg * 1000 + extra))));
    return new Map([[path, samples]]);
  }
  return new Map(Object.entries(value as object).flatMap(([key, child]) => [...flatten(child, `${path}/${key}`)]));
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
