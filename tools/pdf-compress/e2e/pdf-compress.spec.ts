import { expect, grain, jpeg, pdf, readPdf, test } from '@jackofsome/e2e';

const RED = '#c03030';
/** A page with text and a scan on it: the left half is busy, which is what takes the room, and the right one plain. */
const scan = () => pdf('Скан.pdf', [{
  text: 'Акт за раждане',
  draw: async (page, { doc }) => {
    const picture = jpeg('scan.jpg', 800, 960, (x, y) => (x < 400 ? grain(x, y) : RED), { quality: 0.95 });
    page.drawImage(await doc.embedJpg(picture.bytes), { x: 50, y: 100, width: 500, height: 600 });
  },
}]);

test('a heavy PDF dropped on the home page gets under the limit, and its text stays text', async ({ page, site, looks }) => {
  const original = await scan();
  expect(original.bytes.length).toBeGreaterThan(300_000);
  await site.open('/');
  await site.drop(original);
  await page.getByRole('button', { name: 'Compress PDF' }).click();
  await expect(page).toHaveTitle('Compress PDF · jackofsome');
  await page.getByRole('combobox', { name: 'File up to' }).selectOption('kb');
  await page.getByRole('textbox', { name: 'File up to' }).fill('100');
  await expect(page.getByText('1 picture was saved again, smaller.')).toBeVisible();

  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.name).toBe('Скан-small.pdf');
  expect(saved.bytes.length).toBeLessThanOrEqual(100_000);
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['Акт за раждане']);
  // The scan is where it was, in its colour. By the edges a smaller picture is a little blurred.
  const look = await looks.pdf(saved);
  expect(look.part({ x: 306, y: 148, width: 238, height: 588 })).toLookLike(RED, { within: 16 });
  expect(look.part({ x: 556, y: 0, width: 39, height: 842 })).toLookLike('#ffffff');
});

test('a file that is small enough already is left alone', async ({ page, site }) => {
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"5","unit":"mb"}' } });
  await site.drop(await pdf('small.pdf', ['Short']));
  await expect(page.getByRole('status')).toHaveText('The file is already small enough.');
  await expect(page.getByRole('button', { name: 'Download' })).toBeDisabled();
});

test('everyone can use it', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/pdf-compress');
  await site.expectAccessible();
  await site.drop(await scan());
  await page.getByRole('combobox', { name: 'File up to' }).selectOption('kb');
  await page.getByRole('textbox', { name: 'File up to' }).fill('100');
  await expect(page.getByRole('button', { name: 'Download' })).toBeEnabled();
  await site.expectAccessible();
});
