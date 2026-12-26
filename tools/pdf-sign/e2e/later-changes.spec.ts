import { beInsideAnApp, expect, pdf, readPdf, test, type Page, type Site, type TestFile } from '@jackofsome/e2e';

const WIDTH = 595;

const paper = (page: Page) => page.getByRole('region', { name: 'Page 1', exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Where that is said of a file. What floats over the pages only leads there. */
const outdated = (page: Page) => page.locator('[role=status], [role=alert]').filter({ hasText: 'The file was made without your latest changes. Download it again.' });

/** The part of the tool that makes the file is fetched apart. It does not arrive until it is let go. */
async function holdBack(page: Page): Promise<() => void> {
  let letGo = () => {};
  const free = new Promise<void>((resolve) => (letGo = resolve));
  await page.route(/\/assets\/export-/, (route) => free.then(() => route.continue()));
  return letGo;
}

/** Puts a mark on a page and asks for the file, which does not come yet. */
async function askForFile(page: Page, site: Site): Promise<() => void> {
  const letGo = await holdBack(page);
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await button(page, 'Check').click();
  await site.clickAt(paper(page), [200, 200], WIDTH);
  await button(page, 'Download PDF').click();
  return letGo;
}

test('whoever goes on filling in a form while the file is made hears that the file is without that', async ({ page, site }) => {
  const letGo = await holdBack(page);
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{
    text: 'Form',
    draw: (sheet, { doc }) => ['name', 'city'].forEach((name, index) => doc.getForm().createTextField(name).addToPage(sheet, { x: 100, y: 700 - 50 * index, width: 200, height: 20 })),
  }]));
  const field = (name: string) => page.getByRole('textbox', { name, exact: true });
  const filled = async (file: TestFile) => (await readPdf(file)).pages[0]!.annotations.map(({ value }) => value);

  await field('name').fill('Maria');
  const first = await site.download(async () => {
    await button(page, 'Download PDF').click();
    await field('city').fill('Sofia');
    letGo();
  });
  expect(await filled(first)).toEqual(['Maria', '']);
  await expect(outdated(page)).toBeVisible();

  expect(await filled(await site.download(button(page, 'Download PDF')))).toEqual(['Maria', 'Sofia']);
  await expect(outdated(page)).toHaveCount(0);
  // What is changed after that is not in the file either, and everybody knows it.
  await field('city').fill('Varna');
  await expect(outdated(page)).toHaveCount(0);
});

test('so does whoever had something in the hand when the file came, unless it is back in its place', async ({ page, site }) => {
  const letGo = await askForFile(page, site);
  await site.drag(paper(page), [200, 200], [200, 300], WIDTH, async () => void await site.download(async () => letGo()));
  await expect(outdated(page)).toBeVisible();
  await button(page, 'Undo').click();
  await expect(outdated(page)).toHaveCount(0);
});

test.describe('inside another app', () => {
  test.skip(({ browserName }) => browserName === 'firefox', 'No app shows a page with the engine of Firefox');

  test('the page itself says it of a file that has to wait, and the tool does not say it again', async ({ page, site }) => {
    const sheet = await beInsideAnApp(page);
    const letGo = await askForFile(page, site);
    await sheet.next('too late');
    await site.clickAt(paper(page), [200, 300], WIDTH);
    letGo();
    await expect(outdated(page)).toHaveCount(1);
    await page.locator('.notice').filter({ has: outdated(page) }).getByRole('button', { name: 'Close' }).click();
    await expect(outdated(page)).toHaveCount(0);
  });

  test('the tool says it of a file that was taken at once', async ({ page, site }) => {
    await beInsideAnApp(page);
    const letGo = await askForFile(page, site);
    await site.clickAt(paper(page), [200, 300], WIDTH);
    letGo();
    await expect(outdated(page)).toHaveCount(1);
  });
});
