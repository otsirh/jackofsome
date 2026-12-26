import { expect, rawPages, rawPdf, readPdf, test, type Page } from '@jackofsome/e2e';

const WIDTH = 595;

/** With so many pages the work pauses not only for the drawing, but also while the file is read and while the new one is written. */
const report = rawPdf('report.pdf', rawPages(['Maria Petrova', ...Array.from({ length: 59 }, (_, index) => `Page ${index + 2}`)]));

/** From now on the page gets what a browser gives one that nobody looks at: no frames of the screen, and timers only once a minute. */
const hide = (page: Page) => page.evaluate(() => {
  const { setTimeout } = window;
  Object.assign(window, {
    requestAnimationFrame: () => 1,
    setTimeout: (run: () => void, delay = 0) => setTimeout(run, Math.max(delay, 60_000)),
  });
  Object.defineProperties(document, { hidden: { value: true }, visibilityState: { value: 'hidden' } });
  document.dispatchEvent(new Event('visibilitychange'));
});

test('the file is made while the person looks at another tab, and it is the same one', async ({ page, site, looks }) => {
  await site.open('/pdf-redact');
  await site.drop(report);
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [55, 78], [200, 108], WIDTH);
  const download = page.getByRole('button', { name: 'Download PDF' });
  const seen = await site.download(download);

  // Pressed twice within a second, the button gives the file only once.
  await page.waitForTimeout(1100);
  await hide(page);
  const unseen = await site.download(download);
  expect((await readPdf(unseen)).pages).toEqual((await readPdf(seen)).pages);
  expect(await looks.pdf(unseen)).toLookLike(await looks.pdf(seen), { within: 0 });
});
