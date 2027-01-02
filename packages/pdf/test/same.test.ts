import { PDFArray, PDFDict, PDFDocument, PDFInvalidObject, PDFName, PDFRawStream, PDFRef, PDFString, type PDFContext, type PDFObject, type PDFPage } from '@cantoo/pdf-lib';
import { expect, test } from 'vitest';
import { areAlike, keepOnce } from '../src/same.ts';
import { load, save } from '../src/write.ts';

const n = PDFName.of;
type Entries = NonNullable<Parameters<PDFContext['stream']>[1]>;

/** Bytes that look like nothing in particular, the same for the same seed. */
const bytes = (seed: number, length = 2000) => new Uint8Array(length).map(() => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 24);
const put = (doc: PDFDocument, object: Entries | unknown[]) => doc.context.register(doc.context.obj(object as Entries));
const putStream = (doc: PDFDocument, contents: Uint8Array | string, entries: Entries = {}) => doc.context.register(doc.context.stream(contents, entries));

interface Change {
  font?: Uint8Array;
  descriptor?: Entries;
  logo?: Entries;
  letterhead?: Entries;
}

/** A page that brings along all it is drawn with, as in a file that was put together from many. */
function invoice(doc: PDFDocument, number: number, change: Change = {}): PDFPage {
  const profile = putStream(doc, bytes(1, 500), { N: 3 });
  const mask = putStream(doc, bytes(2, 100), { Type: 'XObject', Subtype: 'Image', Width: 10, Height: 10, ColorSpace: 'DeviceGray', BitsPerComponent: 8 });
  const logo = putStream(doc, bytes(3, 300), { Type: 'XObject', Subtype: 'Image', Width: 10, Height: 10, ColorSpace: put(doc, ['ICCBased', profile]), BitsPerComponent: 8, SMask: mask, ...change.logo });
  const file = putStream(doc, change.font ?? bytes(4), { Length1: 2000 });
  const descriptor = put(doc, { Type: 'FontDescriptor', FontName: 'Own', FontFile2: file, ...change.descriptor });
  const font = put(doc, { Type: 'Font', Subtype: 'TrueType', BaseFont: 'Own', FontDescriptor: descriptor, Widths: put(doc, [500, 600]), ToUnicode: putStream(doc, 'begincmap') });
  const letterhead = putStream(doc, 'BT /F1 9 Tf (Letterhead) Tj ET /Logo Do', {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 595, 842], Resources: put(doc, { Font: { F1: font }, XObject: { Logo: logo } }), ...change.letterhead,
  });
  return pageWith(doc, { Font: { F1: font }, XObject: { Head: letterhead } }, `/Head Do BT /F1 12 Tf (Invoice ${number}) Tj ET`);
}
/** A profile, its colour space, a mask, a logo, the file of a font, what that says of itself, its widths, its letters, the font, a letterhead and what that is drawn with. */
const DRAWN = 11;

function pageWith(doc: PDFDocument, resources: Entries, content = ''): PDFPage {
  const page = doc.addPage([595, 842]);
  page.node.set(n('Contents'), putStream(doc, content));
  page.node.set(n('Resources'), put(doc, resources));
  return page;
}

/** The document as the tools get it: written, and opened again. */
async function make(build: (doc: PDFDocument) => void): Promise<PDFDocument> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  build(doc);
  return load(await doc.save({ useObjectStreams: false }), null);
}
async function onceIn(build: (doc: PDFDocument) => void): Promise<{ before: PDFDocument; after: PDFDocument }> {
  const [before, doc] = [await make(build), await make(build)];
  await keepOnce(doc);
  return { before, after: await written(doc) };
}
const written = async (doc: PDFDocument) => load(await save(doc, { rewrite: true, useObjectStreams: false }), null);

/** What is told from its like by which object it is. */
const ITSELF = ['Page', 'Annot', 'OCG', 'StructElem', 'Filespec'].map(n);
/**
 * Goes through both documents side by side. Whatever the catalog of the one leads to, the same way in the other has to
 * lead to something that says the same and holds the same bytes. How many copies of it there are does not count, and which
 * numbers they have does not either.
 */
function expectTheSame(before: PDFDocument, after: PDFDocument, start = ''): void {
  const met = new Set<string>();
  const [there, back] = [new Map<PDFRef, PDFRef>(), new Map<PDFRef, PDFRef>()];
  const open: [way: string, before: PDFObject | undefined, after: PDFObject | undefined][] = [[start, before.context.trailerInfo.Root, after.context.trailerInfo.Root]];
  while (open.length > 0) {
    const [way, one, other] = open.pop()!;
    if (one instanceof PDFRef && other instanceof PDFRef) {
      if (met.has(`${one}, ${other}`)) continue;
      met.add(`${one}, ${other}`);
      const object = before.context.lookup(one);
      if (object instanceof PDFDict && ITSELF.includes(object.lookup(n('Type')) as PDFName)) {
        // The same one again has to be the same one again, and another one has to be another one.
        expect([there.get(one) ?? other, back.get(other) ?? one].map(String), way).toEqual([other, one].map(String));
        there.set(one, other);
        back.set(other, one);
      }
      open.push([way, object, after.context.lookup(other)]);
    } else if (one instanceof PDFRawStream && other instanceof PDFRawStream) {
      expect(Buffer.from(other.contents).equals(one.contents), way).toBe(true);
      open.push([way, one.dict, other.dict]);
    } else if (one instanceof PDFDict && other instanceof PDFDict) {
      expect(other.keys().map(String), way).toEqual(one.keys().map(String));
      for (const [key, value] of one.entries()) open.push([`${way}${key}`, value, other.get(key)]);
    } else if (one instanceof PDFArray && other instanceof PDFArray) {
      expect(other.size(), way).toBe(one.size());
      for (const [index, value] of one.asArray().entries()) open.push([`${way}/${index}`, value, other.get(index)]);
    } else {
      expect(String(other), way).toBe(String(one));
    }
  }
}
const count = (doc: PDFDocument) => doc.context.enumerateIndirectObjects().length;
/** How many objects of the document hold these bytes. */
const holding = (doc: PDFDocument, contents: Uint8Array) =>
  doc.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFRawStream && Buffer.from(object.contents).equals(contents)).length;

// -------------------------------------------------- what is taken together

test('what every page has a copy of is there once, and every page leads to the same as before', async () => {
  const { before, after } = await onceIn((doc) => Array.from({ length: 40 }, (_, index) => invoice(doc, index)));
  expectTheSame(before, after);
  // Each page keeps itself, its content and its list of what it is drawn with. The catalog and the list of pages are there once anyway.
  expect([count(before), count(after)]).toEqual([2 + 40 * (3 + DRAWN), 2 + 40 * 3 + DRAWN]);
});

test('what a note and a form are drawn with is taken together as well, and they themselves are not', async () => {
  const { before, after } = await onceIn((doc) => {
    const looks = () => putStream(doc, 'BT /F1 9 Tf (Paid) Tj ET', { Type: 'XObject', Subtype: 'Form', Resources: { Font: { F1: put(doc, { Type: 'Font', FontFile: putStream(doc, bytes(4)) }) } } });
    const note = () => put(doc, { Type: 'Annot', Subtype: 'Stamp', AP: { N: looks() } });
    pageWith(doc, {}).node.set(n('Annots'), doc.context.obj([note(), note()]));
    doc.catalog.set(n('AcroForm'), put(doc, { Fields: [], DR: { Font: { F1: put(doc, { Type: 'Font', FontFile: putStream(doc, bytes(4)) }) } } }));
  });
  expectTheSame(before, after);
  expect([holding(before, bytes(4)), holding(after, bytes(4))]).toEqual([3, 1]);
  // Two copies of the font and of its file are gone.
  expect(count(before) - count(after)).toBe(4);
});

// ------------------------------------------------------- what stays apart

const OTHER: Record<string, [Change, gone: number]> = {
  'one byte of the font': [{ font: bytes(4).map((byte, at) => (at === 1999 ? byte ^ 1 : byte)) }, 6],
  'one word about the font': [{ descriptor: { Flags: 4 } }, 7],
  'how the logo is drawn': [{ logo: { Interpolate: true } }, 8],
  'where the letterhead is drawn': [{ letterhead: { Matrix: [1, 0, 0, 1, 0, 1] } }, 10],
};
test.each(Object.entries(OTHER))('two pages that differ in %s share all but that', async (_, [change, gone]) => {
  const { before, after } = await onceIn((doc) => {
    invoice(doc, 1);
    invoice(doc, 2, change);
  });
  expectTheSame(before, after);
  expect(count(before) - count(after)).toBe(gone);
});

test('what a font says of itself as a whole goes only to fonts that are the same in everything else', async () => {
  /** A font in Japanese for lines that go down. It is not in the file. */
  const font = (doc: PDFDocument, entries: Entries) => {
    const descriptor = put(doc, { Type: 'FontDescriptor', FontName: 'MS-Mincho', Flags: 6 });
    const below = put(doc, { Type: 'Font', Subtype: 'CIDFontType0', BaseFont: 'MS-Mincho', FontDescriptor: descriptor, W2: put(doc, [1, [-500, 500, 880]]), ...entries });
    return put(doc, { Type: 'Font', Subtype: 'Type0', BaseFont: 'MS-Mincho', Encoding: 'UniJIS-UCS2-V', DescendantFonts: [below] });
  };
  const { before, after } = await onceIn((doc) => {
    for (const entries of [{}, { DW2: [880, -500] }, {}, { DW2: [880, -500] }]) pageWith(doc, { Font: { F1: font(doc, entries) } });
  });
  expectTheSame(before, after);
  const fonts = after.getPages().map(({ node }) => node.Resources()!.lookup(n('Font'), PDFDict).get(n('F1')));
  expect(fonts[2]).toBe(fonts[0]);
  expect(fonts[3]).toBe(fonts[1]);
  const descriptors = fonts.slice(0, 2).map((ref) => after.context.lookup(ref, PDFDict).lookup(n('DescendantFonts'), PDFArray).lookup(0, PDFDict).get(n('FontDescriptor')));
  // pdf.js takes two fonts for one that share this, and does not see what is different about them.
  expect(descriptors[1]).not.toBe(descriptors[0]);
  // All else is there once: two of the four fonts are gone, with what they say of themselves, and of the other two one list.
  expect(count(before) - count(after)).toBe(2 * 4 + 1);
});

test('drawings on different layers stay apart, and on the same layer they do not', async () => {
  const { before, after } = await onceIn((doc) => {
    const layers = [0, 1].map(() => put(doc, { Type: 'OCG', Name: PDFString.of('Draft') }));
    doc.catalog.set(n('OCProperties'), doc.context.obj({ OCGs: layers, D: { OFF: [layers[1]!] } }));
    for (const layer of [layers[0]!, layers[1]!, layers[1]!]) pageWith(doc, { XObject: { Stamp: putStream(doc, bytes(5), { Subtype: 'Form', OC: layer }) } }, '/Stamp Do');
  });
  expectTheSame(before, after);
  expect([holding(before, bytes(5)), holding(after, bytes(5))]).toEqual([3, 2]);
});

test('a drawing that the structure of the text finds by its number stays apart', async () => {
  const { before, after } = await onceIn((doc) => {
    for (const entries of [{ StructParent: 3 }, { StructParent: 3 }, { StructParents: 4 }, { StructParents: 4 }]) pageWith(doc, { XObject: { Fm: putStream(doc, bytes(5), { Subtype: 'Form', ...entries }) } });
  });
  expectTheSame(before, after);
  expect(holding(after, bytes(5))).toBe(4);
});

test('what is told from its like by which object it is stays, however alike the two are', async () => {
  const { before, after } = await onceIn((doc) => {
    const twice = (one: () => PDFRef) => [one(), one()];
    const pages = [0, 1].map(() => pageWith(doc, {}, 'The same on both pages'));
    const drawing = () => putStream(doc, bytes(5), { Type: 'XObject', Subtype: 'Form' });
    const file = () => put(doc, { Type: 'Filespec', F: PDFString.of('a.txt'), EF: { F: putStream(doc, bytes(6)) } });
    pages[0]!.node.set(n('Annots'), doc.context.obj([
      ...twice(() => put(doc, { Type: 'Annot', Subtype: 'Widget', FT: 'Btn', AP: { N: { Yes: drawing(), Resources: drawing() } } })),
      ...twice(() => put(doc, { Type: 'Annot', Subtype: 'FileAttachment', FS: file() })),
    ]));
    doc.catalog.set(n('StructTreeRoot'), put(doc, { K: twice(() => put(doc, { Type: 'StructElem', S: 'P' })) }));
    doc.catalog.set(n('OutputIntents'), doc.context.obj(twice(() => put(doc, { S: 'GTS_PDFA1', DestOutputProfile: putStream(doc, bytes(7)) }))));
  });
  expectTheSame(before, after);
  expect(count(after)).toBe(count(before));
});

test('what is also reached in another way than for drawing stays, with all it leads to', async () => {
  const { before, after } = await onceIn((doc) => {
    const pictures = [0, 1].map(() => putStream(doc, bytes(5), { Subtype: 'Image', SMask: putStream(doc, bytes(6)) }));
    for (const picture of pictures) pageWith(doc, { XObject: { Im: picture } });
    // The structure points to both, each as something of its own.
    doc.catalog.set(n('StructTreeRoot'), put(doc, { K: pictures.map((picture) => put(doc, { Type: 'OBJR', Obj: picture })) }));
  });
  expect(count(after)).toBe(count(before));
});

test('a font whose letters borrow from the page what they are drawn with stays with its page', async () => {
  const build = (own: Entries) => onceIn((doc) => {
    for (const color of [1, 2]) {
      const letters = { a: putStream(doc, '1 0 d0 /Im Do') };
      const resources = Object.keys(own).length > 0 ? { Resources: own } : {};
      pageWith(doc, { Font: { T3: put(doc, { Type: 'Font', Subtype: 'Type3', CharProcs: letters, ...resources }), Plain: { Subtype: 'Type3', CharProcs: letters, ...resources } }, XObject: { Im: putStream(doc, bytes(color)) } });
    }
  });
  const fonts = (doc: PDFDocument) => new Set(doc.getPages().map(({ node }) => String(node.lookup(n('Resources'), PDFDict).lookup(n('Font'), PDFDict).get(n('T3'))))).size;
  expect(fonts((await build({})).after)).toBe(2);
  expect(fonts((await build({ ProcSet: ['PDF'] })).after)).toBe(1);
});

// ------------------------------------------------------------- odd files

test('drawings that lead back to themselves stay as they are', async () => {
  const { before, after } = await onceIn((doc) => {
    for (let page = 0; page < 3; page++) {
      const [one, other] = [putStream(doc, '/Fm Do', { Subtype: 'Form' }), putStream(doc, '/Fm Do', { Subtype: 'Form' })];
      for (const [from, to] of [[one, other], [other, one]] as const) (doc.context.lookup(from) as PDFRawStream).dict.set(n('Resources'), doc.context.obj({ XObject: { Fm: to } }));
      const alone = putStream(doc, '/Fm Do', { Subtype: 'Form' });
      (doc.context.lookup(alone) as PDFRawStream).dict.set(n('Resources'), doc.context.obj({ XObject: { Fm: alone } }));
      pageWith(doc, { XObject: { One: one, Alone: alone } });
    }
  });
  expectTheSame(before, after);
});

test('drawings in drawings, thousands deep, do not take it down', async () => {
  const doc = await PDFDocument.create();
  for (let page = 0; page < 2; page++) {
    let inner = putStream(doc, bytes(5));
    for (let depth = 0; depth < 20_000; depth++) inner = putStream(doc, '/Fm Do', { Subtype: 'Form', Resources: { XObject: { Fm: inner } } });
    pageWith(doc, { XObject: { Fm: inner } });
  }
  await keepOnce(doc);
  for (const page of doc.getPages()) {
    let depth = 0;
    let resources = page.node.lookup(n('Resources'), PDFDict);
    for (;;) {
      const inner = resources.lookup(n('XObject'), PDFDict).lookup(n('Fm')) as PDFRawStream;
      if (!inner.dict.has(n('Resources'))) break;
      resources = inner.dict.lookup(n('Resources'), PDFDict);
      depth++;
    }
    expect(depth).toBe(20_000);
  }
});

test('an object that cannot be read goes on pointing to what it points to', async () => {
  const doc = await make((doc) => {
    for (let page = 0; page < 3; page++) pageWith(doc, { XObject: { Im: putStream(doc, bytes(5), { Subtype: 'Image' }) } });
  });
  const pictures = doc.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFRawStream && object.dict.has(n('Subtype'))).map(([ref]) => ref);
  const unread = `<< /Subtype /Form /Resources << /XObject << /Im ${pictures[1]} >> >> /Matrix [1 0 0 1 0 0`;
  doc.getPages()[0]!.node.lookup(n('Resources'), PDFDict).lookup(n('XObject'), PDFDict).set(n('Odd'), doc.context.register(PDFInvalidObject.of(new TextEncoder().encode(unread))));
  await keepOnce(doc);
  const after = await written(doc);
  expect((after.context.lookup(pictures[1]) as PDFRawStream).contents).toEqual(bytes(5));
  expect(holding(after, bytes(5))).toBe(2);
});

test('what points to objects that are not there is the same only if it is the same one', async () => {
  const { after } = await onceIn((doc) => {
    for (const missing of [900, 900, 901]) pageWith(doc, { XObject: { Fm: putStream(doc, bytes(5), { Subtype: 'Form', Resources: { Font: { F1: PDFRef.of(missing) } } }) } });
  });
  expect(holding(after, bytes(5))).toBe(2);
});

test('what differs in one byte alone, the first or the last, is another thing, and each of them is kept once', async () => {
  const doc = await PDFDocument.create();
  // All in the same piece of memory, one behind the other.
  const memory = new Uint8Array([...bytes(4, 2003), ...bytes(4, 2003), ...bytes(4, 2003)]);
  memory[2003]! ^= 1;
  memory[memory.length - 1]! ^= 1;
  const each = [0, 1, 2].map((index) => memory.subarray(index * 2003, (index + 1) * 2003));
  for (const contents of [...each, ...each]) pageWith(doc, { XObject: { Im: putStream(doc, contents, { Subtype: 'Image' }) } });
  await keepOnce(doc);
  const after = await written(doc);
  expect(each.map((contents) => holding(after, contents))).toEqual([1, 1, 1]);
});

test('different bytes of which the sums are the same stay apart', async () => {
  // Found by trying: `keepOnce` makes the same number of these two.
  const [one, other] = ['000czwzz', '000kd3uz'].map((text) => new TextEncoder().encode(text)) as [Uint8Array, Uint8Array];
  const { before, after } = await onceIn((doc) => {
    for (const contents of [one, other, one, other]) pageWith(doc, { XObject: { Im: putStream(doc, contents, { Subtype: 'Image' }) } });
  });
  expectTheSame(before, after);
  expect(holding(after, one)).toBe(1);
});

// --------------------------------------------------- files made at random

/** Pages with things to draw with, of a few kinds and very much alike, that point to one another, and some of them back. */
function scramble(doc: PDFDocument, seed: number): void {
  let state = seed * 7919 + 1;
  const some = (most: number) => ((state = (Math.imul(state, 1103515245) + 12345) >>> 0) >>> 8) % most;
  const layers = [0, 1].map(() => put(doc, { Type: 'OCG', Name: PDFString.of('Layer') }));
  doc.catalog.set(n('OCProperties'), doc.context.obj({ OCGs: layers }));

  const drawn: PDFRef[] = [];
  const oneOf = () => drawn[some(drawn.length)]!;
  const several = (most: number) => ({ XObject: Object.fromEntries(Array.from({ length: Math.min(some(most), drawn.length) }, (_, index) => [`X${index}`, oneOf()])) });
  for (let index = 0; index < 60; index++) {
    const entries: Entries = [{}, {}, { OC: layers[some(2)]! }, { StructParent: some(2) }, { Matte: [some(2), 0.5] }, { Name: PDFString.of(some(2) ? '1 0 R' : '/Name') }][some(6)]!;
    entries.Resources = some(3) ? several(4) : put(doc, several(4));
    drawn.push(some(5) ? putStream(doc, bytes(some(3), 40 + some(2)), entries) : put(doc, some(2) ? entries : [some(3), oneOf() ?? 0]));
    const other = doc.context.lookup(oneOf());
    if (some(12) === 0 && other instanceof PDFRawStream) other.dict.set(n('Back'), drawn.at(-1)!);
  }
  for (let page = 0; page < 5; page++) {
    const { node } = pageWith(doc, several(6));
    // Something of a program's own leads there too.
    if (some(3) === 0) node.set(n('PieceInfo'), doc.context.obj({ Kept: oneOf() }));
  }
}

test('in documents made at random every way leads to the same as before', async () => {
  let gone = 0;
  for (let seed = 0; seed < 60; seed++) {
    const { before, after } = await onceIn((doc) => scramble(doc, seed));
    expectTheSame(before, after, `${seed}: `);
    gone += count(before) - count(after);
  }
  expect(gone).toBeGreaterThan(400);
});

test('two things are alike if all that they lead to is, and what leads back to itself is no trouble', async () => {
  const doc = await PDFDocument.create();
  const { context } = doc;
  const font = (contents: Uint8Array, more: Entries = {}) => put(doc, { Type: 'Font', Widths: [1, 2, 3], FontDescriptor: { FontFile2: putStream(doc, contents) }, ...more });
  const alike = (one?: PDFObject, other?: PDFObject) => areAlike(context, one, other);
  expect(alike(font(bytes(1)), font(bytes(1)))).toBe(true);
  expect(alike(font(bytes(1)), context.lookup(font(bytes(1))))).toBe(true);
  const others = [font(bytes(2)), font(bytes(1, 1999)), font(bytes(1), { Widths: [1, 2] }), font(bytes(1), { Widths: [1, 2, 4] }), font(bytes(1), { Name: 'F1' }), undefined, n('Font')];
  for (const [index, other] of others.entries()) expect(alike(font(bytes(1)), other), String(index)).toBe(false);
  expect(alike(undefined, undefined)).toBe(true);

  /** As many as that, each leading to the next one, and the last one to the first. */
  const ring = (length: number, last = 1) => {
    const refs = Array.from({ length }, () => context.nextRef());
    refs.forEach((ref, index) => context.assign(ref, context.obj({ Next: refs[(index + 1) % length]!, Says: index === length - 1 ? last : 1 })));
    return refs[0];
  };
  expect(alike(ring(3), ring(3))).toBe(true);
  expect(alike(ring(3), ring(3, 2))).toBe(false);
  expect(alike(ring(50_000), ring(50_000))).toBe(true);
  expect(alike(ring(50_000), ring(49_999))).toBe(false);
});
