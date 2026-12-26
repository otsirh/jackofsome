import { expect, grain, jpeg, loseFiles, pdf, rawPages, rawPdf, stream, test } from '@jackofsome/e2e';
import { encodeJpeg } from '../src/engine/encode.ts';

test('a part of the site that did not come is not taken for a damaged file, and the work goes on once it is here', async ({ page, site, browserName }) => {
  if (browserName === 'chromium') site.expectError(/^console\.error: Failed to load resource/);
  await site.open('/pdf-compress');
  // The part that does the work. A file is opened without it.
  const bringBack = await loseFiles(page, /\/assets\/compress-/, 'no answer');
  await site.drop(await pdf('scan.pdf', [{
    draw: async (paper, { doc }) => paper.drawImage(await doc.embedJpg(jpeg('scan.jpg', 800, 800, grain, { quality: 0.95 }).bytes), { width: 500, height: 500 }),
  }]));
  await page.getByRole('combobox', { name: 'File up to' }).selectOption('kb');
  await page.getByRole('textbox', { name: 'File up to' }).fill('300');
  await expect(page.getByRole('alert')).toHaveText('Part of the site did not load. Check the connection and try again.');

  bringBack();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('1 picture was saved again, smaller.')).toBeVisible();
  await expect(page.getByRole('alert')).toBeHidden();
});

test('what reads photos in inks is fetched only for a file that holds one, and waited for', async ({ page, site, browserName }) => {
  if (browserName === 'chromium') site.expectError(/^console\.error: Failed to load resource/);
  const withPhoto = (space: string, side: number, bytes: Uint8Array) => rawPdf('photo.pdf', {
    ...rawPages(['']),
    3: '<< /XObject << /Photo 6 0 R >> >>',
    5: stream('q 500 0 0 500 40 300 cm /Photo Do Q'),
    6: stream(bytes, `/Type /XObject /Subtype /Image /Width ${side} /Height ${side} /ColorSpace /${space} /BitsPerComponent 8 /Filter /DCTDecode`),
  });
  const noise = new Uint8Array(400 * 400 * 4).map((_, at) => (at * at * 7) % 251);
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"300","unit":"kb"}' } });
  const bringBack = await loseFiles(page, /\/assets\/decode-/, 'no answer');
  await site.drop(withPhoto('DeviceRGB', 800, jpeg('photo.jpg', 800, 800, grain, { quality: 0.95 }).bytes));
  await expect(page.getByText('1 picture was saved again, smaller.')).toBeVisible();

  await site.pick(withPhoto('DeviceCMYK', 400, encodeJpeg(noise, 400, 400, 4, 0.9)), page.getByRole('button', { name: 'Another file' }));
  await expect(page.getByRole('alert')).toHaveText('Part of the site did not load. Check the connection and try again.');
  bringBack();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('1 picture was saved again, smaller.')).toBeVisible();
  await expect(page.getByRole('alert')).toBeHidden();
});
