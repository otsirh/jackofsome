import { readFile } from 'node:fs/promises';
import { PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { AnnotationMode, getDocument, OPS, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import './ownWorker.ts';
import { afterEach, expect, test, vi } from 'vitest';
import { outsideFont, rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';
import { draw, leavingOut, stepsOf } from '../src/draw.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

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

/** The only page of a document, what comes of drawing it, the color that is then in the middle of it, and whether there is anything on it. */
async function drawn(doc: PDFDocument | Uint8Array, { before, ...how }: Pick<Parameters<typeof draw>[1], 'operationsFilter' | 'annotationMode' | 'onBegin'> & {
  /** Draws the page once before that, and calls it off after so many steps. */
  before?: number;
} = {}): Promise<{ page: PDFPageProxy; whole: boolean; middle: number[]; isEmpty: boolean }> {
  const standardFontDataUrl = `${process.cwd()}/node_modules/pdfjs-dist/standard_fonts/`;
  const opened = await getDocument({ data: doc instanceof Uint8Array ? doc.slice() : await doc.save(), verbosity: 0, standardFontDataUrl }).promise;
  const page = await opened.getPage(1);
  const begin = () => {
    const { canvas } = (opened.canvasFactory as { create: (width: number, height: number) => { canvas: HTMLCanvasElement } }).create(100, 100);
    return { canvas, ...draw(page, { canvas, viewport: page.getViewport({ scale: 1 }), ...how }) };
  };
  if (before !== undefined) {
    const first = begin();
    for (let step = 0; step < before; step++) await Promise.resolve();
    first.cancel();
  }
  const { canvas, whole } = begin();
  const isWhole = await whole;
  const context = canvas.getContext('2d')!;
  const isEmpty = context.getImageData(0, 0, 100, 100).data.every((value) => value === 255);
  return { page, whole: isWhole, middle: [...context.getImageData(50, 50, 1, 1).data.subarray(0, 3)], isEmpty };
}

test.each(['page', 'pattern', 'letter'] as const)('a picture that cannot be read is told of, also in a %s', async (place) => {
  expect(await isWhole(place, false)).toBe(true);
  expect(await isWhole(place, true)).toBe(false);
});

test('a field can be drawn without its letters, for a tool that shows them itself, and its ground stays', async () => {
  const doc = await PDFDocument.create();
  const { context } = doc;
  // In this font the n is a black square.
  const shown = context.register(context.stream('0.5 g 0 0 100 100 re f BT /Za 100 Tf 0 g 12 14 Td (n) Tj ET', {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], Resources: { Font: { Za: (await doc.embedFont(StandardFonts.ZapfDingbats)).ref } },
  }));
  const field = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('sum'), F: 4, Rect: [0, 0, 100, 100], AP: { N: shown } }));
  doc.addPage([100, 100]).node.set(PDFName.of('Annots'), context.obj([field]));
  doc.catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: [field] }));
  const without = async (what?: 'letters' | 'all', id = `${field.objectNumber}R`) =>
    drawn(doc, { annotationMode: AnnotationMode.ENABLE, ...(what && { operationsFilter: leavingOut(new Map([[id, what]])) }) });
  expect((await without()).middle).toEqual([0, 0, 0]);
  expect((await without('letters')).middle).toEqual([128, 128, 128]);
  expect((await without('all')).isEmpty).toBe(true);
  expect((await without('all', 'another')).middle).toEqual([0, 0, 0]);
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
  expect((await drawn(doc, { operationsFilter: () => steps.push(true) > 1 })).whole).toBe(true);
  expect(steps.length).toBeGreaterThan(1);
});

/** A page with a field all over it. */
async function withField(says: (doc: PDFDocument) => Record<string, unknown>): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  const { context } = doc;
  const { ref } = await doc.embedFont(StandardFonts.Helvetica);
  const look = PDFString.of('/Helv 20 Tf 0 g');
  const field = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', F: 4, T: PDFHexString.fromText('name'), Rect: [0, 0, 100, 100], DA: look, ...says(doc) } as never));
  doc.addPage([100, 100]).node.set(PDFName.of('Annots'), context.obj([field]));
  doc.catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: [field], DR: { Font: { Helv: ref } } }));
  return doc;
}

test('the steps that a page is drawn in are known without drawing it, also those of what lies on it', async () => {
  const doc = await withField(({ context }) => {
    const look = context.stream('1 0 0 rg 0 0 100 100 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100] });
    return { FT: 'Tx', V: PDFHexString.fromText('Maria'), AP: { N: context.register(look) } };
  });
  const taken: number[] = [];
  const onBegin = vi.fn(() => expect(taken).toEqual([]));
  const { page } = await drawn(doc, { onBegin, operationsFilter: (step, { fnArray }) => taken.push(fnArray[step]!) > 0 });
  expect(onBegin).toHaveBeenCalledOnce();
  expect(taken).toContain(OPS.beginAnnotation);
  expect((await stepsOf(page)).fnArray).toEqual(taken);
});

test('what a field looks like is drawn as the file has it, also if nothing there is packed', async () => {
  const doc = await withField(({ context }) => {
    // As Firefox writes it once somebody has filled the field in.
    const look = context.stream('/Tx BMC q 1 0 0 rg 0 0 100 100 re f Q EMC', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100] });
    return { FT: 'Tx', V: PDFHexString.fromText('Maria'), AP: { N: context.register(look) } };
  });
  expect(await drawn(doc)).toMatchObject({ whole: true, middle: [255, 0, 0] });
  // Whoever zooms has the page drawn anew, however far it has come by then.
  const file = await doc.save();
  const lost: number[] = [];
  for (let before = 0; before < 100; before++) if ((await drawn(file, { before })).isEmpty) lost.push(before);
  expect(lost).toEqual([]);
});

/**
 * On the first page there is a stamp, red all over and with a name on it. The font is not in the file: the site has to look up
 * what its codes stand for. Chinese codes, but letters that the fonts of every system have: the computers on GitHub have no
 * Chinese font, and draw nothing that could be found. On both pages a program has filled in something and left the drawing to
 * the reader.
 */
const stamped = (() => {
  const filled = (name: string) => `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T (${name}) /V (Maria) /Rect [0 0 20 20] /DA (/Helv 9 Tf 0 g) >>`;
  return rawPdf('stamped.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R 6 0 R] /DR << /Font << /Helv 7 0 R >> >> >> >>',
    2: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 100 100] >>',
    3: '<< /Type /Page /Parent 2 0 R /Annots [5 0 R 8 0 R] >>',
    4: '<< /Type /Page /Parent 2 0 R /Annots [6 0 R] >>',
    5: filled('tenant'),
    6: filled('landlord'),
    7: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    8: '<< /Type /Annot /Subtype /Stamp /F 4 /Rect [0 0 100 100] /AP << /N 9 0 R >> >>',
    9: stream('1 0 0 rg 0 0 100 100 re f 0 g BT /F1 24 Tf 10 10 Td <004D0061007200690061> Tj ET', '/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Resources << /Font << /F1 10 0 R >> >>'),
    ...outsideFont(10),
  }).bytes;
})();

test.each([
  ['after it was called off for a while, as when somebody scrolls away and back', true],
  ['before that has come to an end, and another page was drawn in between', false],
])('nothing of a stamp is missing if the page is drawn again %s', async (_, isCalledOff) => {
  const near = `${process.cwd()}/node_modules/pdfjs-dist/`;
  let ask = () => {};
  const isAsked = new Promise<void>((resolve) => (ask = resolve));
  let answer = () => {};
  const isHere = new Promise<void>((resolve) => (answer = resolve));
  // The files of the site, and one kind of them takes long to come.
  class Files {
    async fetch({ kind, filename }: { kind: 'cMapUrl' | 'standardFontDataUrl' | 'wasmUrl'; filename: string }) {
      if (kind === 'cMapUrl') {
        ask();
        await isHere;
      }
      return new Uint8Array(await readFile(near + { cMapUrl: 'cmaps/', standardFontDataUrl: 'standard_fonts/', wasmUrl: 'wasm/' }[kind] + filename));
    }
  }
  const opened = await getDocument({ data: stamped.slice(), verbosity: 0, cMapUrl: near, standardFontDataUrl: near, BinaryDataFactory: Files }).promise;
  const begin = async (number: number) => {
    const page = await opened.getPage(number);
    const { canvas } = (opened.canvasFactory as { create: (width: number, height: number) => { canvas: HTMLCanvasElement } }).create(100, 100);
    return { canvas, ...draw(page, { canvas, viewport: page.getViewport({ scale: 1 }) }) };
  };

  const first = await begin(1);
  first.drawn.catch(() => {});
  await isAsked;
  if (isCalledOff) {
    first.cancel();
    // By now pdf.js gives up what nobody waits for.
    await new Promise((resolve) => setTimeout(resolve, 200));
  } else {
    await (await begin(2)).drawn;
  }
  const { canvas, whole } = await begin(1);
  // It is in the middle of it when the file comes.
  await new Promise((resolve) => setTimeout(resolve, 50));
  answer();
  expect(await whole).toBe(true);
  // In this corner there is no letter, however far down those of a system reach.
  expect([...canvas.getContext('2d')!.getImageData(90, 10, 1, 1).data.subarray(0, 3)]).toEqual([255, 0, 0]);
  const { data } = canvas.getContext('2d')!.getImageData(25, 25, 75, 75);
  expect(data.some((value, index) => index % 4 === 0 && value < 100)).toBe(true);
});

const [text, towns] = [PDFHexString.fromText('Maria'), ['Sofia', 'Varna'].map((town) => PDFHexString.fromText(town))];
test.each<[string, Record<string, unknown>, boolean]>([
  ['a text', { FT: 'Tx', V: text }, true],
  ['one of the choices behind an arrow', { FT: 'Ch', Ff: 1 << 17, Opt: towns, V: towns[1] }, true],
  ['one of the choices in a list', { FT: 'Ch', Opt: towns, V: towns[1] }, true],
  ['a text that is hidden from everybody', { FT: 'Tx', V: text, F: 2 }, false],
  ['nothing', { FT: 'Tx' }, false],
])('what is filled in a field is seen although the file has no drawing of it: %s', async (_, says, isSeen) => {
  const doc = await withField(() => says);
  expect(await drawn(doc)).toMatchObject({ whole: true, isEmpty: !isSeen });
  // The tool shows the fields itself.
  expect(await drawn(doc, { annotationMode: AnnotationMode.ENABLE_FORMS })).toMatchObject({ whole: true, isEmpty: true });
});

/** A document with a page that is drawn in many steps, however fast the computer is: on this clock time flies. */
async function manySteps(): Promise<PDFDocument> {
  let time = 0;
  const look = () => (time += 50);
  vi.spyOn(Date, 'now').mockImplementation(look);
  vi.spyOn(performance, 'now').mockImplementation(look);
  const doc = await PDFDocument.create();
  doc.addPage([100, 100]).node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream('0 0 m 9 9 l S '.repeat(1000))));
  return doc;
}

/** Gives what a page has in a browser: a tab, and a screen that is asked for the next frame. What this returns hides the tab or shows it again. */
function openTab(requestAnimationFrame: (show: () => void) => void): (hidden: boolean) => void {
  const tab = Object.assign(new EventTarget(), { hidden: false });
  for (const [name, value] of Object.entries({ window: globalThis, document: tab, requestAnimationFrame })) vi.stubGlobal(name, value);
  return (hidden) => {
    tab.hidden = hidden;
    tab.dispatchEvent(new Event('visibilitychange'));
  };
}

test('in a tab that nobody looks at a page is drawn without frames and timers, and a click gets its turn', async () => {
  const hide = openTab(() => {
    throw new Error('This frame never comes');
  });
  hide(true);
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  let clicked = false;
  /** Whether the click had its turn by the time of each step. */
  const byThen: boolean[] = [];
  const { whole } = await drawn(await manySteps(), {
    operationsFilter(step) {
      if (step === 0) setImmediate(() => (clicked = true));
      byThen.push(clicked);
      return true;
    },
  });
  expect(whole).toBe(true);
  expect(byThen[0]).toBe(false);
  expect(byThen.at(-1)).toBe(true);
});

test('pdf.js lets go of a page that was drawn in such a tab, also of one with a field on it', async () => {
  // Nobody hears of a frame that does not come.
  openTab(() => {})(true);
  const { page } = await drawn(await withField(({ context }) => {
    const look = context.stream('0 0 50 50 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100] });
    return { FT: 'Tx', AP: { N: context.register(look) } };
  }));
  // It keeps what it has unpacked for a page until every drawing of that is over, also the one that only reads the page to its end.
  await vi.waitFor(() => expect(page.cleanup()).toBe(true));
});

test('a page goes on being drawn when its tab is hidden in the middle, and with the frames of the screen when it is back', async () => {
  let frames = 0;
  const hide = openTab((show) => {
    // In place of the third one, the tab is hidden.
    setImmediate(++frames === 3 ? () => hide(true) : show);
  });
  let untilBack = 0;
  const { whole } = await drawn(await manySteps(), {
    operationsFilter(step) {
      if (step === 500) {
        untilBack = frames;
        hide(false);
      }
      return true;
    },
  });
  expect(whole).toBe(true);
  expect(untilBack).toBe(3);
  expect(frames).toBeGreaterThan(3);
});
