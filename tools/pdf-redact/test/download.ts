import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { vi } from 'vitest';
import type { Box, Rect } from '../src/boxes.ts';
import { openPdf } from '../src/open.ts';
import { coverLeftovers, save } from '../src/save.ts';

type Factory = { create: (width: number, height: number) => { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } };

const read = (bytes: Uint8Array) =>
  getDocument({ data: bytes.slice(), verbosity: VerbosityLevel.ERRORS, standardFontDataUrl: `${process.cwd()}/node_modules/pdfjs-dist/standard_fonts/` }).promise;

/** What the tool says of a file with these boxes. `again` is for the same once more, after a press on the button that covers what was found. */
export async function download(bytes: Uint8Array, rects: (Rect & { page?: number })[]) {
  // The canvas that pdf.js brings along for Node, in the place of that of a browser.
  const factory = (await read(bytes)).canvasFactory as Factory;
  const { canvas, context } = factory.create(1, 1);
  vi.stubGlobal('HTMLCanvasElement', canvas.constructor);
  vi.stubGlobal('CanvasRenderingContext2D', context.constructor);
  vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/', documentElement: { lang: 'en' }, createElement: () => factory.create(1, 1).canvas });
  const pdf = await openPdf(new File([new Uint8Array(bytes)], 'contract.pdf', { type: 'application/pdf' }));
  const byHand = rects.map((rect, index): Box => ({ page: 0, ...rect, id: `by hand ${index}` }));
  const make = (boxes: Box[]) => save(pdf, boxes, new Set(), () => {}, new AbortController().signal);
  const saved = await make(byHand);
  const again = async () => {
    const { missingFrom } = await coverLeftovers(pdf, saved.leftovers, byHand, () => {}, saved.exposed.flatMap(({ boxes }) => boxes));
    return make([...byHand, ...missingFrom(byHand)]);
  };
  return { saved, again };
}

/** The part of a page in which there is anything red to be seen, as boxes count. */
export async function redOn(bytes: Uint8Array, index: number): Promise<Rect | undefined> {
  const doc = await read(bytes);
  const page = await doc.getPage(index + 1);
  const scale = 3;
  const viewport = page.getViewport({ scale });
  const [width, height] = [Math.floor(viewport.width), Math.floor(viewport.height)];
  const { canvas, context } = (doc.canvasFactory as Factory).create(width, height);
  await page.render({ canvas, viewport }).promise;
  const { data } = context.getImageData(0, 0, width, height);
  await doc.loadingTask.destroy();
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let at = 0; at < data.length; at += 4) {
    if (data[at]! - data[at + 1]! <= 40) continue;
    const [x, y] = [(at / 4) % width, Math.floor(at / 4 / width)];
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
  }
  return right > 0 ? { x: left / scale, y: top / scale, width: (right - left) / scale, height: (bottom - top) / scale } : undefined;
}
