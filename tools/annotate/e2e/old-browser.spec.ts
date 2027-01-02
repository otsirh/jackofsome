import { ageBrowser, expect, test } from '@jackofsome/e2e';
import { button, draft, expectSame, LINE, linesFrom, openPaper, paste, RED } from './lines.ts';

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

test('a text has its color in an old browser while it is typed, and an outline around it', async ({ page, site, looks }) => {
  await ageBrowser(page);
  await openPaper(page, site);
  await paste(page, site, [60, 60], 'Sofia');
  // The outline is as white as the paper.
  await draft(page).evaluate((box) => { box.style.backgroundColor = '#00ff00'; });
  const look = await looks.picture({ bytes: await draft(page).screenshot() });
  const [letters, outline] = [look.find(RED, 60), look.find('#ffffff', 60)];
  expect(letters, 'The letters').not.toBeNull();
  expect(outline, 'The outline').not.toBeNull();
  expect(outline!.x).toBeLessThan(letters!.x);
  expect(outline!.y).toBeLessThan(letters!.y);
  expect(outline!.x + outline!.width).toBeGreaterThan(letters!.x + letters!.width);
  expect(outline!.y + outline!.height).toBeGreaterThan(letters!.y + letters!.height);
  // Nor is there anything else around them, such as the color of the frame around the box.
  expect(look.find('#1f62e0', 60)).toBeNull();
});
