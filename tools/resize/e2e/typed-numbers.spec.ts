import { expect, grain, jpeg, test, type Page } from '@jackofsome/e2e';

const photo = jpeg('busy.jpg', 1300, 325, grain);
const size = (page: Page) => page.getByRole('textbox', { name: 'File up to' });
const side = (page: Page) => page.getByLabel('Longest side up to');

test('commas and points in a limit are read the way they are meant', async ({ page, site }) => {
  await site.open('/resize');
  await site.give(photo);
  await side(page).fill('1,200');
  await expect(page.getByRole('listitem')).toContainText('1200 × 300');
  await side(page).fill('1,234.5');
  await expect(page.getByRole('listitem')).toContainText('1235 × 309');

  await side(page).fill('');
  await size(page).fill('123.4');
  await page.getByRole('combobox', { name: 'File up to' }).selectOption('kb');
  await expect(page.getByRole('listitem').locator('strong')).toHaveText(/^(\d\d|1[012]\d) kB$/);
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.bytes.length).toBeLessThanOrEqual(123_400);
  // Not much smaller either: the limit is there to be used.
  expect(saved.bytes.length).toBeGreaterThan(60_000);
});

// That no file is handed over in the meantime is in `limits.spec.ts`, where it is about every limit that cannot be read.
test('a number too large to count with is marked, and the image comes once it is put right', async ({ page, site }) => {
  await site.open('/resize');
  await site.give(photo);
  await side(page).fill('9'.repeat(400));
  await expect(side(page)).toHaveAttribute('aria-invalid', 'true');
  await side(page).fill('999');
  await expect(page.getByRole('listitem')).toContainText('999 × 250');
});

test('a long row of digits pasted by mistake does not keep the page busy, and neither does it on the next visit', async ({ page, site }) => {
  await site.open('/resize');
  await site.give(photo);
  // A fraction of a second is enough to read it, and a busy computer takes about one.
  await side(page).fill(`${'1'.repeat(200_000)}x`, { timeout: 5000 });
  await expect(side(page)).toHaveAttribute('aria-invalid', 'true', { timeout: 5000 });
  // What was typed is remembered, so it is read again.
  await page.reload({ timeout: 5000 });
  await site.give(photo);
  await expect(side(page)).toHaveAttribute('aria-invalid', 'true', { timeout: 5000 });
});
