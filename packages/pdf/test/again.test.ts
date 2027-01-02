import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { expect, test, vi } from 'vitest';
import { rawPages, rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';
import { openDocument } from '../src/open.ts';
import { damaged, lacking, overlooked, repeated, type Damaged } from './damaged.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

/** What is written on a page, and which object of the file it is. */
async function pageOf(doc: PDFDocumentProxy, number: number) {
  const page = await doc.getPage(number);
  const { items } = await page.getTextContent();
  return { text: items.map((item) => ('str' in item ? item.str : '')).join(''), ref: page.ref as unknown };
}

/** The second page is in two places of a list that is in a list. */
const inBranch = rawPdf('twice.pdf', {
  ...rawPages(['First', 'Second', 'Third']), 2: '<< /Type /Pages /Kids [20 0 R 21 0 R] /Count 4 >>',
  20: '<< /Type /Pages /Parent 2 0 R /Kids [4 0 R 6 0 R 6 0 R] /Count 3 >>', 21: '<< /Type /Pages /Parent 2 0 R /Kids [8 0 R] /Count 1 >>',
}).bytes;

test.each<[...Damaged, typed?: string]>([
  ['it is locked', rawPdf('locked.pdf', rawPages(['First', 'Second']), { lock: { revision: 4, user: 'secret' } }).bytes, ['First', 'Second'], 'secret'],
  ['it has a page in several places', inBranch, ['First', 'Second', 'Second', 'Third']],
  repeated, ...damaged, ...lacking, ...overlooked,
])('a document that was closed opens again as it was, whichever of its pages is asked for first: %s', async (_, file, shown, typed) => {
  const opened = await openDocument(file, typed);
  const pages: Awaited<ReturnType<typeof pageOf>>[] = [];
  for (let number = 1; number <= opened.doc.numPages; number++) pages.push(await pageOf(opened.doc, number));
  opened.close();
  expect(pages.map(({ text }) => text)).toEqual(shown);

  for (const [index, page] of pages.entries()) {
    const { doc, close } = await opened.again();
    expect(doc.numPages).toBe(pages.length);
    expect(await pageOf(doc, index + 1)).toEqual(page);
    close();
  }
});

test('what opens a document again keeps nothing of the one that was closed', async () => {
  const givenUp = new AbortController();
  const listening = new Set<unknown>();
  vi.spyOn(givenUp.signal, 'addEventListener').mockImplementation((_, listener) => void listening.add(listener));
  vi.spyOn(givenUp.signal, 'removeEventListener').mockImplementation((_, listener) => void listening.delete(listener));
  const opened = await openDocument(rawPdf('contract.pdf', { ...rawPages(['First']), 9: stream('') }).bytes, '', givenUp.signal);
  expect(listening.size).toBeGreaterThan(0);
  opened.close();
  expect(listening.size).toBe(0);
  const { close } = await opened.again(givenUp.signal);
  close();
  expect(listening.size).toBe(0);
});

test('the document whose place another one takes is closed, and nothing depends on whether it had opened', async () => {
  const [one, other] = await Promise.all([openDocument(inBranch), openDocument(inBranch)]);
  other.close();
  const again = await other.again(undefined, Promise.resolve(one));
  expect(one.doc.loadingTask.destroyed).toBe(true);
  expect((await pageOf(again.doc, 4)).text).toBe('Third');
  again.close();
  const last = await other.again(undefined, Promise.reject(new Error('It did not open')));
  expect((await pageOf(last.doc, 1)).text).toBe('First');
  last.close();
});
