import { expect, test } from '@jackofsome/e2e';

test('the button that says for two seconds that nothing was copied moves nothing with that', async ({ page, site }) => {
  // Here the bar has just enough room for "Copy", and none for a whole sentence.
  for (const [lang, width] of [['en', 560], ['de', 1024]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await site.open('/json', { lang });
    await page.getByRole('textbox').fill('{"city": "Varna"}');
    // As a browser does it that asks the person first, and is told no.
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new DOMException('Not allowed', 'NotAllowedError'));
    });
    const row = page.getByRole('listitem').first();
    const copy = page.locator('.btn-steady').first();
    const says = (await copy.textContent())!;
    const before = [await copy.boundingBox(), await row.boundingBox()];
    await copy.click();
    await expect(copy).not.toHaveText(says);
    expect([await copy.boundingBox(), await row.boundingBox()], lang).toEqual(before);
  }
});
