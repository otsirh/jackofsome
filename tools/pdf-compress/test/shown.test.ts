import { PDFDict, PDFDocument, PDFRef } from '@cantoo/pdf-lib';
import { expect, test } from 'vitest';
import { unitOnSheet } from '../../../packages/pdf/src/sheet.ts';
import { shownSizes } from '../src/engine/shown.ts';
import { jpeg, make, n, page } from './helpers.ts';

/** How large the pictures of a hand-written file are shown, in points of a Letter page, by the name the first page shows them under. */
async function shown(build: (doc: PDFDocument) => void): Promise<Record<string, [number, number]>> {
  const doc = await PDFDocument.load(await make(build));
  const sizes = shownSizes(doc);
  const names = doc.getPages()[0]!.node.Resources()!.lookup(n('XObject'), PDFDict);
  return Object.fromEntries(names.entries().flatMap(([name, ref]) => {
    const size = ref instanceof PDFRef && sizes.get(ref);
    return size ? [[name.decodeText(), [Math.round(size.width * 72 * 100) / 100, Math.round(size.height * 72 * 100) / 100]]] : [];
  }));
}
/** One picture on one Letter page, which has the size of the sheet: a point there is a point here. */
const drawn = (content: string, size: [number, number] = [612, 792]) =>
  shown((doc) => void page(doc, size, content, { Im0: jpeg(doc, 10, 10, 100) }));

test('a picture is as large as the transformation it is shown under makes it', async () => {
  expect(await drawn('q 300 0 0 200 50 60 cm /Im0 Do Q')).toEqual({ Im0: [300, 200] });
  // Turned on its side, and leaning.
  expect(await drawn('q 0 300 -200 0 250 100 cm /Im0 Do Q')).toEqual({ Im0: [300, 200] });
  expect(await drawn('q 30 40 -40 30 0 0 cm /Im0 Do Q')).toEqual({ Im0: [50, 50] });
});

test('transformations add up, and are put back by Q', async () => {
  // As Ghostscript writes: the whole page in tenths, then the picture.
  expect(await drawn('q 0.1 0 0 0.1 0 0 cm q 738 0 0 859 734 6466 cm /Im0 Do Q Q')).toEqual({ Im0: [73.8, 85.9] });
  expect(await drawn('q 5 0 0 5 0 0 cm Q q 100 0 0 80 0 0 cm /Im0 Do Q')).toEqual({ Im0: [100, 80] });
  expect(await drawn('q 2 0 0 2 0 0 cm q 3 0 0 3 0 0 cm Q 10 0 0 10 0 0 cm /Im0 Do Q')).toEqual({ Im0: [20, 20] });
  // What is too much for one command is for the next one that has too little. Without all six numbers there is nothing to move.
  expect(await drawn('/Im0 300 0 0 q 200 50 60 cm Do Q')).toEqual({ Im0: [300, 200] });
  expect(await drawn('q 40 0 0 30 0 0 cm 5 5 cm /Im0 Do Q Do')).toEqual({ Im0: [40, 30] });
  // More Qs than qs is a mistake some files have. Nothing is put back then.
  expect(await drawn('Q Q 40 0 0 30 0 0 cm /Im0 Do')).toEqual({ Im0: [40, 30] });
});

test('commands that stand together count as well', async () => {
  // Some programs save the space there.
  expect(await drawn('q 10 0 0 10 0 0cm 0 0 9 9 re fq 30 0 0 20 0 0cm /Im0 DoQQ')).toEqual({ Im0: [300, 200] });
});

test('of all the places a picture is shown, the largest counts', async () => {
  const sizes = await shown((doc) => {
    const photo = jpeg(doc, 10, 10, 100);
    page(doc, [612, 792], 'q 72 0 0 72 0 0 cm /Im0 Do Q q 20 0 0 300 0 0 cm /Im0 Do Q', { Im0: photo });
    page(doc, [612, 792], 'q 500 0 0 100 0 0 cm /Same Do Q', { Same: photo });
  });
  expect(sizes).toEqual({ Im0: [500, 300] });
});

test('every page is measured as the sheet it would be printed on', async () => {
  // A page as large as its photo, as a phone makes them: 4032 points is a metre and a half.
  const phone = await drawn('q 4032 0 0 3024 0 0 cm /Im0 Do Q', [4032, 3024]);
  expect(phone).toEqual({ Im0: [816, 612] });
  // A small page is read as large as a big one.
  const card = await drawn('q 252 0 0 144 0 0 cm /Im0 Do Q', [252, 144]);
  expect(card.Im0![0]).toBeCloseTo(842, 0);
  // A4 and Letter are the sheet, upright or on their side.
  for (const size of [[595.28, 841.89], [841.89, 595.28], [612, 792], [792, 612]] as const) expect(unitOnSheet(size[0], size[1]) * 72).toBeCloseTo(1, 2);
});

test('a drawing shown on a page is followed into, with its own transformation and its own pictures', async () => {
  const sizes = await shown((doc) => {
    const photo = jpeg(doc, 10, 10, 100);
    const other = jpeg(doc, 20, 20, 100);
    const inner = doc.context.register(doc.context.stream('q 100 0 0 80 0 0 cm /Deep Do Q', {
      Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], Resources: { XObject: { Deep: other } },
    }));
    const drawing = doc.context.register(doc.context.stream('q 100 0 0 80 0 0 cm /Pic Do Q /Inner Do', {
      Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], Matrix: [0.5, 0, 0, 0.5, 10, 10], Resources: { XObject: { Pic: photo, Inner: inner } },
    }));
    // An old file may leave a drawing without a list of its own: the names are then the page's.
    const bare = doc.context.register(doc.context.stream('q 7 0 0 9 0 0 cm /Bare Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100] }));
    page(doc, [612, 792], 'q 4 0 0 4 0 0 cm /Fm Do Q /Old Do', { Fm: drawing, Old: bare, Im0: photo, Other: other, Bare: jpeg(doc, 5, 5, 100) });
  });
  expect(sizes).toEqual({ Im0: [200, 160], Other: [200, 160], Bare: [7, 9] });
});

test('a drawing that shows itself does not go on for ever', async () => {
  const sizes = await shown((doc) => {
    const photo = jpeg(doc, 10, 10, 100);
    const loop = doc.context.nextRef();
    doc.context.assign(loop, doc.context.stream('q 0.5 0 0 0.5 0 0 cm /Pic Do /Again Do /Again Do /Again Do Q', {
      Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], Resources: { XObject: { Pic: photo, Again: loop } },
    }));
    page(doc, [612, 792], 'q 64 0 0 64 0 0 cm /Loop Do Q', { Loop: loop, Im0: photo });
  });
  expect(sizes).toEqual({ Im0: [32, 32] });
});

test('what only looks like a command is stepped over', async () => {
  const content = [
    'BT /F1 12 Tf (a \\) bracket ( inside ) and q 9 0 0 9 0 0 cm /Im0 Do) Tj ET',
    '% q 8 0 0 8 0 0 cm /Im0 Do',
    '/Span << /ActualText <2F496D3020446F> /MCID 0 >> BDC EMC',
    '[ (q) 5 (Q) ] TJ <51> Tj',
    'q 50 0 0 40 0 0 cm /Im0 Do Q',
  ].join('\n');
  expect(await drawn(content)).toEqual({ Im0: [50, 40] });
});

test('a small picture written among the commands may hold any bytes', async () => {
  const content = 'q 10 0 0 10 0 0 cm BI /W 4 /H 1 /BPC 8 /CS /G ID Q ( /Im0 Do\nEI Q q 30 0 0 20 0 0 cm /Im0 Do Q';
  expect(await drawn(content)).toEqual({ Im0: [30, 20] });
  // Nothing after it is trusted if it never ends.
  expect(await drawn('q 30 0 0 20 0 0 cm BI /W 4 /H 1 /BPC 8 /CS /G ID abcd /Im0 Do')).toEqual({});
});

test('content in several parts is read as one', async () => {
  const sizes = await shown((doc) => {
    const added = page(doc, [612, 792], '', { Im0: jpeg(doc, 10, 10, 100) });
    const parts = ['q 100 0 0', '90 0 0 cm', '/Im0 Do Q'].map((part) => doc.context.register(doc.context.flateStream(part)));
    added.node.set(n('Contents'), doc.context.obj(parts));
  });
  expect(sizes).toEqual({ Im0: [100, 90] });
});

test('a picture that no page shows, and an empty page, say nothing', async () => {
  const sizes = await shown((doc) => {
    const photo = jpeg(doc, 10, 10, 100);
    page(doc, [612, 792], 'q 100 0 0 90 0 0 cm /Im0 Do Q', { Im0: photo, Unused: jpeg(doc, 10, 10, 100) });
    const empty = page(doc, [612, 792], '', { Im0: photo });
    empty.node.delete(n('Contents'));
  });
  expect(sizes).toEqual({ Im0: [100, 90] });
});

test('all that a page may show that cannot be read is taken to fill a sheet', async () => {
  const sizes = await shown((doc) => {
    const photo = jpeg(doc, 10, 10, 100);
    page(doc, [612, 792], 'q 100 0 0 90 0 0 cm /Im0 Do /Other Do Q', { Im0: jpeg(doc, 10, 10, 100), Lost: photo, Other: photo });
    const broken = page(doc, [612, 792], '', { Lost: photo });
    broken.node.set(n('Contents'), doc.context.register(doc.context.stream('q 9 0 0 9 0 0 cm /Lost Do Q', { Filter: 'JBIG2Decode' })));
  });
  expect(sizes).toEqual({ Im0: [100, 90], Lost: [612, 612], Other: [612, 612] });
});
