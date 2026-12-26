import { expect, png, test, type Page, type Place } from '@jackofsome/e2e';

// The browsers of Playwright never load a page anew when it is pulled down. What the real ones go by can be seen here.
const isHeld = (page: Page) => page.evaluate(() => {
  const [html, body] = [document.documentElement, document.body].map((element) => getComputedStyle(element).overscrollBehaviorY);
  return html === 'none' && body === 'none';
});
const box = (page: Page) => page.getByRole('textbox', { name: 'JSON' });

test('a page cannot be pulled down while something on it would be lost', async ({ page, site }) => {
  await site.open('/json');
  expect(await isHeld(page)).toBe(false);
  await box(page).fill('{"typed": true}');
  await expect.poll(() => isHeld(page)).toBe(true);
  // It would be lost from anywhere on the site.
  await site.follow('jackofsome');
  expect(await isHeld(page)).toBe(true);

  await page.goBack();
  await box(page).fill('');
  await expect.poll(() => isHeld(page)).toBe(false);
});

test('a page can be pulled down as long as a file is only open', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(png('shot.png', 400, 300));
  const picture = page.getByRole('img', { name: 'Image with annotations' });
  await expect(picture).toBeVisible();
  expect(await isHeld(page)).toBe(false);

  await page.getByRole('button', { name: 'Box', exact: true }).click();
  await site.drag(picture, [50, 50], [150, 150], 400);
  await expect.poll(() => isHeld(page)).toBe(true);
  await site.download(page.getByRole('button', { name: 'Download', exact: true }));
  await expect.poll(() => isHeld(page)).toBe(false);
});

test.describe('on an older iPhone', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test move a finger');
  test.use({ hasTouch: true, viewport: { width: 390, height: 600 } });

  test('the page takes a pull for itself, and nothing else', async ({ page, site }) => {
    // Safari is known by it.
    await page.addInitScript(() => Object.assign(window, { GestureEvent: class {} }));
    await site.open('/json');
    const hands = await site.hands(box(page));
    /** Whether the page takes it when fingers move like this over the text box, from the places where it is without scrolling. */
    const takes = async (...ways: [from: Place, to: Place][]) => {
      const taken = page.evaluate(() => new Promise<boolean>((resolve) => {
        window.addEventListener('touchmove', (event) => resolve(event.defaultPrevented), { once: true });
      }));
      await hands.fingers(...ways.map(([from]) => from));
      await hands.fingers(...ways.map(([, to]) => to));
      const answer = await taken;
      await hands.fingers();
      return answer;
    };
    const down: [Place, Place] = [[150, 60], [152, 160]];

    expect(await takes(down)).toBe(false);
    await box(page).fill(`{\n${'\n'.repeat(60)}}`);
    await expect.poll(() => isHeld(page)).toBe(true);
    await box(page).evaluate((element) => element.scrollTo(0, 0));
    expect(await takes(down)).toBe(true);
    expect(await takes([[150, 60], [250, 90]])).toBe(false);
    expect(await takes(down, [[250, 60], [252, 160]])).toBe(false);

    // There is something above to scroll to, first in the box and then in the page.
    await box(page).evaluate((element) => element.scrollTo(0, 100));
    expect(await takes(down)).toBe(false);
    await box(page).evaluate((element) => element.scrollTo(0, 0));
    await page.evaluate(() => window.scrollTo(0, 30));
    expect(await takes(down)).toBe(false);

    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await takes(down)).toBe(true);
    await box(page).fill('');
    await expect.poll(() => isHeld(page)).toBe(false);
    expect(await takes(down)).toBe(false);
  });
});
