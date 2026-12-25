import {
  degrees, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, StandardFonts, decodePDFRawStream,
  type PDFContext, type PDFFont, type PDFPage,
} from '@cantoo/pdf-lib';
import { CanvasLimitError } from '@handy/image';
import { inflateSync } from 'node:zlib';
import { getDocument, OPS, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test } from 'vitest';
import type { Rect } from '../src/boxes.ts';
import { check, named } from '../src/engine/check.ts';
import { textOf } from '../src/engine/hidden.ts';
import { blacken, packed } from '../src/engine/pixels.ts';
import { isLocked, redact, UnreadablePagesError, type Picture } from '../src/engine/redact.ts';

const n = PDFName.of;
const [WIDTH, HEIGHT, SIZE, LEFT, TOP, LINE] = [300, 400, 10, 20, 40, 20];
/** In Courier every letter is as wide as the next, so a box can be put over exactly the words it should cover. */
const ADVANCE = SIZE * 0.6;
const measure = (text: string) => text.length;

/** The smallest valid JPEG header is enough: only its size is read here. A real picture is drawn in the browser. */
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);
const picture: Picture = { bytes: JPEG, width: WIDTH, height: HEIGHT };

async function make(build: (doc: PDFDocument, font: PDFFont) => void | Promise<void>): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  await build(doc, await doc.embedFont(StandardFonts.Courier));
  return doc.save();
}
/** A new page with these lines, from the top. */
function write(doc: PDFDocument, font: PDFFont, ...lines: string[]): PDFPage {
  const page = doc.addPage([WIDTH, HEIGHT]);
  lines.forEach((line, index) => page.drawText(line, { x: LEFT, y: HEIGHT - TOP - index * LINE, size: SIZE, font }));
  return page;
}
/** The box that covers exactly these words of a page made by `write`. */
function over(lines: string[], words: string): Rect {
  const index = lines.findIndex((line) => line.includes(words));
  return { x: LEFT + lines[index]!.indexOf(words) * ADVANCE, y: TOP + index * LINE - SIZE, width: words.length * ADVANCE, height: SIZE * 1.3 };
}
const annotate = (page: PDFPage, annotation: Parameters<PDFContext['stream']>[1]) =>
  page.node.addAnnot(page.doc.context.register(page.doc.context.obj({ Type: 'Annot', Rect: [0, 0, 9, 9], ...annotation })));

const open = (bytes: Uint8Array, password = ''): Promise<PDFDocumentProxy> => getDocument({ data: bytes.slice(), password, verbosity: 0 }).promise;
/** The pages as the reader names them, which is how the tool says which ones it showed. */
const refsOf = (doc: PDFDocumentProxy) => Promise.all(Array.from({ length: doc.numPages }, async (_, index) => (await doc.getPage(index + 1)).ref));
const texts = (doc: PDFDocumentProxy): Promise<string[]> =>
  Promise.all(Array.from({ length: doc.numPages }, async (_, index) => {
    const { items } = await (await doc.getPage(index + 1)).getTextContent();
    return items.map((item) => ('str' in item ? item.str : '')).join('');
  }));

/** What the tool does with a file and its boxes: reads what is under them, makes the new file, and checks it. */
async function run(source: Uint8Array, boxes: Map<number, Rect[]>, password = '') {
  const original = await open(source, password);
  const hidden: string[] = [];
  const shown = new Map<number, string>();
  for (const [index, rects] of boxes) {
    const text = await textOf(await original.getPage(index + 1), rects, measure);
    hidden.push(...text.hidden);
    shown.set(index, text.shown);
  }
  const pictures = new Map(Array.from(boxes.keys(), (index) => [index, picture]));
  const bytes = await redact({ bytes: source, locked: await isLocked(original), password, pages: await refsOf(original) }, pictures);
  const result = await open(bytes);
  return { hidden, bytes, result, leftovers: await check(bytes, result, hidden, shown) };
}

/** The file as it is, and then everything in it with the streams unpacked. Apart from `check`, which is itself under test. */
async function everything(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const objects = doc.context.enumerateIndirectObjects().map(([, object]) => {
    if (!(object instanceof PDFRawStream)) return String(object);
    let content = object.contents;
    try {
      content = decodePDFRawStream(object).decode();
    } catch {
      // A picture.
    }
    return `${object.dict} ${Buffer.from(content).toString('latin1')}`;
  });
  return [Buffer.from(bytes).toString('latin1'), ...objects].join('\n').toLowerCase();
}
/** Whether the text is there, as plain letters or in either of the ways a PDF spells them out. */
function has(all: string, text: string): boolean {
  const codes = (digits: number) => [...text].map((char) => char.charCodeAt(0).toString(16).padStart(digits, '0')).join('');
  return [text.toLowerCase(), codes(2), codes(4)].some((form) => all.includes(form));
}

test('what was under a box is nowhere in the finished file, and the other pages are still text', async () => {
  const first = ['Name: MARIA PETROVA', 'EGN 8501011234 born in Sofia'];
  const source = await make((doc, font) => {
    write(doc, font, ...first);
    write(doc, font, 'KEEPTEXT on the second page');
  });
  const { hidden, bytes, result, leftovers } = await run(source, new Map([[0, [over(first, '8501011234')]]]));
  expect(hidden).toEqual(['8501011234']);
  expect(leftovers).toEqual([]);
  expect(await texts(result)).toEqual(['', 'KEEPTEXT on the second page']);

  // The whole page is gone as text, not only what the box covered.
  const [before, after] = [await everything(source), await everything(bytes)];
  for (const text of ['8501011234', 'MARIA', 'PETROVA', 'Sofia']) {
    expect(has(before, text)).toBe(true);
    expect(has(after, text)).toBe(false);
  }
  expect(has(after, 'KEEPTEXT')).toBe(true);

  // In its place there is one picture, as large as the page was.
  const page = (await PDFDocument.load(bytes)).getPage(0);
  expect(page.getSize()).toEqual({ width: WIDTH, height: HEIGHT });
  const drawn = page.node.Resources()!.entries().flatMap(([, list]) => (list as PDFDict).values());
  expect(drawn).toHaveLength(1);
  expect(Buffer.from((page.doc.context.lookup(drawn[0]) as PDFRawStream).contents)).toEqual(Buffer.from(JPEG));
});

test('a page saved as its pixels is shown as those pixels, gray or in colour', async () => {
  const source = await make((doc, font) => {
    write(doc, font, 'EGN 8501011234');
    write(doc, font, 'IBAN BG80BNBG96611020345678');
  });
  // Three across and two down, then two by two. No two rows or columns are alike, so a reader that turned the picture would show.
  const gray = [0, 128, 255, 255, 64, 0].map((level) => [level, level, level]);
  const colour = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]];
  const [first, second] = [await packed(readBack(gray)), await packed(readBack(colour))];
  expect([first!.gray, second!.gray]).toEqual([true, false]);
  const pictures = new Map<number, Picture>([
    [0, { bytes: first!.bytes, pixels: { width: 3, height: 2, gray: true }, width: WIDTH, height: HEIGHT }],
    [1, { bytes: second!.bytes, pixels: { width: 2, height: 2, gray: false }, width: WIDTH, height: HEIGHT }],
  ]);
  const bytes = await redact({ bytes: source, locked: false, password: '', pages: await refsOf(await open(source)) }, pictures);
  const result = await open(bytes);
  expect(await texts(result)).toEqual(['', '']);
  for (const text of ['8501011234', 'BG80BNBG96611020345678']) expect(has(await everything(bytes), text)).toBe(false);

  expect(await painted(await result.getPage(1))).toEqual({ width: 3, height: 2, across: WIDTH, up: HEIGHT, pixels: gray });
  expect(await painted(await result.getPage(2))).toEqual({ width: 2, height: 2, across: WIDTH, up: HEIGHT, pixels: colour });
});

/** A picture as a canvas hands it back: red, green and blue of every pixel, each of them solid unless it says otherwise. */
const readBack = (pixels: number[][]) => Uint8ClampedArray.from(pixels.flatMap(([red, green, blue, solid = 255]) => [red!, green!, blue!, solid]));

test('pixels take a byte each where there is no colour, and three where there is', async () => {
  // Some browsers change what a canvas hands back by a hair. That is not colour.
  const gray = await packed(readBack([[0, 1, 0], [128, 127, 130], [255, 252, 255]]));
  expect(gray!.gray).toBe(true);
  expect([...inflateSync(gray!.bytes)]).toEqual([0, 128, 255]);

  const colour = await packed(readBack([[0, 0, 0], [128, 126, 130], [255, 255, 255]]));
  expect(colour!.gray).toBe(false);
  expect([...inflateSync(colour!.bytes)]).toEqual([0, 0, 0, 128, 126, 130, 255, 255, 255]);
});

test('pixels that would not come out lighter than the JPEG are not packed', async () => {
  // Paper as a scanner sees it has grain, and grain does not deflate. The same numbers every run.
  let seed = 1;
  const grain = Array.from({ length: 64 * 64 }, () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    const level = 200 + (seed >> 16) % 56;
    return [level, level, level];
  });
  const white = Array.from({ length: 64 * 64 }, () => [255, 255, 255]);
  expect(await packed(readBack(grain), 1000)).toBeNull();
  expect((await packed(readBack(white), 1000))!.bytes.length).toBeLessThan(1000);
  // As heavy as the JPEG is not lighter than it.
  const { length } = (await packed(readBack(white)))!.bytes;
  expect(await packed(readBack(white), length)).toBeNull();
  expect(await packed(readBack(white), length + 1)).not.toBeNull();
});

describe('a box is saved only if it came back black', () => {
  // Three across and two down. The box is the two on the right of the top row.
  const box = [{ left: 1, top: 0, right: 3, bottom: 1 }];
  const around = [[200, 10, 10], [9, 9, 9], [255, 255, 255], [0, 0, 1]];
  const picture = (first: number[], second: number[]) => readBack([around[0]!, first, second, ...around.slice(1)]);

  test('a hair off black is black, and is saved as black to the last bit', () => {
    const data = picture([1, 0, 3], [0, 2, 0, 252]);
    blacken(data, 3, box);
    expect([...data]).toEqual([...picture([0, 0, 0], [0, 0, 0, 252])]);
  });

  test('anything else stops the save: the browser did not keep what was drawn', () => {
    // Gray, white, see-through, and black that lets what is under it show.
    for (const lost of [[4, 0, 0], [255, 255, 255], [0, 0, 0, 0], [0, 0, 0, 251]]) {
      expect(() => blacken(picture([0, 0, 0], lost), 3, box)).toThrow(CanvasLimitError);
      expect(() => blacken(picture(lost, [0, 0, 0]), 3, box)).toThrow(CanvasLimitError);
    }
  });

  test('a box of no pixels at all asks for nothing', () => {
    const data = picture([255, 255, 255], [255, 255, 255]);
    blacken(data, 3, [{ left: 2, top: 1, right: 2, bottom: 2 }, { left: 0, top: 1, right: 3, bottom: 1 }]);
    expect([...data]).toEqual([...picture([255, 255, 255], [255, 255, 255])]);
  });
});

/** The one picture a page draws, as a reader decodes it: its pixels from the top left, and how large it is put on the page. */
async function painted(page: PDFPageProxy) {
  const { fnArray, argsArray } = await page.getOperatorList();
  const images = fnArray.flatMap((fn, index) => (fn === OPS.paintImageXObject ? [index] : []));
  expect(images).toHaveLength(1);
  const [id, width, height] = argsArray[images[0]!] as [string, number, number];
  const { data } = await new Promise<{ data: Uint8ClampedArray }>((resolve) => page.objs.get(id, resolve));
  const each = data.length / (width * height);
  const pixels = Array.from({ length: width * height }, (_, index) => [...data.subarray(index * each, index * each + 3)]);
  // The picture is a unit square until this stretches it over the page.
  const placed = fnArray.lastIndexOf(OPS.transform, images[0]!);
  const [across, , , up] = argsArray[placed] as number[];
  return { width, height, across, up, pixels };
}

test('nothing else that could give it away is taken from the original', async () => {
  const secrets = [
    'SECRETTITLE', 'SECRETAUTHOR', 'SECRETSUBJECT', 'SECRETKEYWORD', 'SECRETDESCRIPTION', 'SECRETBOOKMARK', 'SECRETFILENAME', 'SECRETATTACHMENT',
    'SECRETSCRIPT', 'SECRETNOTE', 'SECRETWRITER', 'SECRETFIELD', 'SECRETVALUE', 'SECRETPLACE', 'SECRETLEFTOVER', 'SECRETPRIVATE', '8501011234',
  ];
  const source = await make(async (doc, font) => {
    const { context } = doc;
    const [first, second] = [write(doc, font, 'EGN 8501011234'), write(doc, font, 'KEEPTEXT')];
    // What the file says about itself, in both of the places for it.
    doc.setTitle('SECRETTITLE');
    doc.setAuthor('SECRETAUTHOR');
    doc.setSubject('SECRETSUBJECT');
    doc.setKeywords(['SECRETKEYWORD']);
    doc.catalog.set(n('Metadata'), context.register(context.stream('<dc:title>SECRETDESCRIPTION</dc:title>', { Type: 'Metadata', Subtype: 'XML' })));
    // The list of contents, a file attached to the document, and a script that runs when it opens.
    const outline = context.nextRef();
    const item = context.register(context.obj({ Title: PDFString.of('SECRETBOOKMARK'), Parent: outline, Dest: [first.ref, 'Fit'] }));
    context.assign(outline, context.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }));
    doc.catalog.set(n('Outlines'), outline);
    await doc.attach(new TextEncoder().encode('SECRETATTACHMENT'), 'SECRETFILENAME.txt', { mimeType: 'text/plain' });
    doc.addJavaScript('start', 'app.alert("SECRETSCRIPT")');
    // On the page itself: a note, a filled field, and what the program that made it kept for itself.
    annotate(first, { Subtype: 'Text', Contents: PDFString.of('SECRETNOTE'), T: PDFString.of('SECRETWRITER') });
    const field = doc.getForm().createTextField('SECRETFIELD');
    field.setText('SECRETVALUE');
    field.addToPage(first, { x: 20, y: 100, width: 100, height: 20 });
    first.node.set(n('PieceInfo'), context.obj({ App: { Private: PDFString.of('SECRETPRIVATE') } }));
    // The other page leads here, straight and by a name.
    annotate(second, { Subtype: 'Link', Dest: [first.ref, 'Fit'] });
    annotate(second, { Subtype: 'Link', A: { S: 'GoTo', D: PDFString.of('SECRETPLACE') } });
    doc.catalog.set(n('Dests'), context.obj({ SECRETPLACE: [first.ref, 'Fit'] }));
    // And what nothing leads to any more, as a page that was edited or deleted leaves behind.
    context.register(context.stream('BT (SECRETLEFTOVER) Tj ET'));
  });
  const { bytes, result, leftovers } = await run(source, new Map([[0, [over(['EGN 8501011234'], '8501011234')]]]));
  const [before, after] = [await everything(source), await everything(bytes)];
  for (const secret of secrets) {
    expect(has(before, secret), `${secret} was never there`).toBe(true);
    expect(has(after, secret), `${secret} is still there`).toBe(false);
  }
  expect(leftovers).toEqual([]);
  expect(await texts(result)).toEqual(['', 'KEEPTEXT']);
  expect(await result.getOutline()).toBeNull();
  expect(await result.getAttachments()).toBeNull();
  const { info, metadata } = await result.getMetadata();
  expect(metadata).toBeNull();
  expect(Object.keys(info).filter((key) => ['Title', 'Author', 'Subject', 'Keywords'].includes(key))).toEqual([]);

  // Both links still lead to the page, which is now the picture.
  const saved = await PDFDocument.load(bytes);
  const links = saved.getPage(1).node.Annots()!;
  expect(links.size()).toBe(2);
  for (let index = 0; index < 2; index++) expect(links.lookup(index, PDFDict).lookup(n('Dest'), PDFArray).get(0)).toBe(saved.getPage(0).ref);
  expect(saved.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  expect(saved.catalog.has(n('AcroForm'))).toBe(false);
});

test('an earlier version that the file still holds does not come along', async () => {
  // Many programs save a change by adding to the end of the file. What was there before stays in it.
  const written = (text: string) => `BT /F1 ${SIZE} Tf ${LEFT} 300 Td (${text}) Tj ET`;
  const first = await PDFDocument.create();
  const page = first.addPage([WIDTH, HEIGHT]);
  page.node.set(n('Resources'), first.context.obj({ Font: { F1: { Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier' } } }));
  page.node.set(n('Contents'), first.context.register(first.context.stream(written('BEFORE 8501011234'))));
  first.addPage([WIDTH, HEIGHT]);
  const saved = await first.save({ useObjectStreams: false });

  const edited = await PDFDocument.load(saved);
  const snapshot = edited.takeSnapshot();
  const changed = edited.getPage(0);
  const content = edited.context.register(edited.context.stream(written('AFTER edited')));
  changed.node.set(n('Contents'), content);
  snapshot.markRefsForSave([changed.ref, content]);
  const source = new Uint8Array(Buffer.concat([saved, await edited.saveIncremental(snapshot)]));

  const original = await open(source);
  expect(await texts(original)).toEqual(['AFTER edited', '']);
  expect(Buffer.from(source).includes('BEFORE 8501011234')).toBe(true);

  const bytes = await redact({ bytes: source, locked: false, password: '', pages: await refsOf(original) }, new Map([[1, picture]]));
  expect(await texts(await open(bytes))).toEqual(['AFTER edited', '']);
  const after = await everything(bytes);
  expect(has(after, 'AFTER edited')).toBe(true);
  for (const text of ['BEFORE', '8501011234']) expect(has(after, text)).toBe(false);
});

describe('the pages without a box', () => {
  test('keep their forms, which can still be filled in', async () => {
    const source = await make((doc, font) => {
      const pages = [write(doc, font, 'first'), write(doc, font, 'second'), write(doc, font, 'third')];
      pages.forEach((page, index) => {
        const field = doc.getForm().createTextField(`field${index}`);
        field.setText(`VALUE${index}`);
        field.addToPage(page, { x: 20, y: 100, width: 100, height: 20 });
      });
    });
    const { bytes, result } = await run(source, new Map([[1, [{ x: 0, y: 0, width: 50, height: 50 }]]]));
    expect(await texts(result)).toEqual(['first', '', 'third']);
    const form = (await PDFDocument.load(bytes)).getForm();
    expect(form.getFields().map((field) => field.getName())).toEqual(['field0', 'field2']);
    form.getTextField('field2').setText('New');
    await form.doc.save();
    const after = await everything(bytes);
    expect(has(after, 'VALUE1')).toBe(false);
  });

  test('keep their size and the way they are turned', async () => {
    const source = await make((doc, font) => {
      write(doc, font, 'turned').setRotation(degrees(90));
      write(doc, font, 'covered');
    });
    const { bytes } = await run(source, new Map([[1, [{ x: 0, y: 0, width: 50, height: 50 }]]]));
    const [turned, covered] = (await PDFDocument.load(bytes)).getPages() as [PDFPage, PDFPage];
    expect(turned.getRotation().angle).toBe(90);
    expect(turned.getSize()).toEqual({ width: WIDTH, height: HEIGHT });
    expect(covered.getRotation().angle).toBe(0);
  });

  test('keep what a digital signature looks like, without the certificate of the one who signed', async () => {
    // The certificate names its holder, and in some countries carries their personal number too.
    const source = await make((doc, font) => {
      const { context } = doc;
      write(doc, font, 'covered');
      const signed = write(doc, font, 'signed');
      const value = context.register(context.obj({
        Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached', Name: PDFString.of('SECRETSIGNER'),
        Contents: PDFHexString.of(Buffer.from('serialNumber=PNOBG-8501011234').toString('hex')),
      }));
      const look = context.register(context.stream('0 0 9 9 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9] }));
      const widget = context.register(context.obj({
        Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: PDFString.of('Signature1'), V: value, Rect: [20, 20, 120, 60], P: signed.ref, AP: { N: look },
      }));
      signed.node.addAnnot(widget);
      doc.catalog.set(n('AcroForm'), context.obj({ Fields: [widget], SigFlags: 3 }));
    });
    const { bytes, result } = await run(source, new Map([[0, [{ x: 0, y: 0, width: 50, height: 50 }]]]));
    const [before, after] = [await everything(source), await everything(bytes)];
    for (const secret of ['SECRETSIGNER', 'PNOBG', '8501011234']) {
      expect(has(before, secret), `${secret} was never there`).toBe(true);
      expect(has(after, secret), `${secret} is still there`).toBe(false);
    }
    const [kept] = await (await result.getPage(2)).getAnnotations();
    expect(kept).toMatchObject({ subtype: 'Stamp', hasAppearance: true });
    expect(await result.getSignatures()).toBeNull();
  });

  test('a file with a password is read with it, and the new file has none', async () => {
    const locked = await PDFDocument.create();
    const font = await locked.embedFont(StandardFonts.Courier);
    const lines = ['LOCKED 8501011234'];
    write(locked, font, ...lines);
    write(locked, font, 'KEEPTEXT');
    locked.encrypt({ userPassword: 'abc', ownerPassword: 'abc' });
    const { hidden, result } = await run(await locked.save(), new Map([[0, [over(lines, '8501011234')]]]), 'abc');
    expect(hidden).toEqual(['8501011234']);
    expect(await texts(result)).toEqual(['', 'KEEPTEXT']);
  });

  test('a file that only asks for a password before it is changed is read without one', async () => {
    // Many bank statements: anyone may open them, and copying or editing is what the password is for.
    const guarded = await PDFDocument.create();
    const font = await guarded.embedFont(StandardFonts.Courier);
    const lines = ['GUARDED 8501011234'];
    write(guarded, font, ...lines);
    write(guarded, font, 'KEEPTEXT');
    guarded.encrypt({ userPassword: '', ownerPassword: 'owner', permissions: { copying: false, modifying: false } });
    const source = await guarded.save();
    expect(Buffer.from(source).includes('/Encrypt')).toBe(true);
    const { hidden, bytes, result } = await run(source, new Map([[0, [over(lines, '8501011234')]]]));
    expect(hidden).toEqual(['8501011234']);
    expect(await texts(result)).toEqual(['', 'KEEPTEXT']);
    expect(Buffer.from(bytes).includes('/Encrypt')).toBe(false);
  });

  test('a file that pdf-lib unlocked once is not taken for a locked one', async () => {
    const locked = await PDFDocument.create();
    const font = await locked.embedFont(StandardFonts.Courier);
    const lines = ['UNLOCKED 8501011234'];
    write(locked, font, ...lines);
    write(locked, font, 'KEEPTEXT');
    locked.encrypt({ userPassword: 'abc', ownerPassword: 'abc' });
    // Saved the way pdf-sign saves a file it opened with a password. The old list of objects stays in
    // the file and still says that it is locked, though nothing in it is: any reader opens it.
    const source = await (await PDFDocument.load(await locked.save(), { password: 'abc', updateMetadata: false })).save({ updateFieldAppearances: false });
    expect(Buffer.from(source).includes('/Encrypt')).toBe(true);
    expect(await isLocked(await open(source))).toBe(false);

    const { hidden, bytes, result } = await run(source, new Map([[0, [over(lines, '8501011234')]]]));
    expect(hidden).toEqual(['8501011234']);
    expect(await texts(result)).toEqual(['', 'KEEPTEXT']);
    expect(Buffer.from(bytes).includes('/Encrypt')).toBe(false);
  });
});

describe('what cannot be done safely is not done', () => {
  test('a page to keep whose content cannot be read', async () => {
    const source = await make((doc, font) => {
      write(doc, font, 'covered');
      // Packed in a way that only a reader of pictures would know.
      write(doc, font, '').node.set(n('Contents'), doc.context.register(doc.context.stream('0 0 9 9 re f', { Filter: 'JPXDecode' })));
    });
    const pages = await refsOf(await open(source));
    const error = await redact({ bytes: source, locked: false, password: '', pages }, new Map([[0, picture]])).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(UnreadablePagesError);
    expect((error as UnreadablePagesError).pages).toEqual([1]);
    // With a box of its own it becomes a picture, and then there is nothing in it to read.
    await redact({ bytes: source, locked: false, password: '', pages }, new Map([[0, picture], [1, picture]]));
  });

  test('a file whose pages are not the ones that were shown', async () => {
    const source = await make((doc, font) => {
      write(doc, font, 'one');
      write(doc, font, 'two');
    });
    const pages = await refsOf(await open(source));
    // One fewer, or the same ones in another order: either way a picture would land on the wrong page.
    for (const other of [pages.slice(1), [...pages].reverse()]) {
      await expect(redact({ bytes: source, locked: false, password: '', pages: other }, new Map([[0, picture]]))).rejects.toThrow('not the ones');
    }
  });

  test('a page that should be a picture and still has text', async () => {
    const source = await make((doc, font) => void write(doc, font, 'STILLTEXT'));
    await expect(check(source, await open(source), [], new Map([[0, '']]))).rejects.toThrow('picture');
  });
});

describe('the text under the boxes', () => {
  const lines = ['Maria Petrova, EGN 8501011234,', 'ul. Shipka 12, Sofia 1000', 'IBAN BG80 BNBG 9661 1020 3456 78'];
  const read = async (boxes: Rect[], build: (page: PDFPage) => void = () => {}) => {
    const source = await make((doc, font) => build(write(doc, font, ...lines)));
    return (await textOf(await (await open(source)).getPage(1), boxes, measure)).hidden;
  };

  test('is only the letters they cover', async () => {
    expect(await read([over(lines, 'Petrova')])).toEqual(['Petrova']);
    expect(await read([over(lines, 'BG80 BNBG 9661 1020 3456 78')])).toEqual(['BG80 BNBG 9661 1020 3456 78']);
    expect(await read([{ x: 0, y: 0, width: WIDTH, height: 10 }])).toEqual([]);
  });

  test('comes a line at a time, without what the edges of a box catch', async () => {
    // Over two lines: "ria Petrova," of the first and ". Shipka 12," of the second.
    const [top, bottom] = [over(lines, 'ria Petrova,'), over(lines, '. Shipka 12,')];
    expect(top.x).toBe(bottom.x);
    expect(await read([{ ...top, height: bottom.y + bottom.height - top.y }])).toEqual(['ria Petrova', 'Shipka 12']);
  });

  test('is one text where boxes meet', async () => {
    expect(await read([over(lines, '85010'), over(lines, '11234')])).toEqual(['8501011234']);
  });

  test('is found on a page that is shown turned', async () => {
    const source = await make((doc, font) => void write(doc, font, ...lines).setRotation(degrees(90)));
    const page = await (await open(source)).getPage(1);
    // Where pdf.js itself says the word is on the turned page.
    const viewport = page.getViewport({ scale: 1 });
    const start = LEFT + lines[0]!.indexOf('8501011234') * ADVANCE;
    const [x1, y1] = viewport.convertToViewportPoint(start, HEIGHT - TOP - 3) as [number, number];
    const [x2, y2] = viewport.convertToViewportPoint(start + 10 * ADVANCE, HEIGHT - TOP + SIZE) as [number, number];
    const box = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
    expect(viewport.width).toBe(HEIGHT);
    expect((await textOf(page, [box], measure)).hidden).toEqual(['8501011234']);
  });

  test('is apart from what the page still shows', async () => {
    const source = await make((doc, font) => void write(doc, font, ...lines));
    const { hidden, shown } = await textOf(await (await open(source)).getPage(1), [over(lines, '8501011234')], measure);
    expect(hidden).toEqual(['8501011234']);
    // What stood on either side of a box does not run together.
    expect(shown.replace(/\s/g, '')).toBe(lines.join('').replace(/\s/g, '').replace('8501011234', '\0'));
  });

  test('includes what a form field or a note under a box says', async () => {
    const build = (page: PDFPage) => {
      const field = page.doc.getForm().createTextField('person');
      field.setText('FIELDVALUE');
      field.addToPage(page, { x: 20, y: 100, width: 100, height: 20 });
      annotate(page, { Subtype: 'Text', Rect: [200, 100, 220, 120], Contents: PDFString.of('NOTE first\nNOTE second'), T: PDFString.of('Writer') });
    };
    // In the tool's own measure the field is at 280 from the top, 20 high.
    expect(await read([{ x: 30, y: 285, width: 20, height: 10 }], build)).toEqual(['FIELDVALUE']);
    expect(await read([{ x: 195, y: 275, width: 30, height: 30 }], build)).toEqual(['NOTE first', 'NOTE second', 'Writer']);
    expect(await read([{ x: 0, y: 270, width: 21, height: 11 }], build)).toEqual([]);
  });

  test('includes where a link under a box leads', async () => {
    const build = (page: PDFPage) => annotate(page, { Subtype: 'Link', Rect: [20, 100, 120, 120], A: { S: 'URI', URI: PDFString.of('mailto:maria@example.com') } });
    expect(await read([{ x: 30, y: 285, width: 20, height: 10 }], build)).toEqual(['mailto:maria@example.com']);
  });
});

describe('the check of the finished file', () => {
  const first = ['Maria Petrova, EGN 8501011234, Sofia'];

  test('says where the same text is written again', async () => {
    const source = await make((doc, font) => {
      write(doc, font, ...first);
      write(doc, font, 'nothing of it here');
      write(doc, font, 'Signed by: MARIA  PETROVA', 'EGN: 850101 1234');
    });
    const { leftovers } = await run(source, new Map([[0, [over(first, 'Maria Petrova'), over(first, '8501011234')]]]));
    expect(leftovers).toEqual([{ text: 'Maria Petrova', pages: [2] }, { text: '8501011234', pages: [2] }]);
  });

  test('finds a long number also when the box took more of the line with it', async () => {
    const source = await make((doc, font) => {
      write(doc, font, ...first);
      write(doc, font, 'EGN: 8501011234');
    });
    const { hidden, leftovers } = await run(source, new Map([[0, [over(first, 'EGN 8501011234, Sofia')]]]));
    expect(hidden).toEqual(['EGN 8501011234, Sofia']);
    expect(leftovers).toEqual([{ text: '8501011234', pages: [1] }]);
  });

  test('looks at what form fields and notes say', async () => {
    const source = await make((doc, font) => {
      write(doc, font, ...first);
      const second = write(doc, font, 'a form');
      const field = doc.getForm().createTextField('person');
      field.setText('Maria Petrova');
      field.addToPage(second, { x: 20, y: 100, width: 100, height: 20 });
      annotate(write(doc, font, 'a note'), { Subtype: 'Text', Contents: PDFString.of('call 8501011234') });
    });
    const { leftovers } = await run(source, new Map([[0, [over(first, 'Maria Petrova'), over(first, '8501011234')]]]));
    expect(leftovers).toEqual([{ text: 'Maria Petrova', pages: [1] }, { text: '8501011234', pages: [2] }]);
  });

  test('finds a number written in groups, and an address for mail', async () => {
    const lines = ['IBAN: BG80 BNBG 9661 1020 3456 78', 'mail: maria@example.com, home'];
    const source = await make((doc, font) => {
      write(doc, font, ...lines);
      write(doc, font, 'Pay to BG80BNBG96611020345678', 'or write to Maria@Example.com');
    });
    const whole = { x: 0, y: 0, width: WIDTH, height: TOP + LINE + SIZE };
    const { hidden, leftovers } = await run(source, new Map([[0, [whole]]]));
    expect(hidden).toEqual(lines);
    expect(leftovers).toEqual([{ text: '9661 1020 3456 78', pages: [1] }, { text: 'maria@example.com', pages: [1] }]);
  });

  test('says when the page itself shows the same text outside its boxes', async () => {
    // The page becomes a picture, and in a picture nothing can be found. The words are still to be read in it.
    const lines = ['EGN 8501011234', 'once more: 8501011234'];
    const source = await make((doc, font) => {
      const page = write(doc, font, ...lines);
      const field = doc.getForm().createTextField('person');
      field.setText('Maria Petrova');
      field.addToPage(page, { x: 20, y: 100, width: 100, height: 20 });
      write(doc, font, 'Maria Petrova');
    });
    const first = over(lines, '8501011234');
    expect((await run(source, new Map([[0, [first]]]))).leftovers).toEqual([{ text: '8501011234', pages: [0] }]);
    const both = [first, { ...first, x: LEFT + lines[1]!.indexOf('8501011234') * ADVANCE, y: first.y + LINE }];
    expect((await run(source, new Map([[0, both]]))).leftovers).toEqual([]);
    // The field of the first page is drawn in its picture, with what it holds.
    expect((await run(source, new Map([[0, both], [1, [over(['Maria Petrova'], 'Maria Petrova')]]]))).leftovers).toEqual([{ text: 'Maria Petrova', pages: [0] }]);
  });

  test('finds where a link leads', async () => {
    const lines = ['write to maria@example.com'];
    const source = await make((doc, font) => {
      write(doc, font, ...lines);
      annotate(write(doc, font, 'contacts'), { Subtype: 'Link', A: { S: 'URI', URI: PDFString.of('mailto:maria@example.com') } });
    });
    const { leftovers } = await run(source, new Map([[0, [over(lines, 'maria@example.com')]]]));
    expect(leftovers).toEqual([{ text: 'maria@example.com', pages: [1] }]);
  });

  test('does not go by what is too short to mean anything', async () => {
    const source = await make((doc, font) => {
      write(doc, font, ...first);
      write(doc, font, 'EGN and Sofia again');
    });
    const { hidden, leftovers } = await run(source, new Map([[0, [over(first, 'EGN')]]]));
    expect(hidden).toEqual(['EGN']);
    expect(leftovers).toEqual([]);
  });

  test('says when the name of the file gives it away', () => {
    expect(named('Statement_BG80BNBG96611020345678_2026-11.pdf', ['IBAN: BG80 BNBG 9661 1020 3456 78'])).toBe(true);
    expect(named('Contract Maria_Petrova.pdf', ['Maria Petrova'])).toBe(true);
    expect(named('contract-2026.pdf', ['Maria Petrova', 'No 12', 'EGN 8501011234'])).toBe(false);
  });

  test('finds what is in the file but on no page', async () => {
    // Not something this tool leaves behind: files made to look as if it had.
    const planted = async (plant: (doc: PDFDocument) => void) => {
      const doc = await PDFDocument.create();
      doc.addPage([WIDTH, HEIGHT]);
      plant(doc);
      const bytes = await doc.save();
      return check(bytes, await open(bytes), ['Maria Petrova', '8501011234'], new Map());
    };
    const stream = (doc: PDFDocument, content: string) => void doc.context.register(doc.context.flateStream(content));
    const number = [{ text: '8501011234', pages: [] }];
    expect(await planted((doc) => doc.setTitle('The contract of Maria Petrova'))).toEqual([{ text: 'Maria Petrova', pages: [] }]);
    expect(await planted((doc) => stream(doc, 'BT (EGN 8501011234) Tj ET'))).toEqual(number);
    // Written in pieces, to space the letters out.
    expect(await planted((doc) => stream(doc, 'BT [(85010) -20 (11) 15.5 (234)] TJ ET'))).toEqual(number);
    expect(await planted((doc) => stream(doc, 'BT <38353031303131323334> Tj ET'))).toEqual(number);
    expect(await planted((doc) => stream(doc, '<rdf:li>Мария: 8501011234</rdf:li>'))).toEqual(number);
    expect(await planted(() => {})).toEqual([]);
  });
});
