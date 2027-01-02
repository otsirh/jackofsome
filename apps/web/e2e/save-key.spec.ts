import { beInsideAnApp, expect, pdf, png, readPdf, test, textOf, type Page, type Place } from '@jackofsome/e2e';
import { AT_WORK, button, FILES, isAsked, storage } from './atWork.ts';

// Ctrl+S, or ⌘S on a Mac, saves the web page. Whoever has something open in a tool means their work, so there the key presses
// the button for the finished file.

const WIDTH = 595;
/** The top of a page, where things are placed. */
const layer = (page: Page) => page.getByRole('region', { name: 'Page 1', exact: true }).locator('[data-tool]');

/** Does something with the key, and says whether the page has kept it from the browser every time. */
async function keeps(page: Page, act: () => Promise<unknown>): Promise<boolean> {
  await page.evaluate(() => {
    const heard: Event[] = [];
    window.addEventListener('keydown', (event) => event.code === 'KeyS' && heard.push(event), true);
    Object.assign(window, { heard });
  });
  await act();
  const kept = await page.evaluate(() => (window as unknown as { heard: Event[] }).heard.map(({ defaultPrevented }) => defaultPrevented));
  expect(new Set(kept).size, `The page does the same with every press: ${kept}`).toBe(1);
  return kept[0]!;
}
const press = (page: Page, keys = 'ControlOrMeta+s') => keeps(page, () => page.keyboard.press(keys));

for (const [tool, work] of Object.entries(AT_WORK)) {
  test(`the key gives the file that the button gives, and the button says so: ${tool}`, async ({ page, site }) => {
    const [name, file] = FILES[tool]!;
    await site.open(`/${tool}`, { storage });
    expect(await press(page), 'The page keeps the key with nothing open').toBe(false);
    await work(page, site);
    let isKept = false;
    const saved = await site.download(async () => void (isKept = await press(page)));
    expect(saved.name).toBe(file);
    expect(isKept, 'The page keeps the key with something open').toBe(true);

    const [isMac, hasMouse] = await page.evaluate(() => [/^Mac/.test(navigator.platform), matchMedia('(any-hover: hover)').matches]);
    await expect(button(page, name)).toHaveAttribute('aria-keyshortcuts', isMac ? 'Meta+S' : 'Control+S');
    // Only for whoever has a mouse, and a screen reader does not read out the same once more.
    await expect(button(page, name).getByTitle(isMac ? /⌘S/ : /Ctrl\+S/)).toHaveCount(hasMouse ? 1 : 0);
    await expect(button(page, name)).toHaveAccessibleDescription('');
  });
}

test('where there is nothing to save, and with Shift, the key stays with the browser', async ({ page, site }) => {
  await site.open('/');
  expect(await press(page), 'on the home page').toBe(false);
  await site.open('/diff');
  for (const [name, text] of [['Old version', 'One'], ['New version', 'Two']] as const) await page.getByRole('textbox', { name }).fill(text);
  expect(await press(page), 'in diff').toBe(false);
  await site.open('/json');
  await page.getByRole('textbox', { name: 'JSON' }).fill('[1,2]');
  await expect(button(page, 'Download')).toBeVisible();
  expect(await press(page, 'ControlOrMeta+Shift+s'), 'with Shift').toBe(false);
  // On a keyboard with other letters it is the key in the same place.
  const saved = await site.download(() => page.evaluate(() => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ы', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true }));
  }));
  expect(textOf(saved)).toBe('[\n  1,\n  2\n]');
});

test('the key works in a field and in a menu of a form, and leaves the person there', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{
    draw: (sheet, { doc }) => {
      const form = doc.getForm();
      form.createTextField('name').addToPage(sheet, { x: 60, y: 700, width: 200, height: 24 });
      const city = form.createDropdown('city');
      city.addOptions(['Sofia', 'Varna']);
      city.addToPage(sheet, { x: 60, y: 600, width: 200, height: 24 });
    },
  }]));
  const values = async () => {
    const { pages } = await readPdf(await site.download(() => press(page)));
    return Object.fromEntries(pages[0]!.annotations.map(({ field, value }) => [field, String(value ?? '')]));
  };
  const name = page.getByRole('textbox', { name: 'name' });
  await name.click();
  await page.keyboard.type('Maria');
  expect(await values()).toMatchObject({ name: 'Maria' });
  await expect(name).toBeFocused();
  await page.keyboard.type(' Petrova');
  const city = page.getByRole('combobox', { name: 'city' });
  await city.focus();
  await city.selectOption('Varna');
  expect(await values()).toMatchObject({ name: 'Maria Petrova', city: 'Varna' });
  await expect(city).toBeFocused();
  // Without a change it would be the file from before, pressed for twice.
  await city.selectOption('Sofia');
  await site.languageMenu.focus();
  expect(await values()).toMatchObject({ name: 'Maria Petrova', city: 'Sofia' });
});

test.describe('a text that is being typed is in the file, and the person goes on typing', () => {
  test('on a page', async ({ page, site }) => {
    await site.open('/pdf-sign');
    await site.drop(await pdf('contract.pdf', ['']));
    await site.clickAt(layer(page), [120, 300], WIDTH);
    const box = page.getByRole('textbox', { name: 'Text' });
    const save = async () => (await readPdf(await site.download(() => press(page)))).pages[0]!.text;
    await page.keyboard.type('Maria');
    expect(await isAsked(page)).toBe(true);
    expect(await save()).toBe('Maria');
    await expect(box).toBeFocused();
    await expect.poll(() => isAsked(page)).toBe(false);
    await page.keyboard.type(' Petrova');
    await expect(box).toHaveValue('Maria Petrova');
    expect(await isAsked(page)).toBe(true);
    expect(await save()).toBe('Maria Petrova');
    await expect.poll(() => isAsked(page)).toBe(false);
    // Once the text is done, it is still what is in the file, and so is what redo brings back.
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    expect(await isAsked(page)).toBe(false);
    await button(page, 'Undo').click();
    await expect(page.getByRole('application', { name: 'Maria Petrova' })).toBeHidden();
    expect(await isAsked(page)).toBe(false);
  });

  test('on a page, and cannot be written', async ({ page, site }) => {
    await site.open('/pdf-sign');
    await site.drop(await pdf('contract.pdf', ['', '', '']));
    await site.clickAt(layer(page), [120, 100], WIDTH);
    const box = page.getByRole('textbox', { name: 'Text' });
    await page.keyboard.insertText('Maria 👍');
    // Firefox brings what is typed into view a moment later, and that must not come after the page has been moved.
    await site.comeToRest();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(box).not.toBeInViewport();
    expect(await press(page)).toBe(true);
    await expect(page.getByRole('alert')).toContainText('👍');
    await expect(box).toBeInViewport();
    await expect(box).toBeFocused();
    await page.keyboard.press('Backspace');
    expect((await readPdf(await site.download(() => press(page)))).pages[0]!.text).toBe('Maria');
  });

  test('on a picture', async ({ page, site, looks }) => {
    await site.open('/annotate');
    await site.drop(png('shot.png', 340, 500, '#ffffff'));
    await button(page, 'Text').click();
    await site.clickAt(page.locator('canvas'), [40, 60], 340);
    const box = page.locator('textarea');
    /** How wide the red letters are in the file. */
    const save = async () => (await looks.picture(await site.download(() => press(page)))).find('#e0261b', 60)?.width ?? 0;
    await page.keyboard.type('Maria');
    expect(await isAsked(page)).toBe(true);
    const width = await save();
    expect(width).toBeGreaterThan(20);
    await expect(box).toBeFocused();
    await expect.poll(() => isAsked(page)).toBe(false);
    // If the text was done, this key would take away all of it.
    await page.keyboard.press('Backspace');
    await page.keyboard.type('a Petrova');
    await expect(box).toHaveValue('Maria Petrova');
    expect(await isAsked(page)).toBe(true);
    expect(await save()).toBeGreaterThan(2 * width);
    await expect.poll(() => isAsked(page)).toBe(false);
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    expect(await isAsked(page)).toBe(false);
    await button(page, 'Undo').click();
    await expect(page.locator('[data-shape]')).toHaveCount(0);
    expect(await isAsked(page)).toBe(false);
  });

  test('by an input method, which is still at work', async ({ page, site }) => {
    await site.open('/pdf-sign');
    await site.drop(await pdf('contract.pdf', ['']));
    await site.clickAt(layer(page), [120, 300], WIDTH);
    await site.compose('g', '안녕');
    const saved = await site.download(() => page.evaluate(() => {
      // As a Mac tells of it: ⌘ is never for the input method, and what was typed last may still be changed.
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', {
        key: 's', code: 'KeyS', keyCode: 83, metaKey: true, isComposing: true, bubbles: true, cancelable: true,
      }));
    }));
    expect((await readPdf(saved)).pages[0]!.text).toBe('안녕');
  });
});

test('in an open dialog nothing is saved, neither the file nor the web page', async ({ page, site }) => {
  site.expectError(/No password given/);
  await site.open('/pdf-sign');
  await site.drop(await pdf('locked.pdf', ['Contract'], { password: 'open sesame' }));
  const password = page.getByRole('dialog');
  await expect(password).toBeVisible();
  // Nothing is open yet, but the web page is not what anybody wants here either.
  expect(await press(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(password).toBeHidden();
  expect(await press(page)).toBe(false);

  await site.drop(await pdf('contract.pdf', ['Contract']));
  await button(page, 'Signature').click();
  await expect(page.getByRole('dialog', { name: 'Your signature' })).toBeVisible();
  expect(await press(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // One that had been asked for in the dialog would have come by now, and nobody has asked for it.
  expect((await site.download(() => press(page))).name).toBe('contract-filled.pdf');
});

test('while the button is off, nothing is saved, neither the file nor the web page', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await expect(button(page, 'Download PDF')).toBeDisabled();
  expect(await press(page), 'without a box').toBe(true);

  // Some of the pages have not arrived yet.
  await site.open('/pdf-pages');
  const letCome = await site.holdFile('late.pdf');
  await site.drop([await pdf('here.pdf', ['One']), await pdf('late.pdf', ['Two'])]);
  await expect(button(page, 'Undo')).toBeVisible();
  await expect(button(page, 'Download PDF')).toBeDisabled();
  expect(await press(page), 'while a file is on its way').toBe(true);
  await letCome();
  await expect(button(page, 'Download PDF')).toBeEnabled();
  expect((await readPdf(await site.download(() => press(page)))).pages).toHaveLength(2);

  // Of a text with a mistake in it no file can be made, and there is no button for it.
  await site.open('/json');
  const box = page.getByRole('textbox', { name: 'JSON' });
  await box.fill('{"a":');
  await expect(button(page, 'Show in text')).toBeVisible();
  expect(await press(page), 'with a mistake').toBe(true);
  await box.fill('');
  await expect(button(page, 'Show in text')).toBeHidden();
  expect(await press(page), 'with nothing').toBe(false);
});

test('pressed while the file is being made, it gives no second one', async ({ page, site }) => {
  await site.open('/resize');
  await site.drop([png('one.png', 60, 40), png('two.png', 60, 40)]);
  await expect(button(page, 'Download all')).toBeEnabled();
  // From here on nothing but the archive reads the images.
  const letGo = await site.holdNextFile();
  const saved = await site.download(async () => {
    await press(page);
    await expect(page.getByText('Preparing…', { exact: true })).toBeVisible();
    expect(await press(page)).toBe(true);
    await letGo();
  });
  expect(saved.name).toBe('images.zip');
  await expect(button(page, 'Download all')).toBeEnabled();
  // Another one would have come before this.
  await button(page, 'Remove: two.png').click();
  expect((await site.download(() => press(page))).name).toBe('one.jpg');
});

test('held down or pressed twice it gives one file, and a few seconds later another one', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/json');
  await page.getByRole('textbox', { name: 'JSON' }).fill('[1,2]');
  await expect(button(page, 'Download')).toBeVisible();
  // From here on time passes only when the test says so.
  await page.clock.pauseAt(Date.now() + 60_000);

  await site.download(() => press(page));
  await press(page);
  await page.clock.runFor(2000);
  // Held down, a key repeats by itself, for as long as somebody likes.
  const isKept = await keeps(page, async () => {
    await page.keyboard.down('ControlOrMeta');
    await site.download(() => page.keyboard.down('s'));
    for (let more = 0; more < 40; more++) {
      await page.clock.runFor(90);
      await page.keyboard.down('s');
    }
    await page.keyboard.up('s');
    await page.keyboard.up('ControlOrMeta');
  });
  expect(isKept).toBe(true);

  await page.clock.runFor(2000);
  await site.download(() => press(page));
  await button(page, 'One line').click();
  // As long as that click is still going on, the key waits for its end.
  await page.clock.runFor(200);
  expect(textOf(await site.download(() => press(page)))).toBe('[1,2]');
});

test('a question stays a question, however often the key is pressed', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Maria Petrova', 'Maria Petrova']));
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [50, 60], [200, 90], WIDTH);
  for (let times = 0; times < 3; times++) {
    expect(await press(page)).toBe(true);
    await expect(button(page, 'Download as it is')).toBeVisible();
  }
  const covered = await site.download(button(page, 'Download as it is'));
  expect((await readPdf(covered)).pages.map(({ text }) => text)).toEqual(['', 'Maria Petrova']);

  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{
    draw: (sheet, { doc }) => doc.getForm().createTextField('name').addToPage(sheet, { x: 60, y: 700, width: 60, height: 12 }),
  }]));
  await page.getByRole('textbox', { name: 'name' }).fill('Maria Petrova '.repeat(20));
  for (let times = 0; times < 3; times++) {
    expect(await press(page)).toBe(true);
    await expect(button(page, 'Download anyway')).toBeVisible();
    await expect(button(page, 'Download PDF')).toBeEnabled();
  }
  expect((await site.download(button(page, 'Download anyway'))).name).toBe('form-filled.pdf');
});

test('what is in the hand is in the file as it is let go', async ({ page, site, looks }) => {
  const [from, to]: Place[] = [[100, 100], [300, 250]];
  await site.open('/annotate');
  await site.drop(png('shot.png', 600, 400));
  await button(page, 'Box').click();
  // Twice, because one key alone may be pressed by mistake.
  const drawn = await site.download(() => site.drag(page.locator('canvas'), from!, to!, 600, async () => {
    for (let times = 0; times < 2; times++) expect(await press(page)).toBe(true);
  }));
  expect((await looks.picture(drawn)).find('#e0261b')).toBeNear({ x: 100, y: 100, width: 200, height: 150 }, 8);

  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['']));
  await button(page, 'Check').click();
  await site.clickAt(layer(page), from!, WIDTH);
  const moved = await site.download(() => site.drag(layer(page), from!, to!, WIDTH, () => press(page)));
  const mark = (await looks.pdf(moved)).find('#000000', 200)!;
  expect([mark.x + mark.width / 2, mark.y + mark.height / 2]).toEqual([expect.closeTo(300, -1.2), expect.closeTo(250, -1.2)]);
});

test('it does not wait for a finger of which nobody says that it was lifted', async ({ page, site }) => {
  await site.open('/json');
  const input = page.getByRole('textbox', { name: 'JSON' });
  await input.fill('[1,2]');
  await expect(button(page, 'Download')).toBeVisible();
  // On the cursor, which brings up the menu of the system. Safari on an iPad tells of nothing but the press.
  await input.evaluate((input) => input.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch', bubbles: true })));
  await site.download(() => press(page));
});

test('the person is led to what the tool has to say, as after a press on the button', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['One', 'Two', 'Three']));
  await site.drag(page.getByRole('region', { name: 'Page 3', exact: true }), [100, 300], [300, 340], WIDTH);
  await site.download(async () => {
    await press(page);
    // Many press everything twice. By now the button is off, and cannot tell of it any more.
    await press(page);
  });
  await expect(page.getByRole('heading', { name: 'Downloaded and checked' })).toBeInViewport();
});

test('inside another app the key opens the share sheet', async ({ page, site, browserName }) => {
  test.skip(browserName === 'firefox', 'No app shows a page with the engine of Firefox');
  const sheet = await beInsideAnApp(page);
  await site.open('/json');
  await page.getByRole('textbox', { name: 'JSON' }).fill('[1,2]');
  await expect(button(page, 'Download')).toBeVisible();
  expect(await press(page)).toBe(true);
  await expect.poll(async () => (await sheet.files()).map(({ name, pressed }) => [name, pressed])).toEqual([['data.json', true]]);
});
