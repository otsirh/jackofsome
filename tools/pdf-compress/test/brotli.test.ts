import '../../../packages/pdf/test/ownWorker.ts';
import { brotliCompressSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { unpackPdf } from '../../../packages/e2e/src/readPdf.ts';
import { rawPages, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { brotliPdf, inBrotli } from '../../../packages/pdf/test/inBrotli.ts';
import { changedDots, FEW, richObjects, show } from '../../../packages/pdf/test/rich.ts';
import { codec, fakeJpeg, noise, run, texts } from './helpers.ts';

/** What nothing in the file leads to. */
const LOST = { 50: stream(noise(20_000)) };

test('a file that is packed with Brotli gets smaller as any other, and then it has none of it', async () => {
  const bytes = brotliPdf({ ...richObjects(), ...LOST });
  const made = await run(bytes, 1, codec().recode);
  expect(made.size).toBeLessThan(bytes.length - 15_000);
  expect(unpackPdf({ bytes: made.file })).not.toMatch(/Brotli/);
  const [before, after] = [(await show(bytes))!, (await show(made.file))!];
  for (const [index, page] of after.pages.entries()) expect([page!.text, changedDots(before.pages[index]!, page!) <= FEW]).toEqual([before.pages[index]!.text, true]);
});

test('a photo that is packed with Brotli once more is stored again', async () => {
  const says = '/Type /XObject /Subtype /Image /Width 1600 /Height 1200 /ColorSpace /DeviceRGB /BitsPerComponent 8';
  const photo = fakeJpeg(1600, 1200, 3, 300_000);
  // As of a real one Brotli makes nothing of it.
  photo.set(noise(photo.length - 1000).map((byte) => byte & 127), 500);
  const bytes = brotliPdf({
    ...rawPages(['Photo']), 3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Im 10 0 R >> >>',
    5: stream('BT /F1 20 Tf 60 742 Td (Photo) Tj ET q 400 0 0 300 60 200 cm /Im Do Q'), 10: stream(photo, says),
  }, { how: (one, columns) => (one.dictionary.includes('/Image') ? { body: brotliCompressSync(one.body), dictionary: `${says} /Filter [/BrotliDecode /DCTDecode]` } : inBrotli(one, columns)) });
  const made = await run(bytes, 100_000, codec().recode);
  expect([made.recoded, made.size < 100_000]).toEqual([1, true]);
  expect(await texts(made.file)).toEqual(['Photo']);
});

test('if the new file would be larger, because nothing else packs as well as Brotli, there is none', async () => {
  // Brotli has a dictionary of its own, with words like these in it.
  const words = Array.from({ length: 6000 }, (_, index) => `(${(index * 7919 % 100_003).toString(36)} the house of the people) Tj`).join(' ');
  const bytes = brotliPdf({ ...rawPages(['First']), 5: stream(`BT /F1 20 Tf 60 742 Td ${words} ET`) });
  const made = await run(bytes, 1, codec().recode);
  expect(made.bytes).toBeNull();
  expect(made.rest).toBeGreaterThan(bytes.length);
});
