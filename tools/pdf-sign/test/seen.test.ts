import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { deflateSync } from 'node:zlib';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream, type PDFPage } from '@cantoo/pdf-lib';
import { unpacked } from '@jackofsome/pdf/content';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { beforeAll, describe, expect, test } from 'vitest';
import { rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { exportPdf, LeftOutError, type ExportInput } from '../src/engine/export.ts';
import { readPage } from '../src/engine/read.ts';
import type { FieldValues, Item, PageInfo, Widget } from '../src/engine/types.ts';

const require = createRequire(import.meta.url);
const FONT = new Uint8Array(readFileSync(require.resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));
const standardFontDataUrl = `${dirname(require.resolve('pdfjs-dist/package.json'))}/standard_fonts/`;
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const opened = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), standardFontDataUrl, verbosity: 0 }).promise;

async function sign(bytes: Uint8Array, items: Item[], changes: FieldValues = {}, open?: ExportInput['open']): Promise<Uint8Array> {
  const doc = await opened(bytes);
  const [pages, widgets]: [PageInfo[], Widget[]] = [[], []];
  for (let index = 0; index < doc.numPages; index++) pages.push(await readPage(await doc.getPage(index + 1), index, widgets, {}));
  return exportPdf({ bytes, password: null, pages, widgets, changes, items, loadFont: async () => FONT, lang: 'en', open });
}

/** What a page looks like in pdf.js, with a pixel for each point. */
async function drawn(bytes: Uint8Array, number = 1): Promise<ImageData> {
  const doc = await opened(bytes);
  const page = await doc.getPage(number);
  const viewport = page.getViewport({ scale: 1 });
  const { canvas, context } = (doc.canvasFactory as CanvasMaker).create(viewport.width, viewport.height);
  await page.render({ canvas, viewport }).promise;
  return context.getImageData(0, 0, canvas.width, canvas.height);
}
interface CanvasMaker {
  create(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };
}

/** The parts of what a page draws, each unpacked if that is possible. */
const partsOf = ({ node }: PDFPage) => node.lookup(PDFName.of('Contents'), PDFArray).asArray().map((part) => {
  const packed = node.context.lookup(part, PDFStream);
  const isKnown = packed.dict.get(PDFName.of('Filter')) !== PDFName.of('Whatever');
  return isKnown ? new TextDecoder('latin1').decode(unpacked(packed)).trim() : null;
});

type Objects = Parameters<typeof rawPdf>[1];
const page = (entries: string, resources = '') =>
  `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> ${resources} >> ${entries} >>`;
const words = (text: string, y: number) => `BT /F1 20 Tf 20 ${y} Td (${text}) Tj ET`;
/** A page of 300 by 200 points that draws this, with these resources beside its font. */
const file = (content: Objects[number], resources = '', more: Objects = {}) => rawPdf('odd.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  3: page('/Contents 4 0 R', resources),
  4: content,
  5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ...more,
}).bytes;
/** The same between two texts. pdf.js shows the first, and the other only if it goes on after what is between them. */
const between = (command: string) => stream(`${words('Before', 160)} 0 0 1 rg ${command} ${words('After', 20)}`);
/**
 * pdf.js begins the drawing X1, cannot read what else is drawn in it, and gives it up without an end. If it is a group, it
 * goes back in the end without having begun. If there were no blend mode on the page, it would look for one in there
 * beforehand, and not draw the page at all.
 */
const notEnded = (content: string, entries = '') => file(stream(content), '/XObject << /X1 6 0 R >> /ExtGState << /G1 << /BM /Multiply >> >>', {
  6: stream('0 0 9 9 re f', `/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Resources << /XObject 7 0 R >> ${entries}`), 7: ')',
});
/** pdf.js can read such a content, and pdf-lib cannot: every byte is a distance from the one above it, and there is none. */
const unknown = (content: string, entries = '') =>
  stream(deflateSync(`\0${content}`), `${entries} /Filter /FlateDecode /DecodeParms << /Predictor 10 /Columns ${content.length} >>`);
/** A page with a word between two texts of which each letter is a drawing. */
const lettered = (letter: Objects[number]) => file(stream(`${words('Before', 160)} .5 0 0 .5 0 0 cm BT /F2 20 Tf 40 120 Td (aa) Tj ET ${words('After', 40)}`), '', {
  3: page('/Contents 4 0 R').replace('/F1 5 0 R', '/F1 5 0 R /F2 6 0 R'),
  6: `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 750 750] /FontMatrix [.001 0 0 .001 0 0] /CharProcs << /square 7 0 R >> /Resources << >>
    /Encoding << /Type /Encoding /Differences [97 /square] >> /FirstChar 97 /LastChar 97 /Widths [1000] >>`,
  7: letter,
});
const LETTER = '1000 0 0 0 750 750 d1 0 0 750 750 re f';
/** The same with something that is filled with a pattern, of which a single piece is seen. */
const patterned = (pattern: Objects[number]) =>
  file(stream(`${words('Before', 160)} .5 0 0 .5 0 0 cm /Pattern cs /P1 scn 42 122 30 30 re f ${words('After', 40)}`), '/Pattern << /P1 6 0 R >>', { 6: pattern });
const PIECES = '/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 40 40] /XStep 40 /YStep 40 /Resources << >>';
const PAINT = '/Pattern cs /P1 scn 20 60 60 30 re f';
const SHADE = 'q 20 60 60 30 re W n /S1 sh Q';

const items: Item[] = [
  { id: '1', page: 0, kind: 'mark', mark: 'check', x: 100, y: 88, size: 16 },
  { id: '2', page: 0, kind: 'text', x: 130, y: 90, size: 12, text: 'Here' },
  { id: '3', page: 0, kind: 'image', src: PIXEL, x: 165, y: 88, width: 30, height: 16 },
];
const isOnItems = (x: number, y: number) => x >= 95 && x < 200 && y >= 83 && y < 109;
/** How much two drawings of the page differ, where the items are or everywhere else. */
const differing = (one: ImageData, other: ImageData, onItems: boolean) => one.data.filter((value, at) =>
  value !== other.data[at] && isOnItems((at >> 2) % one.width, Math.floor((at >> 2) / one.width)) === onItems).length;

describe('what is added to a page that pdf.js does not read to its end', () => {
  let onEmptyPage: ImageData;
  beforeAll(async () => {
    onEmptyPage = await drawn(await sign(file(stream('')), items));
  });

  test.each<[string, Uint8Array]>([
    ['a pattern that is missing', file(between(PAINT))],
    ['a list of patterns without it', file(between(PAINT), '/Pattern << /P2 6 0 R >>')],
    ['a pattern of a kind that there is not', file(between(PAINT), '/Pattern << /P1 << /PatternType 9 >> >>')],
    ['a pattern that is something else', file(between(PAINT), '/Pattern << /P1 (stripes) >>')],
    ['a shading that is missing', file(between(SHADE))],
    ['a damaged shading', file(between(SHADE), '/Shading << /S1 << /ShadingType 2 /ColorSpace /Nowhere >> >>')],
    ['a bracket that opens nowhere', file(between(') Tj'))],
    ['more numbers than any command takes', file(between(`${'1 '.repeat(40)} re f`))],
    ['content packed in a way that nobody knows', file(stream(`${words('Before', 160)} (`, '/Filter /Whatever'))],
    ['content of which every byte is a distance from a guess', file(unknown(`${words('Before', 160)} (`))],
    ['content in two parts', file(stream(`${words('Before', 160)} ${PAINT}`), '', { 3: page('/Contents [4 0 R 6 0 R]'), 6: stream(words('After', 20)) })],
    ['a drawing that is begun and not ended', notEnded(`.5 0 0 .5 0 0 cm ${words('Before', 320)} /X1 Do ${words('After', 40)}`)],
    ['two of them', notEnded(`.5 0 0 .5 0 0 cm ${words('Before', 320)} /X1 Do /X1 Do ${words('After', 40)}`)],
    ['one of them after a clip, and nothing to see on the page', notEnded('q Q 0 0 50 50 re W n /X1 Do')],
    ['two groups that are ended and not begun', notEnded(`.5 0 0 .5 0 0 cm ${words('Before', 320)} /X1 Do /X1 Do ${PAINT}`, '/Group << /S /Transparency >>')],
    ['nothing to draw with', file(between(PAINT), '', { 3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R >>' })],
  ])('is seen all the same, and the rest looks as it did: %s', async (_, bytes) => {
    const look = await drawn(await sign(bytes, items));
    expect(differing(look, onEmptyPage, true)).toBe(0);
    expect(differing(look, await drawn(bytes), false)).toBe(0);
  });

  test('is seen without a change to another page that has the same content', async () => {
    const both = { 2: '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>', 6: page('/Contents 4 0 R') };
    const bytes = file(between(PAINT), '', both);
    const signed = await sign(bytes, items);
    expect(differing(await drawn(signed), onEmptyPage, true)).toBe(0);
    const pages = (await PDFDocument.load(signed)).getPages();
    expect(partsOf(pages[0]!).join(' ')).toMatch(/^q \/Page Do Q /);
    expect(pages[1]!.node.lookup(PDFName.of('Contents'))).toBeInstanceOf(PDFStream);
    const [before, after] = [await drawn(bytes, 2), await drawn(signed, 2)];
    expect([true, false].map((onItems) => differing(before, after, onItems))).toEqual([0, 0]);
  });

  test('leaves what the file says for screen readers as it was', async () => {
    const marked = (number: number, content: string) => `/P << /MCID ${number} >> BDC ${content} EMC`;
    const bytes = file(stream(`${marked(0, words('Before', 160))} ${marked(1, words('Between', 130))} ${PAINT} ${words('After', 20)}`), '', {
      1: '<< /Type /Catalog /Pages 2 0 R /MarkInfo << /Marked true >> /StructTreeRoot 6 0 R >>',
      3: page('/Contents 4 0 R /StructParents 0'),
      6: '<< /Type /StructTreeRoot /K 7 0 R /ParentTree << /Nums [0 [8 0 R 9 0 R]] >> >>',
      7: '<< /Type /StructElem /S /Document /P 6 0 R /K [8 0 R 9 0 R] >>',
      8: '<< /Type /StructElem /S /H1 /P 7 0 R /Pg 3 0 R /K 0 >>',
      9: '<< /Type /StructElem /S /P /P 7 0 R /K [<< /Type /MCR /Pg 3 0 R /MCID 1 >>] >>',
    });
    /** What is a heading and what is not, and what is written in each of them. */
    const said = async (bytes: Uint8Array) => {
      const page = await (await opened(bytes)).getPage(1);
      const { items } = await page.getTextContent({ includeMarkedContent: true });
      return { tree: await page.getStructTree(), items: items.map((item) => ('id' in item ? item.id : 'str' in item ? item.str : '')) };
    };
    const before = await said(bytes);
    expect(JSON.stringify(before.tree)).toContain('H1');
    const signed = await sign(bytes, items);
    const after = await said(signed);
    expect(after.tree).toEqual(before.tree);
    expect(after.items.slice(0, before.items.length)).toEqual(before.items);
    // Other readers go by the letter: what is in a drawing has to be looked for in there.
    const { context } = await PDFDocument.load(signed);
    const drawing = context.enumerateIndirectObjects().find(([, object]) => object instanceof PDFStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Form'))![0];
    const elements = context.enumerateIndirectObjects().flatMap(([, object]) => (object instanceof PDFDict && object.has(PDFName.of('S')) ? [`${object.get(PDFName.of('K'))}`] : []));
    expect(elements.filter((kids) => kids.includes('/MCID')).map((kids) => kids.includes(`/Stm ${drawing}`))).toEqual([true, true]);
  });
});

describe('a page with a Q too many', () => {
  const drawing = (content: string, entries = '') => stream(content, `/Type /XObject /Subtype /Form /BBox [0 0 100 100] ${entries}`);
  const square = (spare: string) => drawing(`0 0 1 rg 0 0 40 30 re f ${spare}`);
  /** Goes to a place, draws something there and goes back, as LaTeX does with a figure. */
  const around = (command: string) => stream(`${words('Before', 160)} 1 0 0 1 20 50 cm q ${command} Q 1 0 0 1 -20 -50 cm ${words('After', 20)}`);
  const noted = (look: string) => file(stream(words('Before', 160)), '', {
    3: page('/Contents 4 0 R /Annots [6 0 R]'),
    6: '<< /Type /Annot /Subtype /Stamp /F 4 /Rect [20 50 80 70] /AP << /N 7 0 R >> >>',
    7: drawing(look, '/Resources << /Font << /F1 5 0 R >> >>'),
  });

  test.each<[string, (spare: string) => Uint8Array]>([
    ['a drawing', (spare) => file(around('/X1 Do'), '/XObject << /X1 6 0 R >>', { 6: square(spare) })],
    ['a drawing within another one', (spare) => file(around('/X1 Do'), '/XObject << /X1 6 0 R >>', {
      6: drawing('/X2 Do', '/Resources << /XObject << /X2 7 0 R >> >>'), 7: square(spare),
    })],
    ['a drawing that has itself in it', (spare) => file(around('/X1 Do'), '/XObject << /X1 6 0 R >>', {
      6: drawing(`0 0 1 rg 0 0 40 30 re f ${spare}`, '/Resources << /XObject << /X1 6 0 R >> >>'),
    })],
    ['a mask', (spare) => file(around('/G1 gs 0 1 0 rg 0 0 40 40 re f'), '/ExtGState << /G1 << /SMask << /S /Luminosity /G 6 0 R >> >> >>', {
      6: drawing(`1 g 0 0 40 30 re f ${spare}`, '/Group << /S /Transparency /CS /DeviceGray >>'),
    })],
    ['the look of a note', (spare) => noted(`BT /F1 12 Tf ${spare} 5 5 Td (Paid) Tj ET`)],
    ['the look of a note, between a command and what it needs', (spare) => noted(`BT /F1 12 ${spare} Tf 5 5 Td (Paid) Tj ET`)],
    ['the page itself, in such a place', (spare) => file(stream(`${words('Before', 160)} BT /F1 20 Tf 20 ${spare} 20 Td (After) Tj ET`))],
    ['a letter that is a drawing', (spare) => lettered(stream(`${LETTER} ${spare}`))],
    ['a pattern of which a single piece is seen', (spare) => patterned(stream(`0 0 1 rg 0 0 40 40 re f ${spare}`, PIECES))],
    ['one of the looks of a note', (spare) => file(stream(words('Before', 160)), '', {
      3: page('/Contents 4 0 R /Annots 8 0 R'),
      6: '<< /Type /Annot /Subtype /Stamp /F 4 /Rect [20 50 80 70] /AS /On /AP << /N << /On 7 0 R /Off 9 0 R >> >> >>',
      7: drawing(`BT /F1 12 Tf ${spare} 5 5 Td (Paid) Tj ET`, '/Resources << /Font << /F1 5 0 R >> >>'),
      8: '[6 0 R]',
      9: drawing(''),
    })],
  ])('looks as it is meant to when something is added to it: %s', async (_, make) => {
    const look = await drawn(await sign(make('Q'), items));
    expect(differing(look, await drawn(make('')), false)).toBe(0);
    expect(differing(look, await drawn(await sign(file(stream('')), items)), true)).toBe(0);
  });
});

test('a page that pdf.js reads to its end keeps its content as it is stored', async () => {
  const signed = await PDFDocument.load(await sign(file(stream(words('All of it', 160))), items));
  expect(partsOf(signed.getPage(0)).slice(0, 3)).toEqual(['q', words('All of it', 160), 'Q']);
});

test.each<[string, Uint8Array]>([
  ['a letter that is a drawing', lettered(stream(LETTER))],
  ['a pattern', patterned(stream('0 0 1 rg 0 0 40 40 re f', PIECES))],
  // What it changes and does not take back is still in force after it while the layer is off, up to the end of the page.
  ['a drawing on a layer', file(stream(`${words('Before', 160)} /OC /Plan BDC /X1 Do EMC /X1 Do`), '/XObject << /X1 6 0 R >> /Properties << /Plan 9 0 R >>', {
    1: '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [9 0 R] /D << /OFF [9 0 R] >> >> >>',
    6: stream('2 0 0 2 0 0 cm 0 0 9 9 re f', '/Type /XObject /Subtype /Form /BBox [0 0 100 100] /OC 9 0 R'), 9: '<< /Type /OCG /Name (Plan) >>',
  })],
])('so does one with %s', async (_, bytes) => {
  const signed = await PDFDocument.load(await sign(bytes, items));
  expect(partsOf(signed.getPage(0)).slice(0, 3)).toEqual(['q', expect.stringContaining('Before'), 'Q']);
});

describe('what cannot be seen in the finished file', () => {
  const FORM = {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [7 0 R] /DA (/Helv 0 Tf 0 g) >> >>',
    2: '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
    6: page('/Annots [7 0 R]'),
    7: '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /F 4 /Rect [20 20 200 40] /P 6 0 R >>',
  };
  const filled = { name: 'Anna' };
  const failed = async (...input: Parameters<typeof sign>) => {
    const error: unknown = await sign(...input).then(() => null, (error: unknown) => error);
    expect(error).toBeInstanceOf(LeftOutError);
    return error as LeftOutError;
  };

  test('is told, with the file', async () => {
    // Only pdf.js takes the second part for commands as it is, and nobody can put both into one.
    const bytes = file(stream(words('Before', 160)), '', { ...FORM, 3: page('/Contents [4 0 R 8 0 R]'), 8: stream('(', '/Filter /Whatever') });
    const { unseenOn, widgets, bytes: made } = await failed(bytes, items, filled);
    expect({ unseenOn, widgets }).toEqual({ unseenOn: [0], widgets: [] });
    // It is all in there, and other readers show it.
    const doc = await PDFDocument.load(made);
    expect(partsOf(doc.getPage(0)).at(-1)).toContain('] TJ');
    expect(doc.getForm().getTextField('name').getText()).toBe('Anna');
  });

  test('is told where a drawing that nobody can mend closes more than it opens', async () => {
    // The words after it come out upside down, and twice as large.
    const figure = unknown('0 0 40 30 re f Q ', '/Type /XObject /Subtype /Form /BBox [0 0 100 100]');
    const bytes = file(stream('.5 0 0 -.5 0 200 cm q 1 0 0 1 20 20 cm /X1 Do Q q BT /F1 40 Tf 1 0 0 -1 40 300 Tm (After) Tj ET Q'), '/XObject << /X1 6 0 R >>', { 6: figure });
    expect((await failed(bytes, items)).unseenOn).toEqual([0]);
  });

  test('is told where a group on the page goes back too far', async () => {
    // It has another one in it that pdf.js ends without having begun it. On a page that is half transparent a group is drawn on
    // a canvas of its own, and what was added came out half transparent as well, upside down and half as large.
    const group = (content: string, list: string) => stream(content, `/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Resources << /XObject ${list} >> /Group << /S /Transparency >>`);
    const bytes = file(stream('/G1 gs .5 0 0 -.5 0 200 cm /X1 Do'), '/XObject << /X1 6 0 R >> /ExtGState << /G1 << /ca .5 /BM /Multiply >> >>', {
      6: group('0 0 40 30 re f /X2 Do', '<< /X2 7 0 R >>'), 7: group('0 0 9 9 re f', '8 0 R'), 8: ')',
    });
    expect((await failed(bytes, items)).unseenOn).toEqual([0]);
  });

  test.each([
    ['a letter', lettered(unknown(`${LETTER} Q `))], ['a pattern', patterned(unknown('0 0 1 rg 0 0 40 40 re f Q ', PIECES))],
  ])('is told where %s that nobody can mend closes more than it opens', async (_, bytes) => {
    expect((await failed(bytes, items)).unseenOn).toEqual([0]);
  });

  test.each(['ON', 'OFF'])('is told where a drawing on a layer is begun and not ended, and the layer is %s', async (state) => {
    // While a layer is off, pdf.js passes over where a drawing begins, and yet goes back once for one that has no end. Then
    // the page goes on without what it had kept, and what was added came out in another place. Whoever reads the file can
    // switch the layer, and on paper it may be the other way round than on a screen.
    const figure = (content: string, list: string) => stream(content, `/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Resources << /XObject ${list} >>`);
    const bytes = file(stream('/OC /Plan BDC /X1 Do EMC 1 0 0 1 30 40 cm'), '/XObject << /X1 6 0 R >> /Properties << /Plan 9 0 R >> /ExtGState << /G1 << /BM /Multiply >> >>', {
      1: `<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [9 0 R] /D << /${state} [9 0 R] >> >> >>`,
      6: figure('/X2 Do', '<< /X2 7 0 R >>'), 7: figure('0 0 9 9 re f', '8 0 R'), 8: ')', 9: '<< /Type /OCG /Name (Plan) >>',
    });
    expect((await failed(bytes, items)).unseenOn).toEqual([0]);
  });

  test('is told where a pattern leaves a layer open that is switched off', async () => {
    // It has a drawing on that layer that pdf.js begins and does not end. As soon as the page itself marks something, as most
    // files do for screen readers, the rest of the page is on that layer too, and nothing of it was seen any more.
    const bytes = file(stream('/Pattern cs /P1 scn 20 20 60 60 re f /Span BMC 0 0 5 5 re f EMC'), '/Pattern << /P1 6 0 R >>', {
      1: '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [9 0 R] /D << /OFF [9 0 R] >> >> >>',
      6: stream('/X1 Do 0 0 5 5 re f', `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 10 10] /XStep 10 /YStep 10
        /Resources << /XObject << /X1 7 0 R >> /ExtGState << /G1 << /BM /Multiply >> >> >>`),
      7: stream('0 0 9 9 re f', '/Type /XObject /Subtype /Form /BBox [0 0 100 100] /OC 9 0 R /Resources << /XObject 8 0 R >>'), 8: ')',
      9: '<< /Type /OCG /Name (Plan) >>',
    });
    expect((await failed(bytes, items)).unseenOn).toEqual([0]);
  });

  test('is told whatever the reason', async () => {
    const bytes = file(between(''), '', FORM);
    await sign(bytes, items, filled);
    // As if nothing of it had come into the file.
    const { unseenOn, widgets } = await failed(bytes, items, filled, async () => ({ doc: await opened(bytes), close() {} }));
    expect({ unseenOn, fields: widgets.map(({ field }) => field) }).toEqual({ unseenOn: [0], fields: ['name'] });
  });

  test('is told of every page that got something if nobody can look', async () => {
    const reason = new Error('There is no room');
    const { unseenOn, widgets, bytes, cause } = await failed(file(between(''), '', FORM), items, filled, () => Promise.reject(reason));
    expect({ unseenOn, widgets, cause }).toEqual({ unseenOn: [0, 1], widgets: [], cause: reason });
    expect((await PDFDocument.load(bytes)).getForm().getTextField('name').getText()).toBe('Anna');
  });
});
