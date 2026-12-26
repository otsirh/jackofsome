import { expect, pdf, test } from '@jackofsome/e2e';

declare global {
  interface Window {
    /** How many listeners there are on the window for each kind of event. */
    listeners: Record<string, number>;
  }
}

test('no page of a document listens for itself to what the mouse does elsewhere', async ({ page, site }) => {
  // With 3000 pages that would cost some 10 ms at every move of the mouse.
  await page.addInitScript(() => {
    window.listeners = {};
    const { addEventListener } = window;
    window.addEventListener = (...all: Parameters<typeof addEventListener>) => {
      window.listeners[all[0]] = (window.listeners[all[0]] ?? 0) + 1;
      addEventListener.apply(window, all);
    };
  });
  await site.open('/pdf-redact');
  await site.drop(await pdf('long.pdf', Array.from({ length: 40 }, (_, index) => `Page ${index + 1}`)));
  const first = page.getByRole('region', { name: 'Page 1', exact: true });
  await expect(first.locator('canvas')).toBeVisible();
  await expect(page.getByRole('region', { name: /^Page \d+$/ })).toHaveCount(40);
  const most = await page.evaluate(() => Object.entries(window.listeners).sort(([, a], [, b]) => b - a)[0]);
  expect(most![1], most![0]).toBeLessThan(10);

  // And yet the first one draws its box, and no other.
  await site.drag(first, [100, 100], [300, 200], 595);
  await expect(page.locator('[data-box]')).toHaveCount(1);
  await expect(first.locator('[data-box]')).toHaveCount(1);
});
