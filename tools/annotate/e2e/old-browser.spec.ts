import { ageBrowser, expect, test } from '@jackofsome/e2e';
import { button, expectSame, LINE, linesFrom, openPaper, paste } from './lines.ts';

test('a text that is written in an old browser is in the file, as from any other', async ({ page, site, looks }) => {
  const height = 1.75 * LINE;
  const write = async () => {
    await openPaper(page, site);
    await button(page, 'Thick').click();
    await paste(page, site, [60, 60], 'The tenant pays the rent by bank transfer.\nНаемателят плаща наема по банков път.');
    await page.keyboard.press('Escape');
    return linesFrom(await looks.picture(await site.download(button(page, 'Download'))), 60 - height / 2, height);
  };
  const usual = await write();
  expect(usual).toHaveLength(4);
  await ageBrowser(page);
  // Browsers round the height of letters, each in its own way.
  expectSame(await write(), usual, 1, 'in an old browser');
});
