import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test, vi } from 'vitest';
import { damaged, lacking, overlooked, repeated, written } from '../../../packages/pdf/test/damaged.ts';
import { versions } from '../../../packages/pdf/test/versions.ts';
import { compress, load } from '../src/engine/compress.ts';
import { check, confirmPages } from '../src/open.ts';
import { codec, texts } from './helpers.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

const open = (bytes: Uint8Array) => check(new File([new Uint8Array(bytes)], 'damaged.pdf', { type: 'application/pdf' }), '');
// These files are too small to get any smaller, so the original is given out as a larger one.
const made = async (file: Uint8Array, isRelisted = false) => (await compress(await load(file, null, isRelisted), Infinity, { limit: Infinity, recode: codec().recode })).bytes!;

test.each([...damaged, ...versions, repeated])('a damaged file comes out with the pages that are shown: %s', async (_, file, shown) => {
  const result = await made(file);
  expect(await texts(result)).toEqual(shown);
  const opened = await open(file);
  expect(opened.shown).toHaveLength(shown.length);
  await confirmPages(result, opened);
});

// One of many files is not kept as it was opened, but read again as it came.
test.each([...lacking, ...overlooked])('a file whose pages had to be looked for comes out with all of them: %s', async (_, file, shown) => {
  const opened = await open(file);
  expect(opened.pages).toBe(shown.length);
  expect(opened.lacksPages).toBe(lacking.some(([, lacks]) => lacks === file));
  const result = await made(file, opened.isRelisted);
  // Also to those who open it elsewhere.
  expect(await texts(result)).toEqual(shown);
  await confirmPages(result, opened);
});

test.each([
  ['its name is a list', written({
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R] >> >>',
    10: '<< /FT /Tx /T [1] /V (Maria) /Kids [11 0 R] >>', 11: '<< /Type /Annot /Subtype /Widget /Parent 10 0 R /Rect [60 600 260 620] >>',
  })],
  ['it is not where the file says', damaged.find(([what]) => what === 'a field is not where the file says that it is')![1]],
])('a field that keeps pdf.js from showing the pages does not do so in the new file: %s', async (_, file) => {
  const fieldsOf = async (data: Uint8Array) => (await getDocument({ data: data.slice() }).promise).getFieldObjects();
  await expect(fieldsOf(file)).rejects.toThrow();
  await expect(fieldsOf(await made(file))).resolves.toBeDefined();
});

const list = (...pages: number[]) => `<< /Type /Pages /Kids [${pages.map((page) => `${page} 0 R`).join(' ')}] /Count ${pages.length} >>`;
const third = (says = '') => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 8 0 R ${says} >>`;
test.each([
  ['its pages are in another order', written({ 2: list(4, 3, 5) })],
  ['a page is missing in it', written({ 2: list(3, 4) })],
  ['it has one more', written({ 2: list(3, 4, 5, 10), 10: third() })],
  ['it has another one in place of a page', written({ 2: list(3, 4, 10), 10: third() })],
  ['a page of it is turned', written({ 5: third('/Rotate 90') })],
  ['it does not open', new TextEncoder().encode('%PDF-1.7')],
])('a new file is not handed over if %s', async (_, file) => {
  const opened = await open(written());
  await confirmPages(written(), opened);
  await expect(confirmPages(file, opened)).rejects.toThrow();
});

// Here it opens, with the same pages. But where it is sent, those after the missing one may not be found.
test('a new file is not handed over if a page is missing in it', async () => {
  const opened = await open(written({ 2: list(3, 5) }));
  await confirmPages(written({ 2: list(3, 5) }), opened);
  await expect(confirmPages(written({ 2: list(3, 77, 5) }), opened)).rejects.toThrow('The new file has other pages');
});

// pdf-lib writes such numbers with fewer digits, and pdf.js then reads them as others, by next to nothing.
test('a new file is handed over also if the size of its pages is written to the last digit', async () => {
  const file = written({ 5: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.27559055118115 841.88976377952758] /Contents 8 0 R >>' });
  await confirmPages(await made(file), await open(file));
});

// Here the two readers mean different pages: one is not counted, and another one does not say what it is.
test('a page that is not shown does not come up in the new file without a word', async () => {
  const file = written({ 2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 2 >>', 4: '<< /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 7 0 R >>' });
  const opened = await open(file);
  expect(opened.pages).toBe(2);
  await expect(made(file).then((result) => confirmPages(result, opened))).rejects.toThrow('The new file has other pages');
});
