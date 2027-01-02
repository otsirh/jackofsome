import { expect, pdf, readPdf, test } from '@jackofsome/e2e';

test('a text that is being typed stays open while the person looks something up in another window', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await site.clickAt(page.getByRole('region', { name: 'Page 1' }), [100, 300], 595);
  const box = page.locator('[data-draft] textarea');
  // The page hears that the focus goes, and it is still there for it. An empty box waits for what is fetched from there, too.
  await box.dispatchEvent('focusout');
  await page.keyboard.type('Sofia ');
  await box.dispatchEvent('focusout');
  await page.keyboard.type('1000');
  await expect(box).toHaveValue('Sofia 1000');

  // What is asked for meanwhile has the text in it.
  await box.dispatchEvent('focusout');
  const saved = await site.download(() => page.keyboard.press('ControlOrMeta+s'));
  expect((await readPdf(saved)).pages[0]!.items.map(({ text }) => text)).toEqual(['Contract', 'Sofia 1000']);
  await expect(box).toHaveValue('Sofia 1000');
});
