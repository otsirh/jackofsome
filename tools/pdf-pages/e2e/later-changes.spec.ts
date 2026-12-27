import { expect, pdf, readPdf, test, type Page, type Site, type TestFile } from '@jackofsome/e2e';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Where that is said of a file. What floats over the pages only leads there. */
const outdated = (page: Page) => page.locator('[role=status]').filter({ hasText: 'The file was made without your latest changes. Download it again.' });
const texts = async (file: TestFile) => (await readPdf(file)).pages.map(({ text }) => text);

/** Opens three pages. The part of the tool that makes the file is fetched apart, and does not arrive until it is let go. */
async function openHeldBack(page: Page, site: Site): Promise<() => void> {
  let letGo = () => {};
  const free = new Promise<void>((resolve) => (letGo = resolve));
  await page.route(/\/assets\/assemble-/, (route) => free.then(() => route.continue()));
  await site.open('/pdf-pages');
  await site.drop(await pdf('three.pdf', ['One', 'Two', 'Three']));
  return letGo;
}

test('whoever goes on with the pages while the file is made hears that the file is without that', async ({ page, site }) => {
  const letGo = await openHeldBack(page, site);
  const first = await site.download(async () => {
    await button(page, 'Download PDF').click();
    await button(page, 'Delete: Page 2').click();
    letGo();
  });
  expect(await texts(first)).toEqual(['One', 'Two', 'Three']);
  await expect(outdated(page)).toBeVisible();

  expect(await texts(await site.download(button(page, 'Download PDF')))).toEqual(['One', 'Three']);
  await expect(outdated(page)).toHaveCount(0);
  // What is changed after that is not in the file either, and everybody knows it.
  await button(page, 'Delete: Page 1').click();
  await expect(outdated(page)).toHaveCount(0);
});

test('nothing is said once the pages are as they were again, whichever way that came about', async ({ page, site }) => {
  const letGo = await openHeldBack(page, site);
  await site.download(async () => {
    await button(page, 'Download PDF').click();
    for (let quarter = 0; quarter < 4; quarter++) await button(page, 'Rotate: Page 1').click();
    letGo();
  });
  // This would have been said by the time that the button can be pressed again.
  await expect(button(page, 'Download PDF')).toBeEnabled();
  await expect(outdated(page)).toHaveCount(0);

  await page.unrouteAll();
  const hold = await site.holdFile('annex.pdf');
  await site.pick(await pdf('annex.pdf', ['Annex']), button(page, 'Add files'));
  await hold();
  await expect(page.getByRole('listitem')).toHaveCount(4);
  await button(page, 'Undo').click();
  await expect(page.getByRole('listitem')).toHaveCount(3);
  await expect(outdated(page)).toHaveCount(0);
});
