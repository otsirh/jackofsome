import {
  clip, concatTransformationMatrix, degrees, drawObject, endPath, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFString,
  popGraphicsState, pushGraphicsState, rectangle, rgb, StandardFonts, decodePDFRawStream, type PDFContext, type PDFFont, type PDFPage, type PDFRef,
} from '@cantoo/pdf-lib';
import { CanvasLimitError } from '@jackofsome/image';
import { deflateSync, inflateSync } from 'node:zlib';
import { getDocument, OPS, Util, VerbosityLevel, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test, vi } from 'vitest';
import { sumForm } from '../../../packages/e2e/src/samples/sumForm.ts';
import { fillIn } from '../../../packages/pdf/test/fillIn.ts';
import type { Cover, Rect } from '../src/boxes.ts';
import { check, named } from '../src/engine/check.ts';
import { textOf, tidy } from '../src/engine/hidden.ts';
import { lettersOf } from '../src/engine/letters.ts';
import { blacken, packed } from '../src/engine/pixels.ts';
import { alsoPictures, beyondEdges, loadOriginal, redact, UnreadablePagesError, type Picture } from '../src/engine/redact.ts';
import { repeatsOn, uncovered } from '../src/engine/repeats.ts';

const n = PDFName.of;
const [WIDTH, HEIGHT, SIZE, LEFT, TOP, LINE] = [300, 400, 10, 20, 40, 20];
/** In Courier every letter is as wide as the next, so a box can be put over exactly the words it should cover. */
const ADVANCE = SIZE * 0.6;

/** The smallest valid JPEG header is enough: only its size is read here. A real picture is drawn in the browser. */
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);
const picture: Picture = { width: WIDTH, height: HEIGHT, parts: [{ x: 0, y: 0, width: WIDTH, height: HEIGHT, bytes: JPEG }] };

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

type Fonts = (context: PDFContext) => Record<string, Parameters<PDFContext['obj']>[0]>;
/** A page 400 high, drawn by these operators in Courier 10, where every letter is 6 wide. */
async function drawn(operators: string, { fonts = () => ({}), more = () => ({}) }: { fonts?: Fonts; more?: Fonts } = {}): Promise<PDFPageProxy> {
  const doc = await PDFDocument.create();
  const { context } = doc;
  const courier = { Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier' };
  const { node } = doc.addPage([WIDTH, HEIGHT]);
  node.set(n('Resources'), context.obj({ Font: { F1: courier, ...fonts(context) }, ...more(context) }));
  node.set(n('Contents'), context.register(context.stream(operators)));
  return (await open(await doc.save())).getPage(1);
}
/** For the page above, a font F2 like the other, whose letters a, b, c… say these texts. */
function saying(...says: string[]): { fonts: Fonts } {
  const hex = (text: string) => Array.from({ length: text.length }, (_, index) => text.charCodeAt(index).toString(16).padStart(4, '0')).join('');
  const lines = says.map((text, index) => `<${(0x61 + index).toString(16)}> <${hex(text)}>`);
  const codes = `1 begincodespacerange <00> <ff> endcodespacerange ${lines.length} beginbfchar ${lines.join(' ')} endbfchar`;
  return { fonts: (context) => ({ F2: { Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier', ToUnicode: context.register(context.stream(codes)) } }) };
}

const open = (bytes: Uint8Array, password = ''): Promise<PDFDocumentProxy> => getDocument({ data: bytes.slice(), password, verbosity: 0 }).promise;
/** Boxes for every place where a page says one of these texts and none of `boxes` hides it. */
const repeatsOf = async (page: PDFPageProxy, texts: string[], boxes: Rect[]) => uncovered(await repeatsOn(page, texts), boxes);
/** The way the check opens a file of its own. */
const opener = async (bytes: Uint8Array) => ({ doc: await open(bytes), close: () => {} });
/** The pages as the reader names them, which is how the tool says which ones it showed. */
const refsOf = (doc: PDFDocumentProxy) => Promise.all(Array.from({ length: doc.numPages }, async (_, index) => (await doc.getPage(index + 1)).ref));
const texts = (doc: PDFDocumentProxy): Promise<string[]> =>
  Promise.all(Array.from({ length: doc.numPages }, async (_, index) => {
    const { items } = await (await doc.getPage(index + 1)).getTextContent();
    return items.map((item) => ('str' in item ? item.str : '')).join('');
  }));

/** What the tool does with a file and its boxes: reads what is under them, makes the new file, and checks it. */
async function run(source: Uint8Array, boxes: Map<number, Cover[]>, password: string | null = null) {
  const original = await open(source, password ?? '');
  const file = await loadOriginal({ bytes: source, password, pages: await refsOf(original) });
  const others = await alsoPictures(file, original, boxes);
  const hidden: string[] = [];
  const shown = new Map<number, string>();
  for (const index of [...boxes.keys(), ...others]) {
    const text = await textOf(await original.getPage(index + 1), boxes.get(index) ?? []);
    hidden.push(...text.hidden);
    shown.set(index, text.shown);
  }
  const bytes = await redact(file, new Map(Array.from(shown.keys(), (index) => [index, picture])));
  const result = await open(bytes);
  return { hidden, bytes, result, others, ...await check(bytes, result, hidden, shown, opener) };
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
    return `${object.dict} ${Buffer.from(content).toString('latin1')} ${packedIn(Buffer.from(content))}`;
  });
  return [Buffer.from(bytes).toString('latin1'), ...objects].join('\n').toLowerCase();
}
/** What a program packed by itself before it put it into the file. */
function packedIn(content: Buffer): string {
  for (let at = content.indexOf('x\x9c', 0, 'latin1'); at >= 0; at = content.indexOf('x\x9c', at + 1, 'latin1')) {
    try {
      return inflateSync(content.subarray(at)).toString('latin1');
    } catch {
      // Only two bytes that look like it.
    }
  }
  return '';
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

test('a box in one place of a page that the file lists twice leaves the other place as it was', async () => {
  const lines = ['Name: MARIA PETROVA'];
  const source = await make((doc, font) => {
    const page = write(doc, font, ...lines);
    write(doc, font, 'KEEPTEXT');
    doc.catalog.insertLeafNode(page.ref, 1);
  });
  for (const place of [0, 1]) {
    const { result, leftovers } = await run(source, new Map([[place, [over(lines, 'MARIA')]]]));
    expect(await texts(result)).toEqual([place === 0 ? '' : lines[0], place === 1 ? '' : lines[0], 'KEEPTEXT']);
    // The person has not covered it there, and is told that it can still be read.
    expect(leftovers).toEqual([{ text: 'MARIA', pages: [1 - place] }]);
  }
  expect(await texts((await run(source, new Map([[0, [over(lines, 'MARIA')]], [1, [over(lines, 'MARIA')]]]))).result)).toEqual(['', '', 'KEEPTEXT']);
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
  const whole = { x: 0, y: 0, width: WIDTH, height: HEIGHT };
  // The second page is one of those that are saved in parts: the lower one lies over the end of the upper one.
  const [upper, lower] = [{ ...whole, height: 220 }, { ...whole, y: 200, height: 200 }];
  const pictures = new Map<number, Picture>([
    [0, { width: WIDTH, height: HEIGHT, parts: [{ ...whole, bytes: first!.bytes, pixels: { width: 3, height: 2, gray: true } }] }],
    [1, { width: WIDTH, height: HEIGHT, parts: [{ ...upper, bytes: first!.bytes, pixels: { width: 3, height: 2, gray: true } }, { ...lower, bytes: second!.bytes, pixels: { width: 2, height: 2, gray: false } }] }],
  ]);
  const bytes = await redact(await loadOriginal({ bytes: source, password: null, pages: await refsOf(await open(source)) }), pictures);
  const result = await open(bytes);
  expect(await texts(result)).toEqual(['', '']);
  for (const text of ['8501011234', 'BG80BNBG96611020345678']) expect(has(await everything(bytes), text)).toBe(false);

  // On a page everything is counted from its foot.
  expect(await painted(await result.getPage(1))).toEqual([{ width: 3, height: 2, place: [WIDTH, 0, 0, HEIGHT, 0, 0], pixels: gray }]);
  expect(await painted(await result.getPage(2))).toEqual([
    { width: 3, height: 2, place: [WIDTH, 0, 0, 220, 0, HEIGHT - 220], pixels: gray },
    { width: 2, height: 2, place: [WIDTH, 0, 0, 200, 0, 0], pixels: colour },
  ]);
});

test('a page larger than any may be in units of one point is as large as it was, in larger ones', async () => {
  // A plan of ten metres and more. The upper third of it is white.
  const [width, height] = [36_000, 18_000];
  const source = await make((doc, font) => void write(doc, font, 'PLAN'));
  const original = await loadOriginal({ bytes: source, password: null, pages: await refsOf(await open(source)) });
  const page = await (await open(await redact(original, new Map([[0, { width, height, parts: [{ x: 0, y: 6000, width, height: 12_000, bytes: JPEG }] }]])))).getPage(1);
  expect(page.getViewport({ scale: 1 })).toMatchObject({ width, height });
  expect(Math.max(...page.view)).toBeLessThanOrEqual(14_400);

  const { fnArray, argsArray } = await page.getOperatorList();
  const place = fnArray.flatMap((fn, index) => (fn === OPS.transform ? [argsArray[index] as number[]] : [])).reduce((one, other) => Util.transform(one, other) as number[]);
  expect(place.map((part) => Math.round(part * page.userUnit))).toEqual([width, 0, 0, 12_000, 0, 0]);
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

/** The pictures a page draws, one after another, as a reader decodes them: their pixels from the top left, and the place of each on the page. */
async function painted(page: PDFPageProxy) {
  const { fnArray, argsArray } = await page.getOperatorList();
  const images = fnArray.flatMap((fn, index) => (fn === OPS.paintImageXObject ? [index] : []));
  return Promise.all(images.map(async (image) => {
    const [id, width, height] = argsArray[image] as [string, number, number];
    const { data } = await new Promise<{ data: Uint8ClampedArray }>((resolve) => page.objs.get(id, resolve));
    const each = data.length / (width * height);
    const pixels = Array.from({ length: width * height }, (_, index) => [...data.subarray(index * each, index * each + 3)]);
    // The picture is a unit square until this stretches it over its place.
    const place = [...(argsArray[fnArray.lastIndexOf(OPS.transform, image)] as number[])];
    return { width, height, place, pixels };
  }));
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

test('what a program keeps for itself on a page that stays does not come along: it holds the covered page as well', async () => {
  const lines = ['Buyer: MARIA PETROVA'];
  const source = await make((doc, font) => {
    const { context } = doc;
    const first = write(doc, font, 'KEEPTEXT');
    write(doc, font, ...lines);
    // Illustrator hangs its whole document on the first page, all of the pages, packed once more by itself.
    const own = (word: string) => {
      const packed = Buffer.concat([Buffer.from('%AI12_CompressedData'), deflateSync(`(${word}: MARIA PETROVA) Tj`)]);
      return { Illustrator: { Private: { AIPrivateData1: context.register(context.flateStream(packed)) } } };
    };
    first.node.set(n('PieceInfo'), context.obj(own('SECRETPAGE')));
    // A drawing that was placed on the page has its own, and the table that the page was made from may be attached to it.
    const logo = context.stream('0 0 9 9 re f % KEEPDRAWING', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9], PieceInfo: own('SECRETDRAWING') });
    first.pushOperators(drawObject(first.node.newXObject('Logo', context.register(logo))));
    const table = context.register(context.flateStream('SECRETTABLE: MARIA PETROVA', { Type: 'EmbeddedFile' }));
    first.node.set(n('AF'), context.obj([{ Type: 'Filespec', UF: PDFString.of('SECRETNAME.csv'), EF: { F: table }, AFRelationship: 'Source' }]));
  });
  const { bytes, result, leftovers } = await run(source, new Map([[1, [over(lines, 'MARIA PETROVA')]]]));
  const [before, after] = [await everything(source), await everything(bytes)];
  for (const secret of ['SECRETPAGE', 'SECRETDRAWING', 'SECRETTABLE', 'SECRETNAME', 'PETROVA']) {
    expect(has(before, secret), `${secret} was never there`).toBe(true);
    expect(has(after, secret), `${secret} is still there`).toBe(false);
  }
  expect(leftovers).toEqual([]);
  expect(await texts(result)).toEqual(['KEEPTEXT', '']);
  expect(has(after, 'KEEPDRAWING')).toBe(true);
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

  const bytes = await redact(await loadOriginal({ bytes: source, password: null, pages: await refsOf(original) }), new Map([[1, picture]]));
  expect(await texts(await open(bytes))).toEqual(['AFTER edited', '']);
  const after = await everything(bytes);
  expect(has(after, 'AFTER edited')).toBe(true);
  for (const text of ['BEFORE', '8501011234']) expect(has(after, text)).toBe(false);
});

describe('what several pages have in common', () => {
  /** A picture that a search through the file finds by its pixels. */
  const pictureOf = ({ context }: PDFDocument, words: string, height = 30) =>
    context.register(context.stream(words.repeat(height), { Type: 'XObject', Subtype: 'Image', Width: words.length, Height: height, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
  const drawing = ({ context }: PDFDocument, { ref }: PDFFont, content: string, more: Exclude<Parameters<PDFContext['stream']>[1], undefined> = {}) =>
    context.register(context.stream(content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, WIDTH, HEIGHT], Resources: { Font: { F1: ref }, ...more } }));
  /** Draws it with this corner at the lower left, and as large as it says. */
  const place = (page: PDFPage, image: PDFRef, [x, y, width, height]: [number, number, number, number]) =>
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(width, 0, 0, height, x, y), drawObject(page.node.newXObject('Im', image)), popGraphicsState());

  test('is not left in a page that shows another part of the picture under a box', async () => {
    const source = await make((doc, font) => {
      const image = pictureOf(doc, 'SECRETPICTURE');
      ['one', 'two', 'three'].forEach((line, index) => place(write(doc, font, line), image, [0, HEIGHT * (index - 2), WIDTH, 3 * HEIGHT]));
      write(doc, font, 'KEEPTEXT');
    });
    const { others, result, bytes, leftovers } = await run(source, new Map([[1, [{ x: 50, y: 100, width: 100, height: 50 }]]]));
    expect(others).toEqual([0, 2]);
    expect(leftovers).toEqual([]);
    expect(await texts(result)).toEqual(['', '', '', 'KEEPTEXT']);
    const [before, after] = [await everything(source), await everything(bytes)];
    for (const text of ['SECRETPICTURE', 'three']) {
      expect(has(before, text), `${text} was never there`).toBe(true);
      expect(has(after, text), `${text} is still there`).toBe(false);
    }
  });

  test('is not left under the white margin of the next page, and lies right beyond the edge of it, also on a page that is turned', async () => {
    const source = await make((doc) => {
      const image = pictureOf(doc, 'SECRETPICTURE');
      for (const index of [0, 1]) {
        const page = doc.addPage([WIDTH, HEIGHT]);
        // The picture moves up by the 360 points between the margins of 20.
        place(page, image, [0, 360 * index - 700, WIDTH, 1080]);
        for (const y of [0, 380]) page.drawRectangle({ x: 0, y, width: WIDTH, height: 20, color: rgb(1, 1, 1) });
      }
      doc.getPage(1).setRotation(degrees(90));
    });
    const boxes = new Map([[0, [{ x: 50, y: 350, width: 100, height: 20 }]]]);
    const { others, bytes } = await run(source, boxes);
    expect(others).toEqual([1]);
    expect(has(await everything(source), 'SECRETPICTURE')).toBe(true);
    expect(has(await everything(bytes), 'SECRETPICTURE')).toBe(false);

    const shown = await open(source);
    const file = await loadOriginal({ bytes: source, password: null, pages: await refsOf(shown) });
    // To the reader, all that was up is now to the right. The other margin is far away from there.
    expect((await beyondEdges(file, shown, boxes, [1])).get(1)).toEqual([{
      hidden: { x: 389, y: 49, width: 22, height: 102 }, seen: { x: 0, y: 0, width: 380, height: WIDTH }, picture: { x: -340, y: 0, width: 1080, height: WIDTH },
    }]);
  });

  test('stays if the others show it too: a contract keeps its text, whatever is covered on one page', async () => {
    const lines = ['', '', 'Clause: MARIA PETROVA'];
    const source = await make((doc, font) => {
      const logo = pictureOf(doc, 'KEEPLOGO');
      const head = drawing(doc, font, 'BT /F1 10 Tf 20 370 Td (ACME Ltd) Tj ET q 40 0 0 40 250 350 cm /Logo Do Q', { XObject: { Logo: logo } });
      for (const own of [lines, ['', '', 'second'], ['', '', 'third']]) {
        const page = write(doc, font, ...own);
        page.pushOperators(drawObject(page.node.newXObject('Head', head)));
      }
    });
    for (const box of [over(lines, 'MARIA PETROVA'), { x: 240, y: 5, width: 60, height: 50 }, { x: 0, y: 0, width: WIDTH, height: HEIGHT }]) {
      const { others, result, bytes } = await run(source, new Map([[0, [box]]]));
      expect(others).toEqual([]);
      expect(await texts(result)).toEqual(['', 'secondACME Ltd', 'thirdACME Ltd']);
      expect(has(await everything(bytes), 'KEEPLOGO')).toBe(true);
    }
  });

  test('is only asked for on the pages where it can be seen', async () => {
    const lines = ['MARIA PETROVA Price list'];
    const source = await make((doc, font) => {
      const sheet = drawing(doc, font, `BT /F1 10 Tf ${LEFT} ${HEIGHT - TOP} Td (${lines[0]}) Tj ET`);
      // The left half of the sheet, the right one, and both.
      for (const [left, width] of [[0, 101], [101, 199], [0, WIDTH]]) {
        const page = write(doc, font);
        const name = page.node.newXObject('Sheet', sheet);
        page.pushOperators(pushGraphicsState(), rectangle(left!, 0, width!, HEIGHT), clip(), endPath(), drawObject(name), popGraphicsState());
      }
    });
    const { others, result, leftovers } = await run(source, new Map([[0, [over(lines, 'MARIA PETROVA')]]]));
    // The second page would bring it along. As a picture, it shows no more than it did.
    expect(others).toEqual([1]);
    expect(await texts(result)).toEqual(['', '', lines[0]]);
    expect(leftovers).toEqual([{ text: 'MARIA PETROVA', pages: [2] }]);
  });

  test('is what lies under the box, also on a page that is turned, cut to a part of it and shown twice as large', async () => {
    const source = await make((doc, font) => {
      const images = [pictureOf(doc, 'SECRETPICTURE'), pictureOf(doc, 'OTHERPICTURE')];
      const page = write(doc, font, 'covered');
      place(page, images[0]!, [60, 210, 50, 50]);
      place(page, images[1]!, [180, 110, 50, 50]);
      page.setRotation(degrees(90));
      page.setCropBox(50, 100, 200, 200);
      page.node.set(n('UserUnit'), PDFNumber.of(2));
      // On each of the others, half of one of them is past the edge.
      for (const image of images) place(write(doc, font, 'other'), image, [250, 200, 100, 100]);
    });
    // To the reader, all that was up is now to the right, and what was to the right is down.
    const boxes: Rect[] = [{ x: 240, y: 40, width: 60, height: 40 }, { x: 40, y: 280, width: 60, height: 40 }];
    expect((await run(source, new Map([[0, [boxes[0]!]]]))).others).toEqual([1]);
    expect((await run(source, new Map([[0, [boxes[1]!]]]))).others).toEqual([2]);
    expect((await run(source, new Map([[0, boxes]]))).others).toEqual([1, 2]);
  });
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

  test('look in every reader the way they were shown', async () => {
    // Only multiples of 90 are allowed. Of 45, pdf.js makes no turn at all and Preview on a Mac a quarter.
    const source = await make((doc, font) => {
      write(doc, font, 'odd').node.set(n('Rotate'), PDFNumber.of(45));
      write(doc, font, 'covered');
    });
    expect((await (await open(source)).getPage(1)).rotate).toBe(0);
    const { bytes } = await run(source, new Map([[1, [{ x: 0, y: 0, width: 50, height: 50 }]]]));
    expect((await PDFDocument.load(bytes)).getPage(0).getRotation().angle).toBe(0);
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
      doc.catalog.set(n('Perms'), context.obj({ DocMDP: value, UR3: value }));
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
    const { hidden, bytes, result } = await run(source, new Map([[0, [over(lines, '8501011234')]]]), '');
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
    const original = () => loadOriginal({ bytes: source, password: null, pages });
    const error = await redact(await original(), new Map([[0, picture]])).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(UnreadablePagesError);
    expect((error as UnreadablePagesError).pages).toEqual([1]);
    // With a box of its own it becomes a picture, and then there is nothing in it to read.
    await redact(await original(), new Map([[0, picture], [1, picture]]));
  });

  test('a file whose pages are not the ones that were shown', async () => {
    const source = await make((doc, font) => {
      write(doc, font, 'one');
      write(doc, font, 'two');
    });
    const pages = await refsOf(await open(source));
    // One fewer, or the same ones in another order: either way a picture would land on the wrong page.
    for (const other of [pages.slice(1), [...pages].reverse()]) {
      await expect(loadOriginal({ bytes: source, password: null, pages: other })).rejects.toThrow('not the ones');
    }
  });

  test('a page that should be a picture and still has text', async () => {
    const source = await make((doc, font) => void write(doc, font, 'STILLTEXT'));
    await expect(check(source, await open(source), [], new Map([[0, '']]), opener)).rejects.toThrow('picture');
  });
});

describe('where the letters are', () => {
  /** The letters and where the middle of each is, from the left and from the top. It is 3.5 above the line. */
  const middles = async (page: PDFPageProxy) =>
    (await lettersOf(page))[0]!.filter(({ text }) => text.trim()).map(({ text, rect }) => [
      text, Number((rect.x + rect.width / 2).toFixed(2)), Number((rect.y + rect.height / 2).toFixed(2)),
    ]);

  // Worked out by hand from the rules of the format, not from what pdf.js makes of it.
  test.each([
    ['one after another', 'BT /F1 10 Tf 20 300 Td (abc) Tj ET', [['a', 23, 96.5], ['b', 29, 96.5], ['c', 35, 96.5]]],
    ['pulled together and apart', 'BT /F1 10 Tf 20 300 Td [(a) -500 (b) 100 (c)] TJ ET', [['a', 23, 96.5], ['b', 34, 96.5], ['c', 39, 96.5]]],
    ['spaced out', 'BT /F1 10 Tf 2 Tc 5 Tw 20 300 Td (a bc) Tj ET', [['a', 23, 96.5], ['b', 44, 96.5], ['c', 52, 96.5]]],
    ['squeezed', 'BT /F1 10 Tf 50 Tz 2 Tc 20 300 Td [(ab) -500 (c)] TJ ET', [['a', 21.5, 96.5], ['b', 25.5, 96.5], ['c', 32, 96.5]]],
    ['raised', 'BT /F1 10 Tf 20 300 Td (a) Tj 4 Ts (b) Tj 0 Ts (c) Tj ET', [['a', 23, 96.5], ['b', 29, 92.5], ['c', 35, 96.5]]],
    ['on the next line', "BT /F1 10 Tf 12 TL 20 300 Td (a) Tj T* (b) Tj (c) ' 1 2 (d) \" 5 -20 TD (e) Tj T* (f) Tj ET",
      [['a', 23, 96.5], ['b', 23, 108.5], ['c', 23, 120.5], ['d', 23, 132.5], ['e', 28, 152.5], ['f', 28, 172.5]]],
    ['put with a matrix, and then moved', 'BT /F1 10 Tf 2 0 0 2 20 300 Tm (a) Tj 10 0 Td (b) Tj ET BT 20 200 Td (c) Tj ET', [['a', 26, 93], ['b', 46, 93], ['c', 23, 196.5]]],
    ['on a line that runs up the page', 'BT /F1 10 Tf 0 1 -1 0 100 100 Tm (ab) Tj ET', [['a', 96.5, 297], ['b', 96.5, 291]]],
    ['in a font of a size below zero', 'BT /F1 -10 Tf 100 300 Td (ab) Tj ET', [['a', 97, 103.5], ['b', 91, 103.5]]],
    ['on moved and scaled paper', 'q 2 0 0 2 10 -300 cm BT /F1 10 Tf 20 300 Td (a) Tj ET Q BT /F1 10 Tf 20 300 Td (b) Tj ET', [['a', 56, 93], ['b', 23, 96.5]]],
    ['after what is outside the page', 'BT /F1 10 Tf -500 300 Td (off) Tj 520 0 Td (ab) Tj 800 0 Td (off) Tj -800 -12 Td (c) Tj ET', [['a', 23, 96.5], ['b', 29, 96.5], ['c', 23, 108.5]]],
  ])('%s', async (_, operators, expected) => {
    expect(await middles(await drawn(operators))).toEqual(expected);
  });

  test('and once more by columns, if those are not drawn one after another', async () => {
    const read = async (operators: string) =>
      (await lettersOf(await drawn(operators))).map((letters) => letters.map(({ text }) => text).join('').replace(/\t+/g, '\t').trim());
    const column = (left: number, lines: string) => `BT /F1 10 Tf 12 TL ${left} 300 Td ${lines} ET`;
    expect(await read(`${column(20, '(ab) Tj T* (cd) Tj')} ${column(120, '(ef) Tj T* (gh) Tj')}`)).toEqual(['ab\ncd\nef\ngh']);
    const across = '(ab) Tj 100 0 Td (ef) Tj -100 -12 Td (cd) Tj 100 0 Td (gh) Tj -100 -40 Td (i) Tj ET';
    const both = ['ab\tef\ncd\tgh\ni', 'ab\ncd\n\0ef\ngh\n\0i\n\0'];
    expect(await read(`BT /F1 10 Tf 20 300 Td ${across}`)).toEqual(both);
    expect(await read(`BT /F1 10 Tf 0 1 -1 0 100 100 Tm ${across}`)).toEqual(both);
  });

  test('and which of them the page cuts away', async () => {
    // From the left the letters begin at 20, 26, 32, 38, 44 and 50.
    const line = 'BT /F1 10 Tf 20 300 Td (abcdef) Tj ET';
    const seen = async (operators: string, more?: Fonts) =>
      (await lettersOf(await drawn(operators, more && { more })))[0]!.map(({ text, isCutAway }) => (isCutAway ? '-' : text)).join('').trim();
    expect(await seen(`q 32 280 12 40 re W n ${line} Q`)).toBe('--cd--');
    // Half a letter can be read, and what comes after the Q is not cut any more.
    expect(await seen(`q 35 280 40 40 re W* n ${line} Q 1 0 0 1 0 -50 cm ${line}`)).toBe('--cdef\nabcdef');
    expect(await seen(`q 0 304 300 40 re W n ${line} Q`)).toBe('abcdef');
    expect(await seen(`q 0 308 300 40 re W n ${line} Q`)).toBe('------');
    // One cut after another, the second of them while everything is moved.
    expect(await seen(`q 0 280 38 40 re W n 1 0 0 1 10 0 cm 16 280 40 40 re W n 1 0 0 1 -10 0 cm ${line} Q`)).toBe('-bc---');
    // Some draw a word in two colours: all of it twice, and each time another part of it is cut away.
    expect(await seen(`q 0 280 35 40 re W n ${line} Q q 35 280 40 40 re W n ${line} Q`)).toBe('abcdef');
    expect(await seen('/Part Do', (context) => ({
      XObject: { Part: context.register(context.stream(line, { Type: 'XObject', Subtype: 'Form', BBox: [22, 280, 28, 320], Matrix: [1, 0, 0, 1, 100, 0] })) },
    }))).toBe('ab----');
  });

  test('in a form that is drawn on the page, and with a font that comes with other settings', async () => {
    const page = await drawn('q 1 0 0 1 10 0 cm /Form Do Q /State gs BT 20 200 Td (b) Tj ET', {
      more: (context) => {
        const font = context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier' }));
        const form = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, WIDTH, HEIGHT], Matrix: [1, 0, 0, 1, 100, 0], Resources: { Font: { F1: font } } };
        return {
          XObject: { Form: context.register(context.stream('BT /F1 10 Tf 20 300 Td (a) Tj ET', form)) },
          ExtGState: { State: { Font: [font, 10] } },
        };
      },
    });
    expect(await middles(page)).toEqual([['a', 133, 96.5], ['b', 23, 196.5]]);
  });

  test('by the widths of the font itself, however wide its letters are', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.TimesRoman);
    doc.addPage([WIDTH, HEIGHT]).drawText('WWWWWWWW iiiiiiii', { x: 20, y: 300, size: 10, font });
    const letters = await middles(await (await open(await doc.save())).getPage(1));
    const middle = (index: number, width: number) => 20 + font.widthOfTextAtSize('WWWWWWWW iiiiiiii'.slice(0, index), 10) + width / 2;
    expect(letters[7]).toEqual(['W', Number(middle(7, 9.44).toFixed(2)), 96.5]);
    expect(letters[8]).toEqual(['i', Number(middle(9, 2.78).toFixed(2)), 96.5]);
  });

  test('in text that runs from right to left, in the order it is read', async () => {
    // As it looks on paper, with the number after the word and to the left of it. The number itself runs from left to right.
    const letters = await middles(await drawn('BT /F2 10 Tf 20 300 Td (efghe dcba) Tj ET', saying('ש', 'ל', 'ו', 'ם', '1', '2', '/', '3')));
    expect(letters).toEqual([
      ['ש', 77, 96.5], ['ל', 71, 96.5], ['ו', 65, 96.5], ['ם', 59, 96.5],
      ['1', 23, 96.5], ['2', 29, 96.5], ['/', 35, 96.5], ['3', 41, 96.5], ['1', 47, 96.5],
    ]);
  });

  test('in a line that has a word from right to left in it', async () => {
    // A name with an address for mail in angle brackets. pdf.js leaves the brackets out.
    const says = saying('ש', 'ל', 'ו', 'ם', '<', 'x', '@', 'y', 'z', '.', 'k', 'm', '>');
    expect(await middles(await drawn('BT /F2 10 Tf 20 300 Td (dcba efghijklm) Tj 0 -20 Td (f) Tj ET', says))).toEqual([
      ['ש', 41, 96.5], ['ל', 35, 96.5], ['ו', 29, 96.5], ['ם', 23, 96.5],
      ['x', 59, 96.5], ['@', 65, 96.5], ['y', 71, 96.5], ['z', 77, 96.5], ['.', 83, 96.5], ['k', 89, 96.5], ['m', 95, 96.5],
      ['x', 23, 116.5],
    ]);
  });

  test('where one letter of the page is two of the text', async () => {
    // "ﬁ" as a single letter, and "عربي", which reads from right to left and has its last two letters drawn as one.
    const page = await drawn('BT /F2 10 Tf 20 300 Td (abc) Tj 0 -20 Td (fed) Tj ET', saying('o', 'ﬁ', 'x', 'ع', 'ر', 'ﰊ'));
    expect(await middles(page)).toEqual([['o', 23, 96.5], ['fi', 29, 96.5], ['x', 35, 96.5], ['ع', 35, 116.5], ['ر', 29, 116.5], ['بي', 23, 116.5]]);
  });

  test('with more room for marks that are drawn on their own, or one over another', async () => {
    // A Thai letter, the same with two marks over it, a mark alone, and a letter that has only one.
    const page = await drawn('BT /F2 10 Tf 20 300 Td (abcd) Tj ET', saying('น', 'นี้', '้', 'й'));
    expect((await lettersOf(page))[0]!.map(({ text, rect: { y, height } }) => [text, y, height])).toEqual([
      ['น', 90, 13], ['น', 87.5, 16], ['ี', 87.5, 16], ['้', 87.5, 16], ['้', 87.5, 16], ['й', 90, 13],
    ]);
  });

  test('in a column that runs down', async () => {
    const page = await drawn('BT /F2 10 Tf 100 300 Td <00610062> Tj ET', {
      fonts: (context) => {
        const down = { Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'Column', CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 }, DW: 1000 };
        const said = context.register(context.stream('1 begincodespacerange <0000> <ffff> endcodespacerange 2 beginbfchar <0061> <4e2d> <0062> <6587> endbfchar'));
        return { F2: { Type: 'Font', Subtype: 'Type0', BaseFont: 'Column', Encoding: 'Identity-V', DescendantFonts: [context.register(context.obj(down))], ToUnicode: said } };
      },
    });
    expect(await middles(page)).toEqual([['中', 100, 105], ['文', 100, 115]]);
  });

  test('in the middle of what the page shows of them, at its edge', async () => {
    // Half of the first letter is to the left of the page, and most of the second line is above it.
    const page = await drawn('BT /F1 10 Tf -3 300 Td (ab) Tj 23 98 Td (c) Tj ET');
    const letters = (await lettersOf(page))[0]!.filter(({ text }) => text.trim());
    expect(letters.map(({ rect }) => rect)).toEqual([
      { x: 0, y: 90, width: 4.5, height: 13 }, { x: 1.5, y: 90, width: 9, height: 13 }, { x: 18.5, y: 0, width: 9, height: 5 },
    ]);
  });

  test('as near as can be told, should pdf.js draw something else than it reads', async () => {
    const page = await drawn('BT /F1 10 Tf 20 300 Td (ab c) Tj ET');
    const silent = {
      getTextContent: page.getTextContent.bind(page), getViewport: page.getViewport.bind(page),
      getOperatorList: () => Promise.resolve({ fnArray: [], argsArray: [] }),
    } as unknown as PDFPageProxy;
    expect(await middles(silent)).toEqual([['a', 24, 96.5], ['b', 32, 96.5], ['c', 40, 96.5]]);
  });
});

describe('the text under the boxes', () => {
  const lines = ['Maria Petrova, EGN 8501011234,', 'ul. Shipka 12, Sofia 1000', 'IBAN BG80 BNBG 9661 1020 3456 78'];
  const read = async (boxes: Rect[], build: (page: PDFPage) => void = () => {}) => {
    const source = await make((doc, font) => build(write(doc, font, ...lines)));
    return (await textOf(await (await open(source)).getPage(1), boxes)).hidden;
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
    expect((await textOf(page, [box])).hidden).toEqual(['8501011234']);
  });

  test('is apart from what the page still shows', async () => {
    const source = await make((doc, font) => void write(doc, font, ...lines));
    const { hidden, shown } = await textOf(await (await open(source)).getPage(1), [over(lines, '8501011234')]);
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
    expect(await read([{ x: 20, y: 280, width: 100, height: 20 }], build)).toEqual(['FIELDVALUE']);
    // What is left of it on either side of the box can still be read.
    expect(await read([{ x: 30, y: 285, width: 20, height: 10 }], build)).toEqual(['IEL']);
    expect(await read([{ x: 195, y: 275, width: 30, height: 30 }], build)).toEqual(['NOTE first', 'NOTE second', 'Writer']);
    expect(await read([{ x: 0, y: 270, width: 21, height: 11 }], build)).toEqual([]);
  });

  test('is known already where a box was put over a text that was found', async () => {
    const lines = ['the contract of Maria', 'Petrova, EGN 8501011234'];
    const page = await (await open(await make((doc, font) => void write(doc, font, ...lines)))).getPage(1);
    const placed = [over(lines, 'Maria'), over(lines, 'Petrova')].map((box) => ({ ...box, says: 'Maria Petrova' }));
    // Not "Maria" and "Petrova", which may well stand elsewhere on their own.
    const { hidden, shown } = await textOf(page, [...placed, over(lines, '8501011234')]);
    expect(hidden).toEqual(['Maria Petrova', '8501011234']);
    expect(shown.replace(/[\s\0]+/g, ' ')).toBe('the contract of , EGN ');
  });

  test('keeps the marks that belong to its letters', () => {
    expect(tidy(' «सोनी», ')).toBe('सोनी');
    expect(tidy('- Сергей.'.normalize('NFD'))).toBe('Сергей'.normalize('NFD'));
  });

  test('includes where a link under a box leads', async () => {
    const build = (page: PDFPage) => annotate(page, { Subtype: 'Link', Rect: [20, 100, 120, 120], A: { S: 'URI', URI: PDFString.of('mailto:maria@example.com') } });
    expect(await read([{ x: 30, y: 285, width: 20, height: 10 }], build)).toEqual(['mailto:maria@example.com']);
  });
});

describe('the boxes over the same text elsewhere', () => {
  /** What they are for a page with these lines, and what the page says apart by whether they hide it. */
  const repeats = async (lines: string[], sought: string[], boxes: Rect[] = [], build: (page: PDFPage) => void = () => {}) => {
    const page = await (await open(await make((doc, font) => build(write(doc, font, ...lines))))).getPage(1);
    const found = await repeatsOf(page, sought, boxes);
    return { found, ...await textOf(page, [...boxes, ...found]) };
  };

  test('are over exactly the letters of it, however it is written', async () => {
    const lines = ['Signed by: MARIA  PETROVA, Sofia', 'account BG80 BNBG 9661 1020 3456 78 in leva', 'BG80BNBG96611020345678', 'nothing here'];
    const { found, shown } = await repeats(lines, ['Maria Petrova', 'BG80BNBG96611020345678']);
    expect(shown.replace(/[\s\0]+/g, ' ')).toBe('Signed by: , Sofia account in leva nothing here');
    // With a little room on every side: for tails and accents, and for letters that lean out of their own width.
    const place = (words: string, says: string) => {
      const { x, y, width, height } = over(lines, words);
      return { x: x - 1.5, y, width: width + 3, height, says };
    };
    expect(found).toEqual([
      place('BG80 BNBG 9661 1020 3456 78', 'BG80BNBG96611020345678'), place('BG80BNBG96611020345678', 'BG80BNBG96611020345678'),
      place('MARIA  PETROVA', 'Maria Petrova'),
    ]);
  });

  test('are in their place after letters that are spelled in two halves', async () => {
    // The bold and italic letters that some programs write formulas and headings with.
    const page = await drawn('BT /F2 10 Tf 20 300 Td (abab) Tj /F1 10 Tf 30 0 Td (EGN 8501011234) Tj ET', saying('𝐀', '𝑏'));
    expect(await repeatsOf(page, ['8501011234'], [])).toEqual([{ x: 72.5, y: 90, width: 63, height: 13, says: '8501011234' }]);
    expect(await repeatsOf(page, ['ABAB'], [])).toEqual([{ x: 18.5, y: 90, width: 27, height: 13, says: 'ABAB' }]);
  });

  test('are one for each line that it runs over', async () => {
    const { found, shown } = await repeats(['the contract of Maria', 'Petrova from Sofia'], ['Maria Petrova']);
    expect(shown.replace(/[\s\0]+/g, ' ')).toBe('the contract of from Sofia');
    expect(found.map(({ y }) => y)).toEqual([TOP - SIZE, TOP + LINE - SIZE]);
  });

  test('are not put twice, nor where one is already', async () => {
    const lines = ['Maria Petrova, EGN 8501011234', 'Maria Petrova'];
    // The number is a part of the longer text, which is looked for first.
    expect((await repeats(lines, ['8501011234', 'EGN 8501011234'])).found.map(({ says }) => says)).toEqual(['EGN 8501011234']);
    const { found } = await repeats(lines, ['Maria Petrova'], [over(lines, 'Maria Petrova')]);
    expect(found.map(({ y }) => y)).toEqual([TOP + LINE - SIZE]);
    // One that hides only a part of it is not enough.
    expect((await repeats(lines.slice(0, 1), ['Maria Petrova'], [over(lines, 'Maria')])).found).toHaveLength(1);
  });

  test('are on the page as it is shown, also when it is turned', async () => {
    const lines = ['EGN 8501011234 of Maria'];
    const { found, shown } = await repeats(lines, ['8501011234'], [], (page) => page.setRotation(degrees(90)));
    expect(shown.replace(/[\s\0]+/g, ' ')).toBe('EGN of Maria');
    const straight = over(lines, '8501011234');
    expect(found).toEqual([{ x: HEIGHT - straight.y - 13, y: straight.x - 1.5, width: 13, height: straight.width + 3, says: '8501011234' }]);
  });

  test('do not hide half a page for a line that runs across it', async () => {
    // Who a copy was made for is often written like this over every page.
    const { found, shown } = await repeats([], ['Maria Petrova'], [], (page) =>
      page.drawText('copy for Maria Petrova only', { x: 60, y: 100, size: 20, font: page.doc.embedStandardFont(StandardFonts.Courier), rotate: degrees(45) }));
    expect(shown.replace(/[\s\0]+/g, ' ')).toBe('copy for only');
    expect(found.length).toBeGreaterThan(5);
    for (const { width, height } of found) expect(Math.max(width, height)).toBeLessThan(45);
  });

  test('are over the whole of a field or a note that says it', async () => {
    const build = (page: PDFPage) => {
      const field = page.doc.getForm().createTextField('person');
      field.setText('Maria Petrova, Sofia');
      field.addToPage(page, { x: 20, y: 100, width: 100, height: 20, borderWidth: 0 });
      annotate(page, { Subtype: 'Square', Rect: [200, 100, 220, 120], Contents: PDFString.of('ask Maria\nPetrova') });
      // Filled in, but not to be seen.
      annotate(page, { Subtype: 'Widget', FT: 'Tx', T: PDFString.of('hidden'), V: PDFString.of('Maria Petrova'), F: 2, Rect: [0, 0, 0, 0] });
      // And one that is not on the page at all. Any box will do, since a picture of the page has no notes.
      annotate(page, { Subtype: 'FreeText', Rect: [900, 900, 950, 950], Contents: PDFString.of('Maria Petrova') });
    };
    const { found, shown } = await repeats(['a form'], ['Maria Petrova'], [], build);
    const says = 'Maria Petrova';
    expect(found.sort((a, b) => b.width - a.width || a.x - b.x)).toEqual([
      { x: 18, y: 278, width: 104, height: 24, says }, { x: 198, y: 278, width: 24, height: 24, says },
      { x: 0, y: HEIGHT - 4, width: 4, height: 4, says }, { x: WIDTH - 4, y: 0, width: 4, height: 4, says },
    ]);
    expect(shown.replace(/[\s\0]+/g, ' ').trim()).toBe('a form');
  });

  test('stay on the page, and are enough for what it shows of a text at its edge', async () => {
    const { found, shown } = await repeats([], ['8501011234'], [], (page) =>
      page.drawText('8501011234', { x: 0, y: HEIGHT - 2, size: SIZE, font: page.doc.embedStandardFont(StandardFonts.Courier) }));
    expect(found).toEqual([{ x: 0, y: 0, width: 61.5, height: 5, says: '8501011234' }]);
    expect(shown.replace(/[\s\0]/g, '')).toBe('');
  });

  test('are none when it is not there', async () => {
    expect((await repeats(['Maria Ivanova', 'EGN 8501011235'], ['Maria Petrova', '8501011234'])).found).toEqual([]);
  });

  test('leave nothing for the check to find', async () => {
    const lines = ['Maria Petrova, EGN 8501011234', 'mail: maria@example.com'];
    const source = await make((doc, font) => {
      write(doc, font, ...lines, 'Below: Maria', 'Petrova');
      write(doc, font, 'KEEPTEXT');
      write(doc, font, 'EGN 850101 1234 of MARIA PETROVA', 'and Maria Petrova once more').setRotation(degrees(270));
      const form = write(doc, font, 'a form');
      const field = doc.getForm().createTextField('person');
      field.setText('Maria Petrova');
      field.addToPage(form, { x: 20, y: 100, width: 100, height: 20 });
      annotate(write(doc, font, 'contacts'), { Subtype: 'Link', Rect: [20, 100, 120, 120], A: { S: 'URI', URI: PDFString.of('mailto:maria@example.com') } });
      annotate(write(doc, font, 'a note'), { Subtype: 'Text', Contents: PDFString.of('call 8501011234') });
    });
    const boxes = new Map<number, Cover[]>([[0, ['Maria Petrova', '8501011234', 'maria@example.com'].map((words) => over(lines, words))]]);
    const { leftovers } = await run(source, boxes);
    expect(leftovers).toEqual([
      { text: 'Maria Petrova', pages: [0, 2, 3] }, { text: '8501011234', pages: [2, 5] }, { text: 'maria@example.com', pages: [4] },
    ]);

    // What the button does: on every page that was named, boxes over all that was found.
    const original = await open(source);
    for (const index of new Set(leftovers.flatMap(({ pages }) => pages))) {
      const own = boxes.get(index) ?? [];
      boxes.set(index, [...own, ...await repeatsOf(await original.getPage(index + 1), leftovers.map(({ text }) => text), own)]);
    }
    const second = await run(source, boxes);
    expect(new Set(second.hidden)).toEqual(new Set(['Maria Petrova', '8501011234', 'maria@example.com']));
    expect(second.leftovers).toEqual([]);
    expect(await texts(second.result)).toEqual(['', 'KEEPTEXT', '', '', '', '']);
    const after = await everything(second.bytes);
    for (const text of ['Maria', 'Petrova', '8501011234', 'example.com']) expect(has(after, text)).toBe(false);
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

  test('finds the number in a line also where the whole line is', async () => {
    // It may stand there once more on its own, and a box over the line would leave that one.
    const source = await make((doc, font) => {
      write(doc, font, ...first);
      write(doc, font, ...first, 'and once more: 8501011234');
    });
    const { leftovers } = await run(source, new Map([[0, [over(first, 'EGN 8501011234')]]]));
    expect(leftovers).toEqual([{ text: 'EGN 8501011234', pages: [1] }, { text: '8501011234', pages: [1] }]);
    const found = await repeatsOf(await (await open(source)).getPage(2), leftovers.map(({ text }) => text), []);
    expect(found.map(({ says, y }) => [says, y])).toEqual([['EGN 8501011234', TOP - SIZE], ['8501011234', TOP + LINE - SIZE]]);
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

  test('tells the page of a note or a field that is not to be seen, and does not take it for seen in a picture', async () => {
    const source = await make((doc, font) => {
      const hidden = { F: 2, Rect: [20, 100, 120, 120] as number[] };
      annotate(write(doc, font, ...first), { Subtype: 'Widget', FT: 'Tx', T: PDFString.of('person'), V: PDFString.of('Maria Petrova'), ...hidden });
      annotate(write(doc, font, 'a note'), { Subtype: 'FreeText', Contents: PDFString.of('call 8501011234'), ...hidden });
    });
    const boxes = new Map([[0, [over(first, 'Maria Petrova'), over(first, '8501011234')]]]);
    const { leftovers, bytes } = await run(source, boxes);
    expect(leftovers).toEqual([{ text: '8501011234', pages: [1] }]);
    // The hidden field of the first page went away with the page.
    expect(has(await everything(bytes), 'Petrova')).toBe(false);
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
      write(doc, font, 'group A');
      write(doc, font, 'A and Sofia again');
    });
    const { hidden, leftovers } = await run(source, new Map([[0, [over(['group A'], 'A')]]]));
    expect(hidden).toEqual(['A']);
    expect(leftovers).toEqual([]);
  });

  test('takes a letter for the same letter however it is spelled', async () => {
    // Written as one, and as a letter with its mark after it, as a Mac spells the names of files.
    const [whole, apart] = ['Николай Йорданов'.normalize('NFC'), 'Николай Йорданов'.normalize('NFD')];
    expect(whole).not.toBe(apart);
    const doc = await PDFDocument.create();
    doc.addPage([WIDTH, HEIGHT]);
    doc.setTitle(`Договор с ${apart}`);
    const bytes = await doc.save();
    expect((await check(bytes, await open(bytes), [whole], new Map(), opener)).leftovers).toEqual([{ text: whole, pages: [] }]);
    expect(named(`${apart}.pdf`, [whole])).toBe(true);
    // And a mark does not make a short word long enough to be looked for inside others.
    expect(named('Тойота.pdf', ['той'.normalize('NFD')])).toBe(false);
    expect(named('ΓΙΩΡΓΟΣ ΠΑΠΑΣ.pdf', ['Γιωργος Παπας'])).toBe(true);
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
      return (await check(bytes, await open(bytes), ['Maria Petrova', '8501011234'], new Map(), opener)).leftovers;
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

  test('takes the pictures out so that the reader has nothing to complain of', async () => {
    const source = await make((doc, font) => void write(doc, font, 'Maria Petrova'));
    const { bytes, result } = await run(source, new Map([[0, [over(['Maria Petrova'], 'Maria')]]]));
    const complain = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const aloud = async (bytes: Uint8Array) => ({ doc: await getDocument({ data: bytes.slice(), verbosity: VerbosityLevel.WARNINGS }).promise, close: () => {} });
    await check(bytes, result, ['Maria'], new Map(), aloud);
    const said = complain.mock.calls.flat();
    complain.mockRestore();
    expect(said).toEqual([]);
  });
});

test('a form does not add up what is left of its numbers once one of them is on a page that is a picture, and its page is named', async () => {
  const { bytes } = sumForm('budget.pdf');
  const stopped: number[][] = [];
  const made = async (...pages: number[]) =>
    redact(await PDFDocument.load(bytes), new Map(pages.map((page) => [page, picture])), ({ stoppedOn }) => stopped.push(stoppedOn));
  expect(await fillIn(await made(), [['food', '50']])).toEqual({ food: '50', heating: '600', sum: '650' });
  expect(await fillIn(await made(1), [['food', '50']])).toEqual({ food: '50', sum: '700' });
  expect(stopped).toEqual([[], [0]]);
});
