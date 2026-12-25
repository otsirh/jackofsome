import { expect, pdf, readPdf, test, type Page } from '@jackofsome/e2e';

const WIDTH = 595;
/** The two colours a signature comes in, and the first is chosen. */
const BLUE = '#1c3296';

const form = () => pdf('Заявление.pdf', [
  {
    text: 'Заявление',
    draw: (page, { doc, font }) => {
      doc.getForm().createTextField('име').addToPage(page, { x: 100, y: 682, width: 300, height: 20, font });
      doc.getForm().createCheckBox('съгласен').addToPage(page, { x: 100, y: 642, width: 14, height: 14 });
    },
  },
  'Втора страница',
]);

/** The top of a page, where things are placed. */
const layer = (page: Page, number = 1) => page.getByRole('region', { name: `Page ${number}`, exact: true }).locator('[data-tool]');

test('a form dropped on the home page is filled in, written on and signed', async ({ page, site, looks }) => {
  await site.open('/');
  await site.drop(await form());
  await page.getByRole('button', { name: 'Fill and sign PDF' }).click();
  await expect(page).toHaveTitle('Fill and sign PDF · jackofsome');

  await page.getByRole('textbox', { name: 'име' }).fill('Мария Петрова');
  await page.getByRole('checkbox', { name: 'съгласен' }).check();
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(layer(page), [120, 300], WIDTH);
  await page.keyboard.type('Дата: 25.12.2026');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Signature' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Type' }).click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('М. Петрова');
  await dialog.getByRole('button', { name: 'Place signature' }).click();
  await expect(dialog).toBeHidden();
  const placed = (await layer(page).locator('[data-item]').last().boundingBox())!;
  const paper = (await layer(page).boundingBox())!;

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect(saved.name).toBe('Заявление-signed.pdf');
  const { pages: [first, second] } = await readPdf(saved);
  expect(first!.annotations).toEqual([
    expect.objectContaining({ field: 'име', value: 'Мария Петрова' }),
    expect.objectContaining({ field: 'съгласен', value: expect.not.stringMatching(/^(Off)?$/) }),
  ]);
  // A click marks the middle of the letters, and they stand on a line a little lower.
  expect(first!.items.find(({ text }) => text === 'Дата: 25.12.2026')).toBeNear({ x: 120, y: 303.6 });
  expect(second!.text).toBe('Втора страница');

  // The signature is where it was on the screen, in ink of its colour.
  const scale = WIDTH / paper.width;
  const ink = (await looks.pdf(saved, { scale: 2 })).find(BLUE, 40)!;
  expect(ink.x / 2).toBeGreaterThanOrEqual((placed.x - paper.x) * scale - 2);
  expect(ink.y / 2).toBeGreaterThanOrEqual((placed.y - paper.y) * scale - 2);
  expect((ink.x + ink.width) / 2).toBeLessThanOrEqual((placed.x + placed.width - paper.x) * scale + 2);
  expect((ink.y + ink.height) / 2).toBeLessThanOrEqual((placed.y + placed.height - paper.y) * scale + 2);
});

test('everyone can use it', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.expectAccessible();
  await site.drop(await form());
  await page.getByRole('button', { name: 'Check' }).click();
  await site.clickAt(layer(page), [300, 400], WIDTH);
  await site.expectAccessible();
  await page.getByRole('button', { name: 'Signature' }).click();
  // The hint lies on a canvas, and axe cannot tell what is on it. It is empty, so what shows is the paper behind it.
  await page.getByRole('dialog').locator('canvas').evaluate((canvas) => (canvas.style.visibility = 'hidden'));
  await site.expectAccessible();
});
