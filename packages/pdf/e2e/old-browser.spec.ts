import { ageBrowser, expect, loseFiles, pdf, test } from '@jackofsome/e2e';

test('in an old browser a PDF waits for the stand-ins and opens by itself, and the next one needs no connection', async ({ page, site, browserName }) => {
  if (browserName === 'chromium') site.expectError(/^console\.error: Failed to load resource/);
  const contract = await pdf('contract.pdf', ['Contract']);
  const tile = (number: number) => page.getByRole('button', { name: `Page ${number}. contract.pdf` });
  const message = page.getByRole('alert');
  await ageBrowser(page);
  await page.clock.install();
  await site.open('/pdf-pages');
  // The home page is asked why a file does not come. If it does not answer either, there is no connection.
  const bringBack = await loseFiles(page, /\/assets\/standIns\.worker-|\/$/, 'no answer');
  await site.drop(contract);
  await expect(message).toHaveText('There is no connection. We will try again as soon as it is back.');
  await expect(tile(1)).toBeHidden();

  bringBack();
  await page.clock.runFor('00:05');
  await expect(tile(1)).toBeVisible();
  await expect(message).toBeHidden();

  // Not `setOffline()`: Firefox would not ask for the file with which `ageBrowser()` makes the worker old either.
  await loseFiles(page, /\/(assets|tool-assets)\//, 'no answer');
  await site.give(contract);
  await expect(tile(2)).toBeVisible();
});
