import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, type PDFContext, type PDFPage } from '@cantoo/pdf-lib';
import { deflateSync, inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { describe, expect, test } from 'vitest';
import { jpeg } from '../../image/test/files.ts';
import { at, corners, inverse, isEmpty, overlap, times, type Box, type Matrix, type Point } from '../src/copy/geometry.ts';
import { leaveBehind } from '../src/copy/shared.ts';

const n = PDFName.of;
const [WIDTH, HEIGHT] = [300, 400];
const WHOLE: Box = [0, 0, WIDTH, HEIGHT];
type Dict = Extract<NonNullable<Parameters<PDFContext['stream']>[1]>, Record<string, unknown>>;

let seed = 1;
const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
const between = (from: number, to: number) => from + next() * (to - from);

/** A page with content written by hand, or with one that is there already. */
function draw(doc: PDFDocument, content: string | PDFRef[], resources: Dict | PDFRef = {}, more: Dict = {}): PDFPage {
  const page = doc.addPage([WIDTH, HEIGHT]);
  page.node.set(n('Contents'), typeof content === 'string' ? doc.context.register(doc.context.flateStream(content)) : doc.context.obj(content));
  page.node.set(n('Resources'), resources instanceof PDFRef ? resources : doc.context.obj(resources));
  for (const [key, value] of doc.context.obj(more).entries()) page.node.set(key, value);
  return page;
}
const stream = (doc: PDFDocument, content: string | Uint8Array, entries: Dict = {}) => doc.context.register(doc.context.stream(content, entries));
const form = (doc: PDFDocument, content: string, resources: Dict = {}, more: Dict = {}) =>
  stream(doc, content, { Type: 'XObject', Subtype: 'Form', BBox: WHOLE, Resources: resources, ...more });
/** One of the three parts of a picture that is as high as three pages. */
const part = (index: number, name = 'Im') => `q ${WIDTH} 0 0 ${3 * HEIGHT} 0 ${-HEIGHT * (2 - index)} cm /${name} Do Q`;
const text = (words: string, x = 20, y = 200) => `BT /F1 10 Tf ${x} ${y} Td (${words}) Tj ET`;
const Font = { F1: { Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' } };

// ------------------------------------------------------------------ pictures

/** How many pixels across, and how many rows. A page of the three shows 40 of those. */
const [ACROSS, ROWS] = [64, 120];
/** What a pixel is made of: so many parts, of so many bits each. */
interface Kind { parts: number; bits: number; entries?: Dict | ((doc: PDFDocument) => Dict) }
const GRAY: Kind = { parts: 1, bits: 8, entries: { ColorSpace: 'DeviceGray' } };
/** Rows in which nothing is the same twice, so that each of them can be told from the others. */
const noise = ({ parts, bits }: Kind, across = ACROSS, count = ROWS) =>
  Array.from({ length: count }, () => Uint8Array.from({ length: Math.ceil((across * parts * bits) / 8) }, () => next() * 256));

/** What a byte is taken to be before it is read, from those to the left of it, above it and between the two (PNG, 9.2). */
const GUESSES: ((left: number, above: number, corner: number) => number)[] = [
  () => 0,
  (left) => left,
  (_, above) => above,
  (left, above) => Math.floor((left + above) / 2),
  (left, above, corner) => [left, above, corner].reduce((best, one) => (Math.abs(left + above - corner - one) < Math.abs(left + above - corner - best) ? one : best)),
];
/** Only how far each byte is from the guess. `pixel` is how many bytes there are from one pixel to the next. */
const guessed = (type: number, row: Uint8Array, above: Uint8Array | undefined, pixel: number) =>
  row.map((byte, index) => byte - GUESSES[type]!(row[index - pixel] ?? 0, above?.[index] ?? 0, (index >= pixel && above?.[index - pixel]) || 0));

interface Packed { contents: Uint8Array; entries?: Dict }
type Pack = (rows: Uint8Array[], kind: Kind, across: number) => Packed;
const parms = (Predictor: number, { parts, bits }: Kind, across: number) => ({ Predictor, Colors: parts, BitsPerComponent: bits, Columns: across });
const pixelOf = ({ parts, bits }: Kind) => Math.ceil((parts * bits) / 8);
/** Each row in another way of those that a PNG has, as programs choose them. */
const asPng: Pack = (rows, kind, across) => ({
  contents: deflateSync(Buffer.concat(rows.flatMap((row, index) => [Uint8Array.of(index % 5), guessed(index % 5, row, rows[index - 1], pixelOf(kind))]))),
  entries: { Filter: 'FlateDecode', DecodeParms: parms(15, kind, across) },
});
const PACKINGS: Record<string, Pack> = {
  'not packed': (rows) => ({ contents: Buffer.concat(rows) }),
  packed: (rows) => ({ contents: deflateSync(Buffer.concat(rows)), entries: { Filter: 'FlateDecode' } }),
  'packed like a PNG': asPng,
  'packed like a TIFF': (rows, kind, across) => ({
    contents: deflateSync(Buffer.concat(rows.map((row) => guessed(1, row, undefined, pixelOf(kind))))), entries: { Filter: 'FlateDecode', DecodeParms: parms(2, kind, across) },
  }),
  'packed and written in letters': (rows, kind, across) => {
    const { contents, entries } = asPng(rows, kind, across);
    return { contents: Buffer.from(`${Buffer.from(contents).toString('hex')}>`), entries: { Filter: ['ASCIIHexDecode', 'FlateDecode'], DecodeParms: [{}, entries!.DecodeParms!] } };
  },
};

function picture(doc: PDFDocument, rows: Uint8Array[], kind = GRAY, pack = asPng, more: Dict = {}, across = ACROSS): PDFRef {
  const { contents, entries } = pack(rows, kind, across);
  return stream(doc, contents, {
    Type: 'XObject', Subtype: 'Image', Width: across, Height: rows.length, BitsPerComponent: kind.bits,
    ...(typeof kind.entries === 'function' ? kind.entries(doc) : kind.entries), ...entries, ...more,
  });
}

/** The rows of a picture, whichever of these ways it is packed in. */
function rowsOf({ dict, contents }: PDFRawStream): Uint8Array[] {
  const listed = (key: string) => [dict.lookup(n(key))].flatMap((value) => (value instanceof PDFArray ? value.asArray() : value ?? []));
  const number = (from: unknown, key: string) => Number(from instanceof PDFDict && from.has(n(key)) ? String(from.lookup(n(key))) : 1);
  let all: Uint8Array = contents;
  for (const filter of listed('Filter')) all = filter === n('FlateDecode') ? inflateSync(all) : Buffer.from(Buffer.from(all).toString('latin1'), 'hex');
  const settings = listed('DecodeParms').at(-1);
  const [predictor, pixel] = [number(settings, 'Predictor'), pixelOf({ parts: number(settings, 'Colors'), bits: number(settings, 'BitsPerComponent') })];
  const length = all.length / number(dict, 'Height');
  expect(length % 1).toBe(0);

  const rows: Uint8Array[] = [];
  for (let from = 0; from < all.length; from += length) {
    const [type, row] = predictor > 2 ? [all[from]!, all.slice(from + 1, from + length)] : [predictor - 1, all.slice(from, from + length)];
    const above = predictor > 2 ? rows.at(-1) : undefined;
    for (const index of row.keys()) row[index]! += GUESSES[type]!(row[index - pixel] ?? 0, above?.[index] ?? 0, (index >= pixel && above?.[index - pixel]) || 0);
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------------- files

/** Builds a file, saves it and reads it again, as every file was. */
async function read(build: (doc: PDFDocument) => void): Promise<PDFDocument> {
  const made = await PDFDocument.create();
  build(made);
  return PDFDocument.load(await made.save());
}
const streamsIn = (doc: PDFDocument, kind: string) =>
  doc.context.enumerateIndirectObjects().map(([, object]) => object).filter((object) => object instanceof PDFRawStream && object.dict.lookup(n('Subtype')) === n(kind)) as PDFRawStream[];
const picturesIn = (doc: PDFDocument) => streamsIn(doc, 'Image');

const hex = (row: Uint8Array) => Buffer.from(row).toString('hex');
/** The number that each row of a picture had before. One that was not there has none. */
const numbersOf = (now: PDFRawStream, before: Uint8Array[]) => {
  const numbers = new Map(before.map((row, index) => [hex(row), index]));
  return rowsOf(now).map((row) => numbers.get(hex(row)));
};
/** All the numbers up to `count`, but instead of one that is in none of these ranges the nearest that is. */
const nearest = (count: number, ...ranges: [first: number, last: number][]) =>
  Array.from({ length: count }, (_, index) =>
    ranges.map(([first, last]) => Math.min(Math.max(index, first), last)).reduce((best, one) => (Math.abs(one - index) < Math.abs(best - index) ? one : best)));

/** Pixels of which no two are the same, in red, green and blue: each is its own number, and none of them is black. */
const RGB: Kind = { parts: 3, bits: 8, entries: { ColorSpace: 'DeviceRGB' } };
const numbered = (across: number, count: number) =>
  Array.from({ length: count }, (_, row) => Uint8Array.from({ length: 3 * across }, (_, index) => (1 + row * across + Math.floor(index / 3)) >> (16 - 8 * (index % 3))));
const numbersIn = (row: Uint8Array) => Array.from({ length: row.length / 3 }, (_, index) => ((row[3 * index]! << 16) | (row[3 * index + 1]! << 8) | row[3 * index + 2]!) - 1);

/** Where a page draws a picture, and what of the page can be seen there. */
interface Place { matrix: Matrix; box: Box }
const drawnAt = ({ matrix, box: [left, bottom, right, top] }: Place) =>
  `q ${left} ${bottom} ${right - left} ${top - bottom} re W n ${matrix.map((value) => value.toFixed(5)).join(' ')} cm /Im Do Q`;

/** Whether two shapes without dents have more in common than an edge: there is no side of either that they are on two sides of. */
const meet = (one: Point[], other: Point[]) => [one, other].every((shape) => shape.every(([x, y], index) => {
  const [toX, toY] = shape[(index + 1) % shape.length]!;
  const across = (points: Point[]) => points.map((point) => ((toY - y) * point[0] - (toX - x) * point[1]) / Math.hypot(toX - x, toY - y));
  const [a, b] = [across(one), across(other)];
  return Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b)) > 0.002;
}));

/** The pixels of a picture that something of can be seen in one of these places. */
function pixelsShown(places: Place[], across: number, count: number): Set<number> {
  const boxes = places.filter(({ box }) => !isEmpty(box)).map(({ matrix, box }) => corners(box).map((corner): Point => {
    const [x, y] = at(corner, inverse(matrix)!);
    return [x * across, (1 - y) * count];
  }));
  return new Set(Array.from({ length: across * count }, (_, pixel) => pixel).filter((pixel) => {
    const [column, row] = [pixel % across, Math.floor(pixel / across)];
    return boxes.some((box) => meet(box, corners([column, row, column + 1, row + 1])));
  }));
}
const isNear = (pixels: ReadonlySet<number>, pixel: number, across: number, reach: number) => {
  for (let row = -reach; row <= reach; row++) for (let column = -reach; column <= reach; column++) {
    const other = (pixel % across) + column;
    if (other >= 0 && other < across && pixels.has(pixel + row * across + column)) return true;
  }
  return false;
};

/** What of a picture is not what it should be: what is shown has to be what it was, and all the rest gone but for what is right next to that. */
function wrongIn(now: PDFRawStream, shown: ReadonlySet<number>, across: number): string[] {
  const pixels = rowsOf(now).flatMap(numbersIn);
  return [
    ...pixels.flatMap((pixel, index) => (shown.has(index) && pixel !== index ? [`${index} is shown, and was changed`] : [])),
    ...[...new Set(pixels)].flatMap((pixel) => (pixel < 0 || isNear(shown, pixel, across, 2) ? [] : [`${pixel} is not shown, and still there`])),
  ].slice(0, 5);
}

const KINDS: Record<string, Kind> = {
  'in shades of gray': GRAY,
  'in red, green and blue': { parts: 3, bits: 8, entries: { ColorSpace: 'DeviceRGB' } },
  'in the four inks': { parts: 4, bits: 8, entries: { ColorSpace: 'DeviceCMYK' } },
  'in two special inks': { parts: 2, bits: 8, entries: { ColorSpace: ['DeviceN', ['Gold', 'Varnish'], 'DeviceGray', { FunctionType: 2, Domain: [0, 1, 0, 1], N: 1 }] } },
  'in the colors of a screen': { parts: 3, bits: 8, entries: (doc) => ({ ColorSpace: ['ICCBased', stream(doc, 'a profile', { N: 3 })] }) },
  'in colors measured by eye': { parts: 3, bits: 8, entries: { ColorSpace: ['Lab', { WhitePoint: [1, 1, 1] }] } },
  'with a palette': { parts: 1, bits: 8, entries: { ColorSpace: ['Indexed', 'DeviceGray', 255, PDFHexString.of('00'.repeat(256))] } },
  'with a palette of 16 colors': { parts: 1, bits: 4, entries: { ColorSpace: ['Indexed', 'DeviceGray', 15, PDFHexString.of('00'.repeat(16))] } },
  'in four shades': { parts: 1, bits: 2, entries: { ColorSpace: 'DeviceGray' } },
  'in black and white': { parts: 1, bits: 1, entries: { ColorSpace: ['CalGray', { WhitePoint: [1, 1, 1] }] } },
  'that is a stencil': { parts: 1, bits: 1, entries: { ImageMask: true } },
  'in many shades of gray': { parts: 1, bits: 16, entries: { ColorSpace: 'DeviceGray' } },
  'in very many colors': { parts: 3, bits: 16, entries: { ColorSpace: 'DeviceRGB' } },
  'in few colors': { parts: 3, bits: 4, entries: { ColorSpace: ['CalRGB', { WhitePoint: [1, 1, 1] }] } },
};
// How a TIFF is packed is another thing where a part of a pixel is not a byte.
const COMBINED = Object.entries(KINDS).flatMap(([what, kind]) =>
  Object.entries(PACKINGS).filter(([how]) => kind.bits === 8 || !how.endsWith('TIFF')).map(([how, pack]) => ({ what, kind, how, pack })));

describe('what only a page that is left out shows of a picture is no longer in it', () => {
  test.each(COMBINED)('if that is some of its rows: $what, $how', async ({ kind, pack }) => {
    const rows = noise(kind);
    const doc = await read((made) => {
      const Im = picture(made, rows, kind, pack);
      for (const index of [0, 1, 2]) draw(made, part(index), { XObject: { Im } });
    });
    expect(await leaveBehind(doc, [0, 2])).toEqual([]);
    // One more than can be seen, wherever a page ends.
    expect(numbersOf(picturesIn(doc)[0]!, rows)).toEqual(nearest(ROWS, [0, 40], [79, 119]));
  });

  test.each(COMBINED)('if that is some of its columns: $what, $how', async ({ kind, pack }) => {
    const rows = noise(kind);
    const doc = await read((made) => {
      // As a program cuts a double page in two.
      const Im = picture(made, rows, kind, pack);
      for (const left of [0, 150]) draw(made, 'q 300 0 0 400 0 0 cm /Im Do Q', { XObject: { Im } }, { CropBox: [left, 0, left + 150, HEIGHT] });
    });
    expect(await leaveBehind(doc, [0])).toEqual([]);
    // Up to where a pixel ends and a byte does too.
    const pixel = kind.parts * kind.bits;
    const unit = [1, 2, 3].find((bytes) => (bytes * 8) % pixel === 0) ?? pixel / 8;
    const end = Math.ceil((33 * pixel) / 8 / unit) * unit;
    expect(rowsOf(picturesIn(doc)[0]!).map(hex)).toEqual(rows.map((row) => hex(row.map((byte, index) => (index < end ? byte : row[end - unit + ((index - end) % unit)]!)))));
  });

  test('and of what is see-through in it, which may be finer than the picture itself', async () => {
    const [rows, mask, stencil] = [noise(RGB), noise(GRAY, 128, 240), noise({ parts: 1, bits: 1 }, 32, 60)];
    const doc = await read((made) => {
      const [SMask, Mask] = [
        picture(made, mask, { ...GRAY, entries: { ColorSpace: 'DeviceGray', Matte: [1, 1, 1] } }, asPng, {}, 128),
        picture(made, stencil, { parts: 1, bits: 1, entries: { ImageMask: true } }, asPng, {}, 32),
      ];
      const XObject = { Soft: picture(made, rows, RGB, asPng, { SMask }), Hard: picture(made, rows.map((row) => row.toReversed()), RGB, asPng, { Mask }) };
      for (const index of [0, 1, 2]) draw(made, `${part(index, 'Soft')} ${part(index, 'Hard')}`, { XObject });
    });
    expect(await leaveBehind(doc, [0])).toEqual([]);
    const by = (count: number) => picturesIn(doc).filter(({ dict }) => String(dict.get(n('Height'))) === String(count));
    expect(by(120).map((one) => numbersOf(one, [...rows, ...rows.map((row) => row.toReversed())]))).toEqual([nearest(ROWS, [0, 40]), nearest(ROWS, [0, 40]).map((row) => row + ROWS)]);
    expect(numbersOf(by(240)[0]!, mask)).toEqual(nearest(240, [0, 80]));
    expect(by(240)[0]!.dict.has(n('Matte'))).toBe(true);
    expect(numbersOf(by(60)[0]!, stencil)).toEqual(nearest(60, [0, 20]));
  });

  test.each<[how: string, store: (photo: Uint8Array) => Uint8Array | string, entries: Dict, after: string]>([
    ['as jsPDF writes it', (photo) => photo, { Filter: 'DCTDecode' }, '/DCTDecode'],
    ['with its short name, and how its colors are stored', (photo) => photo, { Filter: ['DCT'], DecodeParms: [{ ColorTransform: 1 }] }, '[ /DCT ] [ << /ColorTransform 1 >> ]'],
    ['packed once more', (photo) => deflateSync(photo), { Filter: ['FlateDecode', 'DCTDecode'], DecodeParms: [null, { ColorTransform: 1 }] }, '/DCTDecode << /ColorTransform 1 >>'],
    ['written in letters', (photo) => `${Buffer.from(photo).toString('hex')}>`, { Filter: ['ASCIIHexDecode', 'DCTDecode'], DecodeParms: [null, null] }, '/DCTDecode'],
  ])('if it is a JPEG, %s, and that loses nothing where it is seen', async (_, store, entries, after) => {
    const size = { width: ACROSS, height: 2 * ROWS };
    // One pixel more than can be seen, two that share their color with it, and what is left of a block around those.
    const photo = jpeg(size);
    const other = jpeg({ ...size, other: (_, top, __, bottom) => top >= 96 && bottom <= 144 });
    const [now, alsoNow] = await Promise.all([photo, other].map(async (bytes) => {
      const doc = await read((made) => {
        const SMask = picture(made, noise(GRAY));
        const Im = stream(made, store(bytes), { Type: 'XObject', Subtype: 'Image', Width: size.width, Height: size.height, BitsPerComponent: 8, ColorSpace: 'DeviceRGB', SMask, ...entries });
        for (const index of [0, 1, 2]) draw(made, part(index), { XObject: { Im } });
      });
      expect(await leaveBehind(doc, [0, 2])).toEqual([]);
      return picturesIn(doc).find(({ dict }) => dict.has(n('SMask')))!;
    }));
    // They were not the same on the page that is left out.
    expect(photo).not.toEqual(other);
    expect(Buffer.compare(now!.contents, alsoNow!.contents)).toBe(0);
    expect(['Filter', 'DecodeParms'].map((key) => now!.dict.lookup(n(key)) ?? '').join(' ').replace(/\s+/g, ' ').trim()).toBe(after);
    const rowsIn = async (bytes: Uint8Array) => {
      const pixels = await sharp(bytes, { failOn: 'warning' }).raw().toBuffer();
      return Array.from({ length: size.height }, (_, row) => hex(pixels.subarray(row * 3 * size.width, (row + 1) * 3 * size.width)));
    };
    const [was, is] = await Promise.all([rowsIn(photo), rowsIn(now!.contents)]);
    expect([...is!.keys()].filter((row) => (row <= 80 || row >= 159) && is![row] !== was![row])).toEqual([]);
  });

  test('if the file has one of it for every page that draws it', async () => {
    const rows = noise(GRAY);
    const doc = await read((made) => {
      for (const index of [0, 1, 2]) draw(made, part(index), { XObject: { Im: picture(made, rows) } });
    });
    expect(await leaveBehind(doc, [0, 2])).toEqual([]);
    expect(picturesIn(doc).map((one) => numbersOf(one, rows))).toEqual([nearest(ROWS, [0, 40]), nearest(ROWS, [0, 119]), nearest(ROWS, [79, 119])]);
  });

  // By the standard a drawing may leave out its list, and then that of the page counts. For readers it also does if only the name is missing.
  const LISTS: [string, Dict][] = [['without a list', {}], ['whose list does not have it', { Resources: { Font } }]];
  test.each(LISTS.flatMap(([how, more]): [string, number[][], number, Dict][] => [
    [`the part that a page shows in a drawing ${how} stays`, [[0, 1], [2, 2]], 80, more],
    [`the part that a page which is left out shows in a drawing ${how} goes`, [[0, 0], [0, 2]], 40, more],
  ]))('and %s', async (_, pages, last, more) => {
    const rows = noise(GRAY);
    const doc = await read((made) => {
      const Im = picture(made, rows);
      for (const [plain, inside] of pages) {
        draw(made, `${part(plain!)} /Form Do`, { XObject: { Im, Form: stream(made, part(inside!), { Type: 'XObject', Subtype: 'Form', BBox: WHOLE, ...more }) } });
      }
    });
    expect(await leaveBehind(doc, [0])).toEqual([]);
    expect(picturesIn(doc).map((one) => numbersOf(one, rows))).toEqual([nearest(ROWS, [0, last])]);
  });

  test.each<[string, number, [number, number]]>([
    ['goes with a page that is left out', 0, [39, 80]], ['stays with a page that is kept', 1, [0, 119]],
  ])('and what a note takes from the list of the form %s', async (_, kept, left) => {
    const rows = noise(GRAY);
    const doc = await read((made) => {
      const Im = picture(made, rows);
      made.catalog.set(PDFName.of('AcroForm'), made.context.obj({ Fields: [], DR: { XObject: { Form: form(made, part(0), { XObject: { Im } }) } } }));
      // The other one only has the same list, and asks for nothing in it.
      const looks = ['', '/Form Do'].map((content) => stream(made, content, { Type: 'XObject', Subtype: 'Form', BBox: WHOLE }));
      for (const N of looks) {
        draw(made, part(1), { XObject: { Im } }).node.addAnnot(made.context.register(made.context.obj({ Type: 'Annot', Subtype: 'Widget', Rect: WHOLE, AP: { N } })));
      }
    });
    expect(await leaveBehind(doc, [kept])).toEqual([]);
    expect(picturesIn(doc).map((one) => numbersOf(one, rows))).toEqual([nearest(ROWS, left)]);
  });

  /** From the page to itself, turned around its middle by so many degrees, or in a mirror. */
  const turned = (degrees: number, across = 1): Matrix => {
    const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    return times(times([1, 0, 0, 1, -WIDTH / 2, -HEIGHT / 2], [across * cos, across * sin, -sin, cos, 0, 0]), [1, 0, 0, 1, WIDTH / 2, HEIGHT / 2]);
  };
  test.each<[how: string, more: Matrix, box?: Box]>([
    ['is turned by a quarter', turned(90)],
    ['is upside down', turned(180)],
    ['is in a mirror', turned(0, -1)],
    ['is turned by an odd angle', turned(33)],
    ['is cut to a box on the page', turned(0), [40, 60, 200, 250]],
    ['is turned and cut to a box', turned(-72, -1), [40, 60, 200, 250]],
  ])('if it %s', async (_, more, box = WHOLE) => {
    const [across, count] = [24, 48];
    const places = [0, 1].map((index): Place => ({ matrix: times([WIDTH, 0, 0, 2 * HEIGHT, 0, -HEIGHT * (1 - index)], more), box }));
    const doc = await read((made) => {
      const Im = picture(made, numbered(across, count), RGB, asPng, {}, across);
      for (const place of places) draw(made, drawnAt(place), { XObject: { Im } });
    });
    expect(await leaveBehind(doc, [0])).toEqual([]);
    expect(wrongIn(picturesIn(doc)[0]!, pixelsShown([places[0]!], across, count), across)).toEqual([]);
  });

  /** Everything that a picture may be drawn in. */
  test.each<[where: string, draw: (doc: PDFDocument, index: number, XObject: Dict) => void]>([
    ['in a drawing', (doc, index, XObject) => draw(doc, '/A Do', { XObject: { A: form(doc, part(index), { XObject }) } })],
    ['in a drawing in a drawing, moved in it', (doc, index, XObject) => {
      const inner = form(doc, part(2), { XObject }, { BBox: [0, 0, WIDTH, 3 * HEIGHT], Matrix: [1, 0, 0, 1, 0, -HEIGHT * (2 - index)] });
      draw(doc, '/A Do', { XObject: { A: form(doc, '/B Do', { XObject: { B: inner } }) } });
    }],
    ['in a pattern', (doc, index, XObject) => {
      const tile = stream(doc, part(index), { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: WHOLE, XStep: WIDTH, YStep: HEIGHT, Resources: { XObject } });
      draw(doc, '/Pattern cs /P scn 0 0 300 400 re f', { Pattern: { P: tile } });
    }],
    ['in a mask', (doc, index, XObject) => {
      const G = form(doc, part(index), { XObject }, { Group: { S: 'Transparency', CS: 'DeviceGray' } });
      draw(doc, '/M gs 0 0 300 400 re f', { ExtGState: { M: { SMask: { S: 'Luminosity', G } } } });
    }],
    ['in the look of a note', (doc, index, XObject) => {
      const look = doc.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: WHOLE, AP: { N: form(doc, part(index), { XObject }) } });
      draw(doc, '').node.addAnnot(doc.context.register(look));
    }],
  ])('if it is %s', async (_, drawn) => {
    const rows = noise(GRAY);
    const doc = await read((made) => {
      const Im = picture(made, rows);
      for (const index of [0, 1, 2]) drawn(made, index, { Im });
    });
    expect(await leaveBehind(doc, [0, 2])).toEqual([]);
    expect(numbersOf(picturesIn(doc)[0]!, rows)).toEqual(nearest(ROWS, [0, 40], [79, 119]));
  });

  test('all of it, if a page that is kept draws it where nobody sees it', async () => {
    const doc = await read((made) => {
      const Im = picture(made, noise(GRAY));
      draw(made, `${text('Price list')} q 100 0 0 100 0 ${HEIGHT} cm /Im Do Q`, { Font, XObject: { Im } });
      draw(made, part(1), { XObject: { Im } });
    });
    expect(await leaveBehind(doc, [0])).toEqual([]);
    expect(new Set(rowsOf(picturesIn(doc)[0]!).map(hex))).toEqual(new Set(['00'.repeat(ACROSS)]));
  });

  test('also if nobody can say what the page that is left out shows', async () => {
    const rows = noise(GRAY);
    const doc = await read((made) => {
      const Im = picture(made, rows);
      draw(made, part(0), { XObject: { Im } });
      draw(made, [stream(made, 'not packed at all', { Filter: 'FlateDecode' })], { XObject: { Im } });
    });
    expect(await leaveBehind(doc, [0])).toEqual([]);
    expect(numbersOf(picturesIn(doc)[0]!, rows)).toEqual(nearest(ROWS, [0, 40]));
  });

  test('also if the page that is left out draws it without a space before the next command', async () => {
    // Not from `noise`: the test with random parts below goes on from the last number that was drawn.
    const rows = Array.from({ length: ROWS }, (_, row) => new Uint8Array(ACROSS).fill(row));
    const doc = await read((made) => {
      const Im = picture(made, rows);
      draw(made, part(0), { XObject: { Im } });
      draw(made, part(1).replace('Do Q', 'DoQ'), { XObject: { Im } });
    });
    expect(await leaveBehind(doc, [0])).toEqual([]);
    expect(numbersOf(picturesIn(doc)[0]!, rows)).toEqual(nearest(ROWS, [0, 40]));
  });

  test('also if the page that is left out has some of the numbers for it before another command', async () => {
    const rows = Array.from({ length: ROWS }, (_, row) => new Uint8Array(ACROSS).fill(row));
    const doc = await read((made) => {
      const Im = picture(made, rows);
      draw(made, part(0), { XObject: { Im } });
      draw(made, part(1).replace(/q (\S+ \S+)/, '$1 q'), { XObject: { Im } });
    });
    expect(await leaveBehind(doc, [0])).toEqual([]);
    expect(numbersOf(picturesIn(doc)[0]!, rows)).toEqual(nearest(ROWS, [0, 40]));
  });

  test.each<[what: string, damage: (contents: Buffer) => Uint8Array]>([
    ['has a line break after it', (contents) => Buffer.concat([contents, Buffer.from('\r\n\r\n')])],
    ['has a wrong checksum', (contents) => contents.fill(0, contents.length - 4)],
    // Readers leave the place of those empty.
    ['lacks its last rows', (contents) => deflateSync(inflateSync(contents).subarray(0, 90 * (1 + ACROSS)))],
  ])('as readers do not mind if what is packed %s', async (_, damage) => {
    const rows = noise(GRAY);
    const doc = await read((made) => {
      const { contents, entries } = asPng(rows, GRAY, ACROSS);
      const Im = picture(made, rows, GRAY, () => ({ contents: damage(Buffer.from(contents)), entries: entries! }));
      for (const index of [0, 1, 2]) draw(made, part(index), { XObject: { Im } });
    });
    // The second page is kept: what is at the end has to be passed over then.
    expect(await leaveBehind(doc, [1])).toEqual([]);
    expect(numbersOf(picturesIn(doc)[0]!, rows)).toEqual(nearest(ROWS, [39, 80]));
  });
});

test('of random parts of a picture, all that the kept pages show stays as it was, and nothing else is left', async () => {
  const [across, count] = [24, 36];
  const some = <Value>(values: Value[]) => values[Math.floor(next() * values.length)]!;
  const round = (value: number) => Number(value.toFixed(3));
  const boxIn = ([left, bottom, right, top]: Box): Box => {
    const [x, y] = [[left, right], [bottom, top]].map(([from, to]) => [between(from!, to!), between(from!, to!)].map(round).sort((a, b) => a - b));
    return [x![0]!, y![0]!, x![1]!, y![1]!];
  };
  let blanked = 0;
  for (let round_ = 0; round_ < 100; round_++) {
    const pages = Array.from({ length: 2 + Math.floor(next() * 3) }, () => {
      const crop = next() < 0.3 ? boxIn(WHOLE) : WHOLE;
      const places = Array.from({ length: Math.floor(next() * 3) }, (): Place => {
        const angle = (some([0, 0, 90, 180, 270, between(0, 360)]) * Math.PI) / 180;
        const [width, height] = [between(100, 900) * some([1, -1]), between(150, 1200)];
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        const middle: Point = [between(0, WIDTH), between(0, HEIGHT)];
        const matrix = times([1, 0, 0, 1, -0.5, -0.5], [width * cos, width * sin, -height * sin, height * cos, ...middle]).map(round) as Matrix;
        return { matrix, box: next() < 0.5 ? WHOLE : boxIn(WHOLE) };
      });
      return { crop, places };
    });
    const doc = await read((made) => {
      const Im = picture(made, numbered(across, count), RGB, asPng, {}, across);
      for (const { crop, places } of pages) draw(made, places.map(drawnAt).join('\n'), { XObject: { Im } }, { CropBox: crop });
    });
    const kept = pages.map((_, index) => index).filter(() => next() < 0.5);
    if (kept.length === 0) kept.push(0);
    const shownOn = (isKept: boolean) =>
      pixelsShown(pages.filter((_, index) => kept.includes(index) === isKept).flatMap(({ crop, places }) => places.map(({ matrix, box }) => ({ matrix, box: overlap(box, crop) }))), across, count);
    const [shown, others] = [shownOn(true), shownOn(false)];
    expect(await leaveBehind(doc, kept)).toEqual([]);

    const now = picturesIn(doc)[0]!;
    // A strip that is as narrow as a point is no reason to touch the picture. A pixel is four or more here.
    const isTouched = [...others].some((pixel) => !isNear(shown, pixel, across, 2)) && pages.some(({ places }, index) => kept.includes(index) && places.length > 0);
    if (isTouched) blanked++;
    const wrong = wrongIn(now, shown, across);
    expect(isTouched ? wrong : wrong.filter((what) => what.includes('was changed')), `round ${round_}, keeping ${kept.join()} of ${JSON.stringify(pages)}`).toEqual([]);
  }
  // Else this tells nothing.
  expect(blanked).toBeGreaterThan(30);
});

/** All that is stored in a file, and how it is described. */
const stored = (doc: PDFDocument) => doc.context.enumerateIndirectObjects().map(([, object]) => (object instanceof PDFRawStream ? [String(object.dict), hex(object.contents)] : String(object)));

describe('a page is named if it carries something of another one all the same', () => {
  const { contents: packed, entries } = asPng(noise(GRAY), GRAY, ACROSS);
  /** The same picture after something was done to its rows, each with the byte in front of it that says how it is stored. */
  const repacked = (change: (rows: Buffer) => Uint8Array) => deflateSync(change(inflateSync(packed)));
  const row = (index: number) => index * (1 + ACROSS);
  const photo = jpeg({ width: ACROSS, height: ROWS, sampling: [[1, 1]] });
  test.each<[what: string, contents: Uint8Array, more: Dict]>([
    ['is a photo that is cut off', photo.subarray(0, -100), { Filter: 'DCTDecode' }],
    ['is a photo of another size than the file says', photo, { Filter: 'DCTDecode', Height: ROWS + 1 }],
    ['is a photo that is packed in a way nobody knows', photo, { Filter: ['Whatever', 'DCTDecode'] }],
    ['is a photo in a file of its own', photo, { Filter: 'DCTDecode', F: PDFHexString.fromText('photo.jpg') }],
    ['is a photo of a newer kind', packed, { Filter: 'JPXDecode' }],
    ['is packed as a fax', packed, { Filter: 'CCITTFaxDecode', DecodeParms: { K: -1, Columns: ACROSS } }],
    ['is a scan that has each letter once', packed, { Filter: ['JBIG2Decode'] }],
    ['has colors that nobody knows', packed, { ColorSpace: ['Tint', 'DeviceGray'] }],
    ['is in a file of its own', packed, { F: PDFHexString.fromText('photo.raw') }],
    ['asks for more rows than anybody has room for', packed, { Height: 2_000_000_000 }],
    ['ends before what the page shows of it', repacked((rows) => rows.subarray(0, row(100))), {}],
    ['is damaged there', Buffer.from(packed).fill(255, Math.floor(packed.length * 0.8)), {}],
    ['is stored there in a way that there is not', repacked((rows) => rows.fill(7, row(100), row(101))), {}],
  ])('because of a picture that %s', async (_, contents, more) => {
    const doc = await read((made) => {
      const Im = stream(made, contents, { Type: 'XObject', Subtype: 'Image', Width: ACROSS, Height: ROWS, BitsPerComponent: 8, ColorSpace: 'DeviceGray', ...entries, ...more });
      for (const index of [0, 1, 2]) draw(made, part(index), { XObject: { Im } });
      draw(made, text('Price list'), { Font });
    });
    const before = stored(doc);
    expect(await leaveBehind(doc, [3, 2, 0])).toEqual([2, 0]);
    expect(stored(doc)).toEqual(before);
  });

  // Preview puts it in the same place as pdf.js, but Chrome does not.
  test('because readers do not agree on where it draws a picture', async () => {
    const doc = await read((made) => {
      const Im = picture(made, noise(GRAY));
      draw(made, part(0).replace(/q (\S+ \S+)/, '$1 q'), { XObject: { Im } });
      draw(made, part(1), { XObject: { Im } });
    });
    expect(await leaveBehind(doc, [0])).toEqual([0]);
  });

  test('because each of them shows another half of the same text', async () => {
    // As a program cuts a double page in two.
    const doc = await read((made) => {
      const spread = stream(made, `${text('Maria Petrova')} ${text('Price list', 170)}`);
      for (const left of [0, 150]) draw(made, [spread], { Font }, { CropBox: [left, 0, left + 150, HEIGHT] });
    });
    expect(await leaveBehind(doc, [1])).toEqual([1]);
  });

  test('because of a drawing that goes on from page to page', async () => {
    const doc = await read((made) => {
      const Long = form(made, `${text('Contract', 20, 1000)} ${text('Maria Petrova', 20, 600)} ${text('Price list')}`, { Font }, { BBox: [0, 0, WIDTH, 3 * HEIGHT] });
      for (const index of [0, 1, 2]) draw(made, `q 1 0 0 1 0 ${-HEIGHT * (2 - index)} cm /Long Do Q`, { XObject: { Long } });
    });
    expect(await leaveBehind(doc, [0, 2])).toEqual([0, 2]);
  });

  test.each([
    ['cannot be read', 'not packed at all', { Filter: 'FlateDecode' }],
    // Two readers make different things of these. The second time the picture may be further up, or as small as a point.
    ['has a number that is none', `${part(0)} q 300 6.1e-17 0 1200 0 -400 cm /Im Do Q`, {}],
    ['has two commands written as one', `${part(0)}q 300 0 0 1200 0 -400 cm /Im Do Q`, {}],
    ['draws it without a space before the next command', part(0).replace('Do Q', 'DoQ'), {}],
  ])('because its content %s, and nobody knows what is where on it', async (_, content, more) => {
    const doc = await read((made) => {
      const Im = picture(made, noise(GRAY));
      draw(made, [stream(made, content, more)], { XObject: { Im } });
      draw(made, part(2), { XObject: { Im } });
    });
    const before = stored(doc);
    expect(await leaveBehind(doc, [0])).toEqual([0]);
    expect(stored(doc)).toEqual(before);
  });

  // Of a look that nobody can read, nobody knows either which part of the picture it has.
  test.each([['says a number oddly', '1 0 0 1 2-5 0 cm '], ['is inside itself', '/Own Do ']])('because what shows under the pointer %s', async (_, odd) => {
    const doc = await read((made) => {
      const Im = picture(made, noise(GRAY));
      const own = made.context.nextRef();
      made.context.assign(own, made.context.stream(odd + part(2), { Type: 'XObject', Subtype: 'Form', BBox: WHOLE, Resources: { XObject: { Im, Own: own } } }));
      for (const index of [0, 1]) {
        const note = made.context.obj({ Type: 'Annot', Subtype: 'Widget', Rect: WHOLE, AP: { N: form(made, ''), ...(index === 0 && { R: own }) } });
        draw(made, part(index), { XObject: { Im } }).node.addAnnot(made.context.register(note));
      }
    });
    const before = stored(doc);
    expect(await leaveBehind(doc, [0])).toEqual([0]);
    expect(stored(doc)).toEqual(before);
  });
  test('because something else shows under the pointer', async () => {
    const doc = await read((made) => {
      const Im = picture(made, noise(GRAY));
      const look = (index: number) => form(made, part(index), { XObject: { Im } });
      for (const index of [0, 1]) {
        const note = made.context.obj({ Type: 'Annot', Subtype: 'Widget', Rect: WHOLE, AP: { N: look(index), R: look(2) } });
        draw(made, '').node.addAnnot(made.context.register(note));
      }
    });
    expect(await leaveBehind(doc, [0])).toEqual([0]);
  });
});

test.each([['itself', 1], ['one that it is in', 3]])('a page is named, and that at once, if a drawing on it draws %s', async (_, steps) => {
  const doc = await read((made) => {
    // All of them have one list, as many programs do it, and each draws the next one.
    const list = made.context.nextRef();
    const drawings = Array.from({ length: steps }, (_, step) => stream(made, `/Form${(step + 1) % steps} Do`, { Type: 'XObject', Subtype: 'Form', BBox: WHOLE, Resources: list }));
    made.context.assign(list, made.context.obj({ XObject: { Im: picture(made, noise(GRAY)), ...Object.fromEntries(drawings.map((drawing, step) => [`Form${step}`, drawing])) } }));
    for (const index of [0, 1]) draw(made, `${part(index)} /Form0 Do`).node.set(PDFName.of('Resources'), list);
  });
  expect(await leaveBehind(doc, [0])).toEqual([0]);
});

test('nothing is blanked that a page also has in what a change of colour is made see-through with, and the page is named', async () => {
  const doc = await read((made) => {
    const XObject = { Im: picture(made, noise(GRAY)) };
    const G = form(made, 'q 200 0 0 300 20 20 cm /Im Do Q', { XObject }, { Group: { S: 'Transparency', CS: 'DeviceGray' } });
    const Shading = { ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, WIDTH, 0], Function: { FunctionType: 2, Domain: [0, 1], N: 1 } };
    const P = { Type: 'Pattern', PatternType: 2, Shading, ExtGState: { SMask: { S: 'Luminosity', G } } };
    draw(made, `${part(0)} /Pattern cs /P scn 0 0 300 400 re f`, { XObject, Pattern: { P } });
    draw(made, part(1), { XObject });
  });
  const before = stored(doc);
  expect(await leaveBehind(doc, [0])).toEqual([0]);
  expect(stored(doc)).toEqual(before);
});

/** A note as large as the page, or as `more` says. */
const annotate = (doc: PDFDocument, page: PDFPage, more: Dict) =>
  page.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: WHOLE, F: 4, ...more })));
/** A font in which one letter is this drawing. */
const letters = (doc: PDFDocument, content: string, Resources: Dict): Dict => ({
  Type: 'Font', Subtype: 'Type3', FontBBox: WHOLE, FontMatrix: [1, 0, 0, 1, 0, 0], FirstChar: 97, LastChar: 97, Widths: [WIDTH],
  Encoding: { Differences: [97, 'a'] }, CharProcs: { a: stream(doc, `${WIDTH} 0 ${WHOLE.join(' ')} d1 ${content}`) }, Resources,
});

describe('a page is named if it has a part of a picture where nobody sees it now, and the page that is left out shows all of it', () => {
  const ALL = 'q 200 0 0 300 20 20 cm /Im Do Q';
  const cut = (index: number) => `0 0 ${WIDTH} ${HEIGHT} re W n ${part(index)}`;
  const quiet = (doc: PDFDocument) => form(doc, text('Price list'), { Font });
  const PLACES: [where: string, draws: (doc: PDFDocument, XObject: Dict, drawn: string) => void][] = [
    ['in a note that is only for paper', (doc, XObject, drawn) => annotate(doc, draw(doc, ''), { F: 36, AP: { N: form(doc, drawn, { XObject }) } })],
    ['in a hidden note', (doc, XObject, drawn) => annotate(doc, draw(doc, ''), { F: 2, AP: { N: form(doc, drawn, { XObject }) } })],
    ['in a note, under the pointer', (doc, XObject, drawn) => annotate(doc, draw(doc, ''), { AP: { N: quiet(doc), R: form(doc, drawn, { XObject }) } })],
    ['in a button while it is pressed', (doc, XObject, drawn) => annotate(doc, draw(doc, ''), { Subtype: 'Widget', FT: 'Btn', AP: { N: quiet(doc), D: form(doc, drawn, { XObject }) } })],
    ['in a box that is not ticked', (doc, XObject, drawn) =>
      annotate(doc, draw(doc, ''), { Subtype: 'Widget', FT: 'Btn', AS: 'Off', AP: { N: { Off: quiet(doc), Yes: form(doc, drawn, { XObject }) } } })],
    ['in the icon of a button', (doc, XObject, drawn) => annotate(doc, draw(doc, ''), { Subtype: 'Widget', FT: 'Btn', AP: { N: quiet(doc) }, MK: { I: form(doc, drawn, { XObject }) } })],
    ['in a drawing inside such a look', (doc, XObject, drawn) =>
      annotate(doc, draw(doc, ''), { AP: { N: quiet(doc), R: form(doc, '/Inner Do', { XObject: { Inner: form(doc, drawn, { XObject }) } }) } })],
    ['in a letter', (doc, XObject, drawn) => draw(doc, text('a'), { Font: { F1: letters(doc, drawn, { XObject }) } })],
    ['in a letter that takes it from the list of the page', (doc, XObject, drawn) => {
      const { Resources: _, ...font } = letters(doc, drawn, {});
      draw(doc, text('a'), { Font: { F1: font }, XObject });
    }],
    ['in the pattern that a letter is painted with', (doc, XObject, drawn) => {
      const P = stream(doc, drawn, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: WHOLE, XStep: WIDTH, YStep: HEIGHT, Resources: { XObject } });
      draw(doc, text('a'), { Font: { F1: letters(doc, '/Pattern cs /P scn 0 0 300 400 re f', { Pattern: { P } }) } });
    }],
    ['in what a letter is made see-through with', (doc, XObject, drawn) => {
      const G = form(doc, drawn, { XObject }, { Group: { S: 'Transparency', CS: 'DeviceGray' } });
      draw(doc, text('a'), { Font: { F1: letters(doc, '/M gs 0 0 300 400 re f', { ExtGState: { M: { SMask: { S: 'Luminosity', G } } } }) } });
    }],
    ['in a letter of a font that only its fields are for', (doc, XObject, drawn) => {
      const page = draw(doc, '');
      const DR = { Font: { Own: letters(doc, drawn, { XObject }) } };
      annotate(doc, page, { Subtype: 'Widget', FT: 'Tx', T: PDFHexString.fromText('name'), DA: PDFHexString.fromText('/Own 9 Tf'), DR, AP: { N: quiet(doc) } });
    }],
  ];
  test.each(PLACES)('%s', async (_, draws) => {
    const doc = await read((made) => {
      const XObject = { Im: picture(made, noise(GRAY)) };
      draws(made, XObject, cut(0));
      draw(made, ALL, { XObject });
    });
    const before = stored(doc);
    expect(await leaveBehind(doc, [0])).toEqual([0]);
    expect(stored(doc)).toEqual(before);
  });

  test('or if it has all of it there, and not one page that is kept shows it', async () => {
    const doc = await read((made) => {
      const XObject = { Im: picture(made, noise(GRAY)) };
      annotate(made, draw(made, ''), { F: 2, AP: { N: form(made, ALL, { XObject }) } });
      draw(made, ALL, { XObject });
    });
    expect(await leaveBehind(doc, [0])).toEqual([0]);
  });

  test.each(PLACES)('but if only the page that is left out has it %s, no more is left of it than the other one shows', async (_, draws) => {
    const rows = noise(GRAY);
    const doc = await read((made) => {
      const XObject = { Im: picture(made, rows) };
      draw(made, part(0), { XObject });
      draws(made, XObject, cut(2));
    });
    expect(await leaveBehind(doc, [0])).toEqual([]);
    expect(numbersOf(picturesIn(doc)[0]!, rows)).toEqual(nearest(ROWS, [0, 40]));
  });
});

describe('nothing is touched, and no page named', () => {
  const Im = (doc: PDFDocument) => ({ XObject: { Im: picture(doc, noise(GRAY)) } });
  test.each<[what: string, build: (doc: PDFDocument) => void, kept?: number[]]>([
    ['if every page shows all of a logo', (doc) => {
      const logo = Im(doc);
      for (const y of [300, 0, 300]) draw(doc, `q 60 0 0 60 20 ${y} cm /Im Do Q ${text(`Page ${y}`)}`, { ...logo, Font });
    }],
    ['if every page has the same letterhead', (doc) => {
      const Head = form(doc, `${text('Petrova Ltd.', 20, 380)} /Im Do`, { Font, ...Im(doc) });
      for (const words of ['one', 'two', 'three']) draw(doc, `/Head Do ${text(words)}`, { Font, XObject: { Head } });
    }],
    ['if there is a background that goes beyond every page, as for printing', (doc) => {
      const back = Im(doc);
      for (let page = 0; page < 3; page++) draw(doc, 'q 320 0 0 420 -10 -10 cm /Im Do Q', back);
    }],
    ['if a page shows a little less than a point more of it', (doc) => {
      const back = Im(doc);
      for (const y of [-10, -10.9, -9.1]) draw(doc, `q 320 0 0 420 -10 ${y} cm /Im Do Q`, back);
    }],
    ['if a page that is kept shows all of it', (doc) => {
      const all = Im(doc);
      for (const content of ['q 100 0 0 400 0 0 cm /Im Do Q', part(1), part(2)]) draw(doc, content, all);
    }],
    ['if the kept pages show all of it together', (doc) => {
      const all = Im(doc);
      for (const y of [0, -200, -400]) draw(doc, `q 300 0 0 800 0 ${y} cm /Im Do Q`, all);
    }],
    ['if only what every page begins with is the same, and shows nothing', (doc) => {
      const [begin, end] = [stream(doc, 'q 1 0 0 1 0 0 cm'), stream(doc, 'Q')];
      for (const left of [0, 150, 0]) draw(doc, [begin, stream(doc, text(`Page ${left}`)), end], { Font }, { CropBox: [left, 0, left + 150, HEIGHT] });
    }],
    ['if no page is left out', (doc) => {
      const all = Im(doc);
      for (const index of [0, 1]) draw(doc, part(index), all);
    }, [1, 0]],
    ['if it has a part of it under the pointer, but shows all of it too', (doc) => {
      const all = Im(doc);
      for (const _ of [0, 1, 2]) annotate(doc, draw(doc, 'q 200 0 0 300 20 20 cm /Im Do Q', all), { AP: { N: form(doc, text('Price list'), { Font }), R: form(doc, part(0), all) } });
    }],
    ['if a box is ticked only on the page that is left out', (doc) => {
      const all = Im(doc);
      for (const AS of ['Off', 'Yes', 'Off']) {
        const N = { Off: form(doc, '0 0 9 9 re s'), Yes: form(doc, '0 0 m 9 9 l s') };
        annotate(doc, draw(doc, text('Price list'), { ...all, Font }), { Subtype: 'Widget', FT: 'Btn', AS, AP: { N, D: N } });
      }
    }],
    ['if all pages have the same button, and a picture goes a little beyond its edge under the pointer', (doc) => {
      const [N, R] = ['Next', 'Go on'].map((words) => form(doc, `${text(words)} q 302 0 0 402 -1 -1 cm /Im Do Q`, { Font, ...Im(doc) }));
      for (let page = 0; page < 3; page++) annotate(doc, draw(doc, ''), { AP: { N: N!, R: R! } });
    }],
    // A browser writes them like this into a PDF. A font comes along with all its letters, whichever of them a page has.
    ['if little pictures are the letters of a font, and one of them is only on the page that is left out', (doc) => {
      const [smile, heart] = [Im(doc).XObject.Im, Im(doc).XObject.Im];
      const font = letters(doc, 'q 20 0 0 20 0 0 cm /Smile Do Q', { XObject: { Smile: smile, Heart: heart } });
      const own = { ...font, LastChar: 98, Widths: [20, 20], Encoding: { Differences: [97, 'a', 'b'] }, CharProcs: { ...(font.CharProcs as Dict), b: stream(doc, '20 0 0 0 20 20 d1 q 20 0 0 20 0 0 cm /Heart Do Q') } };
      const F1 = doc.context.register(doc.context.obj(own));
      for (const words of ['a', 'b', 'aa']) draw(doc, text(words), { Font: { F1 } });
    }],
    ['if a page is left out that nothing is on', (doc) => {
      const all = Im(doc);
      for (const content of [part(0), '', part(2)]) draw(doc, content, all);
    }],
  ])('%s', async (_, build, kept = [0, 2]) => {
    const doc = await read(build);
    const before = stored(doc);
    expect(await leaveBehind(doc, kept)).toEqual([]);
    expect(stored(doc)).toEqual(before);
  });
});

test('stops when nobody waits for it any more', async () => {
  const doc = await read((made) => {
    const XObject = { Im: picture(made, noise(GRAY)) };
    for (const index of [0, 1]) draw(made, part(index), { XObject });
  });
  const before = stored(doc);
  await expect(leaveBehind(doc, [0], AbortSignal.abort(new Error('Left')))).rejects.toThrow('Left');
  const leaving = new AbortController();
  const running = leaveBehind(doc, [0], leaving.signal);
  leaving.abort(new Error('Left halfway'));
  await expect(running).rejects.toThrow('Left halfway');
  expect(stored(doc)).toEqual(before);
});
