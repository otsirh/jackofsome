import { expect, pdf, test } from '@jackofsome/e2e';

test.use({ contextOptions: { reducedMotion: 'reduce' } });

const WIDTH = 595;
const NAME = 'Maria Petrova';

test('the page is there at once, instead of gliding there, for whoever asks for less movement', async ({ page, site }) => {
  const line = { x: 60, y: 742, size: 20 };
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', [1, 2, 3].map(() => ({ draw: (paper, { font }) => paper.drawText(NAME, { ...line, font }) }))));
  const [first, third] = [1, 3].map((number) => page.getByRole('region', { name: `Page ${number}`, exact: true }));
  await site.drag(first!, [55, 75], [230, 110], WIDTH);
  await third!.scrollIntoViewIfNeeded();
  const top = () => page.evaluate(() => Math.round(scrollY));
  const start = await top();
  /** Wherever the page was, as anybody sees it: once for every time that it is drawn. */
  const places = await page.evaluateHandle(() => {
    const places: number[] = [];
    const look = () => {
      if (places.at(-1) !== Math.round(scrollY)) places.push(Math.round(scrollY));
      requestAnimationFrame(look);
    };
    look();
    return places;
  });

  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expect.poll(top).toBe(0);
  await page.getByRole('alert').getByRole('button', { name: 'Page 3' }).click();
  await expect.poll(async () => (await third!.boundingBox())!.y).toBeLessThan(400);
  await expect.poll(() => places.jsonValue()).toEqual([start, 0, await top()]);
});
