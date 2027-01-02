import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test } from 'vitest';
import { readPdf, unpackPdf } from '../../../packages/e2e/src/readPdf.ts';
import { jpeg } from '../../../packages/e2e/src/samples/pictures.ts';
import { rawPages, rawPdf, type RawOptions } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { assemble, type SourceData } from '../src/engine/assemble.ts';

/** A document that says this of its language, as it stands in the file, or nothing. */
const manual = (language = '', options?: RawOptions, password: string | null = null): SourceData => ({
  kind: 'pdf', password, bytes: rawPdf('manual.pdf', { ...rawPages(['Cover', 'Care']), 1: `<< /Type /Catalog /Pages 2 0 R ${language && `/Lang ${language}`} >>`, 100: '(bg-BG)' }, options).bytes,
});
const photo: SourceData = { kind: 'image', width: 20, height: 10, parts: [{ bytes: jpeg('photo.jpg', 20, 10).bytes, x: 0, y: 0, width: 20, height: 10 }] };

/** A new file with the second page of each of these, and the language that a reader finds in it: null if there is none. */
async function together(...files: SourceData[]) {
  const pages = files.map(({ kind }, file) => ({ id: `${file}`, source: `${file}`, index: kind === 'pdf' ? 1 : 0, turn: 0 as const }));
  const bytes = await assemble(new Map(files.map((source, file) => [`${file}`, source])), pages);
  return { language: (await readPdf({ bytes })).info.Language, all: unpackPdf({ bytes }) };
}

test.each([
  ['plainly', '(bg-BG)', 'bg-BG'],
  ['with two bytes for each letter', '<FEFF00620067002D00420047>', 'bg-BG'],
  ['in the new way', '<EFBBBF62672D4247>', 'bg-BG'],
  ['in an object of its own', '100 0 R', 'bg-BG'],
  ['as some programs do', '(bg_BG)', 'bg-BG'],
  ['with its letters', '(sr-Latn-RS)', 'sr-Latn-RS'],
  ['for a part of the world', '(es-419)', 'es-419'],
])('the new file is in the language of the old one, which says so %s', async (_, written, language) => {
  expect((await together(manual(written))).language).toBe(language);
});

test('also if the old one is locked', async () => {
  for (const revision of [2, 3, 4, 5] as const) {
    expect((await together(manual('(bg-BG)', { lock: { revision, user: 'secret' } }, 'secret'))).language).toBe('bg-BG');
  }
});

test.each([
  ['in the same language', ['(bg-BG)', '(BG-bg)'], 'bg-BG'],
  ['of which only one says it', ['', '(bg)', '(SECRET)'], 'bg'],
  ['of which one says more', ['(en)', '(en-US)'], 'en-US'],
  ['in the English of two countries', ['(en-US)', '(en-GB)', '(en-US)'], 'en'],
  ['in Serbian with two kinds of letters', ['(sr-Latn-RS)', '(sr-Cyrl-RS)'], 'sr-RS'],
  ['in two languages', ['(bg)', '(en)', '(bg)'], null],
  ['in two languages of one country', ['(fr-CH)', '(de-CH)'], null],
])('made of files %s, the new one says what they agree on', async (_, written, language) => {
  expect((await together(photo, ...written.map((one) => manual(one)))).language).toBe(language);
});

test('a file of which no page is left does not count', async () => {
  const pages = [{ id: 'page', source: 'manual', index: 0, turn: 0 as const }];
  const saved = await assemble(new Map([['deleted', manual('(en)')], ['manual', manual('(bg)')]]), pages);
  expect((await readPdf({ bytes: saved })).info.Language).toBe('bg');
});

test.each([
  ['(bg-BG-x-SECRET)', 'bg-BG'], ['(bg-SECRET)', 'bg'], ['(SECRET)', null], ['(Eva SECRET)', null], ['(x-SECRET)', null], ['(12-SECRET)', null],
  ['()', null], ['7', null], ['[(bg)]', null], ['99 0 R', null],
])('of what else may stand in its place nothing comes along: %s', async (written, language) => {
  const { language: found, all } = await together(manual(written));
  expect(found).toBe(language);
  expect(all).not.toContain('SECRET');
  // Rather than an empty one, there is none.
  expect(all.includes('/Lang')).toBe(language !== null);
});
