import { constants, deflateSync, inflateSync, type ZlibOptions } from 'node:zlib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import './ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';
import { inflate } from '../src/inflate.ts';

const SOME = Buffer.from('A list of contents says where each object is. '.repeat(3) + 'So does this one, for 0123456789 objects.');
/** Always the same, and like nothing that packs well. */
const NOISE = Buffer.from(Array.from({ length: 5000 }, (_, index) => (index * index * 31 + index * 7) >> 5));

const WAYS: [how: string, plain: Buffer, options: ZlibOptions][] = [
  ['with codes of its own', Buffer.concat([SOME, NOISE, SOME]), {}],
  ['with the codes that every reader knows', SOME, { strategy: constants.Z_FIXED }],
  ['without a word that is repeated', SOME, { strategy: constants.Z_HUFFMAN_ONLY }],
  ['not packed at all, but said to be', Buffer.concat(Array(20).fill(NOISE)), { level: 0 }],
  ['one byte a hundred thousand times over', Buffer.alloc(100_000, 7), {}],
  ['with something from as far back as can be', Buffer.concat([SOME, Buffer.alloc(32_768 - SOME.length), SOME]), { level: 9 }],
  ['nothing', Buffer.alloc(0), {}],
];
const packed = (plain: Buffer, options: ZlibOptions = {}) => new Uint8Array(deflateSync(plain, options));

describe('what is packed', () => {
  test.each(WAYS)('%s comes out as it was', (_, plain, options) => {
    expect(Buffer.from(inflate(packed(plain, options))).equals(plain)).toBe(true);
  });

  test.each(WAYS.slice(0, 4))('%s and is cut off comes out as far as it goes', (_, plain, options) => {
    const all = packed(plain, options);
    for (let length = 2; length < all.length; length += Math.ceil(all.length / 300)) {
      const cut = all.subarray(0, length);
      expect(Buffer.from(inflate(cut)).equals(inflateSync(cut, { finishFlush: constants.Z_SYNC_FLUSH })), `${length} bytes`).toBe(true);
    }
  });
});

// A few kilobytes may hold gigabytes, and those would take the browser down.
test('there is no room for a stream without end', () => {
  const [, plain] = WAYS[4]!;
  expect(() => inflate(packed(plain), plain.length / 2)).toThrow('than there is room for');
});

/** What pdf.js unpacks from each of these. It gives out the files that are attached to a document, and those may be packed too. */
async function byPdfjs(files: Uint8Array[]): Promise<Uint8Array[]> {
  const names = files.map((_, index) => `(${String(index).padStart(4, '0')}) ${10 + 2 * index} 0 R`).join(' ');
  const { bytes } = rawPdf('attached.pdf', {
    1: `<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [${names}] >> >> >>`,
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
    ...Object.fromEntries(files.flatMap((file, index) => [
      [10 + 2 * index, `<< /Type /Filespec /F (${index}) /EF << /F ${11 + 2 * index} 0 R >> >>`],
      [11 + 2 * index, stream(file, '/Filter /FlateDecode')],
    ])),
  });
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  return Promise.all(files.map(async (_, index) => (await doc.getAttachmentContent(String(index).padStart(4, '0')))!));
}

// One byte more or less, and every object after it would be another one than the one that was shown.
test.each(WAYS.slice(0, 3))('of what is packed %s and is damaged comes out what pdf.js makes of it, to the byte', async (_, plain, options) => {
  const all = packed(plain, options);
  const files = Array.from({ length: 200 }, (_, index) => {
    const file = all.slice();
    // Mostly at the beginning, where the codes are described, and now and then further on.
    const at = index % 4 ? index % Math.min(all.length, 120) : (index * 37) % all.length;
    file[at] = file[at]! ^ (1 << (index % 8));
    return file;
  });
  const theirs = await byPdfjs(files);
  expect(new Set(theirs.map(({ length }) => length)).size).toBeGreaterThan(20);
  for (const [index, file] of files.entries()) expect(Buffer.from(inflate(file)).equals(theirs[index]!), `file ${index}`).toBe(true);
});
