import { expect, holdFiles, loseFiles, pdf, test, type Page } from '@jackofsome/e2e';

const contract = await pdf('contract.pdf', ['Contract']);
/** Only pdf.js itself speaks of this, and only to whoever writes a site with it. */
const PDFJS = 'No "GlobalWorkerOptions.workerSrc" specified.';

/** In every tool that opens PDFs, what is there once the file is open. */
const TOOLS = {
  'pdf-compress': (page: Page) => page.getByText('1 page', { exact: true }),
  'pdf-pages': (page: Page) => page.getByRole('button', { name: 'Page 1. contract.pdf' }),
  'pdf-redact': (page: Page) => page.getByRole('region', { name: 'Page 1' }),
  'pdf-sign': (page: Page) => page.getByRole('region', { name: 'Page 1' }),
};

for (const [tool, opened] of Object.entries(TOOLS)) {
  test(`${tool}: the first screen does not wait for pdf.js, and a file that comes before it opens once it is here`, async ({ page, site }) => {
    const pdfjs = await holdFiles(page, /\/assets\/.*\.js$/, PDFJS);
    await site.open(`/${tool}`);
    // It is asked for although there is no file yet.
    await expect.poll(() => pdfjs.asked.length).toBe(1);

    await site.drop(contract);
    await expect(page.getByText('Opening…')).toBeVisible();
    pdfjs.letGo();
    await expect(opened(page)).toBeVisible();
    await expect(page.getByRole('alert')).toBeHidden();
  });
}

test('pdf.js that has not come is missed only once there is a file, which opens at the next try', async ({ page, site }) => {
  // Each browser says it in its own words.
  site.expectError(/Failed to load|\/assets\/pdf-/);
  const message = page.getByRole('alert');
  // Safari takes the page that comes in its place for the script.
  const bringBack = await loseFiles(page, /\/assets\/pdf-.*\.js$/, 'the home page');
  const lost = page.waitForResponse(/\/assets\/pdf-/);
  await site.open('/pdf-sign');
  await lost;
  await expect(message).toHaveCount(0);

  await site.drop(contract);
  await expect(message).toContainText('Part of the site did not load. Check the connection and try again.');
  bringBack();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(TOOLS['pdf-sign'](page)).toBeVisible();
  await expect(message).toHaveCount(0);
});

test('a new version of the site that is there before pdf.js has come is told of once there is a file', async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/assets\/pdf-/);
  await loseFiles(page, /\/assets\/pdf-.*\.js$/, 'a new version');
  await site.open('/pdf-sign');
  await site.drop(contract);
  await expect(page.getByRole('alert')).toContainText('There is a new version of the site. Reload the page to open it.');
  await expect(page.getByRole('button', { name: 'Reload the page' })).toBeVisible();
});
