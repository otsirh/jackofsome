import { expect, pdf, test, type Locator } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName === 'webkit', 'Safari has no such mode. The WebKit of Playwright says that it does, and leaves every color as it is');
test.use({ contextOptions: { forcedColors: 'active' } });

/** Of the two inks the first is chosen. */
const [BLUE, BLACK] = ['#1c3296', '#111418'];

const form = () => pdf('form.pdf', [{
  text: 'Form',
  draw: (page, { doc, font }) => {
    const form = doc.getForm();
    form.createTextField('name').addToPage(page, { x: 100, y: 682, width: 300, height: 20, font });
    form.createCheckBox('agreed').addToPage(page, { x: 100, y: 642, width: 14, height: 14 });
    form.createCheckBox('informed').addToPage(page, { x: 140, y: 642, width: 14, height: 14 });
    const kind = form.createRadioGroup('kind');
    kind.addOptionToPage('old', page, { x: 100, y: 602, width: 14, height: 14 });
    kind.addOptionToPage('new', page, { x: 140, y: 602, width: 14, height: 14 });
  },
}]);

test('a page and what is on it are the same in high contrast', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(await form());
  await page.getByRole('textbox', { name: 'name' }).fill('Мария Петрова');
  await page.getByRole('checkbox', { name: 'agreed' }).check();
  await page.getByRole('radio').last().click();
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(page.getByRole('region', { name: 'Page 1' }).locator('[data-tool]'), [120, 300], 595);
  await page.keyboard.type('Agreed');
  await page.keyboard.press('Escape');
  for (const scheme of ['light', 'dark'] as const) {
    await site.chooseScheme(scheme);
    const name = await looks.screen(page.getByRole('textbox', { name: 'name' }));
    expect(name.at(name.width - 6, name.height / 2)).toBeColor('#e6ecff');
    expect(name.find('#000000', 60)).not.toBeNull();
    const text = await looks.screen(page.getByRole('application', { name: 'Agreed' }));
    expect(text.at(1, 1)).toBeColor('#ffffff');
    expect(text.find('#000000', 60)).not.toBeNull();
    /** Whether there is something black in the middle of it. There is a line around it in any case. */
    const isMarked = async (field: Locator) => {
      const look = await looks.screen(field);
      return look.part({ x: 5, y: 5, width: look.width - 10, height: look.height - 10 }).find('#000000', 60) !== null;
    };
    expect(await isMarked(page.getByRole('checkbox', { name: 'agreed' }))).toBe(true);
    expect(await isMarked(page.getByRole('checkbox', { name: 'informed' }))).toBe(false);
    expect(await isMarked(page.getByRole('radio').last())).toBe(true);
    expect(await isMarked(page.getByRole('radio').first())).toBe(false);
  }
});

test('a signature is made on white in high contrast, in the ink that is chosen', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(await form());
  await page.getByRole('button', { name: 'Signature' }).click();
  const dialog = page.getByRole('dialog');
  await site.drag(dialog.locator('canvas'), [60, 60], [200, 100]);
  for (const scheme of ['light', 'dark'] as const) {
    await site.chooseScheme(scheme);
    const pad = await looks.screen(dialog.locator('canvas'));
    expect(pad.at(5, 5)).toBeColor('#ffffff');
    expect(pad.find(BLUE, 40)).not.toBeNull();
    for (const [name, color] of [['Blue', BLUE], ['Black', BLACK]] as const) {
      const ink = await looks.screen(dialog.getByRole('button', { name }).locator('span').first());
      expect(ink.at(ink.width / 2, ink.height / 2)).toBeColor(color);
    }
  }
  await dialog.getByRole('tab', { name: 'Type' }).click();
  await dialog.getByRole('textbox').fill('M. Petrova');
  for (const scheme of ['light', 'dark'] as const) {
    await site.chooseScheme(scheme);
    for (const name of await dialog.getByRole('button', { name: 'M. Petrova' }).locator('span').all()) {
      const written = await looks.screen(name);
      expect(written.at(1, 1)).toBeColor('#ffffff');
      expect(written.find(BLUE, 40)).not.toBeNull();
    }
  }
});
