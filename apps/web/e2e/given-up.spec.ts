import { expect, loseFiles, pdf, png, test } from '@jackofsome/e2e';

for (const tool of ['pdf-sign', 'pdf-redact', 'pdf-pages', 'pdf-compress']) {
  test(`what ${tool} waited for is given up when it is left, and the next tool says nothing of it`, async ({ page, site, browserName }) => {
    // The others say nothing of a file that does not come.
    if (browserName === 'chromium') site.expectError(/^console\.error: Failed to load resource/);
    const missing = page.getByRole('alert').filter({ hasText: 'Part of the site did not load. Check the connection and try again.' });
    await site.open(`/${tool}`);
    await loseFiles(page, /\/assets\/pdf\.worker/, 'no answer');
    await site.drop(await pdf('contract.pdf', ['Contract']));
    await expect(missing).toBeVisible();

    await page.getByRole('link', { name: 'jackofsome' }).click();
    await page.getByRole('link', { name: 'Mark up an image' }).click();
    await site.drop(png('shot.png', 300, 200));
    await expect(page.getByRole('img', { name: 'Image with annotations' })).toBeVisible();
    await expect(missing).toBeHidden();
  });
}
