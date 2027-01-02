import { CanvasLimitError } from '@jackofsome/image';
import { LangContext } from '@jackofsome/kit';
import { stepsOf } from '@jackofsome/pdf';
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { createElement } from 'react';
import { prerender } from 'react-dom/static';
import { describe, expect, test, vi } from 'vitest';
import { grain, jpeg } from '../../../packages/e2e/src/samples/pictures.ts';
import { rawPages, rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { rectFrom, type Box, type Rect } from '../src/boxes.ts';
import { coveredBy } from '../src/engine/covered.ts';
import { writtenOn } from '../src/engine/hidden.ts';
import { stillSeen } from '../src/ink.ts';
import en from '../src/locales/en.ts';
import type { OpenedPdf } from '../src/open.ts';
import { Outcome } from '../src/Outcome.tsx';
import { pictureOf } from '../src/render.ts';
import { coverLeftovers, save, type Saved } from '../src/save.ts';

type Objects = ReturnType<typeof rawPages>;
type Factory = { create: (width: number, height: number) => { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } };

const open = async (bytes: Uint8Array, verbosity: number = VerbosityLevel.ERRORS) => {
  const { promise } = getDocument({ data: bytes.slice(), verbosity, standardFontDataUrl: `${process.cwd()}/node_modules/pdfjs-dist/standard_fonts/` });
  const doc = await promise;
  const factory = doc.canvasFactory as Factory;
  // The canvas that pdf.js brings along for Node, in the place of that of a browser.
  const { canvas, context } = factory.create(1, 1);
  vi.stubGlobal('HTMLCanvasElement', canvas.constructor);
  vi.stubGlobal('CanvasRenderingContext2D', context.constructor);
  vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/', createElement: () => factory.create(1, 1).canvas });
  return { doc, factory };
};

/** What draws a line of text from this place on, in letters that are as many points large. */
const line = (text: string, x: number, y: number, size = 20) => `BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET `;
/** A small page that this is drawn on. `page` goes into its dictionary, and `more` are other objects of the file. */
const paper = (content: string, { page = '', size = [240, 60], more = {} }: { page?: string; size?: number[]; more?: Objects } = {}): Objects => ({
  ...rawPages(['']),
  4: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size.join(' ')}] /Resources 3 0 R /Contents 5 0 R ${page} >>`,
  5: stream(content),
  ...more,
});
const HELVETICA = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
/** The resources of the page, with something else in them. */
const having = (resources: string) => ({ 3: `<< /Font << /F1 ${HELVETICA} /F2 21 0 R >> ${resources} >>` });

/** The new file, if somebody puts these boxes on the page and downloads it, and the same once more after a press on the button. */
async function download(objects: Objects, rects: (Rect & { says?: string })[]) {
  const { bytes } = rawPdf('code.pdf', objects);
  const { doc, factory } = await open(bytes);
  const page = await doc.getPage(1);
  const { width, height } = page.getViewport({ scale: 1 });
  const pdf: OpenedPdf = {
    doc, bytes, password: null, refs: [page.ref!], pages: [{ width, height }], fileName: 'code.pdf', heard: [], digitallySigned: false, cover: null, close: () => {},
  } as never;
  const boxes = rects.map((rect, index): Box => ({ ...rect, id: `by hand ${index}`, page: 0 }));
  const make = (boxes: Box[]) => save(pdf, boxes, new Set(), () => {}, new AbortController().signal);
  const saved = await make(boxes);
  const press = async () => {
    const { missingFrom } = await coverLeftovers(pdf, saved.leftovers, boxes, () => {}, saved.exposed.flatMap(({ boxes }) => boxes));
    return make([...boxes, ...missingFrom(boxes)]);
  };
  return { saved, press, factory };
}

/** What is said to stick out of these boxes. */
const exposedBy = async (objects: Objects, ...rects: (Rect & { says?: string })[]) => {
  const { saved } = await download(objects, rects);
  return saved.exposed.map(({ text }) => text);
};

/** The number in this line is 67 points wide, and its digits are 14 high. The middle of their room is 7 above the foot of the line. */
const CODE = 'Code 482913 for Maria';
const [LEFT, RIGHT] = [53.36, 53.36 + 6 * 11.12];
type Matrix = [number, number, number, number, number, number];
/** The line in one place or another on the page, and a box over it that goes from here to there: on the line from its start, and above it. */
const lineAt = ([a, b, c, d, e, f]: Matrix, page = '') => ({
  objects: paper(`BT /F1 20 Tf ${[a, b, c, d, e, f].join(' ')} Tm (${CODE}) Tj ET`, { page, size: [240, 240] }),
  over: async (from: number, below: number, to: number, above: number): Promise<Rect> => {
    const viewport = (await (await open(rawPdf('empty.pdf', paper('', { page, size: [240, 240] })).bytes)).doc.getPage(1)).getViewport({ scale: 1 });
    const [[x1, y1], [x2, y2]] = [[from, below], [to, above]].map(([along, up]) => viewport.convertToViewportPoint(a * along! + c * up! + e, b * along! + d * up! + f)) as [[number, number], [number, number]];
    return rectFrom({ x: x1, y: y1 }, { x: x2, y: y2 });
  },
});
const UPRIGHT: Matrix = [1, 0, 0, 1, 10, 100];

/** Whether there is nothing but black in a part of the page, in points. */
async function isBlack({ bytes }: Saved, { x, y, width, height }: Rect): Promise<boolean> {
  const { doc, factory } = await open(bytes);
  const page = await doc.getPage(1);
  const { canvas, context } = factory.create(Math.floor(width * 4), Math.floor(height * 4));
  await page.render({ canvas, viewport: page.getViewport({ scale: 4 }), transform: [1, 0, 0, 1, -x * 4, -y * 4] }).promise;
  return context.getImageData(0, 0, canvas.width, canvas.height).data.every((value, at) => at % 4 === 3 || value === 0);
}

describe('a number that a box hides only in part can still be made out', () => {
  test.each<[string, [from: number, below: number, to: number, above: number]]>([
    ['a line that is drawn through it', [LEFT - 3, 5, RIGHT + 3, 9]],
    ['its upper half', [LEFT - 3, 6, RIGHT + 3, 20]],
    ['its lower half', [LEFT - 3, -4, RIGHT + 3, 8]],
    ['three quarters of it', [LEFT - 3, 1, RIGHT + 3, 12]],
    ['all but the heads of its digits', [LEFT - 3, -4, RIGHT + 3, 12]],
    ['a little less than half of it, and so the middle of no digit', [LEFT - 3, 7.5, RIGHT + 3, 20]],
    ['a line that is a little too low', [LEFT - 3, 2, RIGHT + 3, 5.5]],
    ['a line through the feet of its digits', [LEFT - 3, 0.5, RIGHT + 3, 2.5]],
    ['all of it from the middle of the first digit on', [LEFT + 5, -4, RIGHT + 3, 18]],
    ['all of it up to the middle of the last digit', [LEFT - 3, -4, RIGHT - 5, 18]],
  ])('%s', async (_, covered) => {
    const { objects, over } = lineAt(UPRIGHT);
    const { saved, press } = await download(objects, [await over(...covered)]);
    expect(saved.exposed).toMatchObject([{ text: '482913', pages: [0] }]);
    const again = await press();
    expect(again).toMatchObject({ exposed: [], leftovers: [], searched: ['482913'] });
    expect(await isBlack(again, await over(LEFT, -0.5, RIGHT, 14.5))).toBe(true);
  });

  test.each<[string, Matrix, string?]>([
    ['up its side', [0, 1, -1, 0, 100, 10]],
    ['down its side', [0, -1, 1, 0, 100, 230]],
    ['upside down', [-1, 0, 0, -1, 230, 100]],
    ['across a page that is shown turned', UPRIGHT, '/Rotate 90'],
    ['across a page with an edge that starts elsewhere', UPRIGHT, '/CropBox [5 20 235 220]'],
    ['across a page of larger units', UPRIGHT, '/UserUnit 3'],
    ['in tiny letters', [0.2, 0, 0, 0.2, 10, 100]],
    ['in letters that are stretched', [1, 0, 0, 3, 10, 100]],
  ])('also if the line goes %s', async (_, matrix, page) => {
    const { objects, over } = lineAt(matrix, page);
    const { saved, press } = await download(objects, [await over(LEFT - 3, 5, RIGHT + 3, 9)]);
    expect(saved.exposed).toMatchObject([{ text: '482913', pages: [0] }]);
    expect(await press()).toMatchObject({ exposed: [], searched: ['482913'] });
    expect(await exposedBy(objects, await over(LEFT - 3, 7.5, RIGHT + 3, 20))).toEqual(['482913']);
    expect(await exposedBy(objects, await over(LEFT - 1, -1, RIGHT + 1, 15))).toEqual([]);
  });

  test('also if the same box hides all of the small letters beside it or above it', async () => {
    const beside = paper(line('No.', 10, 24, 8) + line('482913', 30, 24, 28));
    expect(await exposedBy(beside, { x: 8, y: 25.5, width: 120, height: 12 })).toEqual(['No. 482913']);
    // As on a ticket: six times as large as what is written over it.
    const above = paper(line('Number of this ticket, to be shown at the door', 11, 53, 6) + line('482913', 10, 26, 36), { size: [240, 70] });
    expect(await exposedBy(above, { x: 8, y: 10, width: 125, height: 25 })).toEqual(['482913']);
  });

  test('also if a line through it goes over the middle of nothing but the dots under it, or of a raised number', async () => {
    const dotted = paper(line('..................', 8, 20) + line('482913', 12, 22.5));
    expect(await exposedBy(dotted, { x: 9, y: 32.2, width: 72, height: 1.8 })).toEqual(['482913']);
    const raised = paper(line('482913', 10, 20) + line('1', 78, 28, 12));
    expect(await exposedBy(raised, { x: 8, y: 27, width: 80, height: 1.6 })).toEqual(['1', '482913']);
  });

  test('also in a line that begins outside the page', async () => {
    // Of "Code 482913" the page shows all from the "e" on, with a point after each letter. The digits go from 13 to 85.
    const cut = paper('BT /F1 20 Tf 1 Tc -45 20 Td (Code 482913) Tj ET');
    const { saved, press } = await download(cut, [{ x: 12, y: 31, width: 75, height: 4 }]);
    expect(saved.exposed).toMatchObject([{ text: '482913' }]);
    const again = await press();
    expect(again).toMatchObject({ exposed: [], searched: ['482913'] });
    expect(await isBlack(again, { x: 13, y: 25, width: 72, height: 15 })).toBe(true);
    expect((await download(cut, [{ x: 49, y: 24, width: 38, height: 18 }])).saved).toMatchObject({ exposed: [], searched: ['913'] });
    // The same number is also in the next column, and in the line below, right where pdf.js takes the first one to begin.
    const table = paper('BT /F1 10 Tf -26.9 30 Td [(Code) -1500 (482) -5000 (482)] TJ ET BT /F1 10 Tf 0 19 Td (482) Tj ET');
    const { exposed } = (await download(table, [{ x: 11, y: 25.5, width: 19, height: 2 }])).saved;
    expect(exposed.map(({ text, boxes }) => [text, ...boxes.map(({ x, y }) => [Math.round(x), Math.round(y)])])).toEqual([['482', [11, 20]]]);
  });

  test('or in a column that begins above it', async () => {
    const letters = [...'Cod482913'].map((letter, at) => [`<${(at + 1).toString(16).padStart(4, '0')}>`, `<${letter.charCodeAt(0).toString(16).padStart(4, '0')}>`]);
    const column = paper(`BT /F1 20 Tf -1 Tc 1 0 0 1 100 290 Tm <${letters.map(([code]) => code!.slice(1, -1)).join('')}> Tj ET`, {
      size: [240, 240],
      more: {
        3: '<< /Font << /F1 << /Type /Font /Subtype /Type0 /BaseFont /Helvetica /Encoding /Identity-V /ToUnicode 21 0 R /DescendantFonts [22 0 R] >> >> >>',
        21: stream(`1 begincodespacerange <0000> <ffff> endcodespacerange ${letters.length} beginbfchar ${letters.flat().join(' ')} endbfchar`),
        22: '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Helvetica /DW 1000 /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>',
      },
    });
    expect(await exposedBy(column, { x: 97, y: 10, width: 4, height: 131 })).toEqual(['482913']);
  });

  test('and each text is said once, with all the pages and places that it is in', async () => {
    const { bytes } = rawPdf('code.pdf', rawPages([CODE, 'nothing', CODE]));
    const { doc } = await open(bytes);
    const pages = await Promise.all([1, 2, 3].map((number) => doc.getPage(number)));
    const pdf: OpenedPdf = { doc, bytes, password: null, refs: pages.map(({ ref }) => ref!), pages: pages.map(() => ({ width: 595, height: 842 })), fileName: 'code.pdf' } as never;
    const thin = (id: string, page: number): Box => ({ id, page, x: 60 + LEFT, y: 91, width: RIGHT - LEFT, height: 4 });
    const { exposed } = await save(pdf, [thin('second', 2), thin('first', 0)], new Set(), () => {}, new AbortController().signal);
    expect(exposed).toMatchObject([{ text: '482913', pages: [0, 2] }]);
    expect(exposed[0]!.boxes.map(({ page, says }) => [page, says]).sort()).toEqual([[0, '482913'], [2, '482913']]);
  });
});

describe('what a font or a page does with its letters makes no difference', () => {
  const thin = { x: 5, y: 31, width: 110, height: 4 };
  const all = { x: 5, y: 22, width: 110, height: 20 };
  /** Two letters that are drawings, black all over: "a" stands on the line, and "b" hangs from it. */
  const drawn = (color: string) => ({
    ...having(''),
    21: '<< /Type /Font /Subtype /Type3 /FontBBox [0 -500 500 700] /FontMatrix [0.001 0 0 0.001 0 0] /FirstChar 97 /LastChar 98 /Widths [600 600] /Encoding << /Type /Encoding /Differences [97 /a /b] >> /CharProcs << /a 22 0 R /b 23 0 R >> >>',
    22: stream(`${color} 0 0 500 700 re f`), 23: stream(`${color} 0 -500 500 1000 re f`),
  });
  const field = (look: string, value = '482913') => ({
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [21 0 R] >> >>',
    21: `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T (code) /V (${value}) /Rect [5 15 115 45] /AP << /N 22 0 R >> >>`,
    22: stream(look, `/Type /XObject /Subtype /Form /BBox [0 0 110 30] /Resources << /Font << /F1 ${HELVETICA} >> >>`),
  });
  /** Something on the page that is no field, such as a stamp, with what it says and what it looks like. */
  const mark = (kind: string, text: string, look: string) => paper('', {
    page: '/Annots [21 0 R]', more: { ...field(look), 1: '<< /Type /Catalog /Pages 2 0 R >>', 21: `<< /Type /Annot ${kind} /F 4 /Contents (${text}) /Rect [5 15 115 45] /AP << /N 22 0 R >> >>` },
  });
  const photo = stream(jpeg('photo.jpg', 32, 32, grain).bytes, '/Type /XObject /Subtype /Image /Width 32 /Height 32 /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode');
  test.each<[string, Objects]>([
    ['drawings instead of a font, with a colour of their own', paper('BT /F2 20 Tf 10 20 Td (aaaa) Tj ET', { more: drawn('600 0 0 0 500 700 d1') })],
    ['drawings instead of a font, in the colour of the text', paper('0 0 1 rg BT /F2 20 Tf 10 20 Td (aaaa) Tj ET', { more: drawn('600 0 d0 1 0 0 rg') })],
    ['drawings with letters of another font in them', paper('BT /F2 20 Tf 10 20 Td (aaaa) Tj ET', {
      more: { ...drawn('600 0 d0'), 22: stream('600 0 d0 BT /F1 1000 Tf (4) Tj ET'), 3: `<< /Font << /F1 ${HELVETICA} /F2 21 0 R >> >>` },
    })],
    ['drawings of faint lines', paper('/Faint gs BT /F2 20 Tf 10 20 Td (aaaa) Tj ET', {
      more: { ...drawn('600 0 d0'), 22: stream('600 0 0 0 500 700 d1 100 w 50 50 400 600 re S'), ...having('/ExtGState << /Faint << /CA 0.2 >> >>') },
    })],
    ['nothing but outlines', paper(`1 Tr ${line('482913', 10, 20)}`)],
    ['a faint pattern in place of a colour', paper(`/Pattern cs /P1 scn ${line('482913', 10, 20)}`, {
      more: {
        ...having('/Pattern << /P1 21 0 R >>'),
        21: stream('/Faint gs 1 0 0 rg 0 0 2 2 re f', '/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 3 3] /XStep 3 /YStep 3 /Resources << /ExtGState << /Faint << /ca 0.2 >> >> >>'),
      },
    })],
    ['a photo that is cut to the letters', paper(`q 7 Tr ${line('482913', 10, 20)} 200 0 0 40 0 10 cm /Photo Do Q`, { more: { ...having('/XObject << /Photo 21 0 R >>'), 21: photo } })],
    ['a fifth of their strength', paper(`/Faint gs ${line('482913', 10, 20)}`, { more: having('/ExtGState << /Faint << /ca 0.2 /BM /Multiply >> >>') })],
    ['a mask that lets a fifth of them through', paper(`/Faint gs ${line('482913', 10, 20)}`, {
      more: {
        ...having('/ExtGState << /Faint << /SMask << /Type /Mask /S /Luminosity /G 21 0 R >> >> >>'),
        21: stream('0.2 g 0 0 240 60 re f', '/Type /XObject /Subtype /Form /BBox [0 0 240 60] /Group << /S /Transparency /CS /DeviceGray >> /Resources << >>'),
      },
    })],
    ['a light grey', paper(`0.85 g ${line('482913', 10, 20)}`)],
    ['a part of the page that is kept on its own', paper('1 0 0 1 10 0 cm /Part Do', {
      more: { ...having('/XObject << /Part 21 0 R >>'), 21: stream(line('482913', 0, 20), `/Type /XObject /Subtype /Form /BBox [0 0 200 60] /Group << /S /Transparency >> /Resources << /Font << /F1 ${HELVETICA} >> >>`) },
    })],
    ['a field that somebody filled in', paper('', { page: '/Annots [21 0 R]', more: field(`/Tx BMC q ${line('482913', 5, 5)} Q EMC`) })],
    ['a field with each digit in a box of its own', paper('', { page: '/Annots [21 0 R]', more: field([...'482913'].map((digit, index) => line(digit, 5 + index * 16, 5)).join('')) })],
    ['a field that shows a number in another way than it says it', paper('', { page: '/Annots [21 0 R]', more: field(line('1 482,50', 5, 5), '1482.5') })],
    ['a field of which only the text is in the file', paper('', {
      page: '/Annots [21 0 R]', more: {
        ...field(''), 1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [21 0 R] /DR << /Font << /F1 ${HELVETICA} >> >> >> >>`,
        21: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T (code) /V (482913) /Rect [5 15 115 45] /DA (/F1 20 Tf 0 g) >>',
      },
    })],
    ['a stamp that says what is written on it', mark('/Subtype /Stamp', '482913', line('482913', 5, 5))],
    ['a measured line with its length beside it', mark('/Subtype /Line /L [10 18 110 18] /Cap true', '48.29 cm', `10 3 m 110 3 l S ${line('48.29 cm', 5, 5)}`)],
    ['a field with a single digit, on a page that ends with another', paper(line('Room 5', 130, 20), { page: '/Annots [21 0 R]', more: field(line('7', 5, 5), '7') })],
  ])('%s', async (_, objects) => {
    const { saved, press } = await download(objects, [thin]);
    expect(saved.exposed).toHaveLength(1);
    expect((await press()).exposed).toEqual([]);
    expect(await exposedBy(objects, all)).toEqual([]);
  });

  test('nor does it matter what is beside them, or how far they go', async () => {
    const shapes = paper('BT /F2 20 Tf 10 20 Td (aaaa) Tj ET', { more: drawn('600 0 0 0 500 700 d1') });
    // Without the first two of them, the others have to stay where they are.
    expect(await exposedBy(shapes, { ...thin, width: 28 })).toEqual(['aa']);
    // These hang from the line for half of their size, and that is further than the letters of most fonts.
    const hanging = paper('BT /F2 20 Tf 10 30 Td (bbbb) Tj ET', { more: drawn('600 0 0 -500 500 500 d1') });
    const { saved, press } = await download(hanging, [{ x: 5, y: 21, width: 60, height: 4 }]);
    expect(saved.exposed).toMatchObject([{ text: 'bbbb' }]);
    const again = await press();
    expect(again.exposed).toEqual([]);
    expect(await isBlack(again, { x: 10, y: 20, width: 46, height: 20 })).toBe(true);
    // And thick outlines go 3 points beyond the letters.
    expect(await exposedBy(paper(`6 w 1 Tr ${line('482913', 10, 20)}`), { x: 8, y: 25, width: 71, height: 16 })).toEqual(['482913']);
  });

  test('and the browser is given no warning for each of the others, for on a page of thousands that takes seconds', async () => {
    const shapes = paper('BT /F2 20 Tf 10 20 Td (aaaa) Tj ET', { more: drawn('600 0 0 0 500 700 d1') });
    const { doc } = await open(rawPdf('shapes.pdf', shapes).bytes, VerbosityLevel.WARNINGS);
    const page = await doc.getPage(1);
    const boxes = [{ ...thin, width: 28 }];
    const picture = await pictureOf(page, boxes, []);
    const covered = coveredBy(await writtenOn(page), boxes);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await stillSeen(page, picture, covered)).map(Boolean)).toEqual([true]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  test('and of a list, no more counts than the letters under the box', async () => {
    const towns = paper('', {
      size: [240, 90], page: '/Annots [21 0 R]',
      more: {
        1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [21 0 R] >> >>',
        21: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Ch /T (town) /Opt [(Sofia) (Varna) (Burgas)] /V (Varna) /I [1] /Rect [5 5 115 85] /AP << /N 22 0 R >> >>',
        22: stream(line('Sofia', 5, 58) + line('Varna', 5, 33) + line('Burgas', 5, 8), `/Type /XObject /Subtype /Form /BBox [0 0 110 80] /Resources << /Font << /F1 ${HELVETICA} >> >>`),
      },
    });
    expect(await exposedBy(towns, { x: 5, y: 41, width: 70, height: 4 })).toEqual(['Varna']);
    expect(await exposedBy(towns, { x: 5, y: 34, width: 70, height: 21 })).toEqual([]);
  });

  test('what a stamp shows counts like the text of the page, and what is only noted in it does not', async () => {
    const stamp = mark('/Subtype /Stamp', 'Paid in cash', `0 0 110 30 re S ${line('PAID', 25, 5)}`);
    expect((await download(stamp, [thin])).saved).toMatchObject({ exposed: [{ text: 'PAID' }], searched: ['PAID', 'Paid in cash'] });
    // Beside its letters too, the box takes the note away, so that is searched for.
    expect((await download(stamp, [{ x: 5, y: 16, width: 15, height: 28 }])).saved).toMatchObject({ exposed: [], searched: ['Paid in cash'] });
  });

  test('and what a field outside the page is drawn with is not taken for something in sight', async () => {
    const { doc } = await open(rawPdf('outside.pdf', paper('', { page: '/Annots [21 0 R]', more: { ...field(line('482913', 5, 5)), 21: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T (code) /V (482913) /Rect [5 75 115 105] /AP << /N 22 0 R >> >>' } })).bytes);
    const { parts } = await writtenOn(await doc.getPage(1));
    expect(parts.map(({ text }) => text).join('')).toContain('482913');
    expect(parts.filter(({ isShown }) => isShown)).toEqual([]);
  });

  test('but the soft edge of a letter is not enough to make it out', async () => {
    // The first one begins right before the end of a pixel. One of these boxes leaves that pixel, and the other the next one too.
    const shapes = paper('BT /F2 20 Tf 10 20 Td (aaaa) Tj ET', { more: drawn('600 0 0 0 500 700 d1') });
    expect(await exposedBy(shapes, { ...all, x: 10.7 })).toEqual([]);
    expect(await exposedBy(shapes, { ...all, x: 11.1 })).toEqual(['aaaa']);
  });
});

describe('a box that hides all of a word is enough', () => {
  /** The word stands on this line in the middle of the page, and the box is only as large as its letters. */
  const [X, Y] = [80, 24];
  const word = { x: X, y: 60 - Y - 14.8, width: 66, height: 19.4 };
  const name = line('Gypsy', X, Y);
  const photo = { 21: stream(jpeg('photo.jpg', 64, 32, grain).bytes, '/Type /XObject /Subtype /Image /Width 64 /Height 32 /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode') };
  test.each<[string, string, Objects?]>([
    ['nothing', ''],
    ['a dotted line under it', line('.'.repeat(40), 5, Y - 3)],
    ['a dotted line that it stands on, with words before and after', line(`Name: ${'.'.repeat(10)}`, 5, Y) + line(`${'.'.repeat(8)} Sofia`, X + 66, Y)],
    ['a line right under it and one through it', `0 ${Y - 4.6} m 240 ${Y - 4.6} l S 0 ${Y + 5} m 240 ${Y + 5} l S`],
    ['the cell of a table around it', `${X - 1} ${Y - 5} 68 20.4 re S`],
    ['lines of text above and below that almost touch it', line('Hafgjy Hafgjy Hafgjy', 5, Y + 19) + line('Hafgjy Hafgjy Hafgjy', 5, Y - 19)],
    ['a photo behind it', '240 0 0 60 0 0 cm /Photo Do 1 0 0 1 0 0 cm 0.00416667 0 0 0.0166667 0 0 cm', { ...having('/XObject << /Photo 21 0 R >>'), ...photo }],
    ['a stamp across it', `q 0.97 0.24 -0.24 0.97 30 0 cm 1 0 0 rg 1 0 0 RG 0 0 190 26 re S ${line('PAID', 130, -6)} Q`],
    ['the same word in grey as its shadow', `q 0.6 g ${line('Gypsy', X + 0.5, Y - 0.5)} Q`],
  ])('with %s', async (_, around, more) => {
    const objects = paper(`${around} ${name}`, { more: more ?? {} });
    const { saved } = await download(objects, [{ ...word, x: word.x - 0.5, y: word.y - 0.5, width: word.width + 1.5, height: word.height + 1.5 }]);
    expect(saved.searched).toContain('Gypsy');
    expect(saved.exposed).toEqual([]);
  });

  test('with huge letters behind it, also if it goes over the middle of two of them', async () => {
    const stamped = paper(`q 0.8 g ${line('NO', 52, 41, 82)} Q ${line('Gypsy', 80, 64)}`, { size: [240, 160] });
    expect(await exposedBy(stamped, { x: 79.5, y: 80.7, width: 67.5, height: 20.9 })).toEqual([]);
  });

  test('and no more than what can be seen of it counts', async () => {
    const upper = { ...word, height: 10 };
    // The box hides only the upper half of the letters, and on the page there is nothing of the lower one.
    expect(await exposedBy(paper(name), upper)).toEqual(['Gypsy']);
    for (const [what, content] of Object.entries({
      'white on white': `1 g ${name}`,
      'the invisible text over a scan': `3 Tr ${name}`,
      'cut away': `q 0 ${Y + 6} 240 60 re W n ${name} Q`,
      'painted over': `${name} 1 g 0 0 240 ${Y + 6} re f`,
      'on a layer that is switched off': `/OC /Off BDC ${name} EMC`,
    })) {
      const more = { 1: '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [21 0 R] /D << /OFF [21 0 R] >> >> >>', ...having('/Properties << /Off 21 0 R >>'), 21: '<< /Type /OCG /Name (Off) >>' };
      expect(await exposedBy(paper(content, { more }), upper), what).toEqual([]);
    }
    // White letters with something dark behind the middle of them, and a box over that.
    expect(await exposedBy(paper(`0 ${Y + 4} 240 5 re f 1 g ${name}`), { ...word, y: 60 - Y - 9, height: 5 })).toEqual([]);
  });

  test('also if it goes over most of a letter beside it, the rest of whose word stays', async () => {
    const words = paper(line('Ana Maria Petrova', 10, 24));
    const cover = (from: number, to: number) => ({ x: from, y: 18, width: to - from, height: 24 });
    // "Maria" goes from 51 to 101. The "P" begins at 107, the "e" at 120, and the "a" before it at 34.
    expect(await exposedBy(words, cover(49, 117))).toEqual([]);
    expect(await exposedBy(words, cover(38, 103))).toEqual([]);
    expect(await exposedBy(words, cover(105, 117))).toEqual([]);
    // But not over most of two letters, or of one that is a word of its own.
    expect(await exposedBy(words, cover(49, 128))).toEqual(['Maria Pe']);
    expect(await exposedBy(paper(line('Maria P. Ivanova', 10, 24)), cover(9, 75))).toEqual(['Maria P']);
    // Two letters are two, also if they are as narrow as one: the "ll" in "Mullen" goes from 38 to 47.
    expect(await exposedBy(paper(line('Mullen', 10, 24)), { x: 37, y: 27, width: 11, height: 4 })).toEqual(['ll']);
    // In some writing of Arabic each letter of a word stands lower than the one before. Here one does.
    expect(await exposedBy(paper('BT /F1 20 Tf 10 24 Td (Ana Maria P) Tj -8 Ts (etrova) Tj ET'), cover(49, 117))).toEqual([]);
    expect(await exposedBy(paper('BT /F1 20 Tf 10 24 Td 8 Ts (An) Tj 0 Ts (a Maria Petrova) Tj ET'), cover(38, 103))).toEqual([]);
  });

  test('also where nothing but a space tells one word from the next', async () => {
    /** What the letters of this font are for whoever reads them. They are drawn as Latin ones, 12 points wide. */
    const names = { a: '73b0', b: '5728', c: '738b', d: '5c0f', e: '660e', x: 'fffd', y: 'fffd' };
    const table = Object.entries(names).map(([letter, name]) => `<${letter.charCodeAt(0).toString(16)}> <${name}>`);
    const more = {
      3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Courier /ToUnicode 21 0 R >> >> >>',
      21: stream(`1 begincodespacerange <00> <ff> endcodespacerange ${table.length} beginbfchar ${table.join(' ')} endbfchar`),
    };
    const cover = (from: number, to: number, height = 26) => ({ x: from, y: 30 - height / 2, width: to - from, height });
    const before = paper(line('ab cde', 10, 24), { more });
    expect(await exposedBy(before, cover(26, 83))).toEqual([]);
    expect(await exposedBy(before, cover(9, 83, 4))).toEqual(['现在 王小明']);
    expect(await exposedBy(paper(line('cde ba', 10, 24), { more }), cover(9, 66))).toEqual([]);
    // Letters that the file does not name are as many as there are places for them: one with its mark, or two.
    expect(await exposedBy(paper('BT /F1 20 Tf 10 24 Td (ax) Tj 12 0 Td (y) Tj 12 0 Td ( cde) Tj ET', { more }), cover(26, 83))).toEqual([]);
    expect(await exposedBy(paper(line('axy cde', 10, 24), { more }), cover(26, 95))).toEqual(['\ufffd\ufffd 王小明']);
  });

  test('also if it is so large that it goes over the heads of the letters on the next line', async () => {
    const close = paper(line('Gypsy', 20, 42) + line('noon', 20, 20), { size: [240, 80] });
    expect(await exposedBy(close, { x: 18, y: 22, width: 66, height: 29.5 })).toEqual([]);
  });

  test('and one that ends beside a line was not meant for it', async () => {
    const { objects, over } = lineAt(UPRIGHT);
    expect(await exposedBy(objects, await over(LEFT - 3, -20, RIGHT + 3, 2.5))).toEqual([]);
    // Nor was one that begins below the last letter of it.
    expect(await exposedBy(paper(line('Code 482913', 10, 24)), { x: 120, y: 30, width: 60, height: 25 })).toEqual([]);
  });

  test('and so does one that the tool has put there, if the font does not say how large its letters are', async () => {
    const thin = { x: X, y: 29, width: 66, height: 4 };
    expect(await exposedBy(paper(name), thin)).toEqual(['Gypsy']);
    expect(await exposedBy(paper(name), { ...thin, says: 'Gypsy' })).toEqual(['Gypsy']);
    expect(await exposedBy(paper(name), { x: X - 3, y: 15, width: 72, height: 32, says: 'Gypsy' })).toEqual([]);
  });
});

test('what sticks out is said of the line that it belongs to', async () => {
  /** Two lines as close as in small print. Between them is the place for the tails of the one and the accents of the other. */
  const lines = (upper: string, lower: string) => paper(line(upper, 20, 42) + line(lower, 20, 20), { size: [240, 80], more: having('') });
  const cover = (from: number, to: number) => ({ x: 18, y: 80 - to, width: 66, height: to - from });
  expect(await exposedBy(lines('Gypsy', 'noon'), cover(41.5, 58), cover(18, 32))).toEqual(['Gypsy']);
  expect(await exposedBy(lines('Mann', '\\311mile'), cover(41.5, 58), cover(18, 35))).toEqual(['Émile']);
});

test('without room for another canvas, nobody is told that all is well', async () => {
  const { objects, over } = lineAt(UPRIGHT);
  const { doc, factory } = await open(rawPdf('code.pdf', objects).bytes);
  const page = await doc.getPage(1);
  const boxes = [await over(LEFT - 3, 5, RIGHT + 3, 9)];
  const picture = await pictureOf(page, boxes, []);
  const covered = coveredBy(await writtenOn(page), boxes);
  // A canvas that is too much for a phone takes every drawing and stays empty.
  vi.spyOn(factory, 'create').mockImplementation(function (this: Factory, width, height) {
    const made = Object.getPrototypeOf(factory).create.call(factory, width, height) as ReturnType<Factory['create']>;
    made.context.getImageData = (_x: number, _y: number, across: number, down: number) => made.context.createImageData(across, down);
    return made;
  });
  await expect(stillSeen(page, picture, covered)).rejects.toThrow(CanvasLimitError);
});

test('once a page was drawn, nothing of it is unpacked again to know what it says', async () => {
  const link = '<< /Type /Annot /Subtype /Link /Rect [5 15 115 45] /A << /S /URI /URI (https://example.com/482913) >> >>';
  const { doc } = await open(rawPdf('scan.pdf', paper('0 0 240 60 re f', { page: '/Annots [21 0 R]', more: { 21: link } })).bytes);
  const page = await doc.getPage(1);
  await stepsOf(page);
  const asked = vi.spyOn(page._transport.messageHandler, 'sendWithStream');
  expect((await writtenOn(page)).parts.map(({ text }) => text.trim())).toEqual(['https://example.com/482913']);
  expect(asked.mock.calls.map(([what]) => what)).toEqual(['GetTextContent']);
});

test('the boxes that hide all of it are there at once, and only where nothing hides it by now', async () => {
  const over = (x: number, page = 0): Box => ({ id: `over ${x}`, page, x, y: 0, width: 10, height: 10, says: '482913' });
  const exposed = [over(0), over(100), over(0, 1)];
  // No page is read for them.
  const { all, missingFrom } = await coverLeftovers({ doc: null as never }, [], [], () => expect.fail('reads a page'), exposed);
  expect(all).toEqual(exposed);
  expect(missingFrom([])).toEqual(exposed);
  expect(missingFrom([{ ...over(0), id: 'by hand', width: 9.9 }, { ...over(0, 1), id: 'larger', x: -5, width: 50 }])).toEqual([over(0), over(100)]);
  expect(missingFrom(exposed)).toEqual([]);
});

describe('the person', () => {
  const panel = async (result: Partial<Saved>, added = 0) => {
    const outcome = createElement(Outcome, {
      result: { bytes: new Uint8Array(), pictures: 1, alsoPictures: 0, changed: 0, searched: ['482913'], tooShort: [], unread: [], exposed: [], leftovers: [], unreadOn: [], unseenOn: [], fontTellsOn: [], stoppedOn: [], closed: [], named: false, ...result },
      upToDate: added === 0, isTaken: false, onCover: () => {}, covering: null, added, onDownload: added === 0 ? () => {} : null, onShow: () => {},
    });
    const { prelude } = await prerender(createElement(LangContext, { value: 'en' }, outcome));
    return (await new Response(prelude).text()).replace(/<!--.*?-->|<svg.*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  };
  const exposed = [{ text: '482913', pages: [0, 2], boxes: [] }];

  test('is told on which pages a font still tells which letters were covered, and what to do about it', async () => {
    const said = [en.fontTells, 'Page 2', 'Page 4', en.closedNext].join(' ');
    expect(await panel({ fontTellsOn: [1, 3] })).toContain(said);
    // Also when something was found.
    expect(await panel({ fontTellsOn: [1, 3], exposed })).toContain(said);
    expect(await panel({})).not.toContain(en.fontTells);
  });

  test('is told what can still be seen and where, and nothing of it is called gone', async () => {
    expect(await panel({ exposed })).toBe([en.sticksOut, en.sticksOutWhy, '482913', 'Page 1', 'Page 3', en.coverAllNext, en.coverAll, en.downloadAnyway, en.blind].join(' '));
  });

  test('covers that with one button, and also what is in other places', async () => {
    const text = await panel({ exposed, leftovers: [{ text: 'Maria', pages: [1] }] });
    expect(text).toBe([
      en.sticksOut, en.sticksOutWhy, '482913', 'Page 1', 'Page 3', en.stillThere, en.stillThereWhy, 'Maria', 'Page 2', en.coverAllNext, en.coverAll, en.downloadAnyway, en.blind,
    ].join(' '));
  });

  test('is asked to look at the boxes once they are there', async () => {
    expect(await panel({ exposed }, 2)).toBe([en.sticksOut, en.sticksOutWhy, '482913', 'Page 1', 'Page 3', en.coveredThere(2), en.blind].join(' '));
  });
});
