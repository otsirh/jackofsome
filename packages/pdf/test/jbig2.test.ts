import { drawObject, PDFDocument } from '@cantoo/pdf-lib';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { expect, test } from 'vitest';
import { jbig2 } from '../src/jbig2.ts';
import { TOLD_APART } from '../src/shown.ts';

const SIZES = [[1, 1], [1, 9], [9, 1], [2, 2], [3, 7], [8, 8], [15, 4], [16, 5], [17, 31], [64, 64], [65, 20], [200, 150], [1001, 77]] as const;

let state = 1;
const isOneOf = (many: number) => (state = (state * 48271) % 0x7fffffff) % many === 0;

/** The dots of a picture as they are in a PDF: eight in a byte, each row in bytes of its own, and 0 is black. */
function packed(width: number, height: number, isBlack: (x: number, y: number) => boolean): Uint8Array {
  const inRow = Math.ceil(width / 8);
  const dots = new Uint8Array(inRow * height).fill(0xff);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (isBlack(x, y)) dots[y * inRow + (x >> 3)]! &= ~(0x80 >> (x & 7));
  return dots;
}

/** Where a row does not fill its last byte, the rest of that stands for nothing. */
const rows = (dots: Uint8Array, width: number) =>
  [...Buffer.from(dots).toString('hex').matchAll(new RegExp(`.{${Math.ceil(width / 8) * 2}}`, 'g'))].map(([row]) => BigInt(`0x${row}`) >> BigInt(-width & 7));

test.each<[string, (x: number, y: number) => boolean]>([
  ['white', () => false],
  ['black', () => true],
  ['in no order', () => isOneOf(2)],
  ['almost white', () => isOneOf(40)],
  ['almost black', () => !isOneOf(300)],
  ['rows that are the same', (x, y) => y % 5 < 2 && x % 7 < 3],
  ['one dot black, one white', (x, y) => (x + y) % 2 === 0],
  // By then a black one is as unlikely as it can be. No row is the same as the one above it, because those are left out.
  ['a few dots after thousands of white ones', (x, y) => x === y % 2 || (x === 900 && [30, 33, 37, 42, 48, 55, 63, 72].includes(y))],
])('pdf.js reads every dot of a picture as it was, of any size: %s', async (_, isBlack) => {
  const pictures = SIZES.map(([width, height]) => ({ width, height, dots: packed(width, height, isBlack) }));
  const made = await PDFDocument.create();
  for (const { width, height, dots } of pictures) {
    const page = made.addPage();
    page.pushOperators(drawObject(page.node.newXObject('Scan', made.context.register(made.context.stream(jbig2(dots, width, height), {
      Type: 'XObject', Subtype: 'Image', Width: width, Height: height, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'JBIG2Decode',
    })))));
  }
  const doc = await getDocument({ data: await made.save(), wasmUrl: `${process.cwd()}/node_modules/pdfjs-dist/wasm/`, ...TOLD_APART }).promise;
  for (const [index, { width, height, dots }] of pictures.entries()) {
    const page = await doc.getPage(index + 1);
    const { fnArray, argsArray } = await page.getOperatorList();
    const [name] = argsArray[fnArray.indexOf(OPS.paintImageXObject)] as [string];
    const { data } = await new Promise<{ data: Uint8Array }>((resolve) => page.objs.get(name, resolve));
    expect(rows(data, width), `${width} by ${height}`).toEqual(rows(dots, width));
  }
  await doc.loadingTask.destroy();
});
