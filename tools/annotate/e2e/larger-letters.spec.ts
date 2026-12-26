import { expect, test } from '@jackofsome/e2e';
import { button, canvas, drawn, expectSame, LINE, linesFrom, openPaper, paste } from './lines.ts';

// Whoever sees badly can tell the browser how large letters usually are to be, have it draw none smaller than they can read,
// or have the system enlarge the letters of all programs. The tool draws the picture itself, with its texts as large as they
// come out. The box in which one of them is written is a part of the page, and has to show it just as large.

test.skip(({ browserName }) => browserName !== 'firefox', 'Chromium reads this from a profile, and only the whole one does. In WebKit a test cannot set it');
// The last of these means that only the letters get larger, and not all of the page.
test.use({ launchOptions: { firefoxUserPrefs: {
  'font.size.variable.x-western': 32, 'font.minimum-size.x-western': 24, 'ui.textScaleFactor': 150, 'browser.display.os-zoom-behavior': 2,
} } });

test('a text is as large while it is written as it comes out, whatever makes the browser enlarge letters', async ({ page, site, looks }) => {
  await openPaper(page, site);
  const label = await button(page, 'Text').evaluate((button) => {
    const text = document.createRange();
    text.selectNodeContents(button);
    return text.getBoundingClientRect().height;
  });
  expect(label, 'How high the letters on a button are').toBeGreaterThan(24);
  // The middle size has 17 pixels, and is enlarged by both. The largest is not below the smallest that the browser draws.
  for (const [size, height] of [['Medium', LINE], ['Thick', LINE * 1.75]] as const) {
    await button(page, size).click();
    for (const words of ['The tenant pays the rent by bank transfer, with the costs for water.', 'يدفع المستأجر الإيجار بحوالة مصرفية في أول يوم عمل من كل شهر.']) {
      await paste(page, site, [60, 60], words);
      const typed = linesFrom(await looks.screen(canvas(page)), 60 - height / 2, height);
      await page.keyboard.press('Escape');
      const placed = linesFrom(await drawn(page, looks), 60 - height / 2, height);
      expect(placed.length).toBeGreaterThan(1);
      expectSame(typed, placed, 2, `while “${words}” is written`);
      await page.keyboard.press('Delete');
    }
  }
});
