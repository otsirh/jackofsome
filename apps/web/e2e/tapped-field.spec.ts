import { expect, test } from '@jackofsome/e2e';

test('a tap on a text box does not enlarge the page', async ({ page, site, isMobile }) => {
  // An iPhone does that for every field with letters smaller than 16 pixels, and the page stays so, wider than the screen. No
  // browser that a test can use does it, so this only looks at the letters.
  for (const tool of ['/json', '/diff']) {
    await site.open(tool);
    const letters = await page.getByRole('textbox').evaluateAll((boxes) => boxes.map((box) => getComputedStyle(box).fontSize));
    // With a mouse they are as large as code is anywhere else on the page.
    expect(new Set(letters), tool).toEqual(new Set([isMobile ? '16px' : '14px']));
  }
});
