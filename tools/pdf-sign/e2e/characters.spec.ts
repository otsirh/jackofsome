import { expect, pdf, readPdf, test, type Page } from '@jackofsome/e2e';

const WIDTH = 595;

/** The top of a page, where things are placed. */
const layer = (page: Page, number = 1) => page.getByRole('region', { name: `Page ${number}`, exact: true }).locator('[data-tool]');

/** Pastes a text where the cursor is. What the page does not take, a browser puts in as it is. */
const paste = (page: Page, text: string) =>
  page.evaluate((text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    // Firefox leaves it out if it is handed over the usual way.
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    if (document.activeElement!.dispatchEvent(event)) document.execCommand('insertText', false, text);
  }, text);

/** Three pages. On the first there is a field for a name, and one for the ten digits of a phone number. */
const form = () => pdf('Договор.pdf', [
  {
    draw: (page, { doc, font }) => {
      doc.getForm().createTextField('име').addToPage(page, { x: 100, y: 682, width: 300, height: 20, font });
      const phone = doc.getForm().createTextField('телефон');
      phone.setMaxLength(10);
      phone.addToPage(page, { x: 100, y: 642, width: 300, height: 20, font });
    },
  },
  '',
  '',
]);

test('a copied text is the same in the file as on the screen', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  // Low enough to be seen whole.
  await site.drop(await pdf('Договор.pdf', [{ size: [WIDTH, 250] }]));
  await site.clickAt(layer(page), [200, 60], WIDTH);
  // From Word: line breaks of Shift+Enter, bullets and marks of its Wingdings font, tabs, and three characters that show nothing.
  await paste(page, '\ufeffСъгласен съм:\v\uf0b7\tс условията \uf0fc\v\uf0b7\tс цената\u200b \uf0fb\0');
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('Съгласен съм:\n•    с условията ✓\n•    с цената ✗');
  await page.keyboard.press('Escape');
  // A Persian word with spaces after it. They are on its left, but Safari shows it as if they were not there. What keeps
  // two of its letters apart comes by itself, as it does from people whose keyboard has no key for it.
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(layer(page), [60, 180], WIDTH);
  for (const part of ['می', '\u200c', 'خواهم   ']) await paste(page, part);
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('می\u200cخواهم   ');
  await page.keyboard.press('Escape');

  // First the file: it waits for its fonts, and from then on the screen has them too.
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const { width } = (await layer(page).boundingBox())!;
  const shown = (await looks.screen(layer(page))).find('#000000', 160)!;
  expect((await looks.pdf(saved, { scale: width / WIDTH })).find('#000000', 160)).toBeNear(shown, 2);
  expect((await readPdf(saved)).pages[0]!.text.replaceAll(/ +/g, ' ')).toContain('Съгласен съм:\n• с условията ✓\n• с цената ✗');
});

test('what cannot be written is named and shown, until all of it is mended', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await form());
  const [name, message] = [page.getByRole('textbox', { name: 'име' }), page.getByRole('alert')];
  const download = page.getByRole('button', { name: 'Download PDF' });
  await name.fill('Мария 👍🏽');
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(layer(page, 3), [100, 600], WIDTH);
  await paste(page, 'Благодаря за всичко! 😀 Мария \uf0c4');
  await page.keyboard.press('Escape');
  await layer(page).scrollIntoViewIfNeeded();
  await download.click();

  const text = layer(page, 3).locator('[data-item]');
  await expect(message).toHaveText(/ page 3, in “…аря за всичко! 😀 Мария .”, .*: 😀 U\+F0C4 \(unknown symbol\)\./);
  // The words of the person stand apart, or Arabic ones would turn the sentence around.
  await expect(message.locator('bdi')).toHaveText([/^…аря за всичко! 😀 Мария .$/, 'U+F0C4']);
  await expect(text).toBeFocused();
  await expect(text).toBeInViewport({ ratio: 1 });
  await expect(message).toBeInViewport({ ratio: 1 });

  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: 'Text' }).fill('Благодаря за всичко!');
  await page.keyboard.press('Escape');
  await download.click();
  await expect(message).toHaveText(/ page 1, in “Мария 👍🏽”, .*: 👍🏽\./);
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport({ ratio: 1 });

  await name.fill('Мария');
  const { pages: [first, , third] } = await readPdf(await site.download(download));
  expect(first!.annotations[0]).toMatchObject({ field: 'име', value: 'Мария' });
  expect(third!.text).toBe('Благодаря за всичко!');
  await expect(message).toBeHidden();
});

test('whoever writes on while a font is coming keeps the cursor when the message arrives', async ({ page, site }) => {
  let letThrough = () => {};
  const free = new Promise<void>((resolve) => (letThrough = resolve));
  await page.route(/NotoSansArabic/, async (route) => {
    await free;
    await route.continue();
  });
  await site.open('/pdf-sign');
  await site.drop(await form());
  await page.getByRole('textbox', { name: 'име' }).fill('سلام 👍');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await page.getByRole('button', { name: 'Loading font…' }).waitFor();
  const phone = page.getByRole('textbox', { name: 'телефон' });
  await phone.click();
  await page.keyboard.type('0888');
  letThrough();
  await expect(page.getByRole('alert')).toContainText('👍');
  await page.keyboard.type(' 123');
  await expect(phone).toHaveValue('0888 123');
});

test('a number pasted into a field for so many digits keeps the last one', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await form());
  const phone = page.getByRole('textbox', { name: 'телефон' });
  await phone.focus();
  // The way a list of contacts gives it, between two marks that say which way to read it.
  await paste(page, '\u202a0888123456\u202c');
  await expect(phone).toHaveValue('0888123456');
  // And no more goes in than the form allows.
  await paste(page, '\u202a7\u202c');
  await expect(phone).toHaveValue('0888123456');
});

test('a tick from a phone or an input method becomes a plain one, and the writing goes on after it', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('Договор.pdf', ['']));
  await site.clickAt(layer(page), [100, 200], WIDTH);
  const box = page.getByRole('textbox', { name: 'Text' });
  await page.keyboard.type('Да Не');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.insertText('✅');
  await page.keyboard.type(' или ');
  await expect(box).toHaveValue('Да ✔ или Не');

  // In Chinese a tick is one of the suggestions for the sound of its name. Until it is accepted it stays as it is,
  // or the input method would lose its place, and with the next key write a second one.
  await site.compose('u', 'duigou');
  await site.compose(' ', '✅');
  await expect(box).toHaveValue('Да ✔ или ✅Не');
  await site.compose(' ', '✔️');
  await site.compose(' ', '✅');
  await site.compose('Enter', '✅');
  await expect(box).toHaveValue('Да ✔ или ✔Не');
});
