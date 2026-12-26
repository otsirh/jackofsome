import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { expect, test } from 'vitest';
import { draw } from '../src/draw.ts';

const [WIDTH, HEIGHT] = [100, 140];

interface Cell {
  /** What is in it. */
  shows: string;
  bbox: [number, number, number, number];
  /** How far it is to the next one. As far as this one goes, if nothing else is said. */
  step?: number;
  matrix?: number[];
  /** The patterns that are painted with inside it. */
  inner?: Record<string, Cell>;
}

// With three pixels for a point, pdf.js has room for 1000 points of a cell.
const LONG: Cell['bbox'] = [0, 0, 1300, 1300];
const ALL = `0 0 ${WIDTH} ${HEIGHT} re f`;
const PAINT = `/Pattern cs /P scn ${ALL}`;
/** One square near the start of the cell, and one near its end. */
const SHOWS = '/Dark gs 1 0 0 rg 30 20 12 15 re f 0 0 1 rg 50 1270 20 12 re f';
/** Moved up, so that the end of the cell before it can be seen as well. */
const UP = [1, 0, 0, 1, 0, 60];

/** Draws a page with so many pixels for a point, and says whether all of it was drawn. */
async function drawn(content: string, { cells = {}, scale = 3, turn = 0 }: { cells?: Record<string, Cell>; scale?: number; turn?: number } = {}) {
  const doc = await PDFDocument.create();
  const { context } = doc;
  // Something that blends makes pdf.js draw a cell by itself, also if there is only one to be seen.
  const ExtGState = { Dark: { BM: 'Multiply' } };
  const patterns = (all: Record<string, Cell>): Record<string, unknown> => Object.fromEntries(Object.entries(all).map(([name, { shows, bbox, step, matrix = [1, 0, 0, 1, 0, 0], inner = {} }]) =>
    [name, context.register(context.stream(shows, {
      PatternType: 1, PaintType: 1, TilingType: 1, BBox: bbox, XStep: step ?? bbox[2] - bbox[0], YStep: step ?? bbox[3] - bbox[1], Matrix: matrix,
      Resources: { Pattern: patterns(inner), ExtGState },
    } as never))]));
  const Resources = { Pattern: patterns(cells), ExtGState };
  const group = context.register(context.stream(PAINT, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, WIDTH, HEIGHT], Group: { S: 'Transparency', I: true }, Resources } as never));
  const page = doc.addPage([WIDTH, HEIGHT]);
  page.node.set(PDFName.of('Resources'), context.obj({ ...Resources, XObject: { Group: group } } as never));
  page.node.set(PDFName.of('Contents'), context.register(context.stream(content)));
  page.node.set(PDFName.of('Rotate'), context.obj(turn));

  const opened = await getDocument({ data: await doc.save(), verbosity: 0 }).promise;
  const proxy = await opened.getPage(1);
  const viewport = proxy.getViewport({ scale });
  const { canvas, context: brush } = (opened.canvasFactory as { create: (width: number, height: number) => { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } }).create(viewport.width, viewport.height);
  const isWhole = await draw(proxy, { canvas, viewport }).whole;
  const { data } = brush.getImageData(0, 0, canvas.width, canvas.height);
  await opened.loadingTask.destroy();
  return { isWhole, data };
}

/** How many pixels are of another colour. What is a little lighter or darker along an edge does not count. */
const apart = (one: Uint8ClampedArray, other: Uint8ClampedArray) => one.reduce((count, value, index) => count + (Math.abs(value - other[index]!) > 40 ? 1 : 0), 0);

test.each<[string, string, Cell, places: [column: number, row: number][], how?: { scale?: number; turn?: number }]>([
  ['of which one cell can be seen', PAINT, { shows: SHOWS, bbox: LONG }, [[0, 0]]],
  ['of which two can be seen', PAINT, { shows: SHOWS, bbox: LONG, matrix: UP }, [[0, 0], [0, -1]]],
  ['at another zoom', PAINT, { shows: SHOWS, bbox: LONG, matrix: UP }, [[0, 0], [0, -1]], { scale: 5.3 }],
  ['on a page that is turned', PAINT, { shows: SHOWS, bbox: LONG, matrix: UP }, [[0, 0], [0, -1]], { turn: 90 }],
  ['on a line', `/Pattern CS /P SCN ${WIDTH} w ${WIDTH / 2} 0 m ${WIDTH / 2} ${HEIGHT} l S`, { shows: SHOWS, bbox: LONG, matrix: UP }, [[0, 0], [0, -1]]],
  ['on a stencil', `/Pattern cs /P scn ${WIDTH} 0 0 ${HEIGHT} 0 0 cm BI /IM true /W 8 /H 1 /BPC 1 ID \0 EI`, { shows: SHOWS, bbox: LONG, matrix: UP }, [[0, 0], [0, -1]]],
  ['turned a little', PAINT, { shows: SHOWS, bbox: LONG, matrix: [0.96, 0.28, -0.28, 0.96, 10, 50] }, [[0, 0], [0, -1]]],
  ['mirrored and stretched', PAINT, { shows: SHOWS, bbox: LONG, matrix: [1.3, 0, 0, -1, 0, 90] }, [[0, 0], [0, -1]]],
  ['with cells that lie on each other', PAINT, { shows: SHOWS, bbox: LONG, step: 620 }, [[0, 0], [0, -1], [0, -2]]],
  ['with cells far from each other', PAINT, { shows: SHOWS, bbox: [0, 0, 200, 1300], step: 5000 }, [[0, 0]]],
  ['that goes on as if without end', PAINT, { shows: SHOWS, bbox: [-30000, -30000, 30000, 30000] }, [[0, 0]]],
])('what stands in a pattern larger than the page is where the file says: %s', async (_, paint, cell, places, how) => {
  const { bbox: [left, bottom, right, top], step = 0, matrix = [1, 0, 0, 1, 0, 0], shows } = cell;
  const straight = places.map(([column, row]) => `q ${matrix.join(' ')} cm 1 0 0 1 ${column * (step || right - left)} ${row * (step || top - bottom)} cm ${shows} Q`).join('\n');
  const [seen, expected] = [await drawn(paint, { cells: { P: cell }, ...how }), await drawn(straight, how)];
  expect(seen.isWhole).toBe(true);
  expect(apart(expected.data, (await drawn('', how)).data), 'there is something to be seen').toBeGreaterThan(1000);
  expect(apart(seen.data, expected.data)).toBe(0);
});

test('so it is with a pattern in a cell of another, and in a drawing of its own', async () => {
  const inner: Record<string, Cell> = { P: { shows: SHOWS, bbox: LONG, matrix: UP } };
  const expected = await drawn('1 0 0 rg 30 80 12 15 re f 0 0 1 rg 50 30 20 12 re f');
  for (const [content, cells] of [
    ['/Pattern cs /Outer scn', { Outer: { shows: `/Dark gs ${PAINT}`, bbox: [0, 0, WIDTH, HEIGHT], inner } }],
    ['/Pattern cs /Outer scn', { Outer: { shows: '/Dark gs /Pattern cs /P scn 0 0 1300 1300 re f', bbox: LONG, inner } }],
    ['/Group Do', inner],
  ] as [string, Record<string, Cell>][]) {
    const seen = await drawn(content.endsWith('Do') ? content : `${content} ${ALL}`, { cells });
    expect(apart(seen.data, expected.data), content).toBe(0);
  }
});

test('a pattern that would take too long is left out, and the page is not taken for whole', async () => {
  const cell: Cell = { shows: SHOWS, bbox: LONG, step: 0.5 };
  const { isWhole, data } = await drawn(PAINT, { cells: { P: cell } });
  expect(isWhole).toBe(false);
  expect(data.every((value) => value === 255), 'nothing is shown in a wrong place').toBe(true);
});
