import { PDFCrossRefSection, PDFCrossRefStream, PDFDict, PDFDocument, PDFName, PDFRef, PDFString, type PDFContext, type SaveOptions } from '@cantoo/pdf-lib';
import { describe, expect, test, vi } from 'vitest';
import { rawPages, rawPdf } from '../../e2e/src/samples/rawPdf.ts';
import { addBookmarks, bookmarksTo } from '../src/copy/bookmarks.ts';
import { FreeNames } from '../src/copy/names.ts';
import { PageCopier } from '../src/copy/pages.ts';
import { leaveBehind } from '../src/copy/shared.ts';
import { Reader } from '../src/objects.ts';
import { load, save } from '../src/write.ts';
import { packed, written } from './damaged.ts';

const n = PDFName.of;
const A4: [number, number] = [595, 842];

/** The two ways in which a file is written. In the second one it has a table for old readers. */
const ways: [string, SaveOptions][] = [['packed', {}], ['with a table', { useObjectStreams: false }]];

/** A page, and a list of objects with these numbers, or with the next ones that are free. */
async function holding(refs: (PDFRef | undefined)[]): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  const { context, catalog } = doc;
  doc.addPage(A4);
  const list = context.obj([]);
  for (const [index, given] of refs.entries()) {
    const ref = given ?? context.nextRef();
    context.assign(ref, context.obj({ Index: index }));
    list.push(ref);
  }
  catalog.set(n('Parts'), list);
  return doc;
}

// ------------------------------------------------------- the list of contents

describe('the list of contents at the end of a file', () => {
  const said = ({ context }: { context: PDFContext }) => context.enumerateIndirectObjects().map(([ref, object]) => `${ref}: ${object}`);

  test.each(ways)('leads to every object, whatever its number (%s)', async (_, options) => {
    // Later ones have lower numbers, some follow each other and others stand alone, and one is of a later generation.
    const doc = await holding([[900, 0], [41, 0], [42, 0], [40, 0], [500, 3], [899, 0], [70, 0], [20, 0], [22, 0], [21, 0]].map(([number, generation]) => PDFRef.of(number!, generation)));
    // A number that was given out and is not used, and one that is free again.
    doc.context.nextRef();
    doc.context.delete(PDFRef.of(41));

    // An object that is not where the list says comes out as one that cannot be read. `save` would count these from one.
    const read = await load(await doc.save({ ...options, updateFieldAppearances: false }), null);
    const objects = said(doc);
    expect(said(read).slice(0, objects.length)).toEqual(objects);
    // Nothing else is there but what the file is written with, and that has the numbers after all others.
    const more = read.context.enumerateIndirectObjects().slice(objects.length);
    expect(more.map(([ref]) => ref.objectNumber > 901)).toEqual(options.useObjectStreams === false ? [] : [true, true]);
    expect(read.catalog.lookup(n('Parts'))!.toString()).toBe(doc.catalog.lookup(n('Parts'))!.toString());
  });

  test('has its entries in the order of their numbers, also those that come late', async () => {
    const numbers = [3, 4, 9, 7, 8, 12, 5, 30, 1];
    // Where the free one in front is, and then 1, 3, 4, 5, 7, 8, 9, 12 and 30.
    const places = [0, 108, 100, 101, 106, 103, 104, 102, 105, 107];

    const packed = PDFCrossRefStream.create((await PDFDocument.create()).context.obj({}), false);
    numbers.forEach((number, index) => packed.addUncompressedEntry(PDFRef.of(number), 100 + index));
    packed.updateDict();
    expect(packed.dict.toString()).toContain('/Index [ 0 2 3 3 7 3 12 1 30 1 ]');
    expect(Array.from(packed.getUnencodedContents()).filter((_, index) => index % 4 === 1)).toEqual(places);

    const table = PDFCrossRefSection.create();
    numbers.forEach((number, index) => table.addEntry(PDFRef.of(number), 100 + index));
    const lines = table.toString().split('\n');
    expect(lines.filter((line) => /^\d+ \d+$/.test(line))).toEqual(['0 1', '1 1', '3 2', '5 1', '7 1', '8 2', '12 1', '30 1']);
    expect(lines.filter((line) => / [nf] $/.test(line)).map((line) => parseInt(line, 10))).toEqual(places);
  });
});

// ------------------------------------------------------------- very long files

/** As many as in the structure of a report of a few thousand pages. */
const MANY = 300_000;

describe('a file with hundreds of thousands of objects', () => {
  // To look for the place of each among all the others would take minutes.
  test.each(ways)('is written (%s)', async (_, options) => {
    // Every second number is left out, as in a file that much was taken out of.
    const doc = await holding(Array.from({ length: MANY }, (_, index) => PDFRef.of(100 + index * 2)));
    const bytes = await save(doc, { ...options, objectsPerTick: Infinity });
    expect(Buffer.from(bytes).toString('latin1')).toContain(`/Root ${doc.context.trailerInfo.Root}`);
  });

  test('has pages put to its end', async () => {
    const doc = await PDFDocument.create();
    for (let index = 0; index < 100_000; index++) doc.addPage(A4);
    // And one that goes between the others.
    const [between, last] = [doc.insertPage(1, A4), doc.addPage(A4)];
    const pages = doc.getPages();
    expect(pages).toHaveLength(100_002);
    expect(pages[1]).toBe(between);
    expect(pages.at(-1)).toBe(last);
    expect(last.node.Parent()).toBe(doc.catalog.Pages());
  });

  // Such a list has more in it than a call takes.
  const long = `[${'4 0 R '.repeat(MANY)}]`;

  test('is opened, also if one of its lists has them all, and it points to an old version of something', async () => {
    const doc = await load(rawPdf('long.pdf', { ...rawPages(['First']), 1: `<< /Type /Catalog /Pages 2 0 R /Parts ${long} /Odd 4 5 R >>` }).bytes, null);
    expect(doc.catalog.lookup(n('Parts'))!.toString()).toHaveLength(long.length + 1);
  });

  test('has its pages copied, also if its form lists them all', async () => {
    const source = await load(rawPdf('long.pdf', { ...rawPages(['First', 'Second']), 1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields ${long.replaceAll('4 0 R', '8 0 R')} >> >>`, 8: '<< /T (name) /FT /Tx >>' }).bytes, null);
    const [copy] = new PageCopier(await PDFDocument.create()).copy(source, [1]);
    expect(copy!.node.lookup(n('Resources'), PDFDict).has(n('Font'))).toBe(true);
  });

  /** Two pages, each with these drawings and its own content. A drawing is as wide as both. */
  async function drawing(names: number, drawingOf: (doc: PDFDocument, index: number, page: number) => PDFRef, contentOf: (page: number) => string): Promise<PDFDocument> {
    const doc = await PDFDocument.create();
    for (const page of [0, 1]) {
      const { node } = doc.addPage(A4);
      node.set(n('Resources'), doc.context.obj({ XObject: Object.fromEntries(Array.from({ length: names }, (_, index) => [`D${index}`, drawingOf(doc, index, page)])) }));
      node.set(n('Contents'), doc.context.register(doc.context.stream(contentOf(page))));
    }
    return doc;
  }
  const wide = (doc: PDFDocument, content: string) => doc.context.register(doc.context.stream(content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1190, 842] }));

  test('loses a page, also if the same drawing is in it once for every place where it is', async () => {
    const doc = await drawing(200_000, (made) => wide(made, '9 9 9 9 re f'), () => '.5 0 0 .5 0 0 cm /D0 Do');
    expect(await leaveBehind(doc, [0])).toEqual([]);
  });

  test('loses a page, also if it has as many notes as things that it shares with another page', async () => {
    const drawings: PDFRef[] = [];
    // Each page shows one half of every drawing.
    const doc = await drawing(15_000, (made, index) => (drawings[index] ??= wide(made, `${index} 9 9 9 re f`)), (page) => drawings.map((_, index) => `q 1 0 0 1 ${page * -595} 0 cm /D${index} Do Q`).join('\n'));
    doc.getPage(0).node.set(n('Annots'), doc.context.obj(drawings.map(() => ({ Type: 'Annot', Subtype: 'Link', Rect: [9, 9, 99, 99] }))));
    expect(await leaveBehind(doc, [0])).toEqual([0]);
  });

  const BOOKMARKS = 100_000;
  /** What the bookmarks say that stay with the first page of a document, once they are written into another one. */
  async function bookmarksOfFirst(doc: PDFDocument): Promise<string[]> {
    const other = await PDFDocument.create();
    const found = await bookmarksTo(doc, new Map([[0, 'first']]), new Map());
    await addBookmarks(other, found, new Map([['first', other.addPage(A4)]]));
    const texts: string[] = [];
    let next = other.catalog.lookup(n('Outlines'), PDFDict).lookup(n('First'));
    for (; next instanceof PDFDict; next = next.lookup(n('Next'))) texts.push(next.lookup(n('Title'), PDFString).decodeText());
    return texts;
  }

  test('loses a page, also if each of its bookmarks has all the later ones under it', async () => {
    const doc = await PDFDocument.create();
    const { context, catalog } = doc;
    const [first, second] = [doc.addPage(A4), doc.addPage(A4)];
    const chapters = Array.from({ length: BOOKMARKS }, () => context.nextRef());
    chapters.forEach((chapter, index) => {
      const section = context.obj({ Title: PDFString.of(`${index}`), Dest: [first.ref, 'Fit'], Next: chapters[index + 1] });
      context.assign(chapter, context.obj({ Title: PDFString.of('left out'), Dest: [second.ref, 'Fit'], First: context.register(section) }));
    });
    catalog.set(n('Outlines'), context.obj({ First: chapters[0] }));
    expect(await bookmarksOfFirst(doc)).toEqual(chapters.map((_, index) => `${index}`));
  });

  test('loses a page, also if its bookmarks lead into a structure as deep as this, and nothing in there is on a page', async () => {
    const doc = await PDFDocument.create();
    const { context, catalog } = doc;
    const [first] = [doc.addPage(A4), doc.addPage(A4)];
    const chapters = Array.from({ length: BOOKMARKS }, () => context.nextRef());
    const parts = chapters.map(() => context.nextRef());
    chapters.forEach((chapter, index) => {
      context.assign(parts[index]!, context.obj({ S: 'Sect', K: parts[index + 1] }));
      context.assign(chapter, context.obj({ Title: PDFString.of('left out'), SE: parts[index], Next: chapters[index + 1] }));
    });
    context.assign(chapters.at(-1)!, context.obj({ Title: PDFString.of('kept'), Dest: [first!.ref, 'Fit'] }));
    catalog.set(n('Outlines'), context.obj({ First: chapters[0] }));
    expect(await bookmarksOfFirst(doc)).toEqual(['kept']);
  });
});

test('a pack is read once, also if the list in front of it breaks off, and not again for each object that should be in it', async () => {
  const objects = Object.fromEntries(Array.from({ length: 200 }, (_, index) => [100 + index, `<< /Index ${index} >>`]));
  const sound = packed(objects, Buffer.from(written()).toString('latin1'));
  const file = new Uint8Array(Buffer.from(sound.replace(/ 299 \d+ /, (entry) => ' 299 x '.padEnd(entry.length)), 'latin1'));
  const next = vi.spyOn(Reader.prototype, 'next');
  const doc = await load(file, null);
  const steps = next.mock.calls.length;
  next.mockRestore();
  expect(doc.getPageCount()).toBe(3);
  // The list has two numbers for each of them.
  expect(steps).toBeLessThan(1000);
});

test('the page gets its turn after every fifty objects that are written, however these are packed', async () => {
  // With one object that is not packed the number of them all is no multiple of fifty any more.
  const doc = await holding(Array.from({ length: 5000 }));
  const pauses = vi.spyOn(globalThis, 'setTimeout');
  await save(doc);
  // First they are packed, and then they are written.
  expect(pauses.mock.calls.length).toBeGreaterThanOrEqual(200);
  pauses.mockRestore();
});

test('a name is given out once, and then with the next number, also to a great many', () => {
  const names = new FreeNames(['town', 'town_3']);
  expect(['town', 'town', 'name', 'name', 'town_2'].map((wanted) => names.take(wanted))).toEqual(['town_2', 'town_4', 'name', 'name_2', 'town_2_2']);
  // To try every number from the beginning for each of them would take minutes.
  const given = Array.from({ length: 200_000 }, () => names.take('name'));
  expect([given[0], given.at(-1), new Set(given).size]).toEqual(['name_3', 'name_200002', 200_000]);
});
