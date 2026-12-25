import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFPageLeaf, PDFPageTree, PDFRef, StandardFonts } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test } from 'vitest';
import type { PageRef } from '../src/page-tree.ts';
import { load, save } from '../src/write.ts';
import { cutOff, damaged, written } from './damaged.ts';

const n = PDFName.of;

/** Each page as the tools show it, and which object it is. */
async function look(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const pages: { text: string; width: number; height: number; turn: number }[] = [];
  const refs: PageRef[] = [];
  for (let index = 0; index < doc.numPages; index++) {
    const page = await doc.getPage(index + 1);
    const { width, height } = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    pages.push({ text: items.map((item) => ('str' in item ? item.str : '')).join(''), width, height, turn: page.rotate });
    refs.push(page.ref);
  }
  return { pages, refs };
}

/** Goes through the list of pages and expects all that is said in it to be right. Returns how many there are. */
function expectRight(doc: PDFDocument, ref = doc.catalog.get(n('Pages')) as PDFRef, parent?: PDFRef): number {
  const node = doc.context.lookup(ref, PDFDict);
  expect(node.get(n('Parent'))).toBe(parent);
  if (node instanceof PDFPageLeaf) return 1;
  expect(node).toBeInstanceOf(PDFPageTree);
  const kids = node.lookup(n('Kids'), PDFArray).asArray() as PDFRef[];
  const count = kids.reduce((sum, kid) => sum + expectRight(doc, kid, ref), 0);
  expect(node.lookup(n('Count'), PDFNumber).asNumber()).toBe(count);
  return count;
}

describe('the pages that are shown are the ones that are changed and saved', () => {
  test.each([['there is nothing wrong with it', written(), ['First', 'Second', 'Third']] as const, ...damaged])('in a file in which %s', async (_, file, shown) => {
    const { pages, refs } = await look(file);
    expect(pages.map(({ text }) => text)).toEqual(shown);

    const doc = await load(file, null, { pages: refs });
    expect(doc.getPages()).toHaveLength(shown.length);
    for (const [index, ref] of refs.entries()) {
      // A page without a number of its own gets one, and cannot be known by it.
      if (ref) expect(doc.getPages()[index]!.ref).toBe(PDFRef.of(ref.num, ref.gen));
    }
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const [index, page] of doc.getPages().entries()) page.drawText(`, number ${index + 1}`, { x: 60, y: 300, size: 12, font });
    const result = await save(doc);

    expect((await look(result)).pages).toEqual(pages.map((page, index) => ({ ...page, text: `${page.text}, number ${index + 1}` })));
    expect(expectRight(await PDFDocument.load(result))).toBe(shown.length);
  });
});

describe('the list of pages', () => {
  const list = (doc: PDFDocument) => String(doc.catalog.get(n('Pages'))) + String(doc.catalog.Pages());
  const numbers = (doc: PDFDocument) => doc.getPages().map(({ ref }) => ref.objectNumber);
  const ref = (num: number) => ({ num, gen: 0 });

  test('stays as it is, with all of its branches, if there is nothing wrong with it', async () => {
    const file = written({
      2: '<< /Type /Pages /Kids [10 0 R 5 0 R] /Count 3 >>',
      10: '<< /Type /Pages /Parent 2 0 R /Kids [3 0 R 4 0 R] /Count 2 /Rotate 90 >>',
      3: '<< /Type /Page /Parent 10 0 R /MediaBox [0 0 595 842] /Contents 6 0 R >>',
      4: '<< /Type /Page /Parent 10 0 R /MediaBox [0 0 595 842] /Contents 7 0 R >>',
    });
    const doc = await load(file, null, { pages: [ref(3), ref(4), ref(5)] });
    expect(list(doc)).toBe(list(await PDFDocument.load(file)));
    expect(doc.getPages().map(({ node }) => node.get(n('Rotate')))).toEqual([undefined, undefined, undefined]);
    expect((await PDFDocument.load(await save(doc))).context.lookup(PDFRef.of(10))).toBeInstanceOf(PDFPageTree);
  });

  test('stays as it is if a page is in two branches, and so can name only one of them as its parent', async () => {
    const file = written({
      2: '<< /Type /Pages /Kids [10 0 R 11 0 R] /Count 4 >>',
      10: '<< /Type /Pages /Parent 2 0 R /Kids [3 0 R 4 0 R] /Count 2 >>',
      11: '<< /Type /Pages /Parent 2 0 R /Kids [3 0 R 5 0 R] /Count 2 >>',
      3: '<< /Type /Page /Parent 10 0 R /MediaBox [0 0 595 842] /Contents 6 0 R >>',
      4: '<< /Type /Page /Parent 10 0 R /MediaBox [0 0 595 842] /Contents 7 0 R >>',
      5: '<< /Type /Page /Parent 11 0 R /MediaBox [0 0 595 842] /Contents 8 0 R >>',
    });
    const doc = await load(file, null, { pages: [ref(3), ref(4), ref(3), ref(5)] });
    expect(list(doc)).toBe(list(await PDFDocument.load(file)));
  });

  // To find a page, pdf.js goes through all that the list has before it, but for a branch it goes by the number that it
  // says. If it meets a page for the second time on the way, it takes the list for one that goes in circles.
  test.each([
    ['side by side', '[3 0 R 4 0 R 4 0 R 5 0 R] /Count 4', [3, 4, 4, 5]],
    ['in a branch that is listed twice', '[10 0 R 10 0 R] /Count 4', [3, 4, 3, 4]],
    ['three times', '[10 0 R 5 0 R 10 0 R 10 0 R] /Count 7', [3, 4, 5, 3, 4, 3, 4]],
  ])('has a page as often as it is shown: %s', async (_, kids, shown) => {
    const file = written({ 2: `<< /Kids ${kids} >>`, 10: '<< /Type /Pages /Parent 2 0 R /Kids [3 0 R 4 0 R] /Count 2 >>' });
    const { pages, refs } = await look(file);
    expect(refs).toEqual(shown.map(ref));
    const doc = await load(file, null, { pages: refs });
    expect(numbers(doc)).toEqual(shown);
    // Also if it is not known what is shown.
    expect(numbers(await load(file, null))).toEqual(shown);

    const result = await save(doc);
    expect((await look(result)).pages).toEqual(pages);
    const open = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
    for (const [index, { text }] of pages.entries()) {
      // Also if somebody goes to it right away, or follows a link.
      const { items } = await (await (await open(result)).getPage(index + 1)).getTextContent();
      expect(items).toMatchObject([{ str: text }]);
      expect(await (await open(result)).getPageIndex(ref(shown[index]!))).toBe(await (await open(file)).getPageIndex(ref(shown[index]!)));
    }
  });

  test('has only what is shown, whatever else is in it', async () => {
    const file = written({ 2: '<< /Type /Pages /Kids [3 0 R 11 0 R null 5 0 R] /Count 4 >>' });
    const doc = await load(file, null, { pages: [ref(3), ref(5)] });
    expect(numbers(doc)).toEqual([3, 5]);
    expect((await look(await save(doc))).pages.map(({ text }) => text)).toEqual(['First', 'Third']);
  });

  describe('if it is not known what is shown', () => {
    test.each([
      ['counted wrong', '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 2 >>', [3, 4, 5]],
      ['partly of nothing', '<< /Type /Pages /Kids [3 0 R 11 0 R 5 0 R] /Count 2 >>', [3, 5]],
    ])('stays as it is where pdf-lib finds every page by itself: %s', async (_, pages, found) => {
      const file = written({ 2: pages });
      const doc = await load(file, null);
      expect(list(doc)).toBe(list(await PDFDocument.load(file)));
      expect(numbers(doc)).toEqual(found);
    });

    const untyped = (content: number) => `<< /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 9 0 R >> >> /Contents ${content} 0 R >>`;
    test.each([
      ['one page does not say that it is one', { 4: untyped(7) }],
      ['no page says that it is one', { 3: untyped(6), 4: untyped(7), 5: untyped(8) }],
      ['a branch lists itself', { 2: '<< /Kids [3 0 R 10 0 R 5 0 R] /Count 3 >>', 10: '<< /Kids [4 0 R 10 0 R] >>' }],
    ])('has all the pages that are in it: %s', async (_, changes) => {
      const doc = await load(written(changes), null);
      expect(numbers(doc)).toEqual([3, 4, 5]);
      expect(expectRight(doc)).toBe(3);
      expect((await look(await save(doc))).pages.map(({ text }) => text)).toEqual(['First', 'Second', 'Third']);
    });
  });
});

describe('a file is turned down', () => {
  const ref = (num: number) => ({ num, gen: 0 });

  test.each([
    ['one fewer is shown', [3, 4]],
    ['they are shown in another order', [4, 3, 5]],
    ['another object is shown', [3, 4, 9]],
  ])('if there is nothing wrong with its list of pages and %s', async (_, shown) => {
    await expect(load(written(), null, { pages: shown.map(ref) })).rejects.toThrow('not the ones that were shown');
  });

  test.each([
    ['is missing', ref(11)],
    ['is something else', ref(9)],
    ['is written into the list itself, and there is none', null],
  ])('if its list of pages is damaged and a page that is shown %s', async (_, page) => {
    const file = written({ 2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 7 >>' });
    await expect(load(file, null, { pages: [ref(3), page] })).rejects.toThrow('Not all of the pages');
  });

  test('if more pages are written into the list itself than are shown: nobody can say which of them those are', async () => {
    const own = (content: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${content} 0 R >>`;
    const file = written({ 2: `<< /Type /Pages /Kids [3 0 R ${own(7)} ${own(8)}] /Count 2 >>` });
    const { refs } = await look(file);
    expect(refs).toEqual([ref(3), null]);
    await expect(load(file, null, { pages: refs })).rejects.toThrow('not the ones that were shown');
  });

  test('if what its pages take from above is lost', async () => {
    // Without its last brackets pdf.js reads the list on into the next object, and finds a size there. pdf-lib does not.
    const list = '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 /MediaBox [0 0 300 400]';
    const file = written({ 2: list, 3: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R >>' });
    const { pages, refs } = await look(file);
    expect(pages.map(({ width, height }) => [width, height])).toEqual([[300, 400], [595, 842], [595, 842]]);
    await expect(load(file, null, { pages: refs })).rejects.toThrow('take from above');
  });

  test('if nothing says any more where its pages are', async () => {
    // Without its last brackets pdf.js still finds the list of pages in it, and pdf-lib cannot read it.
    const file = written({ 1: '<< /Type /Catalog /Pages 2 0 R' });
    const { pages, refs } = await look(file);
    expect(pages.map(({ text }) => text)).toEqual(['First', 'Second', 'Third']);
    await expect(load(file, null, { pages: refs })).rejects.toThrow('does not say where its pages are');
  });

  test('if pdf-lib gives up on it, and that at once, not when there is something to save', async () => {
    const { pages, refs } = await look(cutOff);
    expect(pages.map(({ text }) => text)).toEqual(['First', 'Second', 'Third']);
    await expect(load(cutOff, null, { pages: refs })).rejects.toThrow();
  });
});
