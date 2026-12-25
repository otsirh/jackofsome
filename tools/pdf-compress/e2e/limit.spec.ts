import { expect, grain, jpeg, pdf, test, type Page } from '@jackofsome/e2e';

/** A page with a busy scan on it, so that the file is heavy. */
const heavy = () => pdf('heavy.pdf', [{
  draw: async (page, { doc }) => {
    const picture = jpeg('scan.jpg', 800, 600, grain, { quality: 0.95 });
    page.drawImage(await doc.embedJpg(picture.bytes), { x: 50, y: 100, width: 500, height: 375 });
  },
}]);

const limit = (page: Page) => ({
  size: page.getByRole('textbox', { name: 'File up to' }),
  unit: page.getByRole('combobox', { name: 'File up to' }),
  problem: page.getByRole('alert'),
  download: page.getByRole('button', { name: 'Download' }),
});

test('the limit can be typed with its unit, and the list shows which one was understood', async ({ page, site }) => {
  const { size, unit, download } = limit(page);
  await site.open('/pdf-compress');
  await site.drop(await heavy());
  await size.pressSequentially('200 kB');
  await expect(unit).toHaveValue('kb');
  await expect(size).toHaveValue('200 kB');
  expect((await site.download(download)).bytes.length).toBeLessThanOrEqual(200_000);

  await unit.selectOption('mb');
  await expect(size).toHaveValue('200');
  await expect(page.getByRole('status')).toHaveText('The file is already small enough.');
});

test('a limit that cannot be read is said in words, and the file made for another one is not handed over', async ({ page, site }) => {
  const { size, problem, download } = limit(page);
  await page.clock.install();
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"200","unit":"kb"}' } });
  await site.drop(await heavy());
  await expect(download).toBeEnabled();

  // From here on time passes only when the test says so.
  await page.clock.pauseAt(Date.now() + 60_000);
  await size.fill('1 5');
  await expect(download).toBeDisabled();
  await expect(size).not.toHaveAttribute('aria-invalid');
  await expect(problem).toHaveCount(0);
  await page.clock.runFor(500);
  await expect(problem).toHaveText('This size cannot be read. Type it like this: 1.5 MB.');
  await expect(size).toHaveAttribute('aria-invalid', 'true');
  await expect(size).toHaveAccessibleDescription('This size cannot be read. Type it like this: 1.5 MB.');
  await expect(page.getByText('Type the largest size the file may have.')).toBeVisible();
  await expect(download).toBeDisabled();

  await size.fill('150');
  await expect(problem).toHaveCount(0);
  await expect(download).toBeDisabled();
  await page.clock.runFor(500);
  expect((await site.download(download)).bytes.length).toBeLessThanOrEqual(150_000);
});

test('everyone can tell that the limit cannot be read', { tag: '@accessibility' }, async ({ page, site }) => {
  const { size, problem } = limit(page);
  await site.open('/pdf-compress');
  await site.drop(await heavy());
  await size.fill('2 GB');
  await expect(problem).toBeVisible();
  await site.expectAccessible();
});
