import { expect, pdf, png, test, type Locator, type Page, type Site } from '@jackofsome/e2e';

// A browser takes the focus away from a button that is switched off or goes away. It is on nothing then: no frame shows
// where one is, and Enter does nothing. None of these tests has a mouse, but for the last.

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function press(page: Page, site: Site, target: Locator): Promise<void> {
  await site.tabTo(target);
  await page.keyboard.press('Enter');
}

/** Presses Enter on what has the focus now, once there was time to see what that is. Pressed sooner, it is a double click. */
async function pressNext(page: Page): Promise<void> {
  await page.clock.runFor(600);
  await page.keyboard.press('Enter');
}

async function expectOff(target: Locator): Promise<void> {
  await expect(target).toBeDisabled();
  await expect(target).toBeFocused();
}

/** The part of a tool that makes the file is fetched apart. It does not arrive until it is let go. */
async function holdBack(page: Page, part: RegExp) {
  let letGo = () => {};
  const free = new Promise<void>((resolve) => (letGo = resolve));
  await page.route(part, async (route) => {
    await free;
    await route.continue();
  });
  return letGo;
}

test.describe('"Download" keeps the focus while the file is being made, and when it is there', () => {
  /** Presses the button and looks at it while it is `busy`, which it is until the tool can go on. */
  const download = async (page: Page, site: Site, name: string, busy: string, letGo: () => unknown) => {
    await site.tabTo(button(page, name));
    await site.download(async () => {
      await page.keyboard.press('Enter');
      await expect(button(page, name)).toContainText(busy);
      await expectOff(button(page, name));
      // The person looks into another window meanwhile. For the page this is as if the focus went somewhere else.
      await button(page, name).dispatchEvent('focusout');
      await letGo();
    });
    await expect(button(page, name)).toBeEnabled();
    await expect(button(page, name)).toBeFocused();
  };

  test('pdf-pages', async ({ page, site }) => {
    const letGo = await holdBack(page, /\/assets\/assemble-/);
    await site.open('/pdf-pages');
    await site.drop(await pdf('contract.pdf', ['First', 'Second']));
    await download(page, site, 'Download PDF', 'Saving…', letGo);
  });

  test('pdf-redact', async ({ page, site }) => {
    const letGo = await holdBack(page, /\/assets\/save-/);
    await site.open('/pdf-redact');
    await site.drop(await pdf('contract.pdf', ['First']));
    await press(page, site, button(page, 'Box'));
    await download(page, site, 'Download PDF', 'Page 1 of 1…', letGo);
  });

  test('pdf-sign', async ({ page, site }) => {
    const letGo = await holdBack(page, /\/assets\/export-/);
    await site.open('/pdf-sign');
    await site.drop(await pdf('contract.pdf', ['First']));
    await download(page, site, 'Download PDF', 'Preparing…', letGo);
  });

  test('resize, with several images', async ({ page, site }) => {
    await site.open('/resize');
    await site.drop([png('one.png', 60, 40), png('two.png', 60, 40)]);
    await expect(button(page, 'Download all')).toBeEnabled();
    // From here on nothing but the archive reads the images.
    await download(page, site, 'Download all', 'Preparing…', await site.holdNextFile());
  });
});

test('a button with nothing left to do keeps the focus, and does nothing', async ({ page, site }) => {
  const pages = page.getByRole('listitem');
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['First', 'Second', 'Third']));
  await press(page, site, button(page, 'Move later: Page 2'));
  // It is the last one now.
  await expectOff(button(page, 'Move later: Page 3'));
  await page.keyboard.press('Enter');
  await expect(pages).toHaveText(['1 contract.pdf, p. 1', '2 contract.pdf, p. 3', '3 contract.pdf, p. 2']);

  await press(page, site, button(page, 'Undo'));
  await expectOff(button(page, 'Undo'));
  await press(page, site, button(page, 'Redo'));
  await expectOff(button(page, 'Redo'));

  // Every page that was chosen is gone, and there is none left to delete.
  await press(page, site, button(page, 'Select all'));
  await press(page, site, button(page, 'Delete'));
  await expect(pages).toHaveCount(0);
  await expectOff(button(page, 'Delete'));
});

test.describe('when one of several goes away with the focus on it, the one that takes its place has it', () => {
  test('pdf-pages', async ({ page, site }) => {
    const pages = page.getByRole('listitem');
    await page.clock.install();
    await site.open('/pdf-pages');
    await site.drop(await pdf('contract.pdf', ['One', 'Two', 'Three', 'Four']));
    await site.tabTo(button(page, 'Delete: Page 2'));
    // The key is still down when the next page has come, and only one was meant.
    for (let time = 0; time < 5; time++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(pages).toHaveText(['1 contract.pdf, p. 1', '2 contract.pdf, p. 3', '3 contract.pdf, p. 4']);
    await expect(button(page, 'Delete: Page 2')).toBeFocused();

    // With the key instead of the button. The next page is the last one and cannot be moved on, so it has the focus itself.
    await press(page, site, button(page, 'Page 2. contract.pdf, p. 3'));
    await site.tabTo(button(page, 'Move later: Page 2'));
    await page.keyboard.press('Delete');
    await expect(pages).toHaveText(['1 contract.pdf, p. 1', '2 contract.pdf, p. 4']);
    await expect(button(page, 'Page 2. contract.pdf, p. 4')).toBeFocused();

    // Behind the last one there is none, and the one before it is next.
    await press(page, site, button(page, 'Delete: Page 2'));
    await expect(button(page, 'Delete: Page 1')).toBeFocused();
    await pressNext(page);
    await expect(pages).toHaveCount(0);
    await expect(button(page, 'Add files')).toBeFocused();
  });

  test('resize', async ({ page, site }) => {
    await page.clock.install();
    await site.open('/resize');
    await site.drop(['one', 'two', 'three'].map((name) => png(`${name}.png`, 60, 40)));
    await press(page, site, button(page, 'Remove: two.png'));
    await expect(button(page, 'Remove: three.png')).toBeFocused();
    await pressNext(page);
    await expect(button(page, 'Remove: one.png')).toBeFocused();
    await pressNext(page);
    await expect(button(page, 'Choose images')).toBeFocused();
  });
});

test('after a click the space bar scrolls, and does not press the button once more', async ({ page, site }) => {
  const letGo = await holdBack(page, /\/assets\/assemble-/);
  await site.open('/pdf-pages');
  await site.drop(await pdf('long.pdf', Array.from({ length: 40 }, (_, index) => `No. ${index}`)));
  await site.download(async () => {
    await button(page, 'Download PDF').click();
    await expect(page.getByText('Saving…', { exact: true })).toBeDisabled();
    letGo();
  });
  await expect(button(page, 'Download PDF')).toBeEnabled();
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});
