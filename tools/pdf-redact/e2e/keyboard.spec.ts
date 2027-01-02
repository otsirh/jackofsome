import { expect, rawPdf, stream, test, type Page, type Site } from '@jackofsome/e2e';

const [WIDTH, HEIGHT] = [595, 842];

/** Two pages with the same name on each, whose middle is here. A box that the keyboard makes hides all of it. */
const NAME = { x: 97, y: 96 };
const contract = () => rawPdf('contract.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: `<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /Font << /F1 6 0 R >> >> >>`,
  3: '<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>',
  4: '<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>',
  5: stream('BT /F1 12 Tf 60 742 Td (Maria Petrova) Tj ET'),
  6: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const boxes = (page: Page) => page.getByRole('application', { name: 'Box' });

async function press(page: Page, key: string, times = 1): Promise<void> {
  for (let time = 0; time < times; time++) await page.keyboard.press(key);
}

/** With one box on the first page, put there by a person who has only a keyboard. */
async function openWithBox(page: Page, site: Site): Promise<void> {
  await site.putMouseAway();
  await site.open('/pdf-redact');
  await site.drop(contract());
  await site.tabTo(button(page, 'Box'));
  await page.keyboard.press('Enter');
  await expect(boxes(page)).toBeFocused();
}

test('from a box the keyboard goes back to the button that makes one: with Esc, when it is deleted, and when it is undone', async ({ page, site }) => {
  await openWithBox(page, site);
  await press(page, 'Escape');
  await expect(button(page, 'Box')).toBeFocused();
  await press(page, 'Enter');
  await expect(boxes(page)).toHaveCount(2);

  // From one of its corners as well.
  await site.tabTo(button(page, 'Top left corner'));
  await press(page, 'Delete');
  await expect(boxes(page)).toHaveCount(1);
  await expect(button(page, 'Box')).toBeFocused();

  await press(page, 'Enter');
  await expect(boxes(page)).toHaveCount(2);
  await press(page, 'ControlOrMeta+z');
  await expect(boxes(page)).toHaveCount(1);
  await expect(button(page, 'Box')).toBeFocused();
});

test('when what was found is covered, the keyboard goes on to the button that makes the file', async ({ page, site }) => {
  await openWithBox(page, site);
  const [box, paper] = [(await boxes(page).boundingBox())!, (await page.getByRole('region', { name: 'Page 1', exact: true }).boundingBox())!];
  const scale = paper.width / WIDTH;
  const steps = {
    x: (NAME.x - (box.x + box.width / 2 - paper.x) / scale) / 10,
    y: (NAME.y - (box.y + box.height / 2 - paper.y) / scale) / 10,
  };
  await press(page, `Shift+Arrow${steps.x < 0 ? 'Left' : 'Right'}`, Math.round(Math.abs(steps.x)));
  await press(page, `Shift+Arrow${steps.y < 0 ? 'Up' : 'Down'}`, Math.round(Math.abs(steps.y)));

  const warning = page.getByRole('alert');
  await site.tabTo(button(page, 'Download PDF'));
  await page.keyboard.press('Enter');
  await expect(warning).toContainText('The same text is in other places too');
  await site.tabTo(button(page, 'Cover it there too'));
  await page.keyboard.press('Enter');
  await expect(warning).toContainText('Boxes added: 1');
  await expect(button(page, 'Download PDF')).toBeFocused();
});

test('a box stays over the name when somebody presses what belongs to the browser', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(contract());
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [55, 84], [140, 108], WIDTH);
  await expect(boxes(page)).toBeFocused();
  const placeOf = async () => boxes(page).evaluate((box) => [box.style.left, box.style.top, box.style.width, box.style.height].join(' '));
  const place = await placeOf();

  // The box has the focus from being drawn. With these keys a person wants to scroll, or to go back.
  for (const from of [boxes(page), button(page, 'Bottom left corner')]) {
    await from.focus();
    for (const held of ['Alt', 'Control', 'Meta']) {
      await page.keyboard.down(held);
      for (let time = 0; time < 5; time++) await page.keyboard.down('ArrowDown');
      await page.keyboard.up('ArrowDown');
      expect(await placeOf(), held).toBe(place);
      await page.keyboard.press('Backspace');
      await page.keyboard.up(held);
      await expect(boxes(page), held).toHaveCount(1);
    }
  }

  // Without them the keys are for the box.
  await boxes(page).focus();
  await press(page, 'ArrowDown');
  expect(await placeOf()).not.toBe(place);
  await press(page, 'Backspace');
  await expect(boxes(page)).toHaveCount(0);
});

test('a box that the arrow keys move stays in sight, and does not go under the toolbar', async ({ page, site }) => {
  await openWithBox(page, site);
  await press(page, 'Shift+ArrowDown', 60);
  await expect(boxes(page)).toBeInViewport({ ratio: 1 });
  await press(page, 'Shift+ArrowUp', 60);
  const [box, bar] = [(await boxes(page).boundingBox())!, (await page.getByRole('toolbar').boundingBox())!];
  expect(box.y).toBeGreaterThan(bar.y + bar.height);
});
