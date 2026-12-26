import { deflateSync } from 'node:zlib';
import { expect, rawPages, rawPdf, readPdf, stream, test } from '@jackofsome/e2e';

const [WIDTH, HEIGHT] = [240, 160];
/** Squares of a flat colour, as in a chart. Not packed they take a lot of room, and packed next to none. */
const squares = Uint8Array.from({ length: WIDTH * HEIGHT * 3 }, (_, at) => {
  const [x, y] = [Math.floor(at / 3) % WIDTH, Math.floor(at / 3 / WIDTH)];
  return [x - (x % 40), y - (y % 40), 200][at % 3]!;
});
/** The same as a PNG keeps it: in front of each row stands how it was guessed, here from the pixel to the left. */
const guessed = Uint8Array.from({ length: (WIDTH * 3 + 1) * HEIGHT }, (_, at) => {
  const [row, x] = [Math.floor(at / (WIDTH * 3 + 1)), (at % (WIDTH * 3 + 1)) - 1];
  return x < 0 ? 1 : squares[row * WIDTH * 3 + x]! - (x < 3 ? 0 : squares[row * WIDTH * 3 + x - 3]!);
});
const picture = `/Type /XObject /Subtype /Image /Width ${WIDTH} /Height ${HEIGHT} /ColorSpace /DeviceRGB /BitsPerComponent 8`;

test('a file that is only packed loosely gets under the limit, and stays the same to the last pixel', async ({ page, site, looks }) => {
  const lines = Array.from({ length: 60 }, (_, line) => `BT /F1 9 Tf 1 0 0 1 60 ${780 - line * 9} Tm (Item ${line + 1}: ${line * 37} pieces of 12.50, delivered on the ${(line % 28) + 1}th) Tj ET`);
  const original = rawPdf('loose.pdf', {
    ...rawPages(['']),
    3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Haste 6 0 R /Letters 7 0 R >> >>',
    5: stream([...lines, 'q 240 0 0 160 60 60 cm /Haste Do Q', 'q 240 0 0 160 310 60 cm /Letters Do Q'].join('\n')),
    6: stream(deflateSync(guessed, { level: 0 }), `${picture} /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /Columns ${WIDTH} >>`),
    7: stream(`${Buffer.from(squares).toString('hex')}>`, `${picture} /Filter /ASCIIHexDecode`),
  });
  expect(original.bytes.length).toBeGreaterThan(300_000);

  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"10","unit":"kb"}' } });
  await site.drop(original);
  await expect(page.getByText('Nothing was lost: the file was only packed more tightly.')).toBeVisible();
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.bytes.length).toBeLessThanOrEqual(10_000);

  const texts = async (file: typeof original) => (await readPdf(file)).pages.map(({ text }) => text);
  expect(await texts(saved)).toEqual(await texts(original));
  expect((await texts(saved))[0]).toContain('Item 60: 2183 pieces');
  expect(await looks.pdf(saved)).toLookLike(await looks.pdf(original), { within: 0 });
});
