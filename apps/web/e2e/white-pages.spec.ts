import { expect, rawPages, rawPdf, test } from '@jackofsome/e2e';

const long = rawPdf('long.pdf', rawPages(Array.from({ length: 60 }, (_, index) => `Page ${index + 1}`)));

for (const tool of ['pdf-sign', 'pdf-redact', 'pdf-pages']) {
  test(`a page that was scrolled away and back in a moment does not stay white: ${tool}`, async ({ page, site }) => {
    // While it has much to do, a browser says late what is near the screen, and then several things at once. Here it always does.
    await page.addInitScript(() => {
      const Observer = IntersectionObserver;
      window.IntersectionObserver = class extends Observer {
        constructor(tell: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          let untold: IntersectionObserverEntry[] = [];
          super((entries, observer) => {
            if (untold.length === 0) setTimeout(() => tell(untold.splice(0), observer), 200);
            untold.push(...entries);
          }, options);
        }
      };
    });
    await site.open(`/${tool}`);
    await site.drop(long);
    // Each is in a place of its own, so this one is on the first page.
    const first = page.locator('canvas').first();
    await expect(first).toBeInViewport();
    const gone = await page.evaluate(async () => {
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const holder = document.querySelector('canvas')!.parentElement!;
      for (const to of [document.documentElement.scrollHeight, 0]) {
        scrollTo(0, to);
        await frame();
        await frame();
      }
      // By then it has said so.
      await new Promise((resolve) => setTimeout(resolve, 400));
      return !holder.querySelector('canvas');
    });
    expect(gone).toBe(false);
    await expect(first).toBeInViewport();
  });
}
