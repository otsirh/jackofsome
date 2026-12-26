import { expect, pdf, png, quarters, readPdf, test, type Page } from '@jackofsome/e2e';

const contract = () => pdf('Договор.pdf', ['Договор, първа страница', 'Договор, втора страница']);
const annex = () => pdf('annex.pdf', ['Annex']);

/** The pages as they are shown, each with its number and where it comes from. */
const tiles = (page: Page) => page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / });

test('the pages of two files dropped on the home page are put in order and thrown away', async ({ page, site }) => {
  await site.open('/');
  await site.drop([await contract(), await annex()]);
  await page.getByRole('button', { name: 'Organize PDF pages' }).click();
  await expect(page).toHaveTitle('Organize PDF pages · jackofsome');
  await expect(tiles(page)).toHaveCount(3);

  // One page by hand, and one with the button that does the same for a keyboard.
  await tiles(page).nth(2).dragTo(tiles(page).nth(0), { targetPosition: { x: 10, y: 60 } });
  await expect(tiles(page).nth(0)).toHaveAccessibleName('Page 1. annex.pdf');
  await page.getByRole('button', { name: 'Move later: Page 2' }).click();
  await expect(tiles(page).nth(1)).toHaveAccessibleName('Page 2. Договор.pdf, p. 2');
  await page.getByRole('button', { name: 'Delete: Page 3' }).click();

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  // Named after the file of its first page.
  expect(saved.name).toBe('annex-pages.pdf');
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['Annex', 'Договор, втора страница']);
});

// The README shows this one, as it is here.
test('a page is turned', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop([await pdf('a.pdf', ['First']), await pdf('b.pdf', ['Second'])]);
  await page.getByRole('button', { name: 'Rotate: Page 2' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages.map(({ text, rotate }) => [text, rotate])).toEqual([['First', 0], ['Second', 90]]);
});

test('a photo becomes a page of its own', async ({ page, site, looks }) => {
  await site.open('/');
  await site.drop([png('photo.png', 400, 300, quarters('#c03030', '#30a050', '#3050c0', '#e0c040')), await annex()]);
  await expect(tiles(page)).toHaveCount(2);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect(saved.name).toBe('photo-pages.pdf');
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', 'Annex']);

  // On paper as wide as it is, the right way up, with nothing cut off.
  const look = await looks.pdf(saved);
  const [red, green, blue, yellow] = ['#c03030', '#30a050', '#3050c0', '#e0c040'].map((color) => look.find(color, 12)!);
  expect(red).toBeNear({ width: green!.width, height: blue!.height }, 2);
  expect(red!.width / red!.height).toBeCloseTo(4 / 3, 1);
  expect(green).toBeNear({ x: red!.x + red!.width, y: red!.y }, 2);
  expect(blue).toBeNear({ x: red!.x, y: red!.y + red!.height }, 2);
  expect(yellow).toBeNear({ x: green!.x, y: blue!.y }, 2);
});

test('everyone can use it', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.expectAccessible();
  await site.drop([await contract(), await annex()]);
  await expect(tiles(page)).toHaveCount(3);
  await tiles(page).nth(1).click();
  await site.expectAccessible();
});
