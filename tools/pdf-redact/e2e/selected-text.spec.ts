import { expect, pdf, test, type Locator, type Page, type Site } from '@jackofsome/e2e';

/** Opens a document and selects everything on the page. Gives back the first page of it, and the boxes that are drawn there. */
async function openSelected(page: Page, site: Site): Promise<{ paper: Locator; box: Locator }> {
  await site.open('/pdf-redact');
  // Long enough that the last page is not drawn yet. Only then does Chromium select more than the text above the pages.
  await site.drop(await pdf('contract.pdf', ['Tenant: Maria Petrova', {}, {}, {}, {}]));
  const paper = page.getByRole('region', { name: 'Page 1', exact: true });
  await site.selectAll(paper);
  return { paper, box: page.getByRole('application', { name: 'Box' }) };
}

test('a box is drawn and moved while everything on the page is selected', async ({ page, site }) => {
  const { paper, box } = await openSelected(page, site);
  await site.drag(paper, [50, 150], [200, 250]);
  await expect(box).toHaveCount(1);
  const { x, y, width, height } = (await box.boundingBox())!;
  expect([width, height]).toEqual([expect.closeTo(150, 0), expect.closeTo(100, 0)]);

  await site.selectAll(paper);
  await site.drag(paper, [125, 200], [225, 300]);
  await expect.poll(() => box.boundingBox()).toBeNear({ x: x + 100, y: y + 100, width, height });
});

test.describe('with a finger', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test move a finger');
  test.use({ hasTouch: true });

  test('a box is drawn while everything on the page is selected', async ({ page, site }) => {
    const { paper, box } = await openSelected(page, site);
    // Where a finger can drag what is selected, as on Android, the browser does so once it has rested a little longer.
    const rested = () => expect.poll(() => site.selectedText()).toBe('');
    await site.dragFinger(paper, [50, 150], [200, 250], { rested });
    await expect(box).toHaveCount(1);
  });
});
