import { expect, test } from '@jackofsome/e2e';

/** Nothing else on the page has this colour. WebKit mixes white into one that is any stronger. */
const MARK = '#ff66ff';

test('a mistake below long lines in English and in Arabic is shown where it is', async ({ page, site, looks }) => {
  // If they wrapped, the mistake would be further down than it is looked for.
  const lines = `"${'500 EUR for every month, '.repeat(12)}",\n"${'خمسمئة يورو عن كل شهر، '.repeat(12)}",\n`.repeat(30);
  await site.open('/json');
  await page.getByRole('textbox', { name: 'JSON' }).fill(`[\n${lines}tru\n]`);
  await page.getByRole('button', { name: 'Show in text' }).click();
  await expect.poll(async () => {
    const screen = await page.screenshot({ scale: 'css', style: `textarea::selection { background: ${MARK} }` });
    return (await looks.picture({ bytes: screen })).find(MARK);
  }).not.toBeNull();
});
