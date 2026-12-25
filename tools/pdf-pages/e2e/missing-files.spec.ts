import { expect, outsideFont, pdf, png, rawPages, rawPdf, readPdf, stream, test, type Page } from '@jackofsome/e2e';

/** Its only text is in a font that takes a file of the site. */
const letter = rawPdf('letter.pdf', {
  ...rawPages(['']),
  3: '<< /Font << /F1 6 0 R >> >>',
  5: stream('BT /F1 280 Tf 15 320 Td <738B4F1F> Tj ET'),
  ...outsideFont(6),
});

const tile = (page: Page, number: number) => page.getByRole('button', { name: `Page ${number}. ` });
const offline = (page: Page) => page.getByRole('alert').filter({ hasText: 'There is no connection. We will try again as soon as it is back.' });

test.beforeEach(({ site, browserName }) => {
  // Firefox says nothing of it.
  if (browserName !== 'firefox') site.expectError(/^console\.error: Failed to load resource/);
});

test('a page that lacks something without a connection says so, and is drawn whole once it is back', async ({ page, site, context, looks }) => {
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await expect(tile(page, 1).locator('canvas')).toBeVisible();
  await context.setOffline(true);
  await site.give(letter);
  await expect(tile(page, 2)).toContainText('This page cannot be shown whole yet.');
  await expect(offline(page)).toBeVisible();

  await context.setOffline(false);
  await expect(tile(page, 2).locator('canvas')).toBeVisible();
  await expect(tile(page, 2)).toHaveText('');
  await expect(offline(page)).toBeHidden();
  expect(await looks.screen(tile(page, 2).locator('canvas'))).not.toLookLike('#ffffff');
});

test('a file that waits for the connection does not keep anybody from the pages that are here', async ({ page, site, context }) => {
  const download = page.getByRole('button', { name: 'Download PDF' });
  await site.open('/pdf-pages');
  await site.drop(png('drawing.png', 300, 200));
  await site.download(download);
  await context.setOffline(true);
  await site.give(await pdf('contract.pdf', ['Contract']));
  await expect(offline(page)).toBeVisible();
  expect((await readPdf(await site.download(download))).pages).toHaveLength(1);

  await context.setOffline(false);
  await expect(tile(page, 2)).toHaveAccessibleName('Page 2. contract.pdf');
});
