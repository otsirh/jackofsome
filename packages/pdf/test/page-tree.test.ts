import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFPageLeaf, PDFPageTree, PDFRef, StandardFonts, type PDFPage } from '@cantoo/pdf-lib';
import { isDeepStrictEqual } from 'node:util';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import './ownWorker.ts';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { rawPdf } from '../../e2e/src/samples/rawPdf.ts';
import type { PageRef } from '../src/page-tree.ts';
import { load, save } from '../src/write.ts';
import { damaged, turnedDown, written } from './damaged.ts';
import { NEVER, versions } from './versions.ts';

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

/** Whether pdf-lib can write on a page. It cannot where something else stands in the place of a list of fonts or drawings. */
function isReady({ node }: PDFPage): boolean {
  const lists = ['Font', 'XObject', 'ExtGState'].map((kind) => node.Resources()?.lookup(n(kind)));
  return lists.every((list) => !list || list instanceof PDFDict);
}
/** In these files one of the pages is like that. How pdf-sign writes on it all the same is tested there. */
const NOT_READY = [
  'there is a word where the fonts of a page are listed',
  'something in a pack cannot be read, and what a page draws comes after it',
  'a pack is not in the order in which it says that it is',
];

describe('the pages that are shown are the ones that are changed and saved', () => {
  test.each([['there is nothing wrong with it', written(), ['First', 'Second', 'Third']] as const, ...damaged, ...versions])('in a file in which %s', async (what, file, shown) => {
    const { pages, refs } = await look(file);
    expect(pages.map(({ text }) => text)).toEqual(shown);

    const doc = await load(file, null, { pages: refs });
    expect(doc.getPages()).toHaveLength(shown.length);
    for (const [index, ref] of refs.entries()) {
      // A page without a number of its own gets one, and cannot be known by it.
      if (ref) expect(doc.getPages()[index]!.ref).toBe(PDFRef.of(ref.num, ref.gen));
    }
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const added = doc.getPages().map((page, index) => (isReady(page) ? `, number ${index + 1}` : ''));
    expect(added.includes('')).toBe(NOT_READY.includes(what));
    for (const [index, page] of doc.getPages().entries()) if (added[index]) page.drawText(added[index], { x: 60, y: 300, size: 12, font });
    const result = await save(doc);

    expect((await look(result)).pages).toEqual(pages.map((page, index) => ({ ...page, text: `${page.text}${added[index]}` })));
    expect(expectRight(await PDFDocument.load(result))).toBe(shown.length);
    // What was not shown is not in it at all, also where no page shows it.
    expect(Buffer.from(result).toString('latin1')).not.toContain(NEVER);
  });
});

const MISTAKES = ['endobj', 'endstream', '>>', '<<', '(', ')', '[', ']', '%', '/', '-', ' ', '\n', 'null', ' 0 R', '5 0 obj', '/Prev 0', '0', '1', '2', '8', '9'];
/** Puts up to three mistakes into a file, next to the words that hold it together. For the same number they are always the same. */
function spoiled(file: Uint8Array, seed: number): Uint8Array {
  const next = (below: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 16) % below;
  let text = Buffer.from(file).toString('latin1');
  const places = [...text.matchAll(/obj|stream|xref|trailer|<<|>>|\d{10}|\d R|\/[A-Z]/g)].map(({ index }) => index);
  for (let left = 1 + next(3); left > 0; left--) {
    const at = places[next(places.length)]! + next(6);
    text = text.slice(0, at) + MISTAKES[next(MISTAKES.length)] + text.slice(at + next(4));
  }
  return new Uint8Array(Buffer.from(text, 'latin1'));
}

describe('a file that is damaged at random', () => {
  // pdf.js reads several pages ahead, and nobody waits for an error in one that is not needed in the end. In a browser such
  // an error stays in the worker, but here it would count as one of the tests.
  const listeners = process.listeners('unhandledRejection');
  beforeAll(() => void process.removeAllListeners('unhandledRejection').on('unhandledRejection', () => {}));
  afterAll(async () => {
    await new Promise((resolve) => setTimeout(resolve));
    process.removeAllListeners('unhandledRejection');
    for (const listener of listeners) process.on('unhandledRejection', listener);
  });

  test('comes out as it was shown, or is turned down', async () => {
    const files = [written(), ...versions.map(([, file]) => file)];
    const count = { opened: 0, turnedDown: 0 };
    const changed: number[] = [];
    for (let seed = 1; seed <= 500; seed++) {
      const file = spoiled(files[seed % files.length]!, seed);
      const shown = await look(file).catch(() => null);
      if (!shown) continue;
      count.opened++;
      const doc = await load(file, null, { pages: shown.refs }).catch(() => null);
      if (!doc) count.turnedDown++;
      else if (!isDeepStrictEqual((await look(await save(doc))).pages, shown.pages)) changed.push(seed);
    }
    expect(changed).toEqual([]);
    expect(count.opened).toBeGreaterThan(300);
    // Nearly all of these have lost their first page. pdf.js shows an empty one in its place.
    expect(count.turnedDown).toBeLessThan(count.opened / 10);
  });
});

describe('the notes on a page', () => {
  const note = (words: string) => `<< /Type /Annot /Subtype /Text /Rect [100 100 120 120] /Contents (${words}) >>`;
  const notesOn = async (file: Uint8Array) => {
    const doc = await getDocument({ data: file.slice(), verbosity: 0 }).promise;
    return Promise.all(Array.from({ length: doc.numPages }, async (_, index) => (await (await doc.getPage(index + 1)).getAnnotations()).map(({ contentsObj }) => contentsObj.str)));
  };

  // Notes are not among what a page takes from above by the standard, but pdf.js shows them.
  test('can be listed above it, and are then on each page that has none of its own', async () => {
    const own = (content: number, notes = '') => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${content} 0 R ${notes} >>`;
    const file = written({
      2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 /Annots [10 0 R] >>',
      3: own(6), 4: own(7, '/Annots [11 0 R]'), 5: own(8, '/Annots null'),
      10: note('From above'), 11: note('Its own'),
    });
    const shown = [['From above'], ['Its own'], []];
    expect(await notesOn(file)).toEqual(shown);
    const doc = await load(file, null);
    expect(doc.getPages().map(({ node }) => node.Annots()?.size() ?? 0)).toEqual([1, 1, 0]);
    // One that is put on a page is on that page only.
    doc.getPage(0).node.addAnnot(PDFRef.of(11));
    expect(await notesOn(await save(doc))).toEqual([['From above', 'Its own'], ['Its own'], []]);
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
    const file = written({
      2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 7 >>', 4: '<< /Type /Page /Parent 10 0 R /MediaBox [0 0 595 842] /Contents 7 0 R >>', 10: '<< /Odd ) >>',
    });
    await expect(load(file, null, { pages: [ref(3), ref(4), ref(5)] })).rejects.toThrow('take from above');
  });

  test('if nobody can tell what is in it, and that at once, not when there is something to save', async () => {
    const { pages, refs } = await look(turnedDown);
    expect(pages.map(({ text }) => text)).toEqual(['First', 'Second', 'Third']);
    await expect(load(turnedDown, null, { pages: refs })).rejects.toThrow('Nobody can tell what this is');
  });
});

// pdf.js shows such a file, and next to nothing is needed to make one.
test.each([150, 20_000])('the pages are found in a list that is nested %i deep', async (deep) => {
  const last = deep + 2;
  const branches = Array.from({ length: deep }, (_, index) => index + 2).map((id) =>
    [id, `<< /Type /Pages ${id > 2 ? `/Parent ${id - 1} 0 R` : '/MediaBox [0 0 200 300]'} /Kids [${id + 1} 0 R${id === 2 ? ` ${last + 1} 0 R` : ''}] /Count ${id === 2 ? 2 : 1} >>`]);
  const { bytes } = rawPdf('deep.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>', ...Object.fromEntries(branches) as Record<number, string>,
    [last]: `<< /Type /Page /Parent ${last - 1} 0 R >>`, [last + 1]: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>',
  });
  const { pages, refs } = await look(bytes);
  const doc = await load(bytes, null, { pages: refs, isListWrong: false });
  expect(expectRight(doc)).toBe(2);
  expect(doc.getPages().map((page) => page.getSize())).toEqual(pages.map(({ width, height }) => ({ width, height })));
  expect(pages.map(({ width }) => width)).toEqual([200, 100]);
});
