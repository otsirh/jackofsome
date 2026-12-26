import { PDFDocument, PDFHexString, PDFName } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { expect, test } from 'vitest';
import { draw } from '../src/draw.ts';

/** Whether a page is drawn whole that has a picture in this place. A broken one says that it is a JPEG 2000, and is nothing of the kind. */
async function isWhole(place: 'page' | 'pattern' | 'letter', isBroken: boolean): Promise<boolean> {
  const doc = await PDFDocument.create();
  const { context } = doc;
  const page = doc.addPage([100, 100]);
  const picture = context.register(context.stream(new Uint8Array(64).fill(128), {
    Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, ...(isBroken && { Filter: 'JPXDecode' }),
  }));
  const Resources = { XObject: { Picture: picture } };
  const show = '50 0 0 50 0 0 cm /Picture Do';
  const pattern = context.register(context.stream(show, { PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 50, 50], XStep: 50, YStep: 50, Resources }));
  const letter = context.register(context.stream(`50 0 d0 ${show}`));
  const font = context.obj({
    Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 50, 50], FontMatrix: [0.02, 0, 0, 0.02, 0, 0], FirstChar: 97, LastChar: 97, Widths: [50],
    Encoding: { Type: 'Encoding', Differences: [97, 'a'] }, CharProcs: { a: letter }, Resources,
  });
  page.node.set(PDFName.of('Resources'), context.obj({ ...Resources, Pattern: { Tiles: pattern }, Font: { Drawn: font } }));
  const content = { page: show, pattern: '/Pattern cs /Tiles scn 0 0 100 100 re f', letter: 'BT /Drawn 50 Tf (a) Tj ET' }[place];
  page.node.set(PDFName.of('Contents'), context.register(context.stream(content)));

  return (await drawn(doc)).whole;
}

/** What comes of drawing the only page of a document, and the color that is then in the middle of it. */
async function drawn(doc: PDFDocument, operationsFilter?: () => boolean): Promise<{ whole: boolean; middle: number[] }> {
  const opened = await getDocument({ data: await doc.save(), verbosity: 0 }).promise;
  const page = await opened.getPage(1);
  const { canvas } = (opened.canvasFactory as { create: (width: number, height: number) => { canvas: HTMLCanvasElement } }).create(100, 100);
  const whole = await draw(page, { canvas, viewport: page.getViewport({ scale: 1 }), operationsFilter }).whole;
  return { whole, middle: [...canvas.getContext('2d')!.getImageData(50, 50, 1, 1).data.subarray(0, 3)] };
}

test.each(['page', 'pattern', 'letter'] as const)('a picture that cannot be read is told of, also in a %s', async (place) => {
  expect(await isWhole(place, false)).toBe(true);
  expect(await isWhole(place, true)).toBe(false);
});

test('a page that pdf.js gives up in the middle is not taken for drawn', async () => {
  const doc = await PDFDocument.create();
  const { context } = doc;
  // The name of a field has to be a text. All that lies on the page is lost with such a one, and often the page itself.
  const field = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: [1], Rect: [0, 0, 50, 50] }));
  doc.addPage([100, 100]).node.set(PDFName.of('Annots'), context.obj([field]));
  doc.catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: [field] }));
  await expect(drawn(doc)).rejects.toThrow();
});

test('whoever has a page drawn is asked before each step too, and can leave it out', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([100, 100]).drawRectangle({ width: 50, height: 50 });
  const steps: boolean[] = [];
  expect((await drawn(doc, () => steps.push(true) > 1)).whole).toBe(true);
  expect(steps.length).toBeGreaterThan(1);
});

test('what a field looks like is drawn, also if nothing in the file is packed', async () => {
  const doc = await PDFDocument.create();
  const { context } = doc;
  // As Firefox writes it once somebody has filled the field in.
  const look = context.register(context.stream('/Tx BMC q 1 0 0 rg 0 0 100 100 re f Q EMC', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100] }));
  const field = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', F: 4, T: PDFHexString.fromText('name'), Rect: [0, 0, 100, 100], AP: { N: look } }));
  doc.addPage([100, 100]).node.set(PDFName.of('Annots'), context.obj([field]));
  doc.catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: [field] }));
  expect(await drawn(doc)).toEqual({ whole: true, middle: [255, 0, 0] });
});
