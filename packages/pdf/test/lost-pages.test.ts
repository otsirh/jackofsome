import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { describe, expect, test, vi } from 'vitest';
import { readPdf } from '../../e2e/src/readPdf.ts';
import { rawPages, rawPdf, stream, type RawOptions } from '../../e2e/src/samples/rawPdf.ts';
import { checkSaving, openDocument } from '../src/open.ts';
import { load, save } from '../src/write.ts';
import { damaged, lacking, overlooked, turnedDown, written } from './damaged.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

/** The pages with what they say, and which object of the file each of them is. */
async function pagesOf(doc: PDFDocumentProxy) {
  const texts: string[] = [];
  const refs = [];
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number);
    const { items } = await page.getTextContent();
    texts.push(items.map((item) => ('str' in item ? item.str : '')).join(''));
    refs.push(page.ref);
  }
  return { texts, refs };
}

/** What any other program with pdf.js in it shows of a file, Firefox for one. */
const elsewhere = async (file: Uint8Array) => (await pagesOf(await getDocument({ data: file.slice(), verbosity: 0 }).promise)).texts;

describe('all the pages that are in a file are shown, and saved as they are shown', () => {
  test.each([
    ...lacking.map((file) => [...file, true] as const),
    ...overlooked.map((file) => [...file, false] as const),
  ])('although %s', async (_, file, shown, lacksPages) => {
    await expect(elsewhere(file).then((texts) => expect(texts).toEqual(shown))).rejects.toThrow();

    const opened = await openDocument(file);
    const { texts, refs } = await pagesOf(opened.doc);
    opened.close();
    expect(texts).toEqual(shown);
    // Only of a page that is missed is there anything to say.
    expect(opened.lacksPages).toBe(lacksPages);
    // Then the two readers can be told which page is meant.
    expect(refs).not.toContain(null);
    expect(await elsewhere(await save(await load(opened.bytes, opened.password, { pages: refs })))).toEqual(shown);
  });
});

test('a file in which nothing is overlooked is worked on as it came', async () => {
  const numbered = damaged.filter(([what]) => !/written into the list|in place of the list|nothing in the list|name of a field|a field is not/.test(what));
  for (const [what, file] of [['nothing is wrong with it', written()] as const, ...numbered]) {
    const { bytes, lacksPages, close } = await openDocument(file);
    close();
    expect([bytes === file, lacksPages], what).toEqual([true, false]);
  }
});

const pages = (kids: string, count: number) => ({ 2: `<< /Type /Pages /Kids [${kids}] /Count ${count} >>` });

test('a file that only says how many pages it has lacks them', async () => {
  const { doc, lacksPages, close } = await openDocument(written({ 2: '<< /Type /Pages /Kid0 [3 0 R 4 0 R 5 0 R] /Count 3 >>' }));
  const { texts } = await pagesOf(doc);
  close();
  // To pdf.js a list with nothing in it is an empty page.
  expect({ texts, lacksPages }).toEqual({ texts: [''], lacksPages: true });
});

test.each([
  ['its only page is missing', written(pages('77 0 R', 1))],
  ['all of its pages are missing', written(pages('77 0 R null 78 0 R', 3))],
  // In the place of the first one pdf.js puts an empty page then.
  ['all of them are, and it is cut off in its trailer', cutOff(written(pages('77 0 R 78 0 R', 2)))],
])('there are no pages in a file if %s', async (_, file) => {
  await expect(openDocument(file)).rejects.toMatchObject({ reason: 'no-pages' });
});

function cutOff(file: Uint8Array): Uint8Array {
  return file.subarray(0, Buffer.from(file).lastIndexOf(' >>\nstartxref'));
}

test('a locked file with a page missing opens with its password, and that one is still known afterwards', async () => {
  const contract = (options: RawOptions) => rawPdf('contract.pdf', { ...rawPages(['First', 'Second', 'Third']), ...pages('4 0 R 77 0 R 8 0 R', 3) }, options).bytes;
  const file = contract({ lock: { revision: 4, user: 'secret' } });
  await expect(openDocument(file)).rejects.toMatchObject({ reason: 'password' });
  const { doc, password, lacksPages, close } = await openDocument(file, 'secret');
  const { texts } = await pagesOf(doc);
  close();
  expect({ texts, password, lacksPages }).toEqual({ texts: ['First', 'Third'], password: 'secret', lacksPages: true });
});

test('a page is missing in a file of which only the attached files are locked, and those are still in it, and still locked', async () => {
  const { doc, bytes, password, lacksPages, close } = await openDocument(rawPdf('offer.pdf', {
    ...rawPages(['First', 'Second', 'Third']),
    ...pages('4 0 R 77 0 R 8 0 R', 3),
    1: '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(1) << /F (contract.txt) /EF << /F 20 0 R >> >>] >> >> >>',
    20: stream('The contract', '/Type /EmbeddedFile'),
  }, { lock: { revision: 4, user: 'secret', onlyFiles: true } }).bytes);
  const { texts } = await pagesOf(doc);
  close();
  expect({ texts, lacksPages }).toEqual({ texts: ['First', 'Third'], lacksPages: true });
  const saved = await save(await checkSaving(bytes, password));
  await expect(readPdf({ bytes: saved })).rejects.toThrow('No password given');
  expect(await readPdf({ bytes: saved }, { password: 'secret' })).toMatchObject({ pages: [{ text: 'First' }, { text: 'Third' }], attached: { 'contract.txt': 'The contract' } });
});

test('a page is missing, and what lies on the others cannot be read either', async () => {
  const field = (name: string) => `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T ${name} /V (Maria) /Rect [60 600 260 620] >>`;
  const { doc, lacksPages, close } = await openDocument(written({
    ...pages('3 0 R 77 0 R 5 0 R', 3),
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R] >> >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 6 0 R /Resources << /Font << /F1 9 0 R >> >> /Annots [10 0 R] >>',
    // pdf.js gives up on every page with a field for that.
    10: field('null'),
  }));
  const values = (await (await doc.getPage(1)).getAnnotations()).map(({ fieldValue }: { fieldValue: string }) => fieldValue);
  const { texts } = await pagesOf(doc);
  close();
  expect({ texts, values, lacksPages }).toEqual({ texts: ['First', 'Third'], values: ['Maria'], lacksPages: true });
});

test('a file that nobody can write anew is opened as it is, as far as pdf.js gets', async () => {
  const file = new Uint8Array(Buffer.from(Buffer.from(turnedDown).toString('latin1').replace('4 0 R 5', 'null  5'), 'latin1'));
  const { doc, bytes, lacksPages, close } = await openDocument(file);
  await doc.getPage(1);
  close();
  expect([bytes === file, lacksPages]).toEqual([true, false]);
});
