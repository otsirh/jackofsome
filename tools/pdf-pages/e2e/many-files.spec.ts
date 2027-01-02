import { brokenStencil, expect, rawPages, rawPdf, readPdf, stream, test, type Page } from '@jackofsome/e2e';

/** So many documents may stay open. Each takes a worker of its own, and that takes more memory than most files. */
const MOST = 8;
const FILES = 30;

const tiles = (page: Page) => page.getByRole('listitem');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Every page has a colour of its own, by its number among all of them. */
const colour = (number: number) => ({ r: 4 * number, g: 250 - 4 * number, b: number % 2 ? 60 : 200 });
const sheet = (number: number) => {
  const { r, g, b } = colour(number);
  return stream(`${[r, g, b].map((value) => value / 255).join(' ')} rg 0 0 595 700 re f 0 g BT /F1 20 Tf 60 742 Td (Page ${number}) Tj ET`);
};
/** Two pages each, and one file in the middle asks for a password. */
const invoices = Array.from({ length: FILES }, (_, index) => rawPdf(
  `invoice-${index + 1}.pdf`,
  { ...rawPages(['', '']), 5: sheet(2 * index + 1), 7: sheet(2 * index + 2) },
  index === 9 ? { lock: { revision: 4, user: 'secret' } } : {},
));

/** What is in the middle of every small page that is drawn, by its number. */
const drawn = (page: Page) => tiles(page).evaluateAll((tiles) => Object.fromEntries(tiles.flatMap((tile) => {
  const canvas = tile.querySelector('canvas');
  const [r, g, b] = canvas?.getContext('2d')?.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data ?? [];
  return canvas ? [[(tile as HTMLElement).dataset.number!, { r, g, b }]] : [];
})));

/** Goes from page to page in this order, and waits until each is there as it should be. */
async function see(page: Page, numbers: number[]) {
  for (const number of numbers) {
    await tiles(page).nth(number - 1).scrollIntoViewIfNeeded();
    await expect.poll(async () => (await drawn(page))[number], `page ${number}`).toBeNear(colour(number), 2);
  }
}

/** Looks from now on, at each frame, whether a small page in sight is ever without its picture. */
const watchForGaps = (page: Page) => page.evaluate(() => {
  const gaps = new Set<string>();
  const look = () => {
    for (const tile of document.querySelectorAll<HTMLElement>('li[data-number]')) {
      const { top, bottom } = tile.getBoundingClientRect();
      if (bottom > 0 && top < innerHeight && !tile.querySelector('canvas')) gaps.add(tile.dataset.number!);
    }
    requestAnimationFrame(look);
  };
  look();
  return Object.assign(window, { gaps: () => [...gaps] }) && undefined;
});

/** Asked of the tile and not of its canvas, which may be replaced by the next one in the same moment. */
const isSharp = (page: Page) => tiles(page).first().evaluate((tile) => {
  const canvas = tile.querySelector('canvas')!;
  return Math.abs(Math.max(canvas.width, canvas.height) / canvas.parentElement!.clientWidth / devicePixelRatio - 1) < 0.02;
});

test('of many files only a few are open at a time, and all of their pages are shown and saved', async ({ page, site, context }) => {
  const all = Array.from({ length: 2 * FILES }, (_, index) => index + 1);
  let peak = 0;
  page.on('worker', () => (peak = Math.max(peak, page.workers().length)));
  const areClosed = () => expect.poll(() => page.workers().length, 'How many documents are open').toBeLessThanOrEqual(MOST);

  await site.open('/pdf-pages');
  await site.drop(invoices);
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('secret');
  await password.press('Enter');
  await expect(tiles(page)).toHaveCount(all.length);
  await areClosed();

  // What was open before opens again without the site, and without a question for the password.
  await context.setOffline(true);
  await see(page, all);
  await areClosed();
  await see(page, all.toReversed());
  await watchForGaps(page);
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width: width - 60, height });
  await expect.poll(() => isSharp(page)).toBe(true);
  await see(page, [1, 2, 3, 4]);
  expect(await page.evaluate(() => (window as unknown as { gaps: () => string[] }).gaps()), 'pages that went white').toEqual([]);

  await button(page, 'Select all').click();
  await button(page, 'Delete').click();
  await expect(tiles(page)).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect(tiles(page)).toHaveCount(all.length);
  await see(page, [1, 20, 40, 60]);
  await context.setOffline(false);
  const saved = await readPdf(await site.download(button(page, 'Download PDF')));
  expect(saved.pages.map(({ text }) => text)).toEqual(all.map((number) => `Page ${number}`));
  await areClosed();
  // One more is open while it is read, and one that is about to close still counts.
  expect(peak).toBeLessThan(FILES / 2);

  // Those that are just being opened for the first pages close as well.
  await page.evaluate(() => scrollTo(0, 0));
  await site.follow('jackofsome');
  await expect.poll(() => page.workers().length).toBe(0);
});

/** The third page is the second once more, in a list that is in a list, and something on the fourth cannot be shown. */
const odd = rawPdf('odd.pdf', {
  ...rawPages(['First', 'Second', '']),
  2: '<< /Type /Pages /Kids [20 0 R 21 0 R] /Count 4 >>',
  3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Stencil 30 0 R >> >>',
  9: stream('BT /F1 20 Tf 60 742 Td (Fourth) Tj ET q 200 0 0 100 60 542 cm /Stencil Do Q'),
  20: '<< /Type /Pages /Parent 2 0 R /Kids [4 0 R 6 0 R 6 0 R] /Count 3 >>',
  21: '<< /Type /Pages /Parent 2 0 R /Kids [8 0 R] /Count 1 >>',
  30: brokenStencil(),
});

test('a file that was closed and is opened again looks as it did', async ({ page, site, looks }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await site.open('/pdf-pages');
  await site.drop([odd, ...invoices.slice(10)]);
  await expect(tiles(page)).toHaveCount(4 + 2 * (FILES - 10));
  const four = [0, 1, 2, 3].map((index) => tiles(page).nth(index));
  const look = async () => {
    for (const tile of four) await expect(tile.locator('canvas')).toBeVisible();
    // Only the fourth page has a note on it.
    await expect(tiles(page).locator('.page-note')).toHaveCount(1);
    await expect(four[3]!.locator('.page-note')).toBeVisible();
    return Promise.all(four.map((tile) => looks.drawnOn(tile.locator('canvas'))));
  };
  const before = await look();
  /** From here the third page is just near enough to be drawn, and the two above it are not. */
  const below = await four[2]!.evaluate((tile) => tile.querySelector('canvas')!.parentElement!.getBoundingClientRect().bottom + scrollY + 760);
  await tiles(page).last().scrollIntoViewIfNeeded();
  await expect(tiles(page).last().locator('canvas')).toBeVisible();
  await expect(four[2]!.locator('canvas')).toHaveCount(0);
  // Whoever scrolls up again comes to the second place of that page first, and pdf.js has not met it in the file yet.
  await page.evaluate((below) => scrollTo(0, below), below);
  await expect(four[2]!.locator('canvas')).toBeVisible();
  await expect(four[0]!.locator('canvas')).toHaveCount(0);
  await page.evaluate(() => scrollTo(0, 0));
  for (const [index, picture] of (await look()).entries()) expect(picture, `page ${index + 1}`).toLookLike(before[index]!);
});
