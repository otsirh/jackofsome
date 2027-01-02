import { randomBytes } from 'node:crypto';
import { expect, rawPages, readPdf, stream, test, unpackPdf, type Look, type TestFile } from '@jackofsome/e2e';
import { brotliPdf, inBrotli } from '../test/inBrotli.ts';

const NAME = 'Maria Petrova';
const RED = '#dc281e';

/**
 * A program of 2026 may write a file like this, and browsers that are only a few years old cannot unpack any of it: what the
 * pages draw, a red picture, the rows of which were changed before, all objects, and the list of contents.
 */
const contract: TestFile = {
  name: 'contract.pdf',
  bytes: brotliPdf({
    ...rawPages([NAME, 'Rent: 500']),
    3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Seal 8 0 R >> >>',
    7: stream('BT /F1 20 Tf 60 742 Td (Rent: 500) Tj ET q 200 0 0 200 100 100 cm /Seal Do Q'),
    8: stream(new Uint8Array(Buffer.alloc(40 * 40 * 3, Uint8Array.of(0xdc, 0x28, 0x1e))), '/Type /XObject /Subtype /Image /Width 40 /Height 40 /ColorSpace /DeviceRGB /BitsPerComponent 8'),
    // Nothing leads to this, so a file can be made smaller by it.
    9: stream(new Uint8Array(randomBytes(20_000))),
  }, { how: (one, columns) => inBrotli(one, one.dictionary.includes('/Image') ? 120 : columns) }),
};
/** In the middle of the picture. */
const sealOn = (look: Look) => look.at(look.width * (200 / 595), look.height * (642 / 842));

test.describe('a file that is packed with Brotli is shown and saved, and the new one has none of it', () => {
  test('signed', async ({ page, site, looks }) => {
    await site.open('/pdf-sign');
    await site.drop(contract);
    await site.clickAt(page.getByRole('region', { name: 'Page 1' }), [120, 300], 595);
    await page.keyboard.type('Signed');
    await page.keyboard.press('Escape');
    const second = page.getByRole('region', { name: 'Page 2' });
    await second.scrollIntoViewIfNeeded();
    await expect.poll(async () => sealOn(await looks.screen(second))).toBe(RED);
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    expect((await readPdf(saved)).pages.map(({ items }) => items.map(({ text }) => text))).toEqual([[NAME, 'Signed'], ['Rent: 500']]);
    expect(sealOn(await looks.pdf(saved, { page: 2 }))).toBe(RED);
    expect(unpackPdf(saved)).not.toMatch(/Brotli/);
  });

  test('with its pages in another order', async ({ page, site, looks }) => {
    await site.open('/pdf-pages');
    await site.drop(contract);
    await page.getByRole('button', { name: 'Move later: Page 1' }).click();
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['Rent: 500', NAME]);
    expect(sealOn(await looks.pdf(saved, { page: 1 }))).toBe(RED);
    expect(unpackPdf(saved)).not.toMatch(/Brotli/);
  });

  test('without the name that is under a box', async ({ page, site, looks }) => {
    await site.open('/pdf-redact');
    await site.drop(contract);
    await site.drag(page.getByRole('region', { name: 'Page 1' }), [50, 78], [300, 108], 595);
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    await expect(page.getByRole('status')).toContainText('Downloaded and checked');
    expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', 'Rent: 500']);
    expect(sealOn(await looks.pdf(saved, { page: 2 }))).toBe(RED);
    expect(unpackPdf(saved)).not.toMatch(/Brotli/);
    expect(saved).not.toHold(NAME);
  });

  test('with a box over the page whose contents are damaged', async ({ page, site }) => {
    const bytes = brotliPdf(rawPages([NAME, 'Rent: 500']), {
      how: (one, columns, number) => (number === 7 ? { ...inBrotli(one), body: inBrotli(one).body.slice(0, -4) } : inBrotli(one, columns)),
    });
    await site.open('/pdf-redact');
    await site.drop({ name: 'damaged.pdf', bytes });
    const second = page.getByRole('region', { name: 'Page 2' });
    await second.scrollIntoViewIfNeeded();
    await site.drag(second, [50, 78], [300, 108], 595);
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual([NAME, '']);
    expect(unpackPdf(saved)).not.toMatch(/Brotli/);
  });

  test('smaller', async ({ page, site, looks }) => {
    await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"10","unit":"kb"}' } });
    await site.drop(contract);
    const saved = await site.download(page.getByRole('button', { name: 'Download' }));
    expect(saved.bytes.length).toBeLessThan(10_000);
    expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual([NAME, 'Rent: 500']);
    expect(sealOn(await looks.pdf(saved, { page: 2 }))).toBe(RED);
    expect(unpackPdf(saved)).not.toMatch(/Brotli/);
  });
});
