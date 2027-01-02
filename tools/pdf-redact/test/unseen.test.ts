/**
 * All that a finished file can hold besides what its pages say. The check has read it, or it is known to say nothing, or
 * the check names it: it must never say that a text is not there when there is something that it could not look into.
 */
import {
  PDFDocument, PDFHexString, PDFInvalidObject, PDFName, PDFRawStream, PDFString, type PDFContext, type PDFObject, type PDFPage, type PDFRef,
} from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { check } from '../src/engine/check.ts';
import { loadOriginal, redact, type Picture } from '../src/engine/redact.ts';

const n = PDFName.of;
const NAME = 'Maria Petrova';

type Dict = NonNullable<Parameters<PDFContext['stream']>[1]>;
const bytes = (text: string) => new TextEncoder().encode(text);
const utf16 = (text: string) => Buffer.from(`\ufeff${text}`, 'utf16le');
const hex = (text: string) => utf16(text).swap16().toString('hex');
/** Since PDF 2.0 a text may be in UTF-8, with a mark in front. */
const utf8 = (text: string) => PDFHexString.of(Buffer.from(`\ufeff${text}`).toString('hex'));
/** As in a file that is packed: every byte there is. */
const DATA = Uint8Array.from({ length: 600 }, (_, index) => (index * index * 7 + index) % 256);
/** The name, packed by a program before it was put into the file. */
const PACKED = deflateSync(`Of all pages: ${NAME}, ${NAME}`);

const stream = ({ context }: PDFDocument, content: Uint8Array, entries: Dict = {}) => context.register(context.flateStream(content, entries));
const annotate = ({ doc, node }: PDFPage, entries: Dict) => node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Rect: [0, 0, 9, 9], ...entries })));
/** An entry of a note that no standard has. */
const odd = (page: PDFPage, object: PDFObject) => annotate(page, { Subtype: 'Stamp', Vendor_Data: page.doc.context.register(object) });
/** A file with a mark on the page. */
const attach = (page: PDFPage, name: string, content: Uint8Array) =>
  annotate(page, { Subtype: 'FileAttachment', FS: { Type: 'Filespec', UF: PDFHexString.fromText(name), EF: { F: stream(page.doc, content) } } });

const segment = (marker: number, ...content: number[]) => [0xff, marker, 0, content.length + 2, ...content];
/** The smallest JPEG that can be followed to its picture, with what a camera or a program noted in front of that. */
const jpeg = (...notes: string[]) => Uint8Array.from([
  0xff, 0xd8, ...notes.flatMap((note) => segment(0xe1, ...bytes(`Exif\0\0${note}`))),
  ...segment(0xc0, 8, 0, 10, 0, 20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0), ...segment(0xda, 3, 1, 0, 2, 0, 3, 0, 0, 63, 0), 1, 2, 3, 0xff, 0xd9,
]);
/** What a page with a box becomes. */
const pageOf = (jpeg: Uint8Array): Picture => ({ width: 100, height: 100, parts: [{ x: 0, y: 0, width: 100, height: 100, bytes: jpeg }] });
/** Puts a picture on the page. */
const show = ({ doc, node }: PDFPage, content: Uint8Array, Filter = 'DCTDecode') => {
  node.set(n('Resources'), doc.context.obj({ XObject: { Im1: doc.context.register(doc.context.stream(content, { Subtype: 'Image', Filter })) } }));
  node.set(n('Contents'), doc.context.register(doc.context.stream('/Im1 Do')));
};
/** The pictures in a file, as they are stored. */
const picturesIn = async (file: Uint8Array) => (await PDFDocument.load(file)).context.enumerateIndirectObjects()
  .flatMap(([, object]) => (object instanceof PDFRawStream && object.dict.get(n('Subtype')) === n('Image') ? [object.contents] : []));

const open = (file: Uint8Array): Promise<PDFDocumentProxy> => getDocument({ data: file.slice(), verbosity: 0 }).promise;
const opener = async (file: Uint8Array) => ({ doc: await open(file), close: () => {} });
/** What the check says of a file with these pages. */
async function checked(texts: string[], ...pages: ((page: PDFPage) => void)[]) {
  const doc = await PDFDocument.create();
  for (const fill of pages) fill(doc.addPage());
  const file = await doc.save({ updateFieldAppearances: false });
  const { leftovers, closed } = await check(file, await open(file), texts, new Map(), opener);
  return { found: leftovers.map(({ text }) => text), closed };
}

describe('the check of the finished file', () => {
  test.each<[string, (page: PDFPage) => void]>([
    ['how a box to tick may look', (page) => annotate(page, { Subtype: 'Widget', FT: 'Btn', AS: 'Off', AP: { N: { [NAME]: stream(page.doc, bytes('')) } } })],
    ['what is chosen in a list to begin with', (page) => annotate(page, { Subtype: 'Widget', FT: 'Ch', V: 'None', DV: NAME })],
    ['which stamp it is', (page) => annotate(page, { Subtype: 'Stamp', Name: NAME })],
    ['what an ink is called', ({ doc, node }) => node.set(n('Resources'), doc.context.obj({ ColorSpace: { Cs1: ['Separation', NAME, 'DeviceGray', { FunctionType: 2, Domain: [0, 1], N: 1 }] } }))],
    ['what is read out in place of a drawing', ({ doc, node }) => node.set(n('Contents'), stream(doc, bytes(`/Span << /ActualText <${hex(`by ${NAME}`)}> >> BDC 0 0 9 9 re f EMC`)))],
    ['a long text of a field', (page) => annotate(page, { Subtype: 'Widget', FT: 'Tx', V: stream(page.doc, utf16(`by ${NAME}`).swap16()) })],
    ['an attached text, as Windows writes it', (page) => attach(page, 'notes.txt', utf16(`by ${NAME}`))],
    ['something damaged', (page) => odd(page, PDFInvalidObject.of(bytes(`<< /Contents (by ${NAME}) /Rect [0 0 `)))],
    // The copying leaves these behind. The check does not take its word for it.
    ['what is noted inside a photo', (page) => show(page, jpeg(`by ${NAME}`))],
  ])('finds %s', async (_, plant) => {
    expect((await checked([NAME], plant)).found).toEqual([NAME]);
    expect((await checked(['Ivan Ivanov'], plant)).found).toEqual([]);
  });

  // In any other alphabet than the Latin one these read as something else, if they are not taken for what they are.
  const MARIA = 'Мария Петрова';
  /** A name has no mark in front. It is in UTF-8 if it is a text at all. */
  const inBytes = (text: string) => Buffer.from(text).toString('latin1');
  test.each<[string, (page: PDFPage) => void]>([
    ['what a field is called', (page) => annotate(page, { Subtype: 'Widget', FT: 'Tx', T: utf8(MARIA) })],
    ['what is said of a field', (page) => annotate(page, { Subtype: 'Widget', FT: 'Tx', TU: utf8(`Подпис на ${MARIA}`) })],
    ['a choice in a list', (page) => annotate(page, { Subtype: 'Widget', FT: 'Ch', Opt: [utf8('Никой'), utf8(MARIA)] })],
    ['what is read out in place of a drawing', ({ doc, node }) => node.set(n('Contents'), stream(doc, bytes(`/Span << /ActualText ${utf8(MARIA)} >> BDC 0 0 9 9 re f EMC`)))],
    ['how a box to tick may look', (page) => annotate(page, { Subtype: 'Widget', FT: 'Btn', AP: { N: { [inBytes(MARIA)]: stream(page.doc, bytes('')) } } })],
    ['what an ink is called', ({ doc, node }) => node.set(n('Resources'), doc.context.obj({ ColorSpace: { Cs1: ['Separation', inBytes(MARIA), 'DeviceGray', { FunctionType: 2, Domain: [0, 1], N: 1 }] } }))],
    // Many programs forget the mark.
    ['a text without the mark', (page) => annotate(page, { Subtype: 'Widget', FT: 'Tx', TU: PDFHexString.of(Buffer.from(MARIA).toString('hex')) })],
    ['a text that is cut off in the middle of a letter', (page) => annotate(page, { Subtype: 'Widget', FT: 'Tx', TU: PDFHexString.of(utf8(`${MARIA}а`).asString().slice(0, -2)) })],
  ])('finds what is written in UTF-8: %s', async (_, plant) => {
    expect((await checked([MARIA], plant)).found).toEqual([MARIA]);
    expect((await checked(['Иван Иванов'], plant)).found).toEqual([]);
  });

  test('names an attached file as it is called, also in UTF-8', async () => {
    expect((await checked([NAME], (page) => annotate(page, { Subtype: 'FileAttachment', FS: { Type: 'Filespec', UF: utf8('бюджет.xlsx'), EF: { F: stream(page.doc, PACKED) } } }))).closed)
      .toEqual([{ name: 'бюджет.xlsx', count: 1, pages: [0] }]);
  });

  test('reads code and the long text of a field in the letters that the format has for them, also for a short name', async () => {
    const field = (entries: (text: PDFRef) => Dict, content: Uint8Array) => (page: PDFPage) => annotate(page, { Subtype: 'Widget', FT: 'Tx', ...entries(stream(page.doc, content)) });
    const code = (text: string) => field((JS) => ({ AA: { K: { S: 'JavaScript', JS } } }), Buffer.from(text, 'latin1'));
    // A number in code is a size or a place, and no text.
    expect(await checked(['Zoé', '482'], code('if (event.value == "Zoé") app.alert("Montant erroné", 482);'))).toEqual({ found: ['Zoé'], closed: [] });
    expect(await checked([NAME], code('event.rc = /^[A-Za-zÄÖÜäöüß ]+$/.test(event.value);'))).toEqual({ found: [], closed: [] });
    // Žižek, in a byte for each letter.
    expect(await checked(['Žižek'], field((V) => ({ V }), Uint8Array.of(0x99, 0x69, 0x9e, 0x65, 0x6b)))).toEqual({ found: ['Žižek'], closed: [] });
  });

  test('reads what is read out in place of a drawing, also for a short name', async () => {
    const readOut = (text: string) => ({ doc, node }: PDFPage) => node.set(n('Contents'), stream(doc, bytes(`/Span << /ActualText <${hex(text)}> >> BDC 0 0 9 9 re f EMC`)));
    expect((await checked(['Иво', '482'], readOut('by Иво, clerk'), readOut('Flat 482, Varna'))).found).toEqual(['Иво', '482']);
    expect((await checked(['Иво', '482'], readOut('за живота, 14825'))).found).toEqual([]);
  });

  test('reads what programs write for themselves, also for a short name', async () => {
    const own = (text: string, writing: BufferEncoding = 'utf8') => (page: PDFPage) => odd(page, page.doc.context.flateStream(Buffer.from(text, writing)));
    expect(await checked(['Иво', '482'], own('{"by": "Иво", "width": 482}'))).toEqual({ found: ['Иво'], closed: [] });
    expect(await checked(['Zoé'], own('by = Zoé; créée = 2026', 'latin1'))).toEqual({ found: ['Zoé'], closed: [] });
    expect(await checked(['Иво', 'pop'], own('{"by": "Ивов"}'), ({ doc, node }) => {
      const tint = doc.context.register(doc.context.flateStream('{ dup 0.5 mul exch pop }', { FunctionType: 4 }));
      node.set(n('Resources'), doc.context.obj({ ColorSpace: { Cs1: ['Separation', 'Gold', 'DeviceGray', tint] } }));
    })).toEqual({ found: [], closed: [] });
  });

  test.each<[string, (page: PDFPage) => void, string?]>([
    ['an attached file', (page) => attach(page, 'budget.xlsx', PACKED), 'budget.xlsx'],
    // It has been searched as far as anybody can tell, but a text may spell its letters in some other way: "=D0=98" in a saved mail.
    ['an attached text too', (page) => attach(page, 'C:\\Mail\\offer.eml', bytes('Subject: =?utf-8?Q?=D0=98=D0=B2=D0=BE?=')), 'offer.eml'],
    ['what a program packed by itself', (page) => odd(page, page.doc.context.flateStream(PACKED))],
    ['the same, written in letters', (page) => odd(page, page.doc.context.flateStream(bytes(`{"own":"${Buffer.concat([PACKED, DATA]).toString('base64')}"}`)))],
    ['what is packed in a way that nobody knows', (page) => odd(page, page.doc.context.stream(PACKED, { Filter: 'ZstdDecode' }))],
    ['what is damaged, from the damage on', (page) => {
      const { dict, contents } = page.doc.context.flateStream(bytes(`${'All is well. '.repeat(9)} ${NAME}`));
      odd(page, PDFRawStream.of(dict, contents.slice(0, contents.length - 20)));
    }],
    ['what is damaged and packed', (page) => odd(page, PDFInvalidObject.of(Buffer.concat([bytes('<< /Length '), PACKED])))],
    ['what a program packed into a string', (page) => annotate(page, { Subtype: 'Stamp', Vendor_Data: PDFHexString.of(Buffer.concat([PACKED, DATA]).toString('hex')) })],
    // "Иво" the way old Windows wrote Cyrillic: one byte for each letter, and nothing says which.
    ['a writing that nobody can tell', (page) => odd(page, page.doc.context.flateStream(Buffer.concat([bytes('by = '), Uint8Array.of(0xc8, 0xe2, 0xee)])))],
    ['a photo that cannot be followed to its picture, so that it may have notes', (page) => show(page, Uint8Array.of(10, ...jpeg()))],
    ['the same in the other kind of photo', (page) => show(page, DATA, 'JPXDecode')],
    ['a recorded voice', (page) => annotate(page, { Subtype: 'Sound', Sound: stream(page.doc, DATA, { Type: 'Sound', R: 8000 }) })],
  ])('says that it cannot look into %s', async (_, plant, name) => {
    const { found, closed } = await checked([NAME], () => {}, plant);
    expect(found).toEqual([]);
    expect(closed).toEqual([{ ...(name && { name }), count: 1, pages: [1] }]);
    // Also if there was no text under the boxes. What was in a picture there may be said here.
    expect((await checked([], () => {}, plant)).closed).toEqual(closed);
  });

  test('says how many there are, and on which pages', async () => {
    const { closed } = await checked([NAME],
      (page) => {
        attach(page, 'scan.zip', PACKED);
        // This page leads to the others and to what is on them, but it is not the one that has it.
        annotate(page, { Subtype: 'Link', Dest: [page.doc.context.nextRef(), 'Fit'] });
      },
      (page) => [1, 2, 3].forEach((number) => odd(page, page.doc.context.flateStream(deflateSync(`${NAME} ${number}`)))),
      (page) => {
        const { doc } = page;
        attach(page, 'scan.zip', deflateSync('Another one with the same name.'));
        const [first, second] = doc.getPages();
        const notes = second!.node.Annots()!;
        annotate(first!, { Subtype: 'Link', Dest: [page.ref, 'Fit'] });
        annotate(first!, { Subtype: 'Widget', FT: 'Btn', A: { S: 'Hide', T: notes.asArray() as PDFRef[] } });
      });
    expect(closed).toEqual([{ name: 'scan.zip', count: 2, pages: [0, 2] }, { count: 3, pages: [1] }]);
  });

  test.each<[string, (data: (entries?: Dict) => PDFRef, doc: PDFDocument) => Dict]>([
    ['pictures', (data) => ({ XObject: { Im1: data({ Subtype: 'Image', SMask: data({ Subtype: 'Image' }), DecodeParms: { JBIG2Globals: data() } }) } })],
    ['photos', (_, doc) => ({ XObject: { Im1: doc.context.register(doc.context.stream(jpeg(), { Subtype: 'Image', Filter: 'DCTDecode' })) } })],
    ['the shapes of a font', (data) => ({ Font: { F1: { Type: 'Font', DescendantFonts: [{ CIDToGIDMap: data(), FontDescriptor: { FontFile: data(), FontFile2: data(), FontFile3: data({ Subtype: 'OpenType' }), CIDSet: data() } }] } } })],
    ['letters that are pictures', (_, doc) => ({ Font: { F1: { Type: 'Font', Subtype: 'Type3', CharProcs: { a: stream(doc, Buffer.concat([bytes('BI /W 24 /H 25 /BPC 8 /CS /G ID '), DATA, bytes(' EI')])) } } } })],
    ['colours', (data) => ({ ColorSpace: { Cs1: ['ICCBased', data({ N: 3 })], Cs2: ['Indexed', 'DeviceRGB', 199, data()] } })],
    ['changes of colour', (data) => ({ Shading: { Sh1: data({ ShadingType: 4 }), Sh2: { ShadingType: 1, Function: data({ FunctionType: 0 }) } }, ExtGState: { Gs1: { HT: data({ HalftoneType: 6 }) } } })],
  ])('knows that %s say nothing', async (_, make) => {
    expect((await checked([NAME], ({ doc, node }) => {
      node.set(n('Resources'), doc.context.obj(make((entries) => stream(doc, DATA, entries), doc)));
      node.set(n('Contents'), stream(doc, Buffer.concat([bytes('q BI /W 24 /H 25 /BPC 8 /CS /G ID '), DATA, bytes(' EI Q')])));
      node.set(n('OutputIntents'), doc.context.obj([{ S: 'GTS_PDFX', DestOutputProfile: stream(doc, DATA) }]));
    })).closed).toEqual([]);
  });

  test('knows an address, however long it is', async () => {
    // As in a printed mail, where every link first goes to whoever counts the visits.
    const address = `https://example.com/click?upn=${'u001-aB3x'.repeat(80)}`;
    expect(await checked([NAME], (page) => annotate(page, { Subtype: 'Link', A: { S: 'URI', URI: PDFString.of(address) } }))).toEqual({ found: [], closed: [] });
  });

  test('does not take the words of the format for a text, nor its numbers', async () => {
    // Any contract may have such words in it. In the file they are in a list of its objects, with the widths of the letters.
    expect(await checked(['Encoding', 'Courier', 'Subtype', '278 278', '556556'], ({ doc, node }) => {
      const font = { Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier', Encoding: 'WinAnsiEncoding', Widths: [278, 278, 355, 556, 556, 889] };
      node.set(n('Resources'), doc.context.register(doc.context.obj({ Font: { F1: doc.context.register(doc.context.obj(font)) } })));
      node.set(n('Contents'), stream(doc, bytes('BT /F1 9 Tf (Page) Tj ET')));
    })).toEqual({ found: [], closed: [] });
  });
});

test('a name that is covered on one page does not stay in the notes of a photo on another', async () => {
  const source = await PDFDocument.create();
  source.addPage().drawText('Invoice');
  show(source.addPage(), jpeg(`Photo: ${NAME}`));
  const file = await source.save();
  expect(Buffer.from(file).includes(NAME)).toBe(true);
  const refs = await open(file).then((doc) => Promise.all([1, 2].map(async (number) => (await doc.getPage(number)).ref)));
  const made = await redact(await loadOriginal({ bytes: file, password: null, pages: refs }), new Map([[0, pageOf(jpeg())]]));
  expect(Buffer.from(made).includes(NAME)).toBe(false);
  // The photo itself is there, next to the picture that the first page has become.
  expect(await picturesIn(made)).toEqual([jpeg(), jpeg()]);
  expect(await check(made, await open(made), [NAME], new Map([[0, '']]), opener)).toMatchObject({ leftovers: [], closed: [] });
});

test('the picture that a page becomes has nothing in it but the picture', async () => {
  const source = await PDFDocument.create();
  source.addPage();
  const [ref] = source.getPages().map(({ ref: own }) => ({ num: own.objectNumber, gen: own.generationNumber }));
  // Safari notes the size in every JPEG that it writes. The check would have to name that as something it cannot read.
  const pictures = new Map([[0, pageOf(jpeg('MM\0*\x08'))]]);
  const made = await redact(await loadOriginal({ bytes: await source.save(), password: null, pages: [ref!] }), pictures);
  expect(await picturesIn(made)).toEqual([jpeg()]);
  expect((await check(made, await open(made), [], new Map([[0, '']]), opener)).closed).toEqual([]);
});

test('with a box on its page, a file that nobody can look into stays behind', async () => {
  const source = await PDFDocument.create();
  source.addPage().drawText('Invoice');
  attach(source.addPage(), 'budget.xlsx', PACKED);
  const file = await source.save();
  const refs = await open(file).then((doc) => Promise.all([1, 2].map(async (number) => (await doc.getPage(number)).ref)));
  const withBoxesOn = async (...pages: number[]) => {
    const made = await redact(await loadOriginal({ bytes: file, password: null, pages: refs }), new Map(pages.map((index) => [index, pageOf(jpeg())])));
    return (await check(made, await open(made), ['Invoice'], new Map(pages.map((index) => [index, ''])), opener)).closed;
  };
  expect(await withBoxesOn(0)).toEqual([{ name: 'budget.xlsx', count: 1, pages: [1] }]);
  expect(await withBoxesOn(0, 1)).toEqual([]);
});
