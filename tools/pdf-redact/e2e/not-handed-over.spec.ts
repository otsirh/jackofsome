import { expect, rawPages, rawPdf, test, type Page, type Site } from '@jackofsome/e2e';

const contract = rawPdf('contract.pdf', rawPages(['Maria Petrova', 'Signed by Maria Petrova']));
const download = (page: Page) => page.getByRole('button', { name: 'Download PDF' });
/** Covers the name on one of the pages. */
const cover = (page: Page, site: Site, number: number) =>
  site.drag(page.getByRole('region', { name: `Page ${number}`, exact: true }), [55, 78], [310, 108], 595);

/** The next file is not let out, as when there is no room for it. */
async function noRoom(page: Page, site: Site) {
  site.expectError(/^console\.error: Error: No room for a file$/);
  await page.evaluate(() => {
    const { click } = HTMLAnchorElement.prototype;
    HTMLAnchorElement.prototype.click = () => {
      HTMLAnchorElement.prototype.click = click;
      throw new Error('No room for a file');
    };
  });
}

test('a file that could not be handed over is called neither downloaded nor checked', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(contract);
  await cover(page, site, 1);
  await cover(page, site, 2);
  await noRoom(page, site);
  await download(page).click();
  await expect(page.getByRole('alert')).toContainText('The file could not be saved.');
  // There is no new file that anything could be said of.
  await expect(page.getByRole('heading', { name: /checked/i })).toHaveCount(0);

  await site.download(download(page));
  await expect(page.getByRole('status')).toContainText('Downloaded and checked');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('one that is wanted in spite of a warning can be asked for again if it could not be handed over', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(contract);
  await cover(page, site, 1);
  await download(page).click();
  const asItIs = page.getByRole('button', { name: 'Download as it is' });
  await asItIs.waitFor();
  await noRoom(page, site);
  await asItIs.click();
  const failed = page.getByText('The file could not be saved.');
  await expect(failed).toBeVisible();

  await site.download(asItIs);
  await expect(failed).toHaveCount(0);
  await expect(asItIs).toHaveCount(0);
});
