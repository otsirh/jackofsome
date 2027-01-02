import { expect, grain, jpeg, pdf, test } from '@jackofsome/e2e';

test('a limit is read the way it is written in German, with a point between thousands and a comma before the decimals', async ({ page, site }) => {
  const original = await pdf('scan.pdf', [{
    draw: async (sheet, { doc }) => sheet.drawImage(await doc.embedJpg(jpeg('scan.jpg', 560, 560, grain, { quality: 1 }).bytes), { x: 50, y: 300, width: 400, height: 400 }),
  }]);
  // Over 1234.5 kB, and well under the 12,345 that would be read if the comma were left out.
  expect(original.bytes.length).toBeGreaterThan(1_250_000);
  await site.open('/pdf-compress', { lang: 'de' });
  await site.drop(original);
  const limit = page.getByRole('textbox', { name: 'Datei bis' });
  await limit.fill('1.234,5');
  await page.getByRole('combobox', { name: 'Datei bis' }).selectOption('kb');
  await expect(page.getByText('1 Bild wurde neu und kleiner gespeichert.')).toBeVisible();
  await expect(limit).not.toHaveAttribute('aria-invalid');

  const saved = await site.download(page.getByRole('button', { name: 'Herunterladen' }));
  expect(saved.bytes.length).toBeLessThanOrEqual(1_234_500);
  expect(saved.bytes.length).toBeGreaterThan(200_000);
});
