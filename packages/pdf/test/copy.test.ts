import {
  PDFArray, PDFDict, PDFDocument, PDFHexString, PDFInvalidObject, PDFName, PDFNull, PDFPage, PDFRawStream, PDFRef, PDFStream, PDFString, decodePDFRawStream,
  type PDFContext, type PDFField, type PDFObject,
} from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import './ownWorker.ts';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { duplicate } from '../src/copy/duplicate.ts';
import { PageCopier } from '../src/copy/pages.ts';
import { load } from '../src/write.ts';
import { stream } from '../../e2e/src/samples/rawPdf.ts';
import { written } from './damaged.ts';

// What the copying does for whole pages is tested where it is used the most: tools/pdf-pages/test/assemble.test.ts.

const n = PDFName.of;

afterEach(() => void vi.useRealTimers());

async function make(build: (doc: PDFDocument) => void): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  build(doc);
  return PDFDocument.load(await doc.save({ updateFieldAppearances: false }));
}

/** A page with content written by hand. */
function drawn(doc: PDFDocument, content: string, resources: PDFObject = doc.context.obj({})): PDFPage {
  const added = doc.addPage([300, 400]);
  added.node.set(n('Contents'), doc.context.register(doc.context.flateStream(content)));
  added.node.set(n('Resources'), resources);
  return added;
}
const drawing = (doc: PDFDocument, content: string, extra: Parameters<PDFContext['stream']>[1] = {}) =>
  doc.context.register(doc.context.stream(content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], ...extra }));
const annotate = (page: PDFPage, annotation: Parameters<PDFContext['stream']>[1]) =>
  page.node.addAnnot(page.doc.context.register(page.doc.context.obj({ Type: 'Annot', Rect: [0, 0, 9, 9], ...annotation })));

/** A new file with only these pages of the document, and everything in it, with the streams unpacked. */
async function keep(doc: PDFDocument, indexes: number[], standIn?: (result: PDFDocument) => Map<number, PDFPage>) {
  const result = await PDFDocument.create();
  const copier = new PageCopier(result);
  const standIns = standIn?.(result) ?? new Map<number, PDFPage>();
  const copies = copier.copy(doc, indexes, standIns);
  for (let index = 0; index < doc.getPageCount(); index++) {
    const page = standIns.get(index) ?? copies[indexes.indexOf(index)];
    if (page) result.addPage(page);
  }
  copier.finish();
  const bytes = await result.save();
  const saved = await PDFDocument.load(bytes);
  return { bytes, saved, all: everything(saved), unread: copier.unread.map((page) => copies.indexOf(page)) };
}
const everything = (doc: PDFDocument) => doc.context.enumerateIndirectObjects().map(([, object]) => {
  if (!(object instanceof PDFRawStream)) return String(object);
  return `${object.dict} ${Buffer.from(unpacked(object)).toString('latin1')}`;
}).join('\n').toLowerCase();
function unpacked(stream: PDFRawStream): Uint8Array {
  try {
    return decodePDFRawStream(stream).decode();
  } catch {
    return stream.contents;
  }
}
/** Whether the text is there, as plain letters or in either of the ways a PDF spells them out. */
function has(all: string, text: string): boolean {
  const codes = (digits: number) => [...text].map((char) => char.charCodeAt(0).toString(16).padStart(digits, '0')).join('');
  return [text.toLowerCase(), codes(2), codes(4)].some((form) => all.includes(form));
}

test('a button cannot bring along a field of a page that was left out', async () => {
  const source = await make((doc) => {
    const [first, second] = [doc.addPage(), doc.addPage()];
    const form = doc.getForm();
    const kept = form.createTextField('kept');
    kept.setText('KEPTVALUE');
    kept.addToPage(first);
    const secret = form.createTextField('secret');
    secret.setText('HIDDENVALUE');
    secret.addToPage(second);
    // As a button that clears or sends the fields it names. The fields are named by reference.
    annotate(first, { Subtype: 'Link', A: { S: 'ResetForm', Fields: [kept.ref, secret.ref] } });
  });
  const { saved, all } = await keep(source, [0]);
  expect(has(all, 'KEPTVALUE')).toBe(true);
  expect(has(all, 'HIDDENVALUE')).toBe(false);
  const fields = saved.getPage(0).node.Annots()!.lookup(1, PDFDict).lookup(n('A'), PDFDict).lookup(n('Fields'), PDFArray);
  expect(fields.lookup(0)).toBe(saved.getForm().getTextField('kept').acroField.dict);
  expect(fields.get(1)).toBe(PDFNull);
});

test('a drawing does not carry what only other pages draw from a list they all share', async () => {
  // As when a program wraps each page of a file in a drawing and gives them all the one list of that file.
  const source = await make((doc) => {
    const shared = doc.context.register(doc.context.obj({ XObject: { Kept: drawing(doc, '% KEEPDRAWING'), Gone: drawing(doc, '% SECRETDRAWING') } }));
    const wrapped = (content: string) => doc.context.obj({ XObject: { Page: drawing(doc, content, { Resources: shared }) } });
    drawn(doc, '/Page Do', wrapped('/Kept Do'));
    drawn(doc, '/Page Do', wrapped('/Gone Do'));
  });
  const { saved, all } = await keep(source, [0]);
  expect(has(all, 'KEEPDRAWING')).toBe(true);
  expect(has(all, 'SECRETDRAWING')).toBe(false);
  const wrapper = saved.getPage(0).node.Resources()!.lookup(n('XObject'), PDFDict).lookup(n('Page'), PDFStream);
  expect(wrapper.dict.lookup(n('Resources'), PDFDict).lookup(n('XObject'), PDFDict).keys()).toEqual([n('Kept')]);
});

test('a drawing that two kept pages show keeps what it draws for both', async () => {
  const source = await make((doc) => {
    const logo = drawing(doc, '/Mark Do', { Resources: { XObject: { Mark: drawing(doc, '% LOGOMARK'), Spare: drawing(doc, '% SPAREDRAWING') } } });
    drawn(doc, '/Logo Do /Own Do', doc.context.obj({ XObject: { Logo: logo, Own: drawing(doc, '% FIRSTOWN') } }));
    drawn(doc, '/Logo Do', doc.context.obj({ XObject: { Logo: logo } }));
  });
  const { saved, all } = await keep(source, [0, 1]);
  for (const text of ['LOGOMARK', 'FIRSTOWN']) expect(has(all, text)).toBe(true);
  expect(has(all, 'SPAREDRAWING')).toBe(false);
  const logoOf = (index: number) => saved.getPage(index).node.Resources()!.lookup(n('XObject'), PDFDict).get(n('Logo'));
  expect(logoOf(0)).toBe(logoOf(1));
});

test('the structure for screen readers stays behind, also when an action points into it', async () => {
  const source = await make((doc) => {
    const [first] = [doc.addPage(), doc.addPage()];
    const element = doc.context.register(doc.context.obj({ Type: 'StructElem', S: 'P', ActualText: PDFString.of('SECRETTEXT') }));
    annotate(first!, { Subtype: 'Link', A: { S: 'URI', URI: PDFString.of('https://example.com/KEPTADDRESS'), Next: { S: 'GoTo', SD: [element, 'Fit'] } } });
  });
  const { all } = await keep(source, [0]);
  expect(has(all, 'KEPTADDRESS')).toBe(true);
  expect(has(all, 'SECRETTEXT')).toBe(false);
});

test('a link to a page that another one stands in for leads to that one', async () => {
  const source = await make((doc) => {
    const [first, second] = [drawn(doc, '% KEPTPAGE'), drawn(doc, '% REPLACEDPAGE')];
    annotate(first, { Subtype: 'Link', Dest: [second.ref, 'Fit'] });
    annotate(second, { Subtype: 'Text', Contents: PDFString.of('REPLACEDNOTE') });
  });
  const { saved, all } = await keep(source, [0], (result) => new Map([[1, PDFPage.create(result)]]));
  expect(saved.getPageCount()).toBe(2);
  expect(saved.getPage(0).node.Annots()!.lookup(0, PDFDict).lookup(n('Dest'), PDFArray).get(0)).toBe(saved.getPage(1).ref);
  expect(has(all, 'KEPTPAGE')).toBe(true);
  for (const text of ['REPLACEDPAGE', 'REPLACEDNOTE']) expect(has(all, text)).toBe(false);
});

test('a link that is written out in the list of the notes leads to the new page', async () => {
  const source = await make((doc) => {
    const [first, second] = [drawn(doc, '% KEPTPAGE'), drawn(doc, '')];
    first.node.set(n('Annots'), doc.context.obj([{ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [1, 'Fit'] }]));
    second.node.set(n('Annots'), doc.context.obj([]));
  });
  const { saved } = await keep(source, [0, 1]);
  expect(saved.getPage(0).node.Annots()!.lookup(0, PDFDict).lookup(n('Dest'), PDFArray).get(0)).toBe(saved.getPage(1).ref);
});

test('a link finds its place by a name, in whichever way that is written', async () => {
  const source = await make((doc) => {
    const [first, second] = [drawn(doc, ''), drawn(doc, '')];
    // As one byte for each letter, as two, and in the way that came with PDF 2.0.
    const names = [PDFString.of('place'), PDFHexString.fromText('място'), PDFHexString.fromBytes(new TextEncoder().encode('\uFEFFгласный'))];
    doc.catalog.set(n('Names'), doc.context.obj({ Dests: { Names: names.flatMap((name) => [name, [second.ref, 'Fit']]) } }));
    for (const name of names) annotate(first, { Subtype: 'Link', Dest: name });
  });
  const { saved } = await keep(source, [0, 1]);
  const links = saved.getPage(0).node.Annots()!;
  expect(links.asArray().map((_, index) => links.lookup(index, PDFDict).lookup(n('Dest'), PDFArray).get(0))).toEqual(Array(3).fill(saved.getPage(1).ref));
});

test('pages whose content cannot be read are named', async () => {
  const source = await make((doc) => {
    drawn(doc, '0 0 9 9 re f');
    // Packed in a way that only a reader of pictures would know.
    drawn(doc, '').node.set(n('Contents'), doc.context.register(doc.context.stream('0 0 9 9 re f', { Filter: 'JPXDecode' })));
  });
  expect((await keep(source, [0, 1])).unread).toEqual([1]);
});

// pdf.js gives up on a content that asks for something in such a list. Without the list it would show the text after that.
describe('a page keeps a list that is of no use', () => {
  const kept = async (list: (context: PDFContext) => PDFObject) => {
    const doc = await PDFDocument.create();
    const resources = doc.context.obj({});
    resources.set(n('Font'), list(doc.context));
    drawn(doc, 'BT /F1 9 Tf (Never shown) Tj ET', resources);
    const { saved, all } = await keep(doc, [0]);
    return { font: saved.getPage(0).node.Resources()!.lookup(n('Font')), all };
  };

  test('because it is no list', async () => {
    expect((await kept((context) => context.obj([]))).font).toBeInstanceOf(PDFArray);
  });

  test('because nobody can read it, and then without what is written there', async () => {
    const { font, all } = await kept((context) => context.register(PDFInvalidObject.of(Buffer.from('<< /F1 (Hidden) )'))));
    expect(font).toBeInstanceOf(PDFInvalidObject);
    expect(has(all, 'Hidden')).toBe(false);
  });
});

// To pdf.js it is not all the same whether there is nothing, something else, or something that nobody can read.
describe('a copied page shows no more and no less than the page did', () => {
  /** What pdf.js shows of a page: its text, or null if it cannot read the page, and how many drawings, pictures and patterns. */
  const look = async (file: Uint8Array, index: number) => {
    const doc = await getDocument({ data: file.slice(), isOffscreenCanvasSupported: false, verbosity: 0 }).promise;
    const page = await doc.getPage(index + 1);
    const text = await page.getTextContent().then(({ items }) => items.map((item) => ('str' in item ? item.str : '')).join(''), () => null);
    const layers = await doc.getOptionalContentConfig();
    const { fnArray, argsArray } = await page.getOperatorList();
    const seen: boolean[] = [];
    let drawn = 0;
    for (const [at, command] of fnArray.entries()) {
      const [first, second] = argsArray[at] as unknown[] ?? [];
      if (command === OPS.beginMarkedContentProps) seen.push(layers.isVisible(second));
      else if (command === OPS.endMarkedContent) seen.pop();
      else if ((command === OPS.constructPath || command === OPS.setFillColorN) && !seen.includes(false)) drawn++;
      // Null if its colours cannot be told.
      else if (command === OPS.paintImageXObject && (await new Promise((resolve) => page.objs.get(first as string, resolve)))) drawn++;
    }
    return { text, drawn };
  };
  /** The second page of the three, which says this about what it draws with. */
  const second = (resources: string) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources ${resources} /Contents 7 0 R >>`;
  /** The third page, with these notes on it. */
  const thirdWith = (notes: string) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 9 0 R >> >> /Contents 8 0 R /Annots [${notes}] >>`;
  const onLayers = (layers: string, content = '/OC /One BDC 0 0 9 9 re f EMC /OC /Two BDC 0 0 9 9 re f EMC') => ({
    1: `<< /Type /Catalog /Pages 2 0 R /OCProperties << ${layers} >> >>`, 4: second('<< /Properties << /One 10 0 R /Two 11 0 R >> >>'), 7: stream(content),
    10: '<< /Type /OCG /Name (One) >>', 11: '<< /Type /OCG /Name (Two) >>',
  });
  /** Something that is drawn as long as whoever saw the group of layers that it is on: this one, with the second layer hidden. */
  const inGroup = (group: string) => ({
    ...onLayers('/OCGs [10 0 R 11 0 R] /D << /OFF [11 0 R] >>', '/OC /Group BDC 0 0 9 9 re f EMC'), 4: second('<< /Properties << /Group 12 0 R >> >>'), 12: `<< /Type /OCMD ${group} >>`,
  });
  /** The page draws one thing, a picture unless it is said otherwise. */
  const drawing = (says: string, content = 'Gray', kind = '/Subtype /Image /Width 2 /Height 2') => ({
    4: second('<< /XObject << /X 10 0 R >> >>'), 7: stream('/X Do'), 10: stream(content, `/Type /XObject ${kind} ${says}`),
  });
  /** On the page is a note, which looks like this. */
  const noted = (says: string, type = 'Annot') => ({
    4: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 7 0 R /Annots [10 0 R] >>', 7: stream(''),
    10: `<< /Type /${type} /Subtype /Square /Rect [0 0 9 9] /AP << /N 11 0 R >> ${says} >>`, 11: stream('0 0 9 9 re f', '/Type /XObject /Subtype /Form /BBox [0 0 9 9]'),
  });
  /** The page draws on two layers. The second one is hidden, and to another page, or to the document, it is this as well. */
  const alsoLayer = (says: string, elsewhere: Parameters<typeof written>[0], catalog = '') => ({
    ...onLayers('/OCGs [10 0 R 11 0 R] /D << /OFF [11 0 R] >>'), 11: `<< /Type /OCG /Name (Two) ${says} >>`,
    1: `<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [10 0 R 11 0 R] /D << /OFF [11 0 R] >> >> ${catalog} >>`, ...elsewhere,
  });
  const shading = '<< /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 9 9] /Function << /FunctionType 2 /Domain [0 1] /C0 [0] /C1 [1] /N 1 >> >>';

  test.each<[string, Parameters<typeof written>[0], { text?: string | null; drawn?: number }]>([
    ['nobody can read its list of resources', { 4: second('10 0 R'), 10: '<< /Font << /F1 9 0 R >> ) >>' }, { text: null }],
    ['in place of its list of resources there is the list of the pages', { 4: second('2 0 R') }, { text: 'Second' }],
    ['in place of its font there is the list of the pages', { 4: second('<< /Font << /F1 2 0 R >> >>') }, { text: '' }],
    ['in place of its font there is a page that stays behind', { 4: second('<< /Font << /F1 3 0 R >> >>') }, { text: '' }],
    ['its font is not there', { 4: second('<< /Font << /F1 99 0 R >> >>') }, { text: 'Second' }],
    ['the colours of its picture are not there', {
      4: second('<< /XObject << /X 10 0 R >> >>'), 7: stream('/X Do'),
      10: stream('Gray', '/Type /XObject /Subtype /Image /Width 2 /Height 2 /BitsPerComponent 8 /ColorSpace 99 0 R'),
    }, { drawn: 1 }],
    ['its picture is what is see-through in itself', drawing('/BitsPerComponent 8 /ColorSpace /DeviceGray /SMask 10 0 R'), { drawn: 1 }],
    ['so is another one in its picture, and the other way round', {
      ...drawing('/BitsPerComponent 8 /ColorSpace /DeviceGray /SMask 11 0 R'), 11: stream('Mask', '/Subtype /Image /Width 2 /Height 2 /BitsPerComponent 8 /ColorSpace /DeviceGray /Mask 10 0 R'),
    }, { drawn: 1 }],
    ['in place of the colours of its picture there is a page that stays behind', drawing('/BitsPerComponent 8 /ColorSpace 3 0 R'), { drawn: 1 }],
    ['in place of the first word about them there is one', drawing('/BitsPerComponent 8 /ColorSpace [3 0 R 0]'), { drawn: 1 }],
    ['in place of the size of a pixel there is one', drawing('/BitsPerComponent 3 0 R /ColorSpace /DeviceGray'), { drawn: 1 }],
    ['in place of the layer of its picture there is one', drawing('/BitsPerComponent 8 /ColorSpace /DeviceGray /OC 3 0 R'), { drawn: 1 }],
    ['in place of the layer of its drawing there is one', drawing('/OC 3 0 R', '0 0 9 9 re f', '/Subtype /Form /BBox [0 0 9 9]'), { drawn: 1 }],
    ['in place of the layer of a note there is one', noted('/OC 3 0 R'), { drawn: 1 }],
    ['in place of the colours of a pattern there is one', {
      4: second('<< /Pattern << /P << /PatternType 2 /Shading 3 0 R >> >> >>'), 7: stream('/Pattern cs /P scn'),
    }, { drawn: 1 }],
    ['of two layers that have to be shown one is hidden, and in place of the other there is one', inGroup('/OCGs [11 0 R 3 0 R] /P /AllOn'), { drawn: 0 }],
    ['and the same is said in the other way', inGroup('/VE [/Not [/And 3 0 R 11 0 R]]'), { drawn: 0 }],
    ['a note goes together with one that is on no page any more', {
      ...noted('/IRT 12 0 R /RT /Group'), 12: '<< /Type /Annot /Subtype /Square /Rect [0 0 9 9] /T (Removed) >>',
    }, { drawn: 1 }],
    // What it says of itself is of no interest to pdf.js, as long as it has all that is needed.
    ['its font says that it is a page', { 9: '<< /Type /Page /Subtype /Type1 /BaseFont /Helvetica >>' }, { text: 'Second' }],
    ['its font says that it is a part of the structure', { 9: '<< /Type /StructElem /Subtype /Type1 /BaseFont /Helvetica >>' }, { text: 'Second' }],
    ['its pattern says that it is the whole document', {
      4: second('<< /Pattern << /P 10 0 R >> >>'), 7: stream('/Pattern cs /P scn'), 10: `<< /Type /Catalog /PatternType 2 /Shading ${shading} >>`,
    }, { drawn: 1 }],
    ['its note says that it is a page', noted('/Contents (Read this)', 'Page'), { drawn: 1 }],
    ['its note says that it is a list of pages', noted('', 'Pages'), { drawn: 1 }],
    ['its note is in the list of the pages too', {
      ...noted('/Parent 12 0 R'), 2: '<< /Type /Pages /Kids [10 0 R 4 0 R 5 0 R] /Count 3 >>', 12: '<< /FT /Btn /T (box) /Kids [10 0 R] >>',
    }, { drawn: 1 }],
    ['its hidden layer is above a note of another page', alsoLayer('', { 5: thirdWith('12 0 R'), 12: '<< /Type /Annot /Subtype /Text /Rect [0 0 9 9] /Parent [11 0 R 0] >>' }), { drawn: 1 }],
    ['its hidden layer is among the notes of another page', alsoLayer('/Rect [0 0 9 9] /Contents (Note)', { 5: thirdWith('11 0 R') }), { drawn: 1 }],
    ['its hidden layer is a field', alsoLayer('/FT /Tx /T (name) /V (Bob)', {}, '/AcroForm << /Fields [11 0 R] >>'), { drawn: 1 }],
    ['its hidden layer is a bookmark', alsoLayer('/Title (Third) /Dest [5 0 R /Fit]', {}, '/Outlines << /First 11 0 R /Last 11 0 R >>'), { drawn: 1 }],
    ['the hidden layer of its drawing is a text to be read out', {
      ...drawing('/OC 11 0 R', '0 0 9 9 re f', '/Subtype /Form /BBox [0 0 9 9]'), 11: '<< /Type /OCG /Name (Two) /ActualText (Two) >>',
      1: '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [11 0 R] /D << /OFF [11 0 R] >> >> >>',
    }, { drawn: 0 }],
    ['the group of layers that hides it is a field', {
      ...inGroup('/OCGs [11 0 R] /FT /Tx /T (name)'),
      1: '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [10 0 R 11 0 R] /D << /OFF [11 0 R] >> >> /AcroForm << /Fields [12 0 R] >> >>',
    }, { drawn: 0 }],
    ['its font is in the list of the fields too', { 1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [9 0 R] >> >>' }, { text: 'Second' }],
    ['its font is in the list of the articles too', { 1: '<< /Type /Catalog /Pages 2 0 R /Threads [9 0 R] >>' }, { text: 'Second' }],
    ['its font is in the list of the bookmarks too', { 1: '<< /Type /Catalog /Pages 2 0 R /Outlines << /First 9 0 R >> >>' }, { text: 'Second' }],
    ['its list of resources is in the list of the layers too', {
      1: '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [10 0 R] /D << >> >> >>', 4: second('10 0 R'), 10: '<< /XObject << /X 11 0 R >> >>',
      7: stream('/X Do'), 11: stream('0 0 9 9 re f', '/Type /XObject /Subtype /Form /BBox [0 0 9 9]'),
    }, { drawn: 1 }],
    ['both of its layers are there, and one is hidden', onLayers('/OCGs [10 0 R 11 0 R] /D << /OFF [11 0 R] >>'), { drawn: 1 }],
    ['one of the layers in the list is not there', onLayers('/OCGs [10 0 R 11 0 R 99 0 R] /D << /OFF [11 0 R] >>'), { drawn: 2 }],
    ['one of the layers in the list is something else', onLayers('/OCGs [10 0 R 11 0 R 6 0 R] /D << /OFF [11 0 R] >>'), { drawn: 2 }],
    ['all layers start hidden, and of two that are said to be shown one is said to be hidden', onLayers('/OCGs [10 0 R 11 0 R] /D << /BaseState /OFF /ON [10 0 R 11 0 R] /OFF [11 0 R] >>'), { drawn: 1 }],
  ])('%s', async (_, objects, shown) => {
    const file = written(objects);
    const before = await look(file, 1);
    expect(before).toMatchObject(shown);
    const { bytes } = await keep(await load(file, null), [1]);
    expect(await look(bytes, 0)).toEqual(before);
  });
});

test('content stored as differences from a guess is not taken for commands', async () => {
  const source = await make((doc) => {
    // In rows of four, each byte is stored as its distance from the one above it. pdf-lib unpacks the distances only.
    const content = Buffer.from('/Kept Do');
    const stored = deflateSync(Uint8Array.from([2, ...content.subarray(0, 4), 2, ...content.subarray(4).map((byte, at) => byte - content[at]!)]));
    const page = drawn(doc, '', doc.context.obj({ XObject: { Kept: drawing(doc, '% KEPTDRAWING') } }));
    page.node.set(n('Contents'), doc.context.register(doc.context.stream(stored, { Filter: 'FlateDecode', DecodeParms: { Predictor: 12, Columns: 4 } })));
  });
  const { all, unread } = await keep(source, [0]);
  expect(has(all, 'KEPTDRAWING')).toBe(true);
  expect(unread).toEqual([0]);
});

describe('what programs keep in a file for themselves stays behind', () => {
  type Dict = NonNullable<Parameters<PDFContext['stream']>[1]>;
  const stream = ({ context }: PDFDocument, content: string, dict: Dict = {}) => context.register(context.flateStream(content, dict));
  const put = (dict: PDFDict, entries: Dict) => dict.context.obj(entries).entries().forEach(([key, value]) => dict.set(key, value));
  /** The words in all of a file that must not come along. */
  const secretsIn = (all: string) => [...new Set(all.match(/secret[a-z]+/g))];

  test('of a page, only what it shows and does is taken', async () => {
    // Every entry that the standard has for a page, and one that some program made up.
    const taken: Dict = {
      MediaBox: [0, 0, 300, 400], CropBox: [10, 10, 290, 390], BleedBox: [11, 11, 289, 389], TrimBox: [12, 12, 288, 388], ArtBox: [13, 13, 287, 387],
      UserUnit: 2, Rotate: 90, Group: { S: 'Transparency', CS: 'DeviceRGB' }, OutputIntents: [{ S: 'GTS_PDFX', OutputConditionIdentifier: PDFString.of('FOGRA39') }],
      Tabs: 'S', AA: { O: { S: 'JavaScript', JS: PDFString.of('total()') } },
      Dur: 5, Trans: { S: 'Wipe', Di: 90 }, PresSteps: { Type: 'NavNode', NA: { S: 'URI', URI: PDFString.of('https://example.com/step') } },
      VP: [{ Type: 'Viewport', BBox: [0, 0, 100, 100], Measure: { Type: 'Measure', Subtype: 'RL', R: PDFString.of('1 cm = 1 m') } }],
    };
    const left = (doc: PDFDocument, other: PDFRef): Dict => ({
      PieceInfo: { Illustrator: { Private: { AIPrivateData1: stream(doc, 'SECRETCOPY') } } }, LastModified: PDFString.of('SECRETDATE'),
      Metadata: stream(doc, 'SECRETDESCRIPTION', { Type: 'Metadata', Subtype: 'XML' }), Thumb: stream(doc, 'SECRETTHUMBNAIL', { Width: 1, Height: 1 }),
      AF: [{ Type: 'Filespec', UF: PDFString.of('SECRETNAME'), EF: { F: stream(doc, 'SECRETFILE', { Type: 'EmbeddedFile' }) } }],
      ID: PDFString.of('SECRETSITE'), PZ: 1.5, TemplateInstantiated: 'SECRETTEMPLATE', BoxColorInfo: { CropBox: { S: 'SECRETLINE' } },
      B: [doc.context.register(doc.context.obj({ T: { I: { Title: PDFString.of('SECRETARTICLE') } } }))], StructParents: 0,
      DPart: doc.context.register(doc.context.obj({ Type: 'DPart', DPM: { Name: PDFString.of('SECRETPRINT') } })),
      SeparationInfo: { Pages: [other], DeviceColorant: PDFString.of('SECRETPLATE') },
      Vendor_Source: stream(doc, 'SECRETVENDOR'),
    });
    const source = await make((doc) => {
      const [page, other] = [drawn(doc, '0 0 9 9 re f'), drawn(doc, '')];
      put(page.node, { ...taken, ...left(doc, other.ref) });
    });
    expect(secretsIn(everything(source))).toHaveLength(13);
    const { saved, all } = await keep(source, [0]);
    expect(secretsIn(all)).toEqual([]);
    const { node } = saved.getPage(0);
    expect(node.keys().map((key) => key.decodeText()).sort()).toEqual([...Object.keys(taken), 'Contents', 'Parent', 'Resources', 'Type'].sort());
    for (const [key, value] of saved.context.obj(taken).entries()) expect(String(node.get(key)), String(key)).toBe(String(value));
  });

  /** All that programs hang on whatever is in a file. */
  const hung = (doc: PDFDocument, word: string): Dict => {
    const file = { Type: 'Filespec', UF: PDFString.of(word), EF: { F: stream(doc, word, { Type: 'EmbeddedFile' }) } };
    return {
      PieceInfo: { Illustrator: { Private: { AIPrivateData1: stream(doc, word) } } }, AF: [file], MCAF: [file],
      'AAPL:AKExtras': { 'AAPL:AKAnnotationObject': stream(doc, word) }, 'AAPL:PaperKit': stream(doc, word),
      Metadata: stream(doc, word, { Type: 'Metadata', Subtype: 'XML' }), OPI: { '2.0': { Type: 'OPI', F: PDFString.of(word) } },
      Ref: { F: PDFString.of(word), Page: 1 }, 'PTEX.FileName': PDFString.of(word), 'PTEX.InfoDict': { Author: PDFString.of(word) },
      Alternates: [{ Image: stream(doc, word, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1 }) }],
    };
  };

  test('and from a drawing, a picture, a font, a note or a field nothing that is only hung on it', async () => {
    // The time is written into the file, so another second would make it another file, sometimes a byte longer.
    vi.setSystemTime(0);
    const file = (hang: (doc: PDFDocument, word: string) => Dict) => make((doc) => {
      const { context } = doc;
      const picture = stream(doc, 'a pixel', { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ...hang(doc, 'SECRETPICTURE') });
      const colours = ['ICCBased', stream(doc, 'colours', { N: 3, ...hang(doc, 'SECRETCOLOURS') })];
      const font = {
        Type: 'Font', Subtype: 'TrueType', BaseFont: 'Some', ...hang(doc, 'SECRETFONT'),
        FontDescriptor: { Type: 'FontDescriptor', FontFile2: stream(doc, 'shapes', hang(doc, 'SECRETSHAPES')), ...hang(doc, 'SECRETDESCRIPTOR') },
      };
      const page = drawn(doc, '/Logo Do BT /F1 9 Tf ET /Dots scn /Faint gs /Span /Marked BDC EMC /OC /Layer BDC EMC', context.obj({
        XObject: { Logo: drawing(doc, '/Photo Do', { Resources: { XObject: { Photo: picture }, ColorSpace: { CS0: colours } }, ...hang(doc, 'SECRETDRAWING') }) },
        Font: { F1: context.register(context.obj(font)) },
        Pattern: { Dots: stream(doc, 'dots', { PatternType: 1, ...hang(doc, 'SECRETPATTERN') }) },
        ExtGState: { Faint: { SMask: { S: 'Luminosity', G: drawing(doc, 'shade', hang(doc, 'SECRETMASK')) }, ...hang(doc, 'SECRETSTATE') } },
        Properties: { Marked: { ActualText: PDFString.of('said'), ...hang(doc, 'SECRETMARK') }, Layer: context.register(context.obj({ Type: 'OCG', Name: PDFString.of('layer'), ...hang(doc, 'SECRETLAYER') })) },
      }));
      annotate(page, { Subtype: 'Stamp', Contents: PDFString.of('a stamp'), AP: { N: drawing(doc, 'stamped', hang(doc, 'SECRETLOOK')) }, ...hang(doc, 'SECRETNOTE') });
      const field = doc.getForm().createTextField('name');
      field.addToPage(page);
      put(field.acroField.dict, hang(doc, 'SECRETFIELD'));
    });
    const source = await file(hung);
    expect(secretsIn(everything(source))).toHaveLength(14);
    const { all } = await keep(source, [0]);
    expect(secretsIn(all)).toEqual([]);
    // The new file is the one that would have come out had none of it ever been there.
    expect(all).toBe((await keep(await file(() => ({})), [0])).all);
  });

  test('but what a person only gave such a name is kept', async () => {
    const names = ['PieceInfo', 'AAPL:AKExtras', 'AAPL:PaperKit', 'AF', 'MCAF', 'Metadata', 'OPI', 'Ref', 'PTEX.FileName', 'PTEX.InfoDict', 'Alternates'];
    const named = <T>(value: (name: string) => T): Record<string, T> => Object.fromEntries(names.map((name) => [name, value(name)]));
    const source = await make((doc) => {
      const { context } = doc;
      const letters = context.register(context.obj(named((name) => stream(doc, `LETTER${name}`))));
      const inks = named((name) => ['Separation', name, 'DeviceRGB', { FunctionType: 2, Domain: [0, 1], N: 1, C0: [0, 0, 0], C1: [1, 1, 1] }]);
      // As most programs write them, each list is an object of its own.
      const resources = context.register(context.obj({
        XObject: context.register(context.obj(named((name) => drawing(doc, `DRAWING${name}`)))),
        Font: named(() => ({ Type: 'Font', Subtype: 'Type3', CharProcs: letters })),
        ColorSpace: { Inks: ['DeviceN', names, 'DeviceRGB', { FunctionType: 2, N: 1 }, { Colorants: inks }] },
        Properties: named((name) => ({ ActualText: PDFString.of(`SAID${name}`), ...hung(doc, 'SECRET') })),
      }));
      const page = drawn(doc, `${names.map((name) => `/${name} Do BT /${name} 9 Tf ET /Span /${name} BDC EMC`).join(' ')} /Inks cs`, resources);
      annotate(page, { Subtype: 'Widget', FT: 'Btn', T: PDFString.of('country'), AS: 'AF', AP: { N: named((name) => drawing(doc, `TICKED${name}`)) } });
    });
    const { saved, all } = await keep(source, [0]);
    for (const kind of ['DRAWING', 'LETTER', 'SAID', 'TICKED']) for (const name of names) expect(has(all, kind + name), kind + name).toBe(true);
    const space = saved.getPage(0).node.Resources()!.lookup(n('ColorSpace'), PDFDict).lookup(n('Inks'), PDFArray);
    expect(space.lookup(4, PDFDict).lookup(n('Colorants'), PDFDict).keys()).toEqual(names.map(n));
    expect(has(all, 'SECRET')).toBe(false);
  });
});

describe('what was noted inside a photo stays behind', () => {
  const segment = (marker: number, content: string) => Buffer.from([0xff, marker, (content.length + 2) >> 8, (content.length + 2) & 0xff, ...Buffer.from(content, 'latin1')]);
  const box = (type: string, content: Uint8Array) => Buffer.concat([Buffer.from([0, 0, 0, content.length + 8]), Buffer.from(type), content]);
  /** Its size, its colour profile and its pixels, and what a camera, a program and a person noted beside them. */
  const jpeg = (...notes: string[]) => Buffer.concat([
    Buffer.from([0xff, 0xd8]), ...notes.map((note) => segment(0xe1, `Exif\0\0${note}`)), segment(0xe2, 'ICC_PROFILE\0\x01\x01wide'), ...notes.map((note) => segment(0xfe, note)),
    segment(0xc0, '\x08\0\x10\0\x10\x01\x01\x11\0'), segment(0xda, '\x01\x01\0\0\x3f\0'), Buffer.from('pixels'), Buffer.from([0xff, 0xd9]), ...notes.map((note) => Buffer.from(note)),
  ]);
  const jpeg2000 = (...notes: string[]) => Buffer.concat([
    box('jP  ', Buffer.from('\r\n')), ...notes.map((note) => box('xml ', Buffer.from(note))),
    box('jp2c', Buffer.concat([
      Buffer.from([0xff, 0x4f]), segment(0x51, 'its size'), segment(0x90, '\0\0\0\0\0\0\0\x01'), Buffer.from([0xff, 0x93]), Buffer.from('pixels'), Buffer.from([0xff, 0xd9]),
      ...notes.map((note) => Buffer.from(note)),
    ])),
  ]);
  type Dict = NonNullable<Parameters<PDFContext['stream']>[1]>;
  const picture = ({ context }: PDFDocument, content: Uint8Array | string, entries: Dict) =>
    context.register(context.stream(content, { Type: 'XObject', Subtype: 'Image', Width: 16, Height: 16, ColorSpace: 'DeviceGray', BitsPerComponent: 8, ...entries }));

  test('wherever the photo is', async () => {
    // Another second would make it another file.
    vi.setSystemTime(0);
    const file = (...notes: string[]) => make((doc) => {
      const { context } = doc;
      const photo = (where: string, entries: Dict = {}) => picture(doc, jpeg(...notes.map((note) => note + where)), { Filter: 'DCTDecode', ...entries });
      const page = drawn(doc, '/Photo Do /Other Do /Old Do /Dots scn', context.obj({
        XObject: {
          Photo: photo('ONPAGE'), Other: photo('SOFT', { SMask: photo('MASK') }), Old: photo('STENCILED', { Mask: photo('STENCIL') }),
          New: picture(doc, jpeg2000(...notes.map((note) => `${note}WAVES`)), { Filter: 'JPXDecode' }),
          Short: picture(doc, jpeg2000(...notes.map((note) => `${note}RIPPLES`)), { Filter: 'JPX' }),
        },
        Pattern: { Dots: context.register(context.stream('/Tile Do', { PatternType: 1, Resources: { XObject: { Tile: photo('TILE') } } })) },
      }));
      page.node.set(n('Contents'), context.register(context.flateStream('/Photo Do /Other Do /Old Do /New Do /Short Do /Pattern cs /Dots scn')));
      annotate(page, { Subtype: 'Stamp', AP: { N: drawing(doc, '/Seal Do', { Resources: { XObject: { Seal: photo('SEAL') } } }) } });
    });
    const secrets = (all: string) => [...new Set(all.match(/secret[a-z]+/g))].sort();
    const source = await file('SECRET');
    expect(secrets(everything(source))).toEqual(['secretmask', 'secretonpage', 'secretripples', 'secretseal', 'secretsoft', 'secretstencil', 'secretstenciled', 'secrettile', 'secretwaves']);
    const { all } = await keep(source, [0]);
    expect(secrets(all)).toEqual([]);
    // The new file is the one that would have come out had nobody noted anything.
    expect(all).toBe((await keep(await file(), [0])).all);
  });

  test.each<[string, (photo: Uint8Array) => Uint8Array | string, Dict, string?]>([
    ['in a list of one', (photo) => photo, { Filter: ['DCTDecode'], DecodeParms: [{ ColorTransform: 0 }] }, '[ /DCTDecode ]'],
    ['by the short name', (photo) => photo, { Filter: 'DCT', DecodeParms: { ColorTransform: 0 } }, '/DCT'],
    ['packed once more', (photo) => deflateSync(photo), { Filter: ['FlateDecode', 'DCTDecode'], DecodeParms: [null, { ColorTransform: 0 }] }],
    ['written in letters', (photo) => `${Buffer.from(photo).toString('hex')}>`, { Filter: ['ASCIIHexDecode', 'DCTDecode'], DecodeParms: [null, { ColorTransform: 0 }] }],
    ['both, and with nothing said of how', (photo) => `${deflateSync(photo).toString('hex')}>`, { Filter: ['ASCIIHexDecode', 'FlateDecode', 'DCTDecode'] }],
  ])('however it is stored: %s', async (_, store, entries, filter = '/DCTDecode') => {
    const source = await make((doc) => drawn(doc, '/Photo Do', doc.context.obj({ XObject: { Photo: picture(doc, store(jpeg('SECRET')), entries) } })));
    const { saved } = await keep(source, [0]);
    const { dict, contents } = saved.getPage(0).node.Resources()!.lookup(n('XObject'), PDFDict).lookup(n('Photo')) as PDFRawStream;
    expect(Buffer.from(contents)).toEqual(jpeg());
    expect(String(dict.lookup(n('Filter')))).toBe(filter);
    // How its colours are stored. A viewer would guess, and be wrong.
    expect(String(dict.lookup(n('DecodeParms')))).toContain(entries.DecodeParms ? '/ColorTransform 0' : 'undefined');
    expect(dict.has(n('Width'))).toBe(true);
  });

  test('also if a short name says how it is stored: pdf.js goes by that, and shows the photo', async () => {
    const made = await make((doc) => drawn(doc, '/Photo Do', doc.context.obj({ XObject: { Photo: picture(doc, jpeg('SECRET'), { F: 'DCTDecode' }) } })));
    const { saved } = await keep(await load(await made.save(), null), [0]);
    const { contents } = saved.getPage(0).node.Resources()!.lookup(n('XObject'), PDFDict).lookup(n('Photo')) as PDFRawStream;
    expect(Buffer.from(contents)).toEqual(jpeg());
  });

  test.each<[string, Uint8Array, Dict]>([
    ['a JPEG with something in front of it', Buffer.concat([Buffer.from('\n'), jpeg('NOTED')]), { Filter: 'DCTDecode' }],
    ['a JPEG that is cut off before its picture', jpeg('NOTED').subarray(0, 30), { Filter: 'DCTDecode' }],
    ['a JPEG that is packed in a way nobody knows', jpeg('NOTED'), { Filter: ['Whatever', 'DCTDecode'] }],
    ['no JPEG at all', Buffer.from('NOTED'), { Filter: 'DCTDecode' }],
    ['no JPEG 2000 at all', Buffer.from('NOTED'), { Filter: 'JPXDecode' }],
    ['one with nothing in it', new Uint8Array(), { Filter: 'DCTDecode' }],
    ['a picture that is stored in a way that has no room for notes', deflateSync(jpeg('NOTED')), { Filter: 'FlateDecode' }],
  ])('but where nobody can tell what is a note, the picture is left as it is: %s', async (_, content, entries) => {
    const source = await make((doc) => drawn(doc, '/Photo Do', doc.context.obj({ XObject: { Photo: picture(doc, content, entries) } })));
    const photoIn = (doc: PDFDocument) => doc.getPage(0).node.Resources()!.lookup(n('XObject'), PDFDict).lookup(n('Photo')) as PDFRawStream;
    const { saved } = await keep(source, [0]);
    expect(Buffer.from(photoIn(saved).contents)).toEqual(Buffer.from(content));
    expect(String(photoIn(saved).dict)).toBe(String(photoIn(source).dict));
  });

  test('but a photo that is attached to a page is a file, and stays the one it was', async () => {
    const photo = jpeg('NOTED');
    const source = await make((doc) => annotate(drawn(doc, ''), {
      Subtype: 'FileAttachment', FS: { Type: 'Filespec', UF: PDFString.of('photo.jpg'), EF: { F: doc.context.register(doc.context.flateStream(photo, { Type: 'EmbeddedFile' })) } },
    }));
    const { saved } = await keep(source, [0]);
    const files = saved.context.enumerateIndirectObjects().map(([, object]) => object).filter((object) => object instanceof PDFRawStream && object.dict.lookup(n('Type')) === n('EmbeddedFile'));
    expect(files.map((file) => Buffer.from(unpacked(file as PDFRawStream)))).toEqual([photo]);
  });
});

describe('a page that the file lists twice comes out as two pages', () => {
  /** The first and the last of three pages are the same one. */
  const twice = async (build: (doc: PDFDocument, page: PDFPage) => void) => {
    const { saved } = await keep(await make((doc) => {
      const page = drawn(doc, '/Logo Do', doc.context.obj({ XObject: { Logo: drawing(doc, '% LOGO') } }));
      doc.addPage();
      doc.catalog.insertLeafNode(page.ref, 2);
      build(doc, page);
    }), [0, 1, 2]);
    const [first, , last] = saved.getPages() as [PDFPage, PDFPage, PDFPage];
    expect(first.ref).not.toBe(last.ref);
    return { saved, first, last };
  };
  const annotationsOf = ({ node }: PDFPage) => (node.Annots()?.asArray() ?? []).map((ref) => [ref, node.context.lookup(ref, PDFDict)] as const);

  test('which share what is heavy, and links lead to the first one', async () => {
    const { first, last } = await twice((_, page) => annotate(page, { Subtype: 'Link', Dest: [page.ref, 'Fit'] }));
    const heavy = ({ node }: PDFPage) => [...(node.Contents() as PDFArray).asArray(), node.Resources()!.lookup(n('XObject'), PDFDict).get(n('Logo'))];
    for (const part of heavy(first)) expect(part).toBeInstanceOf(PDFRef);
    expect(heavy(first)).toEqual(heavy(last));
    for (const page of [first, last]) expect(annotationsOf(page).map(([, link]) => link.lookup(n('Dest'), PDFArray).get(0))).toEqual([first.ref]);
  });

  test('with their own notes: each of them, its window and the answers to it are on one page', async () => {
    const { first, last } = await twice(({ context }, page) => {
      const [note, popup, answer] = [context.nextRef(), context.nextRef(), context.nextRef()];
      const add = (ref: PDFRef, annotation: Parameters<PDFContext['stream']>[1]) => {
        context.assign(ref, context.obj({ Type: 'Annot', Rect: [0, 0, 9, 9], P: page.ref, ...annotation }));
        page.node.addAnnot(ref);
      };
      add(note, { Subtype: 'Text', Popup: popup });
      add(popup, { Subtype: 'Popup', Parent: note });
      add(answer, { Subtype: 'Text', IRT: note });
    });
    for (const page of [first, last]) {
      const [[note, noteDict], [popup, popupDict], [, answer]] = annotationsOf(page) as [[PDFRef, PDFDict], [PDFRef, PDFDict], [PDFRef, PDFDict]];
      expect([noteDict.get(n('Popup')), popupDict.get(n('Parent')), answer.get(n('IRT'))]).toEqual([popup, note, note]);
      for (const annotation of [noteDict, popupDict, answer]) expect(annotation.get(n('P'))).toBe(page.ref);
    }
    expect(annotationsOf(first)[0]![0]).not.toBe(annotationsOf(last)[0]![0]);
  });

  /** Makes a field and its only widget one object, as most programs write them. */
  function merge({ node }: PDFPage, { acroField, ref }: PDFField): void {
    const annotations = node.Annots()!;
    annotations.set(annotations.indexOf(acroField.Kids()!.get(0))!, ref);
    for (const [key, value] of acroField.getWidgets()[0]!.dict.entries()) if (key !== n('Parent')) acroField.dict.set(key, value);
    acroField.dict.delete(n('Kids'));
  }

  test('with one form: every field has a widget on each of them', async () => {
    const { saved, first, last } = await twice((doc, page) => {
      const field = doc.getForm().createTextField('person.name');
      field.setText('Maria');
      field.addToPage(page);
      merge(page, field);
      field.acroField.dict.set(n('AA'), doc.context.obj({ K: { S: 'JavaScript', JS: PDFString.of('') } }));
    });
    const [field, ...others] = saved.getForm().getFields() as [PDFField];
    expect(others).toEqual([]);
    expect([field.getName(), saved.getForm().getTextField('person.name').getText()]).toEqual(['person.name', 'Maria']);
    expect(field.acroField.Kids()!.asArray()).toEqual([first, last].flatMap((page) => annotationsOf(page).map(([widget]) => widget)));
    for (const page of [first, last]) {
      const [[, widget]] = annotationsOf(page) as [[PDFRef, PDFDict]];
      expect([widget.get(n('Parent')), widget.get(n('P'))]).toEqual([field.ref, page.ref]);
      // What belongs to the field is said once, in the field. What happens as someone types may be said by both.
      for (const key of ['T', 'V', 'FT', 'DA']) expect(widget.has(n(key))).toBe(false);
      for (const key of ['AP', 'AA']) expect(widget.has(n(key))).toBe(true);
    }
    expect(field.acroField.dict.has(n('AA'))).toBe(true);
  });

  test('with a field that is a widget of its own as well: it becomes one above all its widgets', async () => {
    const { saved, first, last } = await twice((doc, page) => {
      const field = doc.getForm().createTextField('name');
      field.addToPage(page);
      merge(page, field);
      // pdf-lib then makes the field the first of its own kids.
      field.addToPage(doc.getPage(1));
      expect(field.acroField.Kids()!.get(0)).toBe(field.ref);
    });
    const { acroField, ref } = saved.getForm().getTextField('name');
    const widgets = [first, saved.getPage(1), last].map((page) => annotationsOf(page)[0]!);
    expect(acroField.Kids()!.asArray()).toEqual(widgets.map(([widget]) => widget));
    for (const [, widget] of widgets) expect(widget.get(n('Parent'))).toBe(ref);
  });

  test.each<[string, (doc: PDFDocument, page: PDFPage) => PDFObject]>([
    ['the page', (_, page) => page.ref], ['the list of pages', (doc) => doc.catalog.get(n('Pages'))!],
  ])('with a field that takes %s for one of its widgets', async (_, kid) => {
    const { saved, first, last } = await twice((doc, page) => {
      const field = doc.getForm().createTextField('name');
      field.addToPage(page);
      merge(page, field);
      field.acroField.dict.set(n('Kids'), doc.context.obj([kid(doc, page)]));
    });
    expect(saved.getPageCount()).toBe(3);
    for (const page of [first, last]) expect(annotationsOf(page).map(([, widget]) => String(widget.lookup(n('Parent'), PDFDict).get(n('FT'))))).toEqual(['/Tx']);
  });

  test('with a field that says that it is a page', async () => {
    const { first, last } = await twice((doc, page) => {
      const field = doc.getForm().createTextField('name');
      field.addToPage(page);
      merge(page, field);
      field.acroField.dict.set(n('Type'), n('Page'));
    });
    for (const page of [first, last]) expect(annotationsOf(page).map(([, widget]) => String(widget.lookup(n('Parent'), PDFDict).get(n('FT'))))).toEqual(['/Tx']);
  });

  test('with a list of cities that gets no longer', async () => {
    const { saved } = await twice((doc, page) => {
      const list = doc.getForm().createDropdown('city');
      list.addOptions(['Sofia']);
      list.addToPage(page);
    });
    expect(saved.getForm().getDropdown('city').getOptions()).toEqual(['Sofia']);
  });

  test('with radio buttons that are on in both places together', async () => {
    const { saved } = await twice((doc, page) => {
      const group = doc.getForm().createRadioGroup('sex');
      for (const option of ['man', 'woman']) group.addOptionToPage(option, page);
      group.select('woman');
    });
    const group = saved.getForm().getRadioGroup('sex');
    expect(group.acroField.getWidgets().map((widget) => widget.getAppearanceState()!.decodeText())).toEqual(['Off', '1', 'Off', '1']);
    // A list says what each button stands for, by its place, and readers go by it to find the ones that belong together.
    expect(group.getOptions()).toEqual(['man', 'woman', 'man', 'woman']);
    expect(group.isMutuallyExclusive()).toBe(false);
  });
});

test('the duplicate of a page passes over what is no annotation, and a widget stays without the field that does not know it', async () => {
  const doc = await PDFDocument.create();
  const { context } = doc;
  const field = context.obj({ FT: 'Tx', T: PDFString.of('name'), Kids: [] });
  const strange = { Subtype: 'Widget', Parent: context.register(field) };
  const written = { Subtype: 'Widget', FT: 'Tx', T: PDFString.of('written out in the list') };
  const page = drawn(doc, '');
  page.node.set(n('Annots'), context.obj([null, 12, PDFRef.of(999), context.register(context.obj(strange)), written]));
  const copy = duplicate(page);
  const copies = copy.node.Annots()!.asArray().map((ref) => String(context.lookup(ref, PDFDict)));
  expect(copies).toEqual([strange, written].map((annotation) => String(context.obj({ ...annotation, P: copy.ref }))));
  expect(String(field.get(n('Kids')))).toBe('[ ]');
});

test.each<[string, (part: PDFRef, context: PDFContext) => PDFObject]>([
  ['one part', (part) => part],
  ['a list of parts', (part, context) => context.obj([part])],
  ['a list that is an object of its own', (part, context) => context.register(context.obj([part]))],
])('what is drawn on a page is not on its duplicate, and the other way round: the content is %s', async (_, contents) => {
  const doc = await PDFDocument.create();
  const page = drawn(doc, '0 0 9 9 re f', doc.context.obj({ Font: {}, ExtGState: {} }));
  page.node.set(n('Contents'), contents(page.node.get(n('Contents')) as PDFRef, doc.context));
  const copy = duplicate(page);
  const inside = ({ node }: PDFPage) => [node, node.Contents(), node.Resources()].map(String);
  for (const [one, other] of [[copy, page], [page, copy]] as const) {
    const before = inside(other);
    one.drawText('Here', { opacity: 0.5 });
    expect(inside(other)).toEqual(before);
  }
});
