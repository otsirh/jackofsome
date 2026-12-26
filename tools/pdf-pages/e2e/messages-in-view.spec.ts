import { expect, pdf, rawPages, rawPdf, test, textFile, type Page } from '@jackofsome/e2e';

// The toolbar follows the person down the pages, and what the tool says stands above them all.

const contract = () => pdf('contract.pdf', Array.from({ length: 24 }, (_, index) => `Page ${index + 1}`));
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const lastPage = (page: Page) => page.getByRole('listitem').filter({ hasText: /\.pdf, p\. \d+|locked\.pdf/ }).last();

test('whoever is at the last page sees that nothing was saved, and what is wrong with a file', async ({ page, site }) => {
  site.expectError(/^console\.error: Error: No room for a file$/);
  site.expectError(/^console\.error: Error: invalid/);
  await site.open('/pdf-pages');
  await site.drop(await contract());
  await lastPage(page).scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const { createObjectURL } = URL;
    URL.createObjectURL = (file: Blob) => {
      // On an iPhone a PDF has no type of its own, see `downloadBlob()`.
      if (['application/pdf', 'application/octet-stream'].includes(file.type)) throw new Error('No room for a file');
      return createObjectURL.call(URL, file);
    };
  });
  await button(page, 'Download PDF').click();
  const failed = page.getByText('The file could not be saved. Your pages are still here.');
  await expect(failed).toBeInViewport({ ratio: 1 });

  await lastPage(page).scrollIntoViewIfNeeded();
  await expect(failed).not.toBeInViewport();
  await site.pick(textFile('damaged.pdf', '%PDF-1.7'), button(page, 'Add files'));
  await expect(page.getByText('damaged.pdf: It cannot be opened as a PDF.')).toBeInViewport({ ratio: 1 });
});

test('what is to be known about a file is seen when it comes, and takes nobody away from the pages when undo brings it back', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(await contract());
  await lastPage(page).scrollIntoViewIfNeeded();
  await site.pick(rawPdf('locked.pdf', rawPages(['Locked']), { lock: { revision: 4, user: 'secret' } }), button(page, 'Add files'));
  await page.getByLabel('Password', { exact: true }).fill('secret');
  await page.getByLabel('Password', { exact: true }).press('Enter');
  const notice = page.getByText('The downloaded file will not have a password. Be careful who you send it to.');
  await expect(notice).toBeInViewport({ ratio: 1 });

  await button(page, 'Delete: Page 25').click();
  await expect(notice).toBeHidden();
  await button(page, 'Undo').click();
  await expect(notice).toBeAttached();
  // Longer than a page takes to move by itself.
  await page.waitForTimeout(1000);
  await expect(notice).not.toBeInViewport();
});
