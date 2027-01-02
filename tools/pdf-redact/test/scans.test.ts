// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { changedPages } from '@jackofsome/pdf/changed';
import fs from 'node:fs/promises';
import { beforeAll, expect, test, vi } from 'vitest';
import { scan, shapes } from '../../../packages/e2e/src/samples/decoded.ts';
import { rawPages, rawPdf, stream, type Stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { loadOriginal, redact } from '../src/engine/redact.ts';
import { openPdf } from '../src/open.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
// What decodes the scans is a file of the site.
const { readFile } = fs;
beforeAll(() => void vi.spyOn(fs, 'readFile').mockImplementation((file, how) =>
  readFile(String(file).replace(/^https:.*\/(?=wasm\/)/, `${process.cwd()}/node_modules/pdfjs-dist/`), how)));

/** The smallest valid JPEG header is enough: only its size is read here. A real picture is drawn in the browser. */
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);

const [A, L] = [[0x18, 0x24, 0x42, 0x42, 0x7e, 0x42, 0x42, 0], [0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 0x7e, 0]];
/** What one or the other person wrote by hand on the first page, in one stroke or in two. */
const SIGNED = [
  [[0x0c, 0x12, 0x24, 0x58, 0xb1, 0x62, 0x44, 0x38]],
  [[0x81, 0x42, 0x3c, 0x18, 0x3c, 0x5a, 0x99, 0x66], [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80]],
];
/** All of it has the same dark gray. */
const PHOTO = new Uint8Array(64 * 64).fill(0x50);

/** Two scanned pages that are made of the same shapes. `more` gives other objects for the second one. */
function scanned(signed = SIGNED[0]!, more: (taken: { shapes: Stream; scan: Stream }) => Record<number, string | Stream> = () => ({})): Uint8Array {
  const count = 2 + signed.length;
  const taken = { shapes: shapes(A, L, ...signed), scan: scan(22, count, [1, 0], [0]) };
  return rawPdf('scans.pdf', {
    ...rawPages(['', '']),
    3: '<< /XObject << /X 20 0 R /Y 21 0 R >> >>', 5: stream('500 0 0 500 40 200 cm /X Do'), 7: stream('0 0.5 0 rg 500 0 0 500 40 200 cm /Y Do'),
    20: scan(22, count, [0, 1], signed.map((_, index) => 2 + index)), 21: taken.scan, 22: taken.shapes, ...more(taken),
  }).bytes;
}

/** The new file with a picture in place of the first page, and whether the others look as they did. */
async function redacted(bytes: Uint8Array): Promise<{ made: Uint8Array; isChanged: boolean }> {
  const opened = await openPdf(new File([new Uint8Array(bytes)], 'scans.pdf', { type: 'application/pdf' }));
  opened.close();
  const { width, height } = opened.pages[0]!;
  const original = await loadOriginal({ ...opened, pages: opened.refs });
  const made = await redact(original, new Map([[0, { width, height, parts: [{ x: 0, y: 0, width, height, bytes: JPEG }] }]]));
  return { made, isChanged: (await changedPages(opened, made, [...opened.pages.keys()].slice(1))).length > 0 };
}

const plain = (body: Uint8Array, says: string) => stream(body, `/Type /XObject /Subtype /Image /Width 64 /Height 64 ${says}`);
const saysOf = ({ dictionary, body }: Stream, from: string | RegExp, to: string) => stream(body, dictionary.replace(from, to));
const GRAY = '/ColorSpace /DeviceGray';

test.each<[string, Parameters<typeof scanned>[1]?]>([
  ['as it is'],
  ['painted in a colour', ({ scan }) => ({ 21: saysOf(scan, GRAY, '/ImageMask true') })],
  ['black and white the other way round', ({ scan }) => ({ 21: saysOf(scan, GRAY, `${GRAY} /Decode [1 0]`) })],
  ['in two colours', ({ scan }) => ({ 21: saysOf(scan, GRAY, '/ColorSpace [/Indexed /DeviceRGB 1 <ff00000000ff>]') })],
  ['without a word about its colours', ({ scan }) => ({ 21: saysOf(scan, `${GRAY} /BitsPerComponent 1`, '') })],
  ['a part of a photo shows through it', ({ scan }) => ({ 21: plain(PHOTO, `${GRAY} /BitsPerComponent 8 /SMask 23 0 R`), 23: scan })],
  ['it cuts a shape out of a photo', ({ scan }) => ({ 21: plain(PHOTO, `${GRAY} /BitsPerComponent 8 /Mask 23 0 R`), 23: saysOf(scan, GRAY, '/ImageMask true') })],
  ['packed twice', ({ scan }) => ({
    21: saysOf(stream(Buffer.from(scan.body).toString('hex'), scan.dictionary), /\/Filter.*/, '/Filter [/ASCIIHexDecode /JBIG2Decode] /DecodeParms [null 23 0 R]'), 23: '<< /JBIG2Globals 22 0 R >>',
  })],
  ['how long everything is stands elsewhere', ({ scan, shapes }) => ({
    21: stream(scan.body, `${scan.dictionary} /Length 23 0 R`), 22: stream(shapes.body, '/Length 24 0 R'), 23: `${scan.body.length}`, 24: `${shapes.body.length}`,
  })],
  ['the file was put together from single pages', ({ scan, shapes }) => ({ 21: saysOf(scan, '22 0 R', '23 0 R'), 23: shapes })],
  ['damaged, so that nothing of it can be seen', ({ scan }) => ({ 21: stream(scan.body.subarray(0, 50), scan.dictionary) })],
  ['empty', ({ scan }) => ({ 21: stream('', scan.dictionary) })],
])('two files that differ only in a signature on the covered page give the same new file, and the scan that stays looks as before: %s', async (_, more) => {
  const [one, other] = await Promise.all(SIGNED.map((signed) => redacted(scanned(signed, more))));
  expect([one!.isChanged, other!.isChanged]).toEqual([false, false]);
  expect(Buffer.compare(one!.made, other!.made)).toBe(0);
});

test('a scan stays as it is if no other page is made of the same shapes', async () => {
  const own = { 21: scan(23, 2, [1, 0]), 23: shapes(L, A) };
  const { made, isChanged } = await redacted(scanned(SIGNED[0], () => own));
  expect(isChanged).toBe(false);
  for (const { body } of Object.values(own)) expect(Buffer.from(made).includes(body)).toBe(true);
  // Those of the other page are gone with it.
  expect(Buffer.from(made).includes(shapes(A, L, ...SIGNED[0]!).body)).toBe(false);
});
