import {
  decodePDFRawStream, PDFArray, PDFBool, PDFDict, PDFDocument, PDFName, PDFNumber, PDFObjectParser, PDFRawStream, PDFRef, PDFString,
} from '@cantoo/pdf-lib';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { exportPdf } from '../src/engine/export.ts';
import { frameOf } from '../src/engine/frame.ts';
import { multiply } from '../src/engine/geometry.ts';
import { readPage } from '../src/engine/read.ts';
import { ASCENT, DESCENT } from '../src/engine/text.ts';
import type { FieldValue, Matrix, TextWidget, Widget } from '../src/engine/types.ts';

const n = PDFName.of;
const font = new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));

const LINE = '/BC [0 0 0.8]';
const BACK = '/BG [1 1 0.6]';
/** What a reader makes of these colors, and of the ones a frame is shaded with. */
const COLORS: Record<string, string> = {
  '255 255 255': 'white', '0 0 204': 'line', '255 255 153': 'back', '191 191 89': 'dark', '128 128 128': 'gray', '191 191 191': 'light', '0 0 0': 'mark', '255 0 0': 'red',
};

const TICK_BOX = '/FT /Btn';
const RADIO_BUTTON = '/FT /Btn /Ff 32768';
const LIST = '/FT /Ch /Opt [(x)]';
const FIELDS = {
  'a line of text': '/FT /Tx',
  'several lines': '/FT /Tx /Ff 4096',
  'a comb': '/FT /Tx /Ff 16777216 /MaxLen 3',
  'a dropdown': '/FT /Ch /Ff 131072 /Opt [(x)]',
  'a list': LIST,
  'a tick box': TICK_BOX,
  'a radio button': RADIO_BUTTON,
};

type Rect = readonly [left: number, bottom: number, right: number, top: number];
/** The fields stand one above the other. A box is 20 wide, everything else 100. */
const rectOf = (field: string, index = 0): Rect => [10, 10 + 30 * index, field.startsWith(TICK_BOX) ? 30 : 110, 30 + 30 * index];

/** A page with these fields, each written as in a PDF. None has a drawing of its own. */
async function file(...fields: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const { context } = doc;
  const page = doc.addPage([120, 10 + 30 * fields.length]);
  const refs = fields.map((field, index) => {
    const common = `/Type /Annot /Subtype /Widget /F 4 /T (${index}) /DA (/Helv 10 Tf 0 g) /Rect [${rectOf(field, index).join(' ')}]`;
    return context.register(PDFObjectParser.forBytes(new TextEncoder().encode(`<< ${common} ${field} >>`), context).parseObject());
  });
  page.node.set(n('Annots'), context.obj(refs));
  doc.catalog.set(n('AcroForm'), context.obj({ Fields: refs }));
  return doc.save({ updateFieldAppearances: false });
}

function widgetsOf(doc: PDFDocument): PDFDict[] {
  const list = doc.getPage(0).node.lookup(n('Annots'), PDFArray);
  return list.asArray().map((_, index) => list.lookup(index, PDFDict));
}

/** The same file with something about it that its fields cannot say. */
async function changed(bytes: Uint8Array, change: (doc: PDFDocument) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  change(doc);
  return doc.save({ updateFieldAppearances: false });
}

/** Fills in every field, or those that `valueOf` has something for. */
async function filled(bytes: Uint8Array, valueOf: (widget: Widget) => FieldValue | undefined = something): Promise<Uint8Array> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const widgets: Widget[] = [];
  const pages = [await readPage(await doc.getPage(1), 0, widgets, {})];
  const changes: Record<string, FieldValue> = {};
  for (const widget of widgets) {
    const value = valueOf(widget);
    if (value !== undefined) changes[widget.field] = value;
  }
  return exportPdf({ bytes, password: null, pages, widgets, changes, items: [], loadFont: async () => font, lang: 'en' });
}
const something = (widget: Widget): FieldValue => (widget.kind === 'text' ? 'x' : widget.kind === 'choice' ? ['x'] : widget.id);
const nothing = () => '';

/** What the commands that draw a field paint before its text, each with its place in the field, and the room they leave for the text. */
async function commands(bytes: Uint8Array, index = 0): Promise<{ painted: string[]; room: string }> {
  const normal = widgetsOf(await PDFDocument.load(bytes))[index]!.lookup(n('AP'), PDFDict).lookup(n('N'));
  const stream = (normal instanceof PDFDict ? normal.lookup(n('Off')) : normal) as PDFRawStream;
  const [content] = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1').split('/Tx BMC');

  const matrix = stream.dict.lookup(n('Matrix'), PDFArray).asArray().map((entry) => Number(entry.toString())) as Matrix;
  let state = { matrix, fill: '0', line: '0', width: 1, dashes: '' };
  const saved: (typeof state)[] = [];
  let path: [number, number][] = [];
  const box = () => {
    const [xs, ys] = [path.map(([x]) => x), path.map(([, y]) => y)];
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((value) => Math.round(value * 100) / 100).join(' ');
  };
  const painted: string[] = [];
  let room = '';
  for (const [, operands, command] of content!.matchAll(/([-\d.\s[\]]*)([a-zA-Z*]+)/g)) {
    const numbers = operands!.match(/-?[\d.]+/g)?.map(Number) ?? [];
    const [x = 0, y = 0, width = 0, height = 0] = numbers;
    const [a, b, c, d, e, f] = state.matrix;
    const reach = (along: number, up: number) => path.push([a * along + c * up + e, b * along + d * up + f]);
    switch (command) {
      case 'q': saved.push({ ...state }); break;
      case 'Q': state = saved.pop()!; break;
      case 'cm': state.matrix = multiply(state.matrix, numbers as Matrix); break;
      case 'w': expect(x).toBeGreaterThanOrEqual(0); state.width = x; break;
      // An empty list is how a solid line is asked for.
      case 'd': state.dashes = numbers.length > 1 ? ` in dashes of ${numbers.slice(0, -1).join(' ')}` : ''; break;
      case 'g': case 'rg': case 'k': state.fill = numbers.join(' '); break;
      case 'G': case 'RG': case 'K': state.line = numbers.join(' '); break;
      case 'm': case 'l': reach(x, y); break;
      case 'c': for (let at = 0; at < 6; at += 2) reach(numbers[at]!, numbers[at + 1]!); break;
      case 're': reach(x, y); reach(x + width, y + height); break;
      case 'W': room = box(); break;
      case 'f': case 'S': case 'B': case 'n':
        if (command === 'f' || command === 'B') painted.push(`${state.fill} on ${box()}`);
        if (command === 'S' || command === 'B') painted.push(`${state.line} along ${box()}, ${state.width} wide${state.dashes}`);
        path = [];
    }
  }
  return { painted, room };
}

type Picture = (x: number, y: number) => string;
/** Tells what a reader shows at a point of the page. */
async function picture(bytes: Uint8Array): Promise<Picture> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 4 });
  const { canvas, context } = (doc.canvasFactory as CanvasMaker).create(viewport.width, viewport.height);
  await page.render({ canvas, viewport }).promise;
  return (x, y) => {
    const [across, down] = viewport.convertToViewportPoint(x, y) as [number, number];
    const color = [...context.getImageData(Math.floor(across), Math.floor(down), 1, 1).data.slice(0, 3)].join(' ');
    return COLORS[color] ?? color;
  };
}
interface CanvasMaker {
  create(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };
}

/** What there is this far from the top, the right, the bottom and the left of a field, for one who reads it the way it is turned. */
function around(show: Picture, [left, bottom, right, top]: Rect, depth: number, turned = 0): string {
  const [x, y] = [(left + right) / 2, (bottom + top) / 2];
  const sides = [show(x, top - depth), show(right - depth, y), show(x, bottom + depth), show(left + depth, y)];
  return sides.map((_, side) => sides[(side + 4 - turned / 90) % 4]).join(' ');
}

/** The text of the filled in fields, with where each line starts and ends on the page, its baseline and its size. */
async function textIn(bytes: Uint8Array) {
  const flat = await PDFDocument.load(bytes);
  flat.getForm().flatten({ updateFieldAppearances: false });
  const doc = await getDocument({ data: await flat.save(), verbosity: 0 }).promise;
  const { items } = await (await doc.getPage(1)).getTextContent();
  return items.flatMap((item) => {
    if (!('str' in item) || item.str.trim() === '') return [];
    const [a, b, , , left, y] = item.transform as Matrix;
    return [{ text: item.str, left, right: left + item.width, y, size: Math.hypot(a, b) }];
  });
}

describe('the frame of a field that is filled in', () => {
  test.each<[string, number]>([
    // By the standard it is 1 if the file does not say.
    ['', 1], ['/BS << >>', 1], ['/BS << /S /S >>', 1],
    ['/BS << /W 2 >>', 2], ['/BS << /W 0.5 >>', 0.5], ['/BS << /W 0 >>', 0], ['/BS << /W -1 >>', 0],
    ['/Border [0 0 2]', 2], ['/Border [0 0 0]', 0], ['/Border [5 5 1]', 1], ['/Border []', 0],
    ['/BS << /W 3 >> /Border [0 0 0]', 3], ['/BS << /W 2 /S /Unheard >>', 2],
    // If it would leave no room for anything else, readers take 1.
    ['/BS << /W 9 >>', 9], ['/BS << /W 10 >>', 1], ['/Border [0 0 40]', 1],
  ])('is as wide as the file says: %s', async (said, width) => {
    const { painted } = await commands(await filled(await file(`/FT /Tx /MK << ${LINE} >> ${said}`)));
    const half = width / 2;
    expect(painted).toEqual(width > 0 ? [`0 0 0.8 along ${half} ${half} ${100 - half} ${20 - half}, ${width} wide`] : []);
  });

  test.each([
    ['nothing', ''], ['a width', '/BS << /W 2 >>'], ['no color', '/MK << /BC [] >>'], ['half a color', '/MK << /BC [0 0.8] >>'],
    ['a background', `/MK << ${BACK} >>`], ['a background, and a width below nothing', `/MK << ${LINE} ${BACK} >> /BS << /W -1 >>`],
  ])('is not there if the file gives it only %s', async (_, said) => {
    const { painted } = await commands(await filled(await file(`/FT /Tx ${said}`)));
    expect(painted.filter((shape) => shape.includes('along'))).toEqual([]);
  });

  test.each([
    ['/BS << /W 2 /S /D >>', '1 1 99 19, 2 wide in dashes of 3'],
    ['/BS << /S /D /D [3 2] >>', '0.5 0.5 99.5 19.5, 1 wide in dashes of 3 2'],
    ['/Border [0 0 1 [4 1]]', '0.5 0.5 99.5 19.5, 1 wide in dashes of 4 1'],
    ['/BS << /S /U >>', '0 0.5 100 0.5, 1 wide'],
    ['/BS << /W 3 /S /U >>', '0 1.5 100 1.5, 3 wide'],
    // Dashes count only where a dashed frame is asked for, and only if they can be drawn.
    ['/BS << /D [3 2] >>', '0.5 0.5 99.5 19.5, 1 wide'],
    ['/BS << /S /D /D [] >>', '0.5 0.5 99.5 19.5, 1 wide in dashes of 3'],
    ['/BS << /S /D /D [0 0] >>', '0.5 0.5 99.5 19.5, 1 wide in dashes of 3'],
    ['/BS << /S /D /D [-3 1] >>', '0.5 0.5 99.5 19.5, 1 wide in dashes of 3'],
    ['/Border [0 0 1 []]', '0.5 0.5 99.5 19.5, 1 wide'],
  ])('is drawn as the file says: %s', async (said, line) => {
    const { painted } = await commands(await filled(await file(`/FT /Tx /MK << ${LINE} >> ${said}`)));
    expect(painted).toEqual([`0 0 0.8 along ${line}`]);
  });

  test('has the color the file gives it: gray, light or ink, and the nearest there is if it is out of range', async () => {
    const colors = ['[0.5]', '[1 0.5 0]', '[0 1 1 0.2]', '[255 -1 0]'];
    const bytes = await filled(await file(...colors.map((color) => `/FT /Tx /MK << /BC ${color} /BG ${color} >>`)));
    for (const [index, color] of ['0.5', '1 0.5 0', '0 1 1 0.2', '1 0 0'].entries()) {
      expect((await commands(bytes, index)).painted.map((shape) => shape.replace(/ (on|along) .*/, ''))).toEqual([color, color]);
    }
  });

  /** For each style, what there is on the first point from the edge and on the second one. */
  const styles: [string, string, string][] = [
    ['S', 'line line line line', 'back back back back'],
    ['U', 'back back line back', 'back back back back'],
    ['B', 'line line line line', 'white dark dark white'],
    ['I', 'line line line line', 'gray light light gray'],
  ];
  const turns = [0, 90, 180, 270];
  test.each(Object.entries(FIELDS).flatMap(([name, field]) => turns.map((turned) => [name, turned, field] as const)))(
    'looks as the file says: %s, turned by %i°',
    async (_, turned, field) => {
      const fields = styles.map(([style]) => `${field} /MK << ${LINE} ${BACK} /R ${turned} >> /BS << /W 1 /S /${style} >>`);
      const show = await picture(await filled(await file(...fields), field === LIST ? () => [] : undefined));
      for (const [index, [style, first, second]] of styles.entries()) {
        const rect = rectOf(field, index);
        // Something round has nothing under it to draw a line along, so the line goes all the way around.
        const outer = field === RADIO_BUTTON ? 'line line line line' : first;
        expect([style, around(show, rect, 0.4, turned), around(show, rect, 1.4, turned)]).toEqual([style, outer, second]);
      }
    },
  );

  test('is turned back as well as forth, but only by a quarter at a time', async () => {
    const turned = [-90, 270, 450, 90, 45, 0].map((angle) => `/FT /Tx /MK << ${LINE} /R ${angle} >> /BS << /S /U >>`);
    const bytes = await filled(await file(...turned));
    const [back, forth, over, once, slanted, not] = await Promise.all(turned.map(async (_, index) => (await commands(bytes, index)).painted));
    expect(back).toEqual(['0 0 0.8 along 0.5 0 0.5 20, 1 wide']);
    expect(forth).toEqual(back);
    expect(over).toEqual(once);
    expect(slanted).toEqual(not);
  });

  test('is shaded even where it has no line', async () => {
    const show = await picture(await filled(await file(...['B', 'I'].map((style) => `/FT /Tx /MK << ${BACK} >> /BS << /W 1 /S /${style} >>`))));
    expect(around(show, rectOf('', 0), 0.4)).toBe('back back back back');
    expect(around(show, rectOf('', 0), 1.4)).toBe('white dark dark white');
    expect(around(show, rectOf('', 1), 1.4)).toBe('gray light light gray');
  });

  test('is not covered by the chosen line of a list', async () => {
    const show = await picture(await filled(await file(`${LIST} /MK << ${LINE} >>`)));
    expect(around(show, rectOf(LIST), 0.4)).toBe('line line line line');
  });

  test('stays on a field that has to be drawn anew because another one was filled in', async () => {
    const both = await file(`/FT /Tx /MK << ${LINE} >>`, `/FT /Tx /MK << ${LINE} >> /BS << /S /U >> /V (x)`);
    const bytes = await changed(both, (doc) => doc.catalog.lookup(n('AcroForm'), PDFDict).set(n('NeedAppearances'), PDFBool.True));
    const result = await filled(bytes, (widget) => (widget.field === '0' ? 'x' : undefined));
    expect((await commands(result, 1)).painted).toEqual(['0 0 0.8 along 0 0.5 100 0.5, 1 wide']);
  });
});

describe('the lines between the cells of a field', () => {
  const COMB = '/FT /Tx /Ff 16777216 /MaxLen 4';
  /** Those among the commands that go straight up. */
  const upright = ({ painted }: { painted: string[] }) => painted.filter((shape) => /along (\S+) \S+ \1 /.test(shape));
  const lines = (places: number[], from: number, to: number, look: string) => places.map((x) => `0 0 0.8 along ${x} ${from} ${x} ${to}, ${look}`);

  test.each([
    [`/MK << ${LINE} >>`, lines([25.5, 50, 74.5], 1, 19, '1 wide')],
    [`/MK << ${LINE} >> /BS << /W 2 >>`, lines([26, 50, 74], 2, 18, '2 wide')],
    [`/MK << ${LINE} >> /Border [0 0 2]`, lines([26, 50, 74], 2, 18, '2 wide')],
    [`/MK << ${LINE} >> /BS << /S /D /D [3 2] >>`, lines([25.5, 50, 74.5], 1, 19, '1 wide in dashes of 3 2')],
    // In the other styles Chrome draws none, nor in a frame that nobody can see.
    ...['B', 'I', 'U'].map((style): [string, string[]] => [`/MK << ${LINE} ${BACK} >> /BS << /S /${style} >>`, []]),
    [`/MK << ${BACK} >>`, []], [`/MK << ${LINE} >> /BS << /W 0 >>`, []], [`/MaxLen 1 /MK << ${LINE} >>`, []],
  ])('are drawn as in Chrome if the field has no drawing of its own: %s', async (says, expected) => {
    const bytes = await file(`${COMB} ${says}`);
    for (const value of ['x', '']) expect(upright(await commands(await filled(bytes, () => value)))).toEqual(expected);
  });

  const GROUND = '1 1 0.6 rg 0 0 100 20 re f 0 0 0.8 RG 0.5 0.5 99 19 re S';
  /** At places where nobody would draw them who had to guess. */
  const CELLS = '1 0 0 RG 30 0 m 30 20 l 55 0 m 55 20 l 80 0 m 80 20 l S';
  const LETTERS = '/Tx BMC q 1 1 98 18 re W n BT /Helv 12 Tf 1 0 0 rg 4 6 Td (A) Tj 25 0 Td (B) Tj ET Q EMC';
  const BOX = '/BBox [0 0 100 20]';
  /** Gives every field this drawing, as the program does that the form was made or filled in with. */
  const drawn = (bytes: Uint8Array, content: string, says = BOX) => changed(bytes, (doc) => {
    const parsed = (source: string) => PDFObjectParser.forBytes(new TextEncoder().encode(source), doc.context).parseObject() as PDFDict;
    const Helv = doc.context.register(parsed('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'));
    const X1 = doc.context.register(PDFRawStream.of(parsed('<< /Type /XObject /Subtype /Form /BBox [0 0 100 20] >>'), new TextEncoder().encode(CELLS)));
    for (const widget of widgetsOf(doc)) {
      const dict = parsed(`<< /Type /XObject /Subtype /Form ${says} >>`);
      dict.set(n('Resources'), doc.context.obj({ Font: { Helv }, XObject: { X1 } }));
      widget.set(n('AP'), doc.context.obj({ N: doc.context.register(PDFRawStream.of(dict, new TextEncoder().encode(content))) }));
    }
  });
  /** All that is to be seen of a field, half a point apart. */
  const seenIn = (show: Picture, [left, bottom, right, top]: Rect) => Array.from({ length: 2 * (top - bottom) }, (_, row) =>
    Array.from({ length: 2 * (right - left) }, (_, column) => show(left + column / 2 + 0.25, bottom + row / 2 + 0.25)).join(' '));

  test.each<[string, string, string, string]>([
    ...['S', 'D', 'B', 'I', 'U'].map((style): [string, string, string, string] => [`in a frame of the style ${style}`, `/BS << /W 1 /S /${style} >>`, GROUND, BOX]),
    ['in a larger drawing, which is moved', '', `0.5 0 0 0.5 30 40 cm ${GROUND}`, '/BBox [30 40 80 50]'],
    ['in a field that is turned', '/Rect [10 10 30 110] /MK << /R 90 >>', GROUND, `${BOX} /Matrix [0 1 -1 0 20 0]`],
    ['in a drawing that does not close what it opens', '', `q ${GROUND}`, BOX],
  ])('stay as they are in the drawing of the field: %s', async (_, says, ground, box) => {
    const field = `${COMB} /MK << ${LINE} ${BACK} >> ${says}`;
    const rect: Rect = says.includes('/Rect') ? [10, 10, 30, 110] : rectOf(field);
    const bytes = await file(field);
    const [empty, plain] = await Promise.all([`${ground} ${CELLS}`, ground].map(async (content) => seenIn(await picture(await drawn(bytes, content, box)), rect)));
    expect(empty!.join()).toContain('red');
    // Some programs draw the lines before the letters, and some after them.
    for (const content of [`${ground} ${LETTERS} ${CELLS}`, `${ground} ${CELLS} ${LETTERS}`]) {
      expect(seenIn(await picture(await filled(await drawn(bytes, content, box), nothing)), rect)).toEqual(empty);
    }
    // One that has none gets none.
    expect(seenIn(await picture(await filled(await drawn(bytes, `${ground} ${LETTERS}`, box), nothing)), rect)).toEqual(plain);
  });

  test('stay also when the field is filled in again, and no letter of before is left', async () => {
    const bytes = await drawn(await file(`${COMB} /MK << ${LINE} ${BACK} >>`), `${GROUND} ${LETTERS} ${CELLS}`);
    const empty = seenIn(await picture(await filled(bytes, nothing)), rectOf(COMB));
    const twice = await filled(await filled(bytes, () => 'KLMN'), () => 'xyz');
    expect((await textIn(twice)).map(({ text }) => text)).toEqual(['x', 'y', 'z']);
    // And nothing is there twice.
    expect((await commands(twice)).painted).toEqual((await commands(await filled(bytes))).painted);
    expect(seenIn(await picture(await filled(twice, nothing)), rectOf(COMB))).toEqual(empty);
  });

  test('stay in a field that has to be drawn anew because another one was filled in', async () => {
    const both = await file('/FT /Tx', `${COMB} /MK << ${LINE} >>`);
    const bytes = await changed(both, (doc) => doc.catalog.lookup(n('AcroForm'), PDFDict).set(n('NeedAppearances'), PDFBool.True));
    const only = (widget: Widget) => (widget.field === '0' ? 'x' : undefined);
    expect(upright(await commands(await filled(bytes, only), 1))).toEqual(lines([25.5, 50, 74.5], 1, 19, '1 wide'));
    expect((await commands(await filled(await drawn(bytes, CELLS), only), 1)).painted).toEqual(['1 0 0 along 30 0 80 20, 1 wide']);
  });

  test.each([
    ['is empty', ''], ['has nothing but letters', LETTERS], ['leaves them to another drawing, which can have letters too', '/X1 Do'],
  ])('are not made up if the drawing of the field %s', async (_, content) => {
    const { painted } = await commands(await filled(await drawn(await file(`${COMB} /MK << ${LINE} >>`), content)));
    expect(painted).toEqual(['0 0 0.8 along 0.5 0.5 99.5 19.5, 1 wide']);
  });
});

describe('the text of a field with a frame', () => {
  const [left, bottom, right, top] = rectOf('');
  const TEXT = 'Щъркел, жрец, цяр';

  test.each([
    ['/BS << /W 2 >>', 2], ['/Border [0 0 4]', 4], ['/BS << /W 2 /S /B >>', 4], ['/BS << /W 2 /S /U >>', 2],
  ])('is cut only where the frame begins: %s', async (said, inset) => {
    const { room } = await commands(await filled(await file(`/FT /Tx /MK << ${LINE} >> ${said}`)));
    expect(room).toBe(`${inset} ${inset} ${100 - inset} ${20 - inset}`);
  });

  test.each([
    ['/Border [0 0 4]', 4], ['/BS << /W 6 >>', 6], ['/BS << /W 3 /S /B >>', 6], ['/BS << /W 5 /S /I >>', 2],
  ])('gets letters that fit inside if the file leaves their size open: %s', async (said, inset) => {
    for (const field of ['/FT /Tx', '/FT /Ch /Ff 131072 /Opt [(x)]']) {
      const bytes = await file(`${field} /MK << ${LINE} >> ${said} /DA (/Helv 0 Tf 0 g)`);
      const [line] = await textIn(await filled(bytes, (widget) => (widget.kind === 'text' ? TEXT : [TEXT])));
      expect(line!.y - DESCENT * line!.size).toBeGreaterThan(bottom + inset - 0.1);
      expect(line!.y + ASCENT * line!.size).toBeLessThan(top - inset + 0.1);
    }
  });

  test('gets letters that fit across if the file leaves their size open', async () => {
    const fields = [5, 2, 0].map((width) => `/FT /Tx /MK << ${LINE} >> /Border [0 0 ${width}] /DA (/Helv 0 Tf 0 g)`);
    const text = 'Щъркел, жрец';
    const [thick, thin, none] = await textIn(await filled(await file(...fields), () => text));
    expect(thick!.text).toBe(text);
    expect(thick!.left).toBeGreaterThan(left + 5);
    expect(thick!.right).toBeLessThan(right - 5);
    // Beside the letters there is room enough for a thin one, so they are not smaller because of it.
    expect(thin!.size).toBeCloseTo(none!.size);
  });

  test.each([90, 270, -90])('is as large in a field turned by %i° as in the same one upright, if the file leaves its size open', async (angle) => {
    for (const [width, height] of [[100, 20], [20, 100]]) {
      const places = [`/Rect [0 0 ${width} ${height}]`, `/Rect [0 0 ${height} ${width}] /MK << /R ${angle} >>`];
      const bytes = await file(...places.map((place) => `/FT /Tx /DA (/Helv 0 Tf 0 g) ${place}`));
      const [upright, turned] = await textIn(await filled(bytes, () => TEXT));
      expect(turned!.size).toBeCloseTo(upright!.size);
    }
  });

  test('breaks before the frame', async () => {
    const lines = await textIn(await filled(await file(`/FT /Tx /Ff 4096 /MK << ${LINE} >> /Border [0 0 4] /DA (/Helv 3 Tf 0 g)`), () => `${TEXT}, `.repeat(6)));
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(line.left).toBeGreaterThan(left + 4);
      expect(line.right).toBeLessThan(right - 4);
    }
  });
});

test('the screen knows of the same room in a field as the file', async () => {
  const frames = [
    '', '/BS << >>', '/BS << /W 2 >>', '/BS << /W 0.5 >>', '/BS << /W 2 /S /B >>', '/BS << /W 3 /S /I >>', '/BS << /W 1 /S /U >>', '/BS << /W 9 /S /B >>', '/BS << /W -1 >>',
    '/Border [0 0 4]', '/Border [0 0 99]',
  ];
  const looks = ['', '/MK << /R 90 >>', '/MK << /R -90 /BC [0] >>', '/MK << /R 180 >>', '/MK << /R 45 >>'];
  // A frame of no width that has a color is left out here. pdf.js does not tell it from one that is 1 wide.
  const fields = [...frames.flatMap((frame) => looks.map((look) => `/FT /Tx ${frame} ${look}`)), '/FT /Tx /Border [0 0 0]'];
  const bytes = await file(...fields);
  const widgets: Widget[] = [];
  await readPage(await (await getDocument({ data: bytes.slice(), verbosity: 0 }).promise).getPage(1), 0, widgets, {});
  const inFile = widgetsOf(await PDFDocument.load(bytes)).map((widget) => frameOf(widget)!);
  const room = ({ width, height, inset }: { width: number; height: number; inset: number }) => ({ width, height, inset });
  expect(widgets.map((widget, index) => [fields[index], room(widget as TextWidget)])).toEqual(inFile.map((frame, index) => [fields[index], room(frame)]));
});

describe('a box that has no drawing for when it is on', () => {
  /** Whether there is a mark this far to the right of the middle of the box, and this far up. */
  const isMarked = (show: Picture, [left, bottom]: Rect, across: number, up: number) => show(left + 10 + across, bottom + 10 + up) === 'mark';
  /** Gives every box a drawing for when it is off, and only that. The file has a layer that is not shown, as object 99. */
  const drawnOff = (bytes: Uint8Array, content: string, says: string) => changed(bytes, (doc) => {
    const layer = PDFRef.of(99);
    doc.context.assign(layer, doc.context.obj({ Type: 'OCG', Name: PDFString.of('Notes') }));
    doc.catalog.set(n('OCProperties'), doc.context.obj({ OCGs: [layer], D: { OFF: [layer] } }));
    const dict = PDFObjectParser.forBytes(new TextEncoder().encode(`<< ${says} >>`), doc.context).parseObject() as PDFDict;
    const drawing = doc.context.register(PDFRawStream.of(dict, new TextEncoder().encode(content)));
    for (const widget of widgetsOf(doc)) widget.set(n('AP'), doc.context.obj({ N: { Off: drawing } }));
  });
  const FORM = '/Type /XObject /Subtype /Form';

  test('has its frame when it is off again as well', async () => {
    const boxes = [TICK_BOX, RADIO_BUTTON].map((field) => `${field} /MK << ${LINE} ${BACK} >> /BS << /S /B >>`);
    const show = await picture(await filled(await filled(await file(...boxes)), nothing));
    for (const [index, field] of boxes.entries()) {
      const rect = rectOf(field, index);
      expect([around(show, rect, 0.4), around(show, rect, 1.4), show(20, rect[1] + 10)]).toEqual(['line line line line', 'white dark dark white', 'back']);
    }
  });

  test.each([
    ['round', RADIO_BUTTON, ''], ['round', RADIO_BUTTON, '/CA (l)'],
    // The file gives this one a tick for a mark, and what holds a tick is square.
    ['square', RADIO_BUTTON, '/CA (4)'],
    ['square', TICK_BOX, ''], ['square', TICK_BOX, '/CA (l)'],
  ])('is %s: %s %s', async (shape, field, mark) => {
    const show = await picture(await filled(await file(`${field} /MK << ${LINE} ${BACK} ${mark} >>`)));
    const [left, bottom] = rectOf(field);
    expect(show(left + 0.4, bottom + 0.4)).toBe(shape === 'round' ? 'white' : 'line');
    expect(isMarked(show, rectOf(field), 0, 0)).toBe(shape === 'round');
  });

  test('can have a round frame in dashes, or a thick one', async () => {
    const bytes = await filled(await file(...['/BS << /W 2 /S /D >>', '/Border [0 0 5]'].map((said) => `${RADIO_BUTTON} /MK << ${LINE} ${BACK} >> ${said}`)));
    expect((await commands(bytes, 0)).painted).toEqual(['1 1 0.6 on 0 0 20 20', '0 0 0.8 along 1 1 19 19, 2 wide in dashes of 3']);
    expect((await commands(bytes, 1)).painted).toEqual(['1 1 0.6 on 0 0 20 20', '0 0 0.8 along 2.5 2.5 17.5 17.5, 5 wide']);
  });

  test.each([TICK_BOX, RADIO_BUTTON])('has its mark inside a thick frame: %s', async (field) => {
    const show = await picture(await filled(await file(`${field} /MK << ${LINE} ${BACK} >> /BS << /W 6 >>`)));
    const [left, bottom] = rectOf(field);
    const seen = new Set<string>();
    for (let x = 0.1; x < 20; x += 0.25) {
      for (let y = 0.1; y < 20; y += 0.25) {
        if (show(left + x, bottom + y) === 'mark') seen.add(Math.min(x, y, 20 - x, 20 - y) > 6 ? 'inside' : 'on the frame');
      }
    }
    expect([...seen]).toEqual(['inside']);
  });

  test.each([0, 90, 180, 270, -90, -180, 450])('has a tick that stands the way the field does, on a page turned by %i°', async (rotate) => {
    const turns = [0, 90, 180, 270, -90, -180, 450];
    const boxes = await file(...turns.map((angle) => `${TICK_BOX} /MK << /R ${angle} >>`));
    // With a drawing for off, only the frame comes from it. It looks the same whichever way it is turned, and most do not turn it.
    for (const bytes of [boxes, await drawnOff(boxes, '1 1 18 18 re S', `${FORM} /BBox [0 0 20 20]`)]) {
      const show = await picture(await filled(await changed(bytes, (doc) => doc.getPage(0).node.set(n('Rotate'), PDFNumber.of(rotate)))));
      const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const;
      const seen = turns.map((_, index) => corners.map(([across, up], corner) => {
        // Where the long arm of a tick ends in each corner, as one sees it who looks at the turned page.
        const [x, y] = corner % 2 === 0 ? [across * 5.8, up * 3.8] : [across * 3.8, up * 5.8];
        const [cos, sin] = [Math.cos(rotate * Math.PI / 180), Math.sin(rotate * Math.PI / 180)];
        return isMarked(show, rectOf(TICK_BOX, index), cos * x - sin * y, sin * x + cos * y);
      }).indexOf(true));
      // The first corner is the upper right one. A field that is turned as its page is stands upright.
      expect(seen).toEqual(turns.map((angle) => (((angle - rotate) / 90) % 4 + 4) % 4));
    }
  });

  const frame = '0 0 0.8 RG 1 1 0.6 rg 2 w 0 0 20 20 re f 1 1 18 18 re S 1 0 0 RG 0 19 m 20 19 l S';
  test.each([
    ['as it is', frame, `${FORM} /BBox [0 0 20 20]`],
    ['larger, and moved', `0.5 0 0 0.5 30 40 cm ${frame}`, `${FORM} /BBox [30 40 40 50]`],
    ['turned', frame, `${FORM} /BBox [0 0 20 20] /Matrix [0 1 -1 0 0 0]`],
    // It goes without saying that the look of a field is a drawing, and readers do not ask it for a layer.
    ['without a word on what it is', frame, '/BBox [0 0 20 20]'],
    ['on a layer that is not shown', frame, `${FORM} /BBox [0 0 20 20] /OC 99 0 R`],
  ])('keeps the drawing it has for off under its mark: %s', async (_, content, says) => {
    const boxes = [TICK_BOX, RADIO_BUTTON];
    const bytes = await drawnOff(await file(...boxes), content, says);
    const [off, on] = [await picture(await filled(bytes, nothing)), await picture(await filled(bytes))];
    for (const [index, field] of boxes.entries()) {
      const rect = rectOf(field, index);
      expect(new Set(around(off, rect, 1.4).split(' '))).toEqual(new Set(['red', 'line']));
      for (const depth of [0.4, 1.4, 2.4]) expect(around(on, rect, depth)).toBe(around(off, rect, depth));
      const seen = [off, on].map((show) => [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].some((across) => [-3, 0, 3].some((up) => isMarked(show, rect, across, up))));
      expect(seen).toEqual([false, true]);
    }
  });

  test.each([
    ['is of no size', `${FORM} /BBox [0 0 0 0]`], ['is turned into nothing', `${FORM} /BBox [0 0 20 20] /Matrix [0 0 0 0 0 0]`], ['does not say its size', FORM],
  ])('gets the frame the file gives it if its drawing for off %s', async (_, says) => {
    const ticked = await filled(await drawnOff(await file(`${TICK_BOX} /MK << ${LINE} >>`), '', says));
    for (const bytes of [ticked, await filled(ticked, nothing)]) expect(around(await picture(bytes), rectOf(TICK_BOX), 0.4)).toBe('line line line line');
  });
});
