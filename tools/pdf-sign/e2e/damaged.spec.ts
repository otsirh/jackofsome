import { expect, loseFiles, rawPages, rawPdf, readPdf, test } from '@jackofsome/e2e';

test('what is written on a page stays on that page, also if the file does not say that it is one', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(rawPdf('damaged.pdf', {
    ...rawPages(['First', 'Second', 'Third']),
    6: '<< /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents 7 0 R >>',
  }));
  await site.clickAt(page.getByRole('region', { name: 'Page 2' }), [120, 300], 595);
  await page.keyboard.type('Signed');
  await page.keyboard.press('Escape');
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages.map(({ items }) => items.map(({ text }) => text))).toEqual([['First'], ['Second', 'Signed'], ['Third']]);
});

test('a file that cannot be saved is turned down when it is opened, and not after the work on it', async ({ page, site }) => {
  site.expectError(/Nobody can tell what this is/);
  await site.open('/pdf-sign');
  // There is a small picture where a value belongs. The page is shown all the same, but nobody can tell what to write there.
  await site.drop(rawPdf('damaged.pdf', {
    ...rawPages(['Contract']),
    3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /Odd BI /W 1 /H 1 /BPC 8 /CS /G ID x EI >>',
  }));
  await expect(page.getByRole('alert')).toContainText('If it opens in another program, print it to PDF from there');
});

test('a file is not called damaged because the part of the site that would find that out has not come', async ({ page, site, browserName }) => {
  if (browserName === 'chromium') site.expectError(/^console\.error: Failed to load resource/);
  await site.open('/pdf-sign');
  const bringBack = await loseFiles(page, /\/assets\/write-/, 'no answer');
  await site.drop(rawPdf('contract.pdf', rawPages(['Contract'])));
  await expect(page.getByRole('alert')).toHaveText('Part of the site did not load. Check the connection and try again.');
  bringBack();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('region', { name: 'Page 1' })).toBeVisible();
});
