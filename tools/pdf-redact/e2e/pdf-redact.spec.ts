import { expect, rawPdf, readPdf, stream, test, type Page, type Site } from '@jackofsome/e2e';

const WIDTH = 595;
const NAME = 'Maria Petrova';

/** Two pages, with the letters written out in the file, so that a search through all of it would find them. */
const contract = (second: string) => rawPdf('contract.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: `<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 ${WIDTH} 842] /Resources << /Font << /F1 7 0 R >> >> >>`,
  3: '<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>',
  4: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R >>',
  5: stream(`BT /F1 20 Tf 60 742 Td (Tenant:) Tj 100 0 Td (${NAME}) Tj ET`),
  6: stream(`BT /F1 20 Tf 60 742 Td (${second}) Tj ET`),
  7: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
});

const paper = (page: Page) => page.getByRole('region', { name: 'Page 1', exact: true });
/** Drags a box over the name, which stands on a line 100 points from the top. */
const cover = (page: Page, site: Site) => site.drag(paper(page), [155, 78], [300, 108], WIDTH);

test('a name covered on a PDF from the home page is gone from the file', async ({ page, site, looks }) => {
  const original = contract('Rent: 500');
  expect(original).toHold(NAME);
  await site.open('/');
  await site.drop(original);
  await page.getByRole('button', { name: 'Redact PDF' }).click();
  await expect(page).toHaveTitle('Redact PDF · jackofsome');
  await cover(page, site);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  await expect(page.getByRole('status')).toContainText('Downloaded and checked');
  expect(saved.name).toBe('contract-redacted.pdf');
  expect(saved).not.toHold(NAME);
  expect(saved).not.toHold('Petrova');
  // The page with the box is a picture now, and the other one is as it was.
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', 'Rent: 500']);
  const [before, after] = [await looks.pdf(original), await looks.pdf(saved)];
  expect([after.width, after.height]).toEqual([before.width, before.height]);
  // Black from edge to edge, and nothing is changed around it: the word beside it can still be read.
  expect(after.part({ x: 157, y: 80, width: 141, height: 26 })).toLookLike('#000000', { within: 0 });
  const beside = { x: 0, y: 0, width: 152, height: 842 };
  expect(after.part(beside).find('#000000', 60)).toBeNear(before.part(beside).find('#000000', 60)!, 1);
});

test('the same name on another page holds the download back until it is covered too', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(contract(`Signed by ${NAME}`));
  await cover(page, site);
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const warning = page.getByRole('alert');
  await expect(warning).toContainText('The same text is in other places too');
  await warning.getByRole('button', { name: 'Cover it there too' }).click();
  await expect(warning).toContainText('Boxes added: 1');

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  await expect(page.getByRole('status')).toContainText('2 pages are now pictures');
  expect(saved).not.toHold('Petrova');
});

test.describe('with a finger', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test move a finger');
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('a box is drawn once it has rested, and before that the page scrolls', async ({ page, site }) => {
    await site.open('/pdf-redact');
    await site.drop(contract('Rent: 500'));
    const boxes = page.getByRole('application', { name: 'Box' });
    await site.dragFinger(paper(page), [155, 300], [300, 100], { width: WIDTH });
    const before = await page.evaluate(() => scrollY);
    expect(before).toBeGreaterThan(50);
    await expect(boxes).toHaveCount(0);

    // A dot shows that the finger may go. The page stays where it is under it.
    const dot = paper(page).locator('[class*=draft]');
    await site.dragFinger(paper(page), [155, 300], [300, 400], { width: WIDTH, rested: () => dot.waitFor({ state: 'attached' }) });
    await expect(boxes).toHaveCount(1);
    expect(await page.evaluate(() => scrollY)).toBe(before);
  });
});

test('everyone can use it', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.expectAccessible();
  await site.drop(contract(`Signed by ${NAME}`));
  // Not as low as the line: on a phone axe sees only how close the dots of its corners are to each other, and not how much
  // room each has for a finger. That is what corners.spec.ts looks at.
  await site.drag(paper(page), [155, 60], [300, 130], WIDTH);
  await site.expectAccessible();
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expect(page.getByRole('alert')).toContainText('The same text is in other places too');
  await site.expectAccessible();
});
