import { expect, png, rawPages, rawPdf, test, type LockOptions, type Page } from '@jackofsome/e2e';

const contract = rawPdf('contract.pdf', rawPages(['First', 'Second', 'Third']));
const empty = (lock?: LockOptions) => rawPdf('export.pdf', rawPages([]), { lock });
const REASON = 'export.pdf: No pages were found in this PDF. Create it again, or ask the sender for a new one.';

const tiles = (page: Page) => page.getByRole('button', { name: /^Page \d\. / });

test.beforeEach(({ site }) => site.expectError(/Error: no-pages/));

test('a PDF without pages is turned down, and the next file opens', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(empty());
  await expect(page.getByRole('alert')).toHaveText(REASON);
  await expect(page.getByText('Drop PDF files and photos here')).toBeVisible();
  await expect(page.getByRole('toolbar').or(page.getByRole('dialog'))).toHaveCount(0);

  await site.drop(contract);
  await expect(tiles(page)).toHaveCount(3);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a PDF without pages among others does not hold them back', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop([contract, empty(), png('photo.png', 40, 30)]);
  await expect.poll(() => tiles(page).evaluateAll((all) => all.map((tile) => tile.getAttribute('aria-label')))).toEqual([
    'Page 1. contract.pdf, p. 1', 'Page 2. contract.pdf, p. 2', 'Page 3. contract.pdf, p. 3', 'Page 4. photo.png',
  ]);
  await expect(page.getByRole('alert')).toHaveText(REASON);
});

test('a locked PDF without pages is turned down once its password is right', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(empty({ revision: 4, user: 'secret' }));
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('guess');
  await password.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Wrong password. Try again.');
  await password.fill('secret');
  await password.press('Enter');
  await expect(page.getByRole('alert')).toHaveText(REASON);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
