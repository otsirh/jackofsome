import { deflateSync } from 'node:zlib';
import { expect, jpeg, rawPages, rawPdf, readPdf, stream, test, type Look, type TestFile } from '@jackofsome/e2e';

const NAME = 'Maria Petrova';

/** As high as three pages, and a little darker with every row. The name is among its pixels, which are as gray as the numbers of its letters. */
const [WIDTH, HEIGHT] = [120, 510];
const pixels = Buffer.from(Array.from({ length: WIDTH * HEIGHT }, (_, index) => 250 - Math.floor(index / WIDTH / 3)));
pixels.write(NAME, 250 * WIDTH + 40, 'latin1');
/** Packed as in a PNG: in front of each row there is a byte that says how it is stored. */
const rows = Buffer.concat(Array.from({ length: HEIGHT }, (_, row) => [Buffer.of(0), pixels.subarray(row * WIDTH, (row + 1) * WIDTH)]).flat());

/** Many websites save a page like this: as one tall picture, moved up on every page of the PDF. */
const receiptOf = (bytes: Uint8Array, entries: string) => rawPdf('receipt.pdf', {
  ...rawPages(['', '', '', 'Terms']),
  3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Whole 12 0 R >> >>',
  ...Object.fromEntries([0, 1, 2].map((index) => [5 + 2 * index, stream(`q 595 0 0 ${3 * 842} 0 ${842 * (index - 2)} cm /Whole Do Q`)])),
  12: stream(bytes, `/Type /XObject /Subtype /Image /Width ${WIDTH} /Height ${HEIGHT} /BitsPerComponent 8 ${entries}`),
});
const receipt = receiptOf(deflateSync(rows), `/ColorSpace /DeviceGray /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 1 /BitsPerComponent 8 /Columns ${WIDTH} >>`);

test('of a picture that goes on from page to page, the part on a deleted page is not in the new file', async ({ page, site, looks }) => {
  expect(receipt).toHold(NAME);
  await site.open('/pdf-pages');
  await site.drop(receipt);
  await page.getByRole('button', { name: 'Delete: Page 2' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  expect(saved).not.toHold(NAME);
  // Nothing changes on the other pages, down to the last pixel.
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', '', 'Terms']);
  for (const [number, before] of [[1, 1], [2, 3]] as const) {
    expect(await looks.pdf(saved, { page: number })).toLookLike(await looks.pdf(receipt, { page: before }), { within: 0 });
  }
});

/** Each page has a color of its own, and on the second one there is a stamp. */
const photo = jpeg('receipt.jpg', WIDTH, HEIGHT, (x, y) => (x > 30 && x < 90 && y > 230 && y < 270 ? '#e04030' : ['#c0e0c0', '#e0e0a0', '#c0c0f0'][Math.floor((3 * y) / HEIGHT)]!));
/** The JPEG in a file that has only one. What follows it there is no matter: a browser stops at its end. */
const jpegIn = ({ bytes }: TestFile): Pick<TestFile, 'bytes'> => {
  const file = Buffer.from(bytes);
  return { bytes: file.subarray(file.indexOf('ffd8ff', file.indexOf('/DCTDecode'), 'hex')) };
};

test('a JPEG is not packed anew for that, so what is still seen of it stays as sharp as it was', async ({ page, site, looks }) => {
  const [stamp, first, last] = ['#e04030', '#c0e0c0', '#c0c0f0'];
  const photographed = receiptOf(photo.bytes, '/ColorSpace /DeviceRGB /Filter /DCTDecode');
  expect((await looks.picture(jpegIn(photographed))).find(stamp)).not.toBeNull();
  await site.open('/pdf-pages');
  await site.drop(photographed);
  await page.getByRole('button', { name: 'Delete: Page 2' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  const left = await looks.picture(jpegIn(saved));
  expect([stamp, first, last].map((color) => left.find(color) !== null)).toEqual([false, true, true]);
  for (const [number, before] of [[1, 1], [2, 3]] as const) {
    expect(await looks.pdf(saved, { page: number })).toLookLike(await looks.pdf(photographed, { page: before }), { within: 0 });
  }
});

/** A double page that a program has cut in two. Each half has all that was on it, and shows one side. On the first there is also a stamp. */
const half = (left: number, notes = '') => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190 842] /CropBox [${left} 0 ${left + 595} 842] /Resources 3 0 R /Contents 5 0 R /Annots [${notes}] >>`;
const spread = rawPdf('spread.pdf', {
  ...rawPages(['', '', 'Terms']),
  4: half(0, '10 0 R'),
  5: stream(`BT /F1 20 Tf 60 742 Td (Price list) Tj 595 0 Td (${NAME}) Tj ET`),
  6: half(595),
  10: '<< /Type /Annot /Subtype /Stamp /Rect [380 100 500 180] /F 4 /AP << /N 11 0 R >> >>',
  11: stream('0.88 0.25 0.19 rg 0 0 120 80 re f', '/Type /XObject /Subtype /Form /BBox [0 0 120 80]'),
});

test('if a page still carries a part of a deleted one, the person is asked before the file is handed over', async ({ page, site, looks }) => {
  expect(spread).toHold(NAME);
  await site.open('/pdf-pages');
  await site.drop(spread);
  await page.getByRole('button', { name: 'Move later: Page 1' }).click();
  await page.getByRole('button', { name: 'Delete: Page 1' }).click();
  // A file that nobody waits for here would fail the test.
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expect(page.getByRole('alert')).toContainText('Page 1 still holds a part of a deleted page.');
  await site.expectAccessible();

  const asItIs = await site.download(page.getByRole('button', { name: 'Download as it is' }));
  expect(asItIs).toHold(NAME);
  expect((await readPdf(asItIs)).pages.map(({ text }) => text)).toEqual(['Price list', 'Terms']);

  // This time without a mouse. The button goes away with the question, and the keyboard is back where it came from.
  await site.tabTo(page.getByRole('button', { name: 'Save as a picture' }));
  const saved = await site.download(() => page.keyboard.press('Enter'));
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Download PDF' })).toBeFocused();
  expect(saved).not.toHold(NAME);
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', 'Terms']);
  // It looks the same, with the stamp. Only the edges are a little softer.
  const [now, before] = [await looks.pdf(saved), await looks.pdf(spread)];
  for (const [color, within] of [['#000000', 100], ['#e04030', 20]] as const) expect(now.find(color, within)).toBeNear(before.find(color, within)!, 2);
});

test('on a slow computer too the keyboard is back where it came from when the question has gone', async ({ page, site }) => {
  // There everything takes React so long that it lets the browser go on in between, and what it still has to do comes late.
  await page.addInitScript(() => {
    const { postMessage } = MessagePort.prototype;
    MessagePort.prototype.postMessage = function (message: unknown) {
      setTimeout(() => postMessage.call(this, message), 100);
    };
    const now = performance.now.bind(performance);
    let lost = 0;
    performance.now = () => now() + (lost += 10);
  });
  await site.open('/pdf-pages');
  await site.drop(spread);
  await page.getByRole('button', { name: 'Move later: Page 1' }).click();
  await page.getByRole('button', { name: 'Delete: Page 1' }).click();
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await site.tabTo(page.getByRole('button', { name: 'Save as a picture' }));
  await site.download(() => page.keyboard.press('Enter'));
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Download PDF' })).toBeFocused();
});

test('a page that becomes a picture, or is shown as one, has letters with gray edges', async ({ page, site, looks }) => {
  await site.open('/pdf-pages');
  await site.drop(spread);
  // For the dots of their own screens, Linux and Windows draw them with coloured ones, and there nowhere else than here is it seen.
  const small = await looks.drawnOn(page.getByRole('listitem').first().locator('canvas'));
  const above = (look: Look) => look.part({ x: 0, y: 0, width: look.width, height: Math.floor(look.height / 2) });
  expect.soft(above(small).farFromGray(), 'in the list').toBeLessThan(8);
  expect.soft(above(small).find('#000000', 160), 'letters in the list').not.toBeNull();

  await page.getByRole('button', { name: 'Delete: Page 2' }).click();
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const picture = await looks.picture(jpegIn(await site.download(page.getByRole('button', { name: 'Save as a picture' }))));
  expect(above(picture).farFromGray(), 'in the file').toBeLessThan(8);
  expect(above(picture).find('#000000', 60), 'letters in the file').not.toBeNull();
});

test('the question is over once the pages are others', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(spread);
  await page.getByRole('button', { name: 'Delete: Page 2' }).click();
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expect(page.getByRole('alert')).toContainText('Page 1 still holds a part of a deleted page.');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages).toHaveLength(3);
});
