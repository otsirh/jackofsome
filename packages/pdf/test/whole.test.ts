import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
import { getDocument, PDFWorker, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import './ownWorker.ts';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { rawPdf, stream, type Stream } from '../../e2e/src/samples/rawPdf.ts';
import { lyingOn, tellValues } from '../src/lying.ts';
import type { OpenDocument } from '../src/open.ts';
import { isReadWhole, listen, LOST, watch, WORDS } from '../src/whole.ts';
import { inBrotli } from './inBrotli.ts';

const FLATE = '/Filter /FlateDecode';
const IMAGE = '/Type /XObject /Subtype /Image /Width 8 /Height 8';
const GRAY = `${IMAGE} /ColorSpace /DeviceGray /BitsPerComponent 8`;
const DRAWING = '/Type /XObject /Subtype /Form /BBox [0 0 50 50]';
const FILL = '0 0 50 50 re f';

const packed = (text: string, says = '') => stream(new Uint8Array(deflateSync(text)), `${says} ${FLATE}`);
/** The first two bytes say how it is packed. */
const spoiled = (text: string, says = '') => ({ dictionary: `${says} ${FLATE}`, body: packed(text).body.fill(0, 0, 1) });
const half = ({ dictionary, body }: Stream) => ({ dictionary, body: body.subarray(0, body.length >> 1) });
/** Of Brotli pdf.js shows all or nothing. */
const halfBrotli = (body: string | Uint8Array, says = '') => half(inBrotli(stream(body, says)));
const lines = Array.from({ length: 50 }, (_, line) => `BT /Sound 9 Tf 10 ${line * 4} Td (Line ${line ** 3}) Tj ET\n`).join('');

type Objects = Record<number, string | Stream>;
const drawnLetters = (letters: string) => `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 50 50] /FontMatrix [0.02 0 0 0.02 0 0] /FirstChar 97 /LastChar 98 /Widths [50 50] /Encoding << /Differences [97 /a /b] >> /CharProcs << ${letters} >> /Resources << >> >>`;
const withFile = (kind: string, file: string): Objects => ({
  10: `<< /Type /Font /Subtype /${kind} /BaseFont /Any /FirstChar 97 /LastChar 98 /Widths [600 600] /FontDescriptor 11 0 R >>`,
  11: `<< /Type /FontDescriptor /FontName /Any /Flags 32 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /${file} 12 0 R >>`,
});
const WRITE = 'BT /Odd 20 Tf 10 10 Td (ab) Tj ET';
const PAINT = '/Pattern cs /Odd scn 0 0 100 100 re f';

/** Pages that draw this, each of them. Whatever is odd is object 10, and it is called /Odd. */
const file = (draws: (string | Stream)[], objects: Objects = {}, more = '') => rawPdf('odd.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: `<< /Type /Pages /Kids [${draws.map((_, index) => `${20 + 2 * index} 0 R`).join(' ')}] /Count ${draws.length} >>`,
  3: '<< /Font << /Sound 4 0 R /Odd 10 0 R >> /XObject << /Odd 10 0 R >> /Pattern << /Odd 10 0 R >> /Shading << /Odd 10 0 R >> /ColorSpace << /Odd 10 0 R >> >>',
  4: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  10: 'null',
  ...Object.fromEntries(draws.flatMap((draw, index) => [
    [20 + 2 * index, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources 3 0 R /Contents ${21 + 2 * index} 0 R ${more} >>`],
    [21 + 2 * index, typeof draw === 'string' ? stream(draw) : draw],
  ])),
  ...objects,
}).bytes;

/** What stands for the workers here. All of them have the same console. */
const ports = new Set<Worker>();
beforeEach(() => {
  for (const level of ['warn', 'info'] as const) vi.spyOn(console, level).mockImplementation((message) => {
    if (LOST.test(String(message))) ports.forEach((port) => port.postMessage({ lost: true }));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  ports.clear();
});

/** As `openDocument` does it where there are workers. */
async function open(bytes: Uint8Array): Promise<Pick<OpenDocument, 'doc' | 'heard' | 'close'>> {
  const worker = PDFWorker.create({ verbosity: VerbosityLevel.INFOS });
  await worker.promise;
  const { port } = worker;
  ports.add(port);
  const heard = listen(port);
  const folder = (name: string) => `${process.cwd()}/node_modules/pdfjs-dist/${name}/`;
  const task = getDocument({ data: bytes.slice(), worker, standardFontDataUrl: folder('standard_fonts'), wasmUrl: folder('wasm') });
  const close = () => {
    ports.delete(port);
    void task.destroy();
  };
  return { doc: await task.promise, heard, close };
}

/** Of every page, whether pdf.js has left nothing out of it. */
async function whole(bytes: Uint8Array): Promise<boolean[]> {
  const opened = await open(bytes);
  const unwatch = watch(opened, () => open(bytes));
  const pages = await Promise.all(Array.from({ length: opened.doc.numPages }, (_, index) => opened.doc.getPage(index + 1)));
  // As in a tool that shows them, they are all read at the same time.
  await Promise.all(pages.map((page) => lyingOn(page).then((notes) => page.getOperatorList({ annotationMode: tellValues(page, notes) })).catch(() => {})));
  // Whoever draws a page waits for its pictures too.
  await vi.waitFor(() => expect(opened.heard).toContain('loss'), { timeout: 300 }).catch(() => {});
  const answers = await Promise.all(pages.map((page) => isReadWhole(page)));
  unwatch();
  opened.close();
  return answers;
}

test.each<[string, string | Stream, Objects?, string?]>([
  ['what it draws, whose first byte is wrong', spoiled(lines)],
  ['what it draws, cut in half', half(packed(lines))],
  ['what it draws, which is in Brotli, and cut in half', halfBrotli(lines)],
  ['a part of what it draws, which is in Brotli, and cut in half', FILL, { 10: halfBrotli(FILL) }, '/Contents [21 0 R 10 0 R]'],
  ['what it draws, packed in a way that nobody knows', stream(FILL, '/Filter /Strange')],
  ['what it draws, packed, and nothing says so', stream(packed(lines).body)],
  ['a command without all of its numbers', `5 5 re f ${FILL}`],
  ['a command that nobody knows', `strange ${FILL}`],
  ['a command with a dictionary in place of a number', `1 0 0 1 << /A 1 >> 0 cm ${FILL}`],
  ['a text that never ends', `BT /Sound 9 Tf (Line Tj ET ${FILL}`],
  ['a text without a font', 'BT 10 10 Td (Line) Tj ET'],
  ['a pattern that is not there, and all that comes after it', `${PAINT} ${FILL}`, { 3: '<< /Pattern << >> >>' }],
  ['a pattern without a frame', PAINT, { 10: stream(FILL, '/PatternType 1 /PaintType 1 /TilingType 1 /XStep 50 /YStep 50 /Resources << >>') }],
  ['colours that run into one another in a way that nobody knows', '/Odd sh', { 10: '<< /ShadingType 99 /ColorSpace /DeviceGray >>' }],
  ['a colour for a press that cannot be reckoned', `/Odd cs 1 scn ${FILL}`, { 10: '[/Separation /Ink /DeviceGray 5]' }],
  ['a drawing in it whose first byte is wrong', '/Odd Do', { 10: spoiled(FILL, DRAWING) }],
  ['a drawing in it, in Brotli, and cut in half', '/Odd Do', { 10: halfBrotli(FILL, DRAWING) }],
  ['a picture in Brotli, cut in half', '/Odd Do', { 10: halfBrotli(new Uint8Array(64).map((_, at) => at * at), GRAY) }],
  ['a picture in Brotli, cut in half, the rows of which were changed', '/Odd Do', { 10: halfBrotli(new Uint8Array(72).map((_, at) => at * at), `${GRAY} /DecodeParms << /Predictor 15 /Columns 8 >>`) }],
  ['a picture in Brotli, the rows of which were changed in a way that nobody knows', '/Odd Do', { 10: inBrotli(stream(new Uint8Array(64), `${GRAY} /DecodeParms << /Predictor 7 >>`)) }],
  ['a stencil in Brotli, cut in half', '/Odd Do', { 10: halfBrotli('stencils', `${IMAGE} /ImageMask true`) }],
  ['what is to be seen of a picture, in Brotli, and cut in half', '/Odd Do', { 10: stream(new Uint8Array(64), `${GRAY} /SMask 11 0 R`), 11: halfBrotli(new Uint8Array(64).map((_, at) => at * at), GRAY) }],
  ['a drawing in it that contains itself', '/Odd Do', { 10: stream(`${FILL} /Odd Do`, `${DRAWING} /Resources << /XObject << /Odd 10 0 R >> >>`) }],
  ['a photo', '/Odd Do', { 10: stream(new Uint8Array(64).fill(9), `${GRAY} /Filter /DCTDecode`) }],
  ['a scan', '/Odd Do', { 10: stream(new Uint8Array(64).fill(9), `${GRAY} /Filter /JPXDecode`) }],
  ['a stencil', '/Odd Do', { 10: stream(new Uint8Array(64).fill(9), `${IMAGE} /ImageMask true /Filter /JPXDecode`) }],
  ['a stencil whose first byte is wrong', '/Odd Do', { 10: spoiled('stencils', `${IMAGE} /ImageMask true`) }],
  ['a picture that does not say how large it is', '/Odd Do', { 10: stream(new Uint8Array(64), '/Type /XObject /Subtype /Image /ColorSpace /DeviceGray /BitsPerComponent 8') }],
  ['a small picture written among the commands', `BI /W 8 /H 8 /CS /G /BPC 8 /F /DCT ID ${'?'.repeat(64)} EI ${FILL}`],
  ['a small picture there that has no end', `BI /W 8 /H 8 /CS /G /BPC 8 ID ${'?'.repeat(64)} ${FILL}`],
  ['a font that is not there', WRITE, { 10: '<< /Type /Font /Subtype /Type0 /BaseFont /Any /Encoding /Identity-H >>' }],
  ['the right letters, because the file of the font cannot be read and another one stands in for it', WRITE, { ...withFile('TrueType', 'FontFile2'), 12: ')' }],
  ['a font whose file is none', WRITE, { ...withFile('TrueType', 'FontFile2'), 12: stream('nonsense'.repeat(20)) }],
  ['a font whose file is in Brotli, and cut in half', WRITE, { ...withFile('TrueType', 'FontFile2'), 12: halfBrotli('nonsense'.repeat(20)) }],
  ['a font of an older kind whose file is none', WRITE, { ...withFile('Type1', 'FontFile'), 12: stream('%!PS-AdobeFont nonsense'.repeat(20), '/Length1 20 /Length2 20 /Length3 0') }],
  ['a letter that is a drawing, and is not there', WRITE, { 10: drawnLetters('/a 11 0 R /b 44 0 R'), 11: stream(`50 0 d0 ${FILL}`) }],
  ['a letter that is a drawing, and has a wrong first byte', WRITE, { 10: drawnLetters('/a 11 0 R /b 12 0 R'), 11: stream(`50 0 d0 ${FILL}`), 12: spoiled(`50 0 d0 ${FILL}`) }],
  ['a stamp whose first byte is wrong', FILL, { 10: '<< /Type /Annot /Subtype /Stamp /Rect [0 0 50 50] /F 4 /AP << /N 11 0 R >> >>', 11: spoiled(FILL, DRAWING) }, '/Annots [10 0 R]'],
  ['what is filled in a field, which the file leaves to the reader to draw, but not with this font', FILL, {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R] /DR << /Font << /Odd 11 0 R >> >> >> >>',
    10: '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (Maria) /Rect [10 10 200 40] /DA (/Odd 12 Tf 0 g) >>',
    11: '<< /Type /Font /Subtype /Type0 /BaseFont /Any /Encoding /Identity-H >>',
  }, '/Annots [10 0 R]'],
  ['a stamp that cannot be read', FILL, { 10: '<< /Type /Annot /Subtype /Stamp /Rect [0 0 50 50] /F 4 /AP << /N 11 0 R >> >>', 11: stream(FILL, `${DRAWING} /Resources 5`) }, '/Annots [10 0 R]'],
])('a page is not whole without %s', async (_, draws, objects, more) => {
  // What lies on a page is on all of them.
  if (more) return expect(await whole(file([draws], objects, more))).toEqual([false]);
  // The page before it has only the same things at hand, and the one after it draws them once more.
  expect(await whole(file([FILL, draws, draws], objects))).toEqual([true, false, false]);
});

test('of a sound page nothing is missed, whatever pdf.js remarks on', async () => {
  const letters = { 10: drawnLetters('/a 11 0 R /b 12 0 R'), 11: stream(`50 0 d0 ${FILL}`), 12: packed(`50 0 d0 ${FILL}`) };
  expect(await whole(file([packed(lines), `${WRITE} ${FILL}`, 'Q Q 0 0 0 0 0 0 rg /Nothing gs', ''], letters))).toEqual([true, true, true, true]);
  expect(await whole(file(['/Odd Do', '/Odd Do'], { 10: stream(new Uint8Array(64), GRAY) }))).toEqual([true, true]);
  // It has a word for these, and draws them all the same.
  const { body } = packed(lines);
  expect(await whole(file([stream(body.subarray(0, -4), FLATE), stream(new Uint8Array([...body, 10, 13]), FLATE)]))).toEqual([true, true]);
  expect(await whole(file([WRITE], { 10: 'null' }))).toEqual([true]);
  for (const none of [stream(''), '5']) expect(await whole(file([WRITE], { ...withFile('TrueType', 'FontFile2'), 12: none }))).toEqual([true]);
});

test('a document is opened once more only when something has been left out of it, and that is given up with it', async () => {
  const bytes = file([FILL, spoiled(lines)]);
  const opened = await open(bytes);
  const reopen = vi.fn((_givenUp: AbortSignal) => open(bytes));
  const unwatch = watch(opened, reopen);
  const isWhole = async (number: number) => {
    const page = await opened.doc.getPage(number);
    await page.getOperatorList();
    return isReadWhole(page);
  };
  expect(await isWhole(1)).toBe(true);
  expect(reopen).not.toHaveBeenCalled();
  expect(await isWhole(2)).toBe(false);
  expect(await isWhole(2)).toBe(false);
  expect(reopen).toHaveBeenCalledOnce();

  const [givenUp] = reopen.mock.calls[0]!;
  expect(givenUp.aborted).toBe(false);
  unwatch();
  expect(givenUp.aborted).toBe(true);
  opened.close();
});

test('one more copy is enough for all the pages up to the first that is not whole', async () => {
  // Every page has the damaged stencil at hand, and only the fourth draws it.
  const bytes = file([FILL, FILL, FILL, '/Odd Do', FILL, FILL], { 10: spoiled('stencils', `${IMAGE} /ImageMask true`) });
  const opened = await open(bytes);
  const reopen = vi.fn(() => open(bytes));
  const unwatch = watch(opened, reopen);
  const pages = await Promise.all(Array.from({ length: 6 }, (_, index) => opened.doc.getPage(index + 1)));
  for (const page of pages) await page.getOperatorList();
  expect(await Promise.all(pages.map((page) => isReadWhole(page)))).toEqual([true, true, true, false, true, true]);
  expect(reopen).toHaveBeenCalledTimes(2);
  unwatch();
  opened.close();
});

test('each of its words is still one of pdf.js', () => {
  const source = readFileSync(createRequire(import.meta.url).resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'), 'utf8');
  // These it puts together, and there is a page for each above.
  expect(WORDS.filter((word) => !source.includes(word))).toEqual(['Skipping command ', 'font file: "(?!FormatError: FontFile )']);
});
