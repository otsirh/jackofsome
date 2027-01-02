import { expect, pdf, png, test, type Locator, type Page } from '@jackofsome/e2e';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const contract = (...pages: string[]) => pdf('contract.pdf', pages);
/** What the browser has kept from an earlier visit. */
const signed = {
  'jackofsome:pdf-sign:signature': JSON.stringify({
    src: `data:image/png;base64,${Buffer.from(png('signature.png', 300, 100, '#1c3296').bytes).toString('base64')}`, width: 300, height: 100,
  }),
};

/** Time enough to see what a press has done, and to mean the next one. It passes by the clock of the page. */
const look = (page: Page) => page.clock.runFor(600);

test.describe('a double click does what one click does', () => {
  test('pdf-pages: one page goes away, one moves by one place, and what is chosen stays chosen', async ({ page, site }) => {
    const pages = page.getByRole('listitem');
    const chosen = page.getByRole('button', { pressed: true });
    await page.clock.install();
    await site.open('/pdf-pages');
    await site.drop(await contract('One', 'Two', 'Three', 'Four'));
    await button(page, 'Delete: Page 1').dblclick();
    await expect(pages).toHaveText(['1 contract.pdf, p. 2', '2 contract.pdf, p. 3', '3 contract.pdf, p. 4']);
    await look(page);
    // This is for scrolling, as it is after one click, and does not press the bin that has come there.
    await page.keyboard.press('Space');
    await expect(pages).toHaveCount(3);
    await button(page, 'Move later: Page 1').dblclick();
    await expect(pages).toHaveText(['1 contract.pdf, p. 3', '2 contract.pdf, p. 2', '3 contract.pdf, p. 4']);

    await button(page, 'Select all').dblclick();
    await expect(chosen).toHaveCount(3);
    await button(page, 'Page 2. contract.pdf, p. 2').dblclick();
    await expect(chosen).toHaveCount(2);
  });

  test('resize: one image goes away', async ({ page, site }) => {
    await site.open('/resize');
    await site.drop(['one', 'two', 'three'].map((name) => png(`${name}.png`, 60, 40)));
    await button(page, 'Remove: one.png').dblclick();
    await expect(button(page, 'Remove: one.png')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Remove: ' })).toHaveCount(2);
  });

  test('pdf-redact: there is one box, and not a second one over it', async ({ page, site }) => {
    await site.open('/pdf-redact');
    await site.drop(await contract('One'));
    await button(page, 'Box').dblclick();
    await expect(page.getByRole('application', { name: 'Box' })).toHaveCount(1);
  });

  test('pdf-sign: there is one signature, and not a second one over it', async ({ page, site }) => {
    await site.open('/pdf-sign', { storage: signed });
    await site.drop(await contract('One'));
    await button(page, 'Signature').dblclick();
    await expect(page.locator('[data-item]')).toHaveCount(1);
  });

  test('pdf-sign: behind a dialog or a bin that has gone, nothing is put on the page', async ({ page, site }) => {
    const items = page.locator('[data-item]');
    await page.clock.install();
    await site.open('/pdf-sign');
    await site.drop(await contract('One'));
    await button(page, 'Check').click();
    await button(page, 'Signature').dblclick();
    await expect(page.getByRole('dialog')).toBeVisible();
    await look(page);
    await button(page, 'Cancel').dblclick();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(items).toHaveCount(0);

    await look(page);
    await site.clickAt(page.getByRole('region', { name: 'Page 1' }).locator('[data-tool]'), [100, 200], 595);
    await expect(items).toHaveCount(1);
    await button(page, 'Delete').dblclick();
    await expect(items).toHaveCount(0);
  });

  test('pdf-sign: what is chosen in a form stays chosen', async ({ page, site }) => {
    await site.open('/pdf-sign');
    await site.drop(await pdf('form.pdf', [{
      draw: (sheet, { doc }) => doc.getForm().createRadioGroup('Answer').addOptionToPage('yes', sheet, { x: 100, y: 642, width: 20, height: 20 }),
    }]));
    const yes = page.getByRole('radio', { name: 'Answer' });
    await yes.dblclick();
    await expect(yes).toBeChecked();
  });

  test('json: what is folded stays folded', async ({ page, site }) => {
    await site.open('/json');
    await page.getByRole('textbox', { name: 'JSON' }).fill('{"list": [1, 2]}');
    await button(page, 'Collapse list').dblclick();
    await expect(button(page, 'Expand list')).toBeVisible();
  });

  test('diff: the two texts have changed places', async ({ page, site }) => {
    const older = page.getByRole('textbox', { name: 'Old version' });
    await site.open('/diff');
    await older.fill('first');
    await page.getByRole('textbox', { name: 'New version' }).fill('second');
    await button(page, 'Swap').dblclick();
    await expect(older).toHaveValue('second');
  });

  test('the browser is asked for a file once, by a button and by a label', async ({ page, site }) => {
    const pickers: unknown[] = [];
    page.on('filechooser', (picker) => pickers.push(picker));
    const askTwice = async (target: Locator) => {
      await target.dblclick();
      await look(page);
      await Promise.all([page.waitForEvent('filechooser'), target.click()]);
    };
    await page.clock.install();
    await site.open('/pdf-sign');
    await askTwice(button(page, 'Choose a PDF'));
    expect(pickers).toHaveLength(2);

    await site.drop(await contract('One'));
    await button(page, 'Signature').click();
    await page.getByRole('tab', { name: 'Photo' }).click();
    await askTwice(page.getByText('Choose a photo of your signature'));
    expect(pickers).toHaveLength(4);
  });

  test('the home page: a tool opens, and what has come under the mouse there is not pressed', async ({ page, site }) => {
    const card = page.getByRole('link', { name: 'Mark up an image' });
    const choose = button(page, 'Choose an image');
    const pickers: unknown[] = [];
    page.on('filechooser', (picker) => pickers.push(picker));
    // In one column every tool on the home page reaches across the middle, which is where each has its own button.
    await page.setViewportSize({ width: 390, height: 664 });
    await page.clock.install();
    await site.open('/annotate');
    const { x, y } = (await choose.boundingBox())!;
    await site.open('/');
    await card.evaluate((element, top) => scrollBy(0, element.getBoundingClientRect().top - top), y);
    await page.mouse.move(x + 20, y + 10);
    const press = async (clickCount: number) => {
      await page.mouse.down({ clickCount });
      await page.mouse.up({ clickCount });
    };
    await press(1);
    await expect(choose).toBeVisible();
    await press(2);
    await look(page);
    await Promise.all([page.waitForEvent('filechooser'), press(1)]);
    expect(pickers).toHaveLength(1);
  });
});

test.describe('quick or slow, it takes one page, and whoever goes on takes more', () => {
  const NAMES = ['1', '2', '3', '4', '5', '6', '7', '8'];

  test('with a mouse, also in a hand that shakes', async ({ page, site }) => {
    const pages = page.getByRole('listitem');
    const bin = button(page, 'Delete: Page 1');
    let left = NAMES.length;
    const expectOneGone = async () => {
      left--;
      await expect(pages).toHaveText(NAMES.slice(-left).map((name, index) => `${index + 1} contract.pdf, p. ${name}`));
      await expect(pages.first().locator('[style*="rotate"]')).toHaveCSS('rotate', '0deg');
      await look(page);
    };
    await page.clock.install();
    await site.open('/pdf-pages');
    await site.drop(await contract(...NAMES));
    await bin.hover();
    const { x, y, width, height } = (await bin.boundingBox())!;
    // From here on time passes only when the test says so.
    await page.clock.pauseAt(Date.now() + 60_000);

    // The browser counts the clicks. How long it waits for the second one is set in the system.
    for (const pause of [100, 400, 900]) {
      for (const clickCount of [1, 2]) {
        await page.mouse.down({ clickCount });
        await page.mouse.up({ clickCount });
        await page.clock.runFor(pause);
      }
      await expectOneGone();
    }
    // If the mouse moves in between, the count starts anew. Beside the bin are the buttons that turn the page and move it.
    for (const beside of [-25, 5, 25]) {
      await page.mouse.click(x + width / 2, y + height / 2);
      await page.clock.runFor(300);
      await page.mouse.click(x + width / 2 + beside, y + height / 2);
      await expectOneGone();
    }
  });

  test('with a finger or a key', async ({ page, site, hasTouch }) => {
    const pages = page.getByRole('listitem');
    const bin = button(page, 'Delete: Page 1');
    let left = NAMES.length;
    await page.clock.install();
    await site.open('/pdf-pages');
    await site.drop(await contract(...NAMES));
    if (!hasTouch) await site.tabTo(bin);
    await expect(pages).toHaveCount(left);
    await page.clock.pauseAt(Date.now() + 60_000);

    const press = () => (hasTouch ? bin.tap() : page.keyboard.press('Enter'));
    for (const pause of [100, 400]) {
      await press();
      await page.clock.runFor(pause);
      await press();
      await expect(pages).toHaveCount(--left);
      await look(page);
    }
    // Not every one of these can count, but some do.
    for (let time = 0; time < 10; time++) {
      await press();
      await page.clock.runFor(150);
    }
    await expect(pages).toHaveCount(left - 3);
  });
});

test('a dialog that a key has closed stays closed when the key is pressed once more', async ({ page, site }) => {
  const dialog = page.getByRole('dialog');
  await page.clock.install();
  await site.open('/pdf-sign');
  await site.drop(await contract('One'));
  await expect(button(page, 'Signature')).toBeVisible();
  await page.clock.pauseAt(Date.now() + 60_000);

  await button(page, 'Signature').press('Enter');
  await button(page, 'Cancel').press('Enter');
  await expect(dialog).toBeHidden();
  await expect(button(page, 'Signature')).toBeFocused();
  await page.clock.runFor(200);
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await look(page);
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
});

test('zooming, turning and undoing count every click, however fast', async ({ page, site }) => {
  const turned = page.getByRole('listitem').first().locator('[style*="rotate"]');
  await site.open('/pdf-pages');
  await site.drop(await contract('One'));
  await button(page, 'Rotate: Page 1').click({ clickCount: 3 });
  await expect(turned).toHaveCSS('rotate', '270deg');
  await button(page, 'Undo').click({ clickCount: 2 });
  await expect(turned).toHaveCSS('rotate', '90deg');

  await site.open('/pdf-redact');
  await site.drop(await contract('One'));
  const paper = page.getByRole('region', { name: 'Page 1', exact: true });
  const { width } = (await paper.boundingBox())!;
  await button(page, 'Zoom in').click({ clickCount: 3 });
  await expect.poll(async () => (await paper.boundingBox())!.width / width).toBeCloseTo(1.2 ** 3, 1);
});
