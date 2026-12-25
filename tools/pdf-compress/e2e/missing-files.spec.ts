import { expect, grain, jpeg, loseFiles, pdf, test } from '@jackofsome/e2e';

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
