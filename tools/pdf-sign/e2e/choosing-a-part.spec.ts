import { expect, pdf, readPdf, test, type Page } from '@jackofsome/e2e';

const SIZE: [number, number] = [595, 300];
const SENTENCE = 'The deposit is 500 euro';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const box = (page: Page) => page.locator('[data-draft] textarea');
const items = (page: Page) => page.locator('[data-item]');

/** Presses in the middle of a text, goes over its beginning with the mouse, and on to another place. */
async function choose(page: Page, text: ReturnType<typeof box>, to: (start: { x: number; y: number }) => [number, number]): Promise<void> {
  const { x, y, width, height } = (await text.boundingBox())!;
  const middle = y + height / 2;
  await page.mouse.move(x + width / 2, middle);
  await page.mouse.down();
  await page.mouse.move(x + 4, middle, { steps: 4 });
  await page.mouse.move(...to({ x, y: middle }), { steps: 3 });
  await page.mouse.up();
}

test('a part of a text is chosen with the mouse, and nothing happens to the text wherever that ends', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', [{ text: 'Contract', size: SIZE }, { text: 'Annex', size: SIZE }]));
  const [first, second] = [page.getByRole('region', { name: 'Page 1' }), page.getByRole('region', { name: 'Page 2' })];
  await site.clickAt(first, [200, 150], SIZE[0]);
  await page.keyboard.type(SENTENCE);

  const other = (await second.boundingBox())!;
  const tool = (await button(page, 'Cross').boundingBox())!;
  const ends: Record<string, (start: { x: number; y: number }) => [number, number]> = {
    'beside the box': ({ x, y }) => [x - 20, y],
    'on another page': () => [other.x + 30, other.y + 30],
    'on the toolbar': () => [tool.x + tool.width / 2, tool.y + tool.height / 2],
  };
  for (const [where, to] of Object.entries(ends)) {
    await choose(page, box(page), to);
    await expect(box(page), where).toHaveValue(SENTENCE);
    await expect(items(page), where).toHaveCount(0);
    await expect(button(page, 'Cross'), where).toHaveAttribute('aria-pressed', 'false');
  }

  // A plain click beside the box goes on with the next text, as ever.
  await site.clickAt(first, [100, 220], SIZE[0]);
  await expect(items(page)).toHaveText(SENTENCE);
  await expect(box(page)).toHaveValue('');
  await page.keyboard.type('Sofia');
  // Last, because the Firefox of the tests never hears that the button was let go out there.
  await choose(page, box(page), ({ y }) => [-10, y]);
  await expect(box(page)).toHaveValue('Sofia');
  const saved = await site.download(() => page.keyboard.press('ControlOrMeta+s'));
  expect((await readPdf(saved)).pages[0]!.items.map(({ text }) => text)).toEqual(['Contract', SENTENCE, 'Sofia']);
});

test('a part of what is written in a field is chosen with the mouse, and no mark lands beside the field', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{
    text: 'Form', size: SIZE,
    draw: (sheet, { doc, font }) => doc.getForm().createTextField('name').addToPage(sheet, { x: 200, y: 140, width: 150, height: 20, font }),
  }]));
  const field = page.getByTitle('name', { exact: true });
  await field.fill('Ivan Petrov, Sofia');
  for (const tool of ['Check', 'Cross', 'Date', 'Text']) {
    await button(page, tool).click();
    await choose(page, field, ({ x, y }) => [x - 20, y]);
    await expect(field, tool).toHaveValue('Ivan Petrov, Sofia');
    await expect(items(page).or(box(page)), tool).toHaveCount(0);
  }
});

test('whatever opens the next text keeps the one that is being typed', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', [{ text: 'Contract', size: SIZE }]));
  await site.tabTo(button(page, 'Text'));
  await page.keyboard.press('Enter');
  await page.keyboard.type('Sofia');
  // By voice, a button is pressed without the focus going there.
  await button(page, 'Text').evaluate((element: HTMLElement) => element.click());
  await expect(box(page)).toHaveValue('');
  await expect(items(page)).toHaveText('Sofia');
});
