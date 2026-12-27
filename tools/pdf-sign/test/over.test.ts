import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { PDFDict, PDFDocument, PDFName, PDFRef, type PDFRawStream } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test } from 'vitest';
import { rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { exportPdf, LeftOutError } from '../src/engine/export.ts';
import { readPage } from '../src/engine/read.ts';
import type { FieldValues, Item, PageInfo, Widget } from '../src/engine/types.ts';

const require = createRequire(import.meta.url);
const FONT = new Uint8Array(readFileSync(require.resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));
const standardFontDataUrl = join(dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts/');
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const opened = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), standardFontDataUrl, verbosity: 0 }).promise;

async function read(bytes: Uint8Array) {
  const doc = await opened(bytes);
  const [pages, widgets]: [PageInfo[], Widget[]] = [[], []];
  for (let index = 0; index < doc.numPages; index++) pages.push(await readPage(await doc.getPage(index + 1), index, widgets, {}));
  return { pages, widgets };
}

async function sign(bytes: Uint8Array, items: Item[], changes: FieldValues = {}): Promise<Uint8Array> {
  const { pages, widgets } = await read(bytes);
  return exportPdf({ bytes, password: null, pages, widgets, changes, items, loadFont: async () => FONT, lang: 'en' });
}

/** What the first page looks like in pdf.js with all of its fields and notes, with a pixel for each point. On paper some of them are not there. */
async function drawn(bytes: Uint8Array, intent = 'display'): Promise<ImageData> {
  const doc = await opened(bytes);
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 1 });
  const { canvas, context } = (doc.canvasFactory as { create(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } })
    .create(viewport.width, viewport.height);
  await page.render({ canvas, viewport, intent }).promise;
  return context.getImageData(0, 0, canvas.width, canvas.height);
}
/** On how many of the pixels two drawings of the page differ, by more than what a curve is rounded to. */
const differing = (one: ImageData, other: ImageData) =>
  Array.from({ length: one.width * one.height }, (_, at) => [0, 1, 2].some((part) => Math.abs(one.data[at * 4 + part]! - other.data[at * 4 + part]!) > 8)).filter(Boolean).length;

/** The color of a single pixel. */
const at = ({ data, width }: ImageData, x: number, y: number) => Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 3));

type Objects = Parameters<typeof rawPdf>[1];
const FONTS = '/Font << /F1 5 0 R >>';
const LISTS = `/Resources << ${FONTS} /ExtGState << /Dark << /BM /Multiply >> /Half << /ca .4 >> >> /XObject << /Photo 9 0 R /Inner 10 0 R >> >>`;
/**
 * A page of 300 by 200 points with a text and these fields and notes, each with its look, if it has one. They are at 100, 80 and
 * 100 wide and 40 high, unless they say something else. The first of them is object 20 with its look in 40, and so on.
 */
const file = (notes: [says: string, look?: string][], more: Objects = {}, content = '', says = '') => rawPdf('noted.pdf', {
  1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${notes.flatMap(([says], index) => (says.includes('/Widget') ? [`${20 + index} 0 R`] : [])).join(' ')}] /DA (/F1 0 Tf 0 g) >> >>`,
  2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] ${says} ${LISTS} /Contents 4 0 R /Annots [${notes.map((_, index) => `${20 + index} 0 R`).join(' ')}] >>`,
  4: stream(`BT /F1 20 Tf 20 160 Td (Before) Tj ET .8 1 .8 rg 90 60 60 60 re f ${content}`),
  5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  9: stream('\x20\x80\xf0', '/Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8 /ColorSpace /DeviceRGB'),
  10: stream('1 1 .6 rg 0 0 100 40 re f BT /F1 12 Tf 0 g 5 5 Td (inside) Tj ET', `/Type /XObject /Subtype /Form /BBox [0 0 100 40] ${LISTS}`),
  ...Object.fromEntries(notes.flatMap(([says, look], index) => [
    [20 + index, `<< /Type /Annot ${says.includes('/F ') ? '' : '/F 4'} ${says.includes('/Rect') ? '' : '/Rect [100 80 200 120]'} ${look === undefined ? '' : `/AP << /N ${40 + index} 0 R >>`} ${says} >>`],
    ...(look === undefined ? [] : [[40 + index, stream(look, `${look.includes('%box') ? '' : '/BBox [0 0 100 40]'} ${LISTS}`)]]),
  ])),
  ...more,
}).bytes;

const SIGNATURE = '/Subtype /Widget /FT /Sig /T (signature)';
const LINE = '/Subtype /Widget /FT /Tx /T (name) /V (Anna)';
const WHITE = '1 g 0 0 100 40 re f';
const YELLOW = '1 1 .6 rg 0 0 100 40 re f';
const FRAME = '0 0 1 RG 1 1 98 38 re S';
const LETTERS = 'BT /F1 20 Tf 0 g 5 12 Td (Paid) Tj ET';
/** The text of a field stays in it, and so on top. This one stands beside what is added. */
const TYPED = '/Tx BMC BT /F1 7 Tf 0 g 82 30 Td (Anna) Tj ET EMC';
const items: Item[] = [
  { id: '1', page: 0, kind: 'image', src: PIXEL, x: 130, y: 85, width: 50, height: 20 },
  { id: '2', page: 0, kind: 'mark', mark: 'check', x: 105, y: 100, size: 16 },
  { id: '3', page: 0, kind: 'text', x: 120, y: 105, size: 12, text: 'Here' },
];
/** The same page, on which all of these looks are a part of what the page itself draws. */
const flat = (...looks: string[]) => file([], {}, looks.map((look) => `q 1 0 0 1 100 80 cm ${look} Q`).join(' '));

/** pdf.js can read such a drawing, and pdf-lib cannot: every byte is a distance from the one above it, and there is none. */
const predicted = (content: string, entries: string) =>
  stream(deflateSync(`\0${content}`), `${entries} /Filter /FlateDecode /DecodeParms << /Predictor 10 /Columns ${content.length} >>`);
const STAMP = '/Type /Annot /F 4 /Subtype /Stamp /Rect [100 80 200 120]';

/** Objects of the finished file. */
const entries = async (bytes: Uint8Array, id: number) => (await PDFDocument.load(bytes)).context.lookup(PDFRef.of(id), PDFDict);
const n = (name: string) => PDFName.of(name);
/**
 * What the file says of the colors of a field: of its ground and of its frame. Readers that draw it anew, or make a box of it, go
 * by that. And if the color of the frame is missing, Preview takes black. An empty list says that there is none.
 */
async function colorsOf(bytes: Uint8Array, id: number) {
  const says = (await entries(bytes, id)).lookup(n('MK'), PDFDict);
  return ['BG', 'BC'].map((key) => (says.has(n(key)) ? String(says.get(n(key))) : 'missing'));
}

describe('what is added to a page is seen on top of', () => {
  test.each<[string, Uint8Array, Uint8Array]>([
    ['a white field for a signature', file([[`${SIGNATURE} /MK << /BG [1] >>`, WHITE]]), flat(WHITE)],
    ['one that is yellow and has a frame', file([[SIGNATURE, `${YELLOW} ${FRAME}`]]), flat(YELLOW, FRAME)],
    ['one that has a drawing in its drawing', file([[SIGNATURE, 'q /Inner Do Q']]), flat('/Inner Do')],
    ['a white field with a text in it', file([[LINE, `${WHITE} ${FRAME} ${TYPED}`]]), flat(WHITE, FRAME, TYPED)],
    ['a field whose ground comes after its text', file([[LINE, `BT /F1 20 Tf 0 g 5 12 Td (Anna) Tj ET 1 1 .6 rg 0 0 40 40 re f`]]), flat('1 1 .6 rg 0 0 40 40 re f', 'BT /F1 20 Tf 0 g 5 12 Td (Anna) Tj ET 1 1 .6 rg 0 0 40 40 re f')],
    ['a field with a picture for its ground', file([[LINE, `q 100 0 0 40 0 0 cm BI /W 1 /H 1 /BPC 8 /CS /G ID \xc8 EI Q ${TYPED}`]]), flat('100 0 0 40 0 0 cm BI /W 1 /H 1 /BPC 8 /CS /G ID \xc8 EI', TYPED)],
    // pdf.js gives what is too much for one command to the next that has too little.
    ['a field whose ground is put in its place by numbers that stand before another command', file([[LINE, `100 0 0 q 40 0 0 cm /Photo Do Q ${TYPED}`]]), flat('100 0 0 40 0 0 cm /Photo Do', TYPED)],
    ['a field with a path that begins before another command', file([[LINE, `1 1 .6 rg 0 0 q 100 40 re f Q ${TYPED}`]]), flat(YELLOW, TYPED)],
    ['a field whose font is named before something else that is drawn', file([[LINE, `${YELLOW} ${TYPED.replace('/F1', '/F1 /Photo Do')}`]]), flat(YELLOW, '/Photo Do', TYPED)],
    ['a box to tick', file([['/Subtype /Widget /FT /Btn /T (box) /AS /Off /AP << /N << /Off 41 0 R /Yes 42 0 R >> >>']], {
      41: stream(`${WHITE} ${FRAME}`, `/BBox [0 0 100 40] ${LISTS}`), 42: stream(`${YELLOW} ${FRAME}`, `/BBox [0 0 100 40] ${LISTS}`),
    }), flat(WHITE, FRAME)],
    ['a stamp', file([['/Subtype /Stamp', `1 .4 .4 rg 0 0 100 40 re f ${LETTERS}`]]), flat('1 .4 .4 rg 0 0 100 40 re f', LETTERS)],
    ['a stamp that is a picture', file([['/Subtype /Stamp', 'q 100 0 0 40 0 0 cm /Photo Do Q']]), flat('100 0 0 40 0 0 cm /Photo Do')],
    ['a stamp that is a group', file([['']], {
      20: `<< ${STAMP} /AP << /N 40 0 R >> >>`, 40: stream(YELLOW, `/BBox [0 0 100 40] /Group << /S /Transparency >> ${LISTS}`),
    }), flat(YELLOW)],
    ['a stamp that says to be a group, and what it says of that is wrong', file([['']], {
      20: `<< ${STAMP} /AP << /N 40 0 R >> >>`, 40: stream(YELLOW, `/BBox [0 0 100 40] /Group 9 0 R ${LISTS}`),
    }), flat(YELLOW)],
    // In a group of its own a color darkens nothing that is outside of it. But readers do not go by the group that a look says to be.
    ['a field that lies over the mark of a highlighter', file([['']], {
      3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] ${LISTS} /Contents 4 0 R /Annots [21 0 R 20 0 R] >>`,
      20: `<< /Type /Annot /F 4 ${SIGNATURE} /Rect [100 80 200 170] /AP << /N 40 0 R >> >>`, 40: stream(YELLOW, `/BBox [0 0 100 40] ${LISTS}`),
      21: '<< /Type /Annot /F 4 /Subtype /Highlight /Rect [20 150 130 190] /AP << /N 41 0 R >> >>',
      41: stream('/Dark gs 1 1 0 rg 0 0 100 40 re f', `/BBox [0 0 100 40] /Group << /S /Transparency /I true >> ${LISTS}`),
    }), file([], {}, 'q /Dark gs 1 1 0 rg 20 150 110 40 re f Q 1 1 .6 rg 100 80 100 90 re f')],
    ['a look that is stretched and turned', file([['']], {
      20: `<< ${STAMP} /AP << /N 40 0 R >> >>`, 40: stream('1 1 .6 rg 0 0 20 25 re f 1 0 0 rg 0 0 10 5 re f', `/BBox [0 0 20 50] /Matrix [0 1 -1 0 0 0] ${LISTS}`),
    }), flat('1 1 .6 rg 50 0 50 40 re f 1 0 0 rg 90 0 10 20 re f')],
    ['a look that only pdf.js can read', file([['']], { 20: `<< ${STAMP} /AP << /N 40 0 R >> >>`, 40: predicted(YELLOW, `/BBox [0 0 100 40] ${LISTS}`) }), flat(YELLOW)],
    ['a look that says in a wrong way how it is packed', file([['']], { 20: `<< ${STAMP} /AP << /N 40 0 R >> >>`, 40: stream(YELLOW, `/BBox [0 0 100 40] /Filter (FlateDecode) ${LISTS}`) }), flat(YELLOW)],
    // Only pdf.js goes by it, but the person has seen the page in pdf.js.
    ['a look that says by a short name how it is packed', file([['']], {
      20: `<< /Type /Annot /F 4 ${LINE} /Rect [100 80 200 120] /AP << /N 40 0 R >> >>`, 40: stream(deflateSync(`${YELLOW} ${TYPED}`), `/BBox [0 0 100 40] /F /FlateDecode /Filter /ASCIIHexDecode ${LISTS}`),
    }), flat(YELLOW, TYPED)],
    // The page has something of that name. Nobody has seen it in here.
    ['a look that asks for what it does not have', file([['']], { 20: `<< ${STAMP} /AP << /N 40 0 R >> >>`, 40: stream(`${YELLOW} q /Inner Do Q`, '/BBox [0 0 100 40]') }), flat(YELLOW)],
    ['a look that leaves everything open', file([['/Subtype /Stamp', `q .5 0 0 .5 0 0 cm /Span BMC 1 1 .6 rg 0 0 200 80 re f BT /F1 9 Tf`]]), flat(YELLOW)],
    ['one that does not say how large it is', file([['/Subtype /Stamp', `%box\n${YELLOW} 0 0 1 rg 0 0 10 10 re f`]]), flat(YELLOW, '0 0 1 rg 0 0 10 10 re f')],
    // A box has four numbers. If there are more, nobody goes by it.
    ['one that says how large it is in too many numbers', file([['']], { 20: `<< ${STAMP} /AP << /N 40 0 R >> >>`, 40: stream(`${YELLOW} ${LETTERS}`, `/BBox [0 0 1 1 5 5] ${LISTS}`) }), flat(YELLOW, LETTERS)],
    ['two that lie on each other', file([['/Subtype /Square', `0 .6 1 rg 0 0 100 40 re f ${LETTERS}`], [SIGNATURE, YELLOW]]), flat(YELLOW)],
    ['one that lies on another one only in part', file([['/Subtype /Square /Rect [60 60 160 100]', `0 .6 1 rg 0 0 100 40 re f ${LETTERS}`], [SIGNATURE, YELLOW]]), flat(`1 0 0 1 -40 -20 cm 0 .6 1 rg 0 0 100 40 re f ${LETTERS}`, YELLOW)],
    // pdf.js and Chrome draw all fields after all other notes, wherever they stand in the list.
    ['a field that is listed before what it lies on', file([[SIGNATURE, YELLOW], ['/Subtype /Square /Rect [60 60 160 100]', `0 .6 1 rg 0 0 100 40 re f ${LETTERS}`]]), flat(`1 0 0 1 -40 -20 cm 0 .6 1 rg 0 0 100 40 re f ${LETTERS}`, YELLOW)],
    ['a field of a page that pdf.js does not read to its end', file([[SIGNATURE, YELLOW]], {}, '/Pattern cs /Nowhere scn 0 0 9 9 re f'), flat(YELLOW)],
  ])('%s', async (_, bytes, same) => {
    const signed = await sign(bytes, items);
    expect(differing(await drawn(signed), await drawn(await sign(same, items)))).toBe(0);
    expect(differing(await drawn(signed, 'print'), await drawn(await sign(same, items), 'print'))).toBe(0);
  });

  test.each(['/Rotate 90', '/Rotate 180 /CropBox [20 10 280 190]', '/Rotate 270 /UserUnit 2', '/CropBox [50 50 250 150]'])('a field of a page with %s', async (says) => {
    const bytes = file([[SIGNATURE, `${YELLOW} ${FRAME}`]], {}, '', says);
    const { x, y, width, height } = (await read(bytes)).widgets[0]!.rect;
    // Where the tool puts a signature for this field.
    const inside: Item[] = [{ id: '1', page: 0, kind: 'image', src: PIXEL, x: x + width / 4, y: y + height / 4, width: width / 2, height: height / 2 }];
    const same = file([], {}, `q 1 0 0 1 100 80 cm ${YELLOW} ${FRAME} Q`, says);
    const [signed, plain] = [await drawn(await sign(bytes, inside)), await drawn(await sign(same, inside))];
    expect(differing(signed, plain)).toBe(0);
    expect(differing(signed, await drawn(bytes))).toBeGreaterThan((width * height) / 4 - 100);
  });

  // With and without a frame, which pdf.js draws anew each time. One can see through that.
  test.each(['', '/BC [0 0 1]'])('a field of a form that is drawn by readers %s', async (frame) => {
    const signed = await sign(file([[`${LINE} /DA (/F1 7 Tf 0 g) /MK << /BG [1 1 .6] ${frame} >>`, `${YELLOW} ${TYPED}`]], {
      1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R] /NeedAppearances true /DA (/F1 0 Tf 0 g) /DR << /Font << /F1 5 0 R >> >> >> >>',
    }), items);
    // The letters of the field are wherever pdf.js puts them.
    expect(at(await drawn(signed), 150, 95)).toEqual(at(await drawn(await sign(flat(YELLOW), items)), 150, 95));
  });

  test('the wide frame of a field, also in a reader that draws it anew', async () => {
    const wide = '0 0 1 RG 6 w 3 3 94 34 re S';
    const across = [{ ...items[0]!, x: 90 }];
    const signed = await sign(file([[`${LINE} /DA (/F1 7 Tf 0 g) /MK << /BG [1 1 .6] /BC [0 0 1] >> /BS << /W 6 >>`, `${YELLOW} ${wide} ${TYPED}`]], {
      1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R] /NeedAppearances true /DA (/F1 0 Tf 0 g) /DR << /Font << /F1 5 0 R >> >> >> >>',
    }), across);
    const plain = await drawn(await sign(flat(YELLOW, wide), across));
    for (const [x, y] of [[103, 95], [103, 82], [150, 117]] as const) expect(at(await drawn(signed), x, y)).toEqual(at(plain, x, y));
  });

  test('a box that is ticked at the same time', async () => {
    const bytes = file([['/Subtype /Widget /FT /Btn /T (box) /AS /Off /AP << /N << /Off 41 0 R >> >>']], { 41: stream(`${YELLOW} ${FRAME}`, `/BBox [0 0 100 40] ${LISTS}`) });
    const signed = await sign(bytes, items, { box: (await read(bytes)).widgets[0]!.id });
    const plain = await sign(flat(YELLOW, FRAME), items);
    // Its tick is in the middle.
    const besides = (look: ImageData) => look.data.filter((_, index) => (index >> 2) % 300 < 128);
    expect(besides(await drawn(signed))).toEqual(besides(await drawn(plain)));
    expect(differing(await drawn(signed), await drawn(plain))).toBeGreaterThan(20);
  });

  test('a note that is written into the list of the page itself', async () => {
    const listed = (note: string, look: string) => file([], {
      3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] ${LISTS} /Contents 4 0 R /Annots [${note}] >>`,
      20: `<< ${STAMP} /AP << /N 40 0 R >> >>`, 40: stream(look, `/BBox [0 0 100 40] ${LISTS}`),
    });
    for (const look of [YELLOW, LETTERS]) {
      const [inside, outside] = [listed(`<< ${STAMP} /AP << /N 40 0 R >> >>`, look), listed('20 0 R', look)];
      expect(differing(await drawn(await sign(inside, items)), await drawn(await sign(outside, items)))).toBe(0);
    }
  });
});

/** What of the text in the file belongs to the page, and what to each of its fields. */
async function textsIn(bytes: Uint8Array, number = 1) {
  const page = await (await opened(bytes)).getPage(number);
  const { items } = await page.getTextContent();
  const fields = (await page.getAnnotations()).map(({ textContent }) => (textContent as string[] | undefined)?.join(''));
  return { page: items.map((item) => ('str' in item ? item.str : '')).join(''), fields };
}

describe('a field that something was put on', () => {
  test('still has its text, once, and can be filled in again', async () => {
    const bytes = await sign(file([[`${LINE} /DA (/F1 7 Tf 0 0 1 rg) /MK << /BG [1 1 .6] /BC [0 0 1] /R 0 >>`, `${YELLOW} ${FRAME} ${TYPED}`]]), items);
    expect(await textsIn(bytes)).toEqual({ page: 'BeforeHere', fields: ['Anna'] });
    // Without colors of its own: some readers paint the field anew, and that would hide everything again.
    expect(await colorsOf(bytes, 20)).toEqual(['[ ]', '[ ]']);
    expect(String((await entries(bytes, 20)).lookup(n('MK'), PDFDict).get(n('R')))).toBe('0');

    const again = await sign(bytes, [], { name: 'Ivan' });
    expect(await textsIn(again)).toEqual({ page: 'BeforeHere', fields: ['Ivan'] });
    const [before, after] = [await drawn(bytes), await drawn(again)];
    // Only what is written in it is another one now.
    expect(differing(before, after)).toBeGreaterThan(0);
    expect(at(after, 150, 87)).toEqual(at(before, 150, 87));
  });

  test('has what was typed into it at the same time', async () => {
    const typed = { name: 'Ivan' };
    const says = `${LINE} /DA (/F1 7 Tf 0 g) /Q 2 /MK << /BG [1 1 .6] >>`;
    const signed = await sign(file([[says, `${YELLOW} ${TYPED}`]]), items, typed);
    expect(await textsIn(signed)).toEqual({ page: 'BeforeHere', fields: ['Ivan'] });
    const plain = await sign(flat(YELLOW), items);
    // Its text has only the part to the right of what was added.
    const beside = (look: ImageData) => look.data.filter((_, at) => (at >> 2) % 300 < 180);
    expect(beside(await drawn(signed))).toEqual(beside(await drawn(plain)));
  });

  test('has no drawing: what some readers would paint it with goes onto the page', async () => {
    const signed = await sign(file([[`${LINE} /MK << /BG [1 1 .6] /BC [0 0 1] >>`]]), items);
    expect(await colorsOf(signed, 20)).toEqual(['[ ]', '[ ]']);
    expect(differing(await drawn(signed), await drawn(await sign(flat(YELLOW, '0 0 1 RG .5 .5 99 39 re S'), items)))).toBe(0);
  });

  // Some readers draw it all the same, and pdf.js does if the form asks for that.
  test.each(['', '/NeedAppearances true'])('has no drawing and no ground, but a wide frame: what lies across that is seen %s', async (says) => {
    const across = [{ ...items[0]!, x: 90 }];
    const signed = await sign(file([['/Subtype /Widget /FT /Tx /T (name) /MK << /BC [0 0 1] >> /BS << /W 6 >>']], {
      1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R] ${says} >> >>`,
    }), across);
    expect(await colorsOf(signed, 20)).toEqual(['missing', '[ ]']);
    expect(differing(await drawn(signed), await drawn(await sign(flat('0 0 1 RG 6 w 3 3 94 34 re S'), across)))).toBe(0);
  });

  const PASSWORD = '/Subtype /Widget /FT /Tx /Ff 8192 /T (code) /V (Rila) /MK << /BG [1 1 .6] >>';
  const SECRET = 'BT /F1 7 Tf 0 g 82 30 Td (Rila) Tj ET';
  test.each<[string, Uint8Array]>([
    ['they are on its ground', file([[PASSWORD, `${YELLOW} ${SECRET}`]])],
    ['they are under its ground', file([[PASSWORD, `${SECRET} ${YELLOW}`]])],
    ['they are in a drawing of their own', file([[PASSWORD, `${YELLOW} q /Inner Do Q`]])],
    ['they are in one that only pdf.js can read', file([['']], {
      20: `<< /Type /Annot /F 4 /Rect [100 80 200 120] ${PASSWORD} /AP << /N 40 0 R >> >>`, 40: predicted(`${YELLOW} ${SECRET}`, `/BBox [0 0 100 40] ${LISTS}`),
    })],
    ['it has no name', file([[PASSWORD.replace('/T (code)', ''), `${SECRET} ${YELLOW}`]])],
    ['only another place of its name is marked', file([[PASSWORD.replace('/Ff 8192', ''), `${SECRET} ${YELLOW}`], [`${PASSWORD} /Rect [0 0 9 9]`]])],
    // Such a page becomes two, each with fields of its own.
    ['its page is listed twice', file([[PASSWORD, `${SECRET} ${YELLOW}`]], { 2: '<< /Type /Pages /Kids [3 0 R 3 0 R] /Count 2 >>' })],
  ])('is for a password: its letters do not go onto the page, where everybody would show them, also if %s', async (_, bytes) => {
    const last = (await read(bytes)).pages.length;
    const signed = await sign(bytes, items.map((item) => ({ ...item, page: last - 1 })));
    expect((await textsIn(signed, last)).page).toBe('BeforeHere');
    expect(String((await entries(signed, 20)).get(n('V')) ?? '(Rila)')).toBe('(Rila)');
  });

  test('is for a password: its ground does go there', async () => {
    const signed = await drawn(await sign(file([[PASSWORD, `${YELLOW} ${SECRET}`]]), items));
    expect(at(signed, 150, 95)).toEqual(at(await drawn(await sign(flat(YELLOW), items)), 150, 95));
  });

  test.each<[string, string, string?]>([
    ['a box to tick', '/FT /Btn /T (box)'], ['a list', '/FT /Ch /T (list)'], ['of no kind', '/T (odd)'], ['of no kind, and has a look', '/T (odd)', YELLOW],
  ])('names itself as its parent, and is %s: that comes to an end', async (_, says, look) => {
    for (const parent of [20, 21]) {
      const own = `/Subtype /Widget /Parent ${parent} 0 R /MK << /BG [1 1 .6] >> ${says}`;
      const signed = await sign(file([[own, look], ['/Subtype /Widget /Parent 20 0 R /Rect [0 0 9 9]']]), items);
      expect((await textsIn(signed)).page).toBe('BeforeHere');
      expect(at(await drawn(signed), 190, 115)).toEqual([255, 255, 153]);
    }
  });

  test('is a round button without a drawing: its ground is round as well', async () => {
    const signed = await drawn(await sign(file([['/Subtype /Widget /FT /Btn /Ff 32768 /T (way) /MK << /BG [1 1 .6] >>']]), items));
    expect([at(signed, 155, 115), at(signed, 190, 115)]).toEqual([[255, 255, 153], [255, 255, 255]]);
  });

  test('is for a signature and has no drawing: no reader shows its color, so that is not drawn either', async () => {
    const signed = await sign(file([[`${SIGNATURE} /MK << /BG [1 1 .6] /BC [0 0 1] >>`]]), items);
    // But if there is one that does, it does not hide anything any more.
    expect(await colorsOf(signed, 20)).toEqual(['[ ]', '[ ]']);
    expect(differing(await drawn(signed), await drawn(await sign(flat(), items)))).toBe(0);
  });

  test('is a box to tick: only the state that it is in has gone', async () => {
    const more = { 41: stream(`${WHITE} ${FRAME}`, `/BBox [0 0 100 40] ${LISTS}`), 42: stream(`${YELLOW} ${FRAME}`, `/BBox [0 0 100 40] ${LISTS}`) };
    const signed = await sign(file([['/Subtype /Widget /FT /Btn /T (box) /AS /Off /AP << /N << /Off 41 0 R /Yes 42 0 R >> >>']], more), items);
    const states = (await entries(signed, 20)).lookup(n('AP'), PDFDict).lookup(n('N'), PDFDict);
    expect([String(states.get(n('Yes'))), states.has(n('Off'))]).toEqual(['42 0 R', true]);
    expect((await read(signed)).widgets.map(({ kind }) => kind)).toEqual(['checkbox']);
  });

  test('has the same look as another one, and that one keeps it', async () => {
    const bytes = file([[SIGNATURE, YELLOW], ['/Subtype /Widget /FT /Sig /T (other) /Rect [100 20 200 60] /AP << /N 40 0 R >>']]);
    const [signed, plain] = [await sign(bytes, items), await sign(file([], {}, `q 1 0 0 1 100 80 cm ${YELLOW} Q q 1 0 0 1 100 20 cm ${YELLOW} Q`), items)];
    expect(differing(await drawn(signed), await drawn(plain))).toBe(0);
    expect(String((await entries(signed, 21)).lookup(n('AP'), PDFDict).get(n('N')))).toBe('40 0 R');
  });

  test('leaves those beside it as they are, to the byte', async () => {
    const bytes = file([[SIGNATURE, YELLOW], [`${LINE} /Rect [100 20 200 60] /MK << /BG [1] >>`, `${WHITE} ${TYPED}`]]);
    const [before, after] = await Promise.all([bytes, await sign(bytes, items)].map(async (bytes) => {
      const beside = await entries(bytes, 21);
      const { dict, contents } = beside.lookup(n('AP'), PDFDict).lookup(n('N')) as PDFRawStream;
      return [String(beside), String(dict), Buffer.from(contents).toString('latin1')];
    }));
    expect(after).toEqual(before);
  });

  test('shows the same as before in the places around it', async () => {
    const bytes = file([[SIGNATURE, `${YELLOW} ${FRAME}`]]);
    const [before, after] = [await drawn(bytes), await drawn(await sign(bytes, items))];
    const around = (look: ImageData) => look.data.filter((_, at) => {
      const [x, y] = [(at >> 2) % 300, Math.floor((at >> 2) / 300)];
      return !(x >= 100 && x < 182 && y >= 82 && y < 122);
    });
    expect(around(after)).toEqual(around(before));
  });
});

describe('a note', () => {
  test('that hid another one still does', async () => {
    const signed = await sign(file([['/Subtype /FreeText', `BT /F1 20 Tf 0 g 5 12 Td (Secret) Tj ET`], [LINE, `BT /F1 7 Tf 82 5 Td (hidden) Tj ET`], ['/Subtype /Square', '0 g 0 0 100 40 re f']]), items);
    expect(differing(await drawn(signed), await drawn(await sign(flat('0 g 0 0 100 40 re f'), items)))).toBe(0);
  });

  test.each<[string, [says: string, look?: string], Objects?]>([
    ['only colors what is under it', ['/Subtype /Highlight', '/Dark gs 1 1 0 rg 0 0 100 40 re f']],
    ['lets most of it shine through', ['/Subtype /Square', '/Half gs 1 1 0 rg 0 0 100 40 re f']],
    ['is only a thin frame', ['/Subtype /Square', FRAME]],
    ['is only letters', ['/Subtype /FreeText', LETTERS]],
    ['is somewhere else', ['/Subtype /Stamp /Rect [200 20 280 60]', YELLOW]],
    ['is hidden', ['/Subtype /Stamp /F 2', YELLOW]],
    ['has nothing to look at', ['/Subtype /Link /Border [0 0 1]']],
    ['is left to readers to draw as a highlighter does', ['/Subtype /Highlight /C [1 1 0] /QuadPoints [100 120 200 120 100 80 200 80]']],
    ['is left to them to draw as a line', ['/Subtype /Square /C [1 0 0]']],
    ['is left to them to write', ['/Subtype /FreeText /DA (/F1 9 Tf 0 g) /Contents (Paid)']],
    ['is a field without a color', ['/Subtype /Widget /FT /Tx /T (name) /MK << /BG [] /BC [0 0 1] >>']],
    ['is a field with a wide frame around what was added', ['/Subtype /Widget /FT /Tx /T (name) /Rect [60 40 260 160] /MK << /BC [0 0 1] >> /Border [0 0 10]']],
    ['is one that says nothing of the color of its wide frame', ['/Subtype /Widget /FT /Tx /T (name) /MK << /R 0 >> /BS << /W 15 >>']],
    ['is a list with nothing chosen in it', ['/Subtype /Widget /FT /Ch /T (list) /Opt [(One) (Two)]', LETTERS]],
  ])('that %s stays as it is', async (_, note) => {
    const bytes = file([note]);
    const [before, after] = [await entries(bytes, 20), await entries(await sign(bytes, items), 20)];
    expect(String(after)).toBe(String(before));
  });

  test.each<[string, Parameters<typeof file>]>([
    ['is left to readers to draw', [[['/Subtype /Square /IC [1 1 .6]']]]],
    ['is left to them to write on a color', [[['/Subtype /FreeText /DA (/F1 9 Tf 0 g) /Contents (Paid) /C [1 1 .6]']]]],
    ['is a stamp or a pin that each of them has another picture for', [[['/Subtype /Stamp /Name /Approved']]]],
    // Some readers draw that anew, and put a bar of their own behind the line.
    ['is a list with a line chosen in it', [[['/Subtype /Widget /FT /Ch /T (list) /Opt [(One) (Two)] /V (Two)', LETTERS]]]],
    ['is one that has no drawing, or a color', [[['/Subtype /Widget /FT /Ch /T (list) /Opt [(One) (Two)] /V [(One) (Two)]']]]],
    ['lies over one that is left to them', [[['/Subtype /Square /C [1 0 0]'], [SIGNATURE, YELLOW]]]],
    ['is on a layer', [[['/Subtype /Stamp /OC 11 0 R', YELLOW]], { 11: '<< /Type /OCG /Name (Plan) >>' }]],
    ['is only seen on paper', [[['/Subtype /Stamp /F 36', YELLOW]]]],
    ['is on another page as well', [[['/Subtype /Stamp', YELLOW]], {
      2: '<< /Type /Pages /Kids [3 0 R 12 0 R] /Count 2 >>', 12: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Annots [20 0 R] >>',
    }]],
  ])('that hides something and %s: the person is told', async (_, input) => {
    const bytes = file(...input);
    const error = await sign(bytes, items).then(() => null, (error: unknown) => error);
    expect(error).toBeInstanceOf(LeftOutError);
    const { unseenOn, widgets, bytes: made } = error as LeftOutError;
    expect({ unseenOn, widgets }).toEqual({ unseenOn: [0], widgets: [] });
    expect(String(await entries(made, 20))).toBe(String(await entries(bytes, 20)));
    // Where nothing is under it, nobody is asked.
    await sign(bytes, items.map((item) => ({ ...item, y: 10 })));
  });

  test('that has to stay does not keep another one from going under what was added', async () => {
    const more = { 11: '<< /Type /OCG /Name (Plan) >>' };
    const LAYERED = '/Subtype /Stamp /OC 11 0 R';
    /** The file that the person gets if they want it all the same, and what of these looks is still in it. */
    const saved = async (...notes: Parameters<typeof file>[0]) => {
      const error = await sign(file(notes, more), items).then(() => null, (error: unknown) => error);
      expect(error).toBeInstanceOf(LeftOutError);
      const { bytes } = error as LeftOutError;
      const looks = await Promise.all(notes.map(async (_, index) => String((await entries(bytes, 20 + index)).lookup(n('AP'), PDFDict).get(n('N'))) === `${40 + index} 0 R`));
      return { picture: await drawn(bytes), looks };
    };
    const plain = await drawn(await sign(flat(YELLOW), items));

    // The field is on the left of what was added, and the stamp on the right.
    const beside = await saved([`${SIGNATURE} /Rect [100 80 150 120]`, YELLOW], [`${LAYERED} /Rect [150 80 200 120]`, YELLOW]);
    expect(beside.looks).toEqual([false, true]);
    expect([at(beside.picture, 140, 100), at(beside.picture, 170, 100)]).toEqual([at(plain, 140, 100), [255, 255, 153]]);
    // The stamp is over a note.
    expect((await saved(['/Subtype /Square', YELLOW], [LAYERED, YELLOW])).looks).toEqual([false, true]);
    // It is under the field. If that went, it would come to light.
    expect((await saved([LAYERED, YELLOW], [SIGNATURE, WHITE])).looks).toEqual([true, true]);
  });

  test('that draws itself comes to an end, and the person is told', async () => {
    const itself = '/Type /XObject /Subtype /Form /BBox [0 0 100 40] /Resources << /XObject << /Self 40 0 R >> >>';
    await expect(sign(file([['']], { 20: `<< ${STAMP} /AP << /N 40 0 R >> >>`, 40: stream(`${YELLOW} q /Self Do Q`, itself) }), items)).rejects.toThrow(LeftOutError);
  });
});
