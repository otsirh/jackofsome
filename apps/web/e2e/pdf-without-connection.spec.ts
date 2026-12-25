import { expect, loseFiles, pdf, test, type Page } from '@jackofsome/e2e';

const contract = await pdf('contract.pdf', ['Contract']);

/** In every tool that opens PDFs, what is there once the file is open. */
const TOOLS = {
  'pdf-compress': (page: Page) => page.getByText('1 page', { exact: true }),
  'pdf-pages': (page: Page) => page.getByRole('button', { name: 'Page 1. contract.pdf' }),
  'pdf-redact': (page: Page) => page.getByRole('region', { name: 'Page 1' }),
  'pdf-sign': (page: Page) => page.getByRole('region', { name: 'Page 1' }),
};

for (const [tool, opened] of Object.entries(TOOLS)) {
  test(`${tool}: a file waits for the connection, is not called damaged, and opens once it is back`, async ({ page, site, context, browserName }) => {
    // Firefox says nothing of it.
    if (browserName !== 'firefox') site.expectError(/^console\.error: Failed to load resource/);
    await site.open(`/${tool}`);
    await context.setOffline(true);
    await site.drop(contract);
    await expect(page.getByRole('alert')).toHaveText('There is no connection. We will try again as soon as it is back.');
    await expect(opened(page)).toBeHidden();

    await context.setOffline(false);
    await expect(opened(page)).toBeVisible();
    await expect(page.getByRole('alert')).toBeHidden();
  });
}

test('after a new version of the site, a file asks for the page to be loaded again', async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/(assets\/pdf\.worker|tool-assets\/)/);
  await site.open('/pdf-sign');
  await loseFiles(page, /\/assets\/pdf\.worker|\/tool-assets\//, 'a new version');
  await site.drop(contract);
  await expect(page.getByRole('alert')).toHaveText(
    'There is a new version of the site. Reload the page to open it. If you are working on something, save it before you reload.',
  );
  await expect(page.getByRole('button', { name: 'Reload the page' })).toBeVisible();
});
