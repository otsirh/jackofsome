import { expect, pdf, png, test, type Page } from '@jackofsome/e2e';

// The keyboard of a phone covers the lower half of the window, and with it the place for a text that has just been opened there.

/** The iPhone 17e: how much of the page is seen with the bars of Safari, and how much of that its keyboard takes. */
const [WIDTH, HEIGHT, KEYBOARD] = [390, 699, 330];

/** A sheet that is longer than the window, so there is a place at the lower end of the window for a text. */
const SHEETS = {
  annotate: () => png('scan.png', 390, 1400, '#ffffff'),
  'pdf-sign': () => pdf('contract.pdf', ['One', 'Two', 'Three']),
};

/** Where the text that is being typed stands in the window, with its buttons. */
const place = (page: Page) => page.locator('main textarea').evaluate((input) => {
  const parts = [input.parentElement!, ...input.parentElement!.querySelectorAll('button')].map((part) => part.getBoundingClientRect());
  return { top: Math.min(...parts.map(({ top }) => top)), bottom: Math.max(...parts.map(({ bottom }) => bottom)) };
});

for (const [tool, sheet] of Object.entries(SHEETS)) {
  const openText = async (page: Page, y: number) => {
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await page.mouse.click(120, y);
    await expect(page.locator('main textarea')).toBeFocused();
  };

  test(`a text low in the window comes above the keyboard of the phone, and every new line of it too: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    await openText(page, HEIGHT - 60);
    const opened = await place(page);
    // Nothing has come up yet, and nothing moves.
    expect(opened.bottom).toBeGreaterThan(HEIGHT - KEYBOARD);

    await site.openKeyboard(KEYBOARD);
    const isAbove = async () => {
      const { top, bottom } = await place(page);
      return top > 0 && bottom < HEIGHT - KEYBOARD;
    };
    await expect.poll(isAbove, 'It is above the keyboard').toBe(true);
    // No further than it has to be.
    await expect.poll(async () => (await place(page)).bottom).toBeGreaterThan(HEIGHT - KEYBOARD - 16);
    for (const line of ['one', 'two', 'three', 'four']) {
      await page.keyboard.type(line);
      await page.keyboard.press('Enter');
    }
    await expect.poll(isAbove, 'The fifth line is above it as well').toBe(true);
  });

  test(`whoever looks at another place is not taken back to the text by the bars of the browser: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    const scrollTo = (top: number) => page.evaluate((top) => {
      window.scrollTo({ top, behavior: 'instant' });
      return scrollY;
    }, top);
    // Only once the file is open there is so much of the page.
    await expect.poll(() => scrollTo(500)).toBe(500);
    await openText(page, HEIGHT - 400);
    await site.openKeyboard(KEYBOARD);
    // Back to the beginning. The text is now further down than the window reaches.
    await scrollTo(0);
    expect((await place(page)).top).toBeGreaterThan(HEIGHT);
    await site.openKeyboard(KEYBOARD + 45);
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
}
