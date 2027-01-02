import { expect, pdf, png, rawPdf, readPdf, test, type Box, type Locator, type Page, type Site, type TestFile } from '@jackofsome/e2e';
import ar from '../src/locales/ar.ts';
import en from '../src/locales/en.ts';

const [WIDTH, HEIGHT] = [595, 842];
/** The colour of a signature unless another one is chosen. */
const BLUE = '#1c3296';

const contract = () => pdf('contract.pdf', ['Contract', 'Terms', 'Prices']);
/** What the browser has kept from an earlier visit. */
const signed = {
  'jackofsome:pdf-sign:signature': JSON.stringify({
    src: `data:image/png;base64,${Buffer.from(png('signature.png', 300, 100, BLUE).bytes).toString('base64')}`, width: 300, height: 100,
  }),
};

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const paper = (page: Page, number = 1) => page.getByRole('region', { name: `Page ${number}`, exact: true });
/** What has been put on a page, by the name that a screen reader says. */
const item = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
const items = (page: Page) => page.locator('[data-item]');
const textBox = (page: Page) => page.getByRole('textbox', { name: 'Text', exact: true });
const hint = (page: Page) => page.locator('main p').last();
/** What only a screen reader says. */
const said = (page: Page) => page.locator('main .said');

/** Opens a file the way a person does who has only a keyboard. */
async function openFile(page: Page, site: Site, file: TestFile, storage = {}): Promise<void> {
  await site.putMouseAway();
  await site.open('/pdf-sign', { storage });
  await site.tabTo(button(page, 'Choose a PDF'));
  await site.pick(file, () => page.keyboard.press('Enter'));
}

/** Chooses a tool, and presses its button once more. In a file without fields the one for text is chosen from the start. */
async function put(page: Page, site: Site, tool: string): Promise<void> {
  await site.tabTo(button(page, tool));
  if ((await button(page, tool).getAttribute('aria-pressed')) !== 'true') await page.keyboard.press('Enter');
  await expect(button(page, tool)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
}

const press = async (page: Page, key: string, times: number) => {
  for (let time = 0; time < times; time++) await page.keyboard.press(key);
};
/** With no fresh press in between, as a finger that rests on the key does it. */
const hold = async (page: Page, key: string) => {
  for (let time = 0; time < 5; time++) await page.keyboard.down(key);
  await page.keyboard.up(key);
};

/** Where something is on its page, in points. */
async function placeOf(thing: Locator, number = 1): Promise<Box> {
  const [box, sheet] = [(await thing.boundingBox())!, (await paper(thing.page(), number).boundingBox())!];
  const scale = sheet.width / WIDTH;
  return { x: (box.x - sheet.x) / scale, y: (box.y - sheet.y) / scale, width: box.width / scale, height: box.height / scale };
}

/** The middle of what the window shows of the pages. */
async function middleOfSight(page: Page): Promise<{ x: number; y: number }> {
  const viewer = (await paper(page).locator('xpath=..').boundingBox())!;
  const window = page.viewportSize()!;
  return { x: viewer.x + viewer.width / 2, y: (Math.max(0, viewer.y) + Math.min(window.height, viewer.y + viewer.height)) / 2 };
}

test('what is on a page stays where it is when somebody presses what belongs to the browser', async ({ page, site }) => {
  await openFile(page, site, await contract());
  await put(page, site, 'Check');
  const check = item(page, 'Check');
  await expect(check).toBeFocused();
  const placeIs = async () => check.evaluate((thing) => `${thing.style.left} ${thing.style.top}`);
  const place = await placeIs();

  // With these a person wants to scroll, or to go back.
  for (const held of ['Alt', 'Control', 'Meta']) {
    await page.keyboard.down(held);
    for (let time = 0; time < 5; time++) await page.keyboard.down('ArrowDown');
    await page.keyboard.up('ArrowDown');
    expect(await placeIs(), held).toBe(place);
    await page.keyboard.press('Backspace');
    await page.keyboard.up(held);
    await expect(check, held).toHaveCount(1);
  }

  // Without them the keys are for it.
  await page.keyboard.press('ArrowDown');
  expect(await placeIs()).not.toBe(place);
  await page.keyboard.press('Backspace');
  await expect(check).toHaveCount(0);
});

test('a contract is written on and signed, from opening it to saving it', async ({ page, site, looks }) => {
  await openFile(page, site, await contract());

  await put(page, site, 'Text');
  await expect(textBox(page)).toBeFocused();
  await page.keyboard.type('Дата: 25.12.2026');
  await page.keyboard.press('Escape');
  await expect(item(page, 'Дата: 25.12.2026')).toBeFocused();
  await press(page, 'Shift+ArrowLeft', 5);
  await press(page, 'ArrowUp', 3);
  const text = await placeOf(item(page, 'Дата: 25.12.2026'));
  await page.keyboard.press('Escape');
  await expect(button(page, 'Text')).toBeFocused();

  await put(page, site, 'Check');
  await expect(item(page, 'Check')).toBeFocused();
  await press(page, 'Shift+ArrowUp', 4);
  const small = await placeOf(item(page, 'Check'));
  await site.tabTo(button(page, 'Larger'));
  await press(page, 'Enter', 4);
  const large = await placeOf(item(page, 'Check'));
  expect(large.width).toBeCloseTo(small.width + 4, 0);
  await page.keyboard.press('Escape');
  await expect(button(page, 'Check')).toBeFocused();

  await put(page, site, 'Cross');
  await expect(item(page, 'Cross')).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(item(page, 'Cross')).toHaveCount(0);
  await expect(button(page, 'Cross')).toBeFocused();
  await expect(said(page)).toHaveText('Deleted.');

  await site.tabTo(button(page, 'Signature'));
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await site.tabTo(dialog.getByRole('tab', { name: 'Type' }));
  await page.keyboard.press('Enter');
  await site.tabTo(dialog.getByRole('textbox', { name: 'Name' }));
  await page.keyboard.type('M. Petrova');
  await site.tabTo(button(page, 'Place signature'));
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(item(page, 'Signature')).toBeFocused();
  await press(page, 'Shift+ArrowDown', 5);
  const signature = await placeOf(item(page, 'Signature'));

  await site.tabTo(button(page, 'Download PDF'));
  const saved = await site.download(() => page.keyboard.press('Enter'));
  expect(saved.name).toBe('contract-signed.pdf');
  const { pages } = await readPdf(saved);
  const line = pages[0]!.items.find(({ text }) => text === 'Дата: 25.12.2026')!;
  expect(line).toBeNear({ x: text.x }, 1);
  expect(line.y).toBeGreaterThan(text.y);
  expect(line.y).toBeLessThan(text.y + text.height);
  // The ink of the signature is where the signature was on the screen. And there is a check mark, but no cross.
  const look = await looks.pdf(saved, { scale: 2 });
  const ink = look.find(BLUE, 40)!;
  expect(ink.x / 2).toBeGreaterThanOrEqual(signature.x - 2);
  expect(ink.y / 2).toBeGreaterThanOrEqual(signature.y - 2);
  expect((ink.x + ink.width) / 2).toBeLessThanOrEqual(signature.x + signature.width + 2);
  expect((ink.y + ink.height) / 2).toBeLessThanOrEqual(signature.y + signature.height + 2);
  const mark = { x: Math.round(large.x * 2), y: Math.round(large.y * 2), width: Math.round(large.width * 2), height: Math.round(large.height * 2) };
  expect(look.part(mark).find('#000000', 60)!.width).toBeGreaterThan(large.width);
});

test('each tool puts its thing in the middle of what is seen, as one step to undo', async ({ page, site }) => {
  await openFile(page, site, await contract());
  await site.tabTo(button(page, 'Check'));
  // The person has gone on to the last page.
  await paper(page, 3).evaluate((element) => element.scrollIntoView({ block: 'center' }));
  for (const [tool, key] of [['Check', 'Enter'], ['Cross', 'Space'], ['Date', 'Enter']] as const) {
    await site.tabTo(button(page, tool));
    await page.keyboard.press(key);
    await expect(button(page, tool)).toHaveAttribute('aria-pressed', 'true');
    await expect(items(page)).toHaveCount(0);
    await page.keyboard.press(key);
    const thing = paper(page, 3).getByRole('group');
    await expect(thing).toBeFocused();
    const box = (await thing.boundingBox())!;
    // A date starts where a click would put it.
    expect({ x: tool === 'Date' ? box.x : box.x + box.width / 2, y: box.y + box.height / 2 }).toBeNear(await middleOfSight(page), 4);
    await page.keyboard.press('Control+z');
    await expect(items(page)).toHaveCount(0);
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, tool)).toBeFocused();
  }
});

test('what moves out of sight is followed', async ({ page, site }) => {
  await page.setViewportSize({ ...page.viewportSize()!, height: 450 });
  await openFile(page, site, await contract());
  await put(page, site, 'Check');
  const start = await placeOf(item(page, 'Check'));
  await press(page, 'Shift+ArrowDown', 25);
  await expect(item(page, 'Check')).toBeInViewport({ ratio: 1 });
  expect((await placeOf(item(page, 'Check'))).y).toBeCloseTo(start.y + 250, 0);
  await press(page, 'Shift+ArrowUp', 40);
  const [box, bar] = [(await item(page, 'Check').boundingBox())!, (await page.getByRole('toolbar').boundingBox())!];
  expect(box.y).toBeGreaterThan(bar.y + bar.height);
});

const toBeSigned = rawPdf('form.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] >> >>',
  2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Annots [4 0 R] >>`,
  4: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Sig /T (signature) /Rect [100 600 280 650] >>',
});

for (const [lang, t, next, before] of [['en', en, 'ArrowRight', 'ArrowLeft'], ['ar', ar, 'ArrowLeft', 'ArrowRight']] as const) {
  test(`the arrows go along the ways to make a signature, and Enter chooses one: ${lang}`, async ({ page, site }) => {
    await site.putMouseAway();
    await site.open('/pdf-sign', { lang });
    await site.tabTo(button(page, t.choose));
    const file = await contract();
    await site.pick(file, () => page.keyboard.press('Enter'));
    await site.tabTo(button(page, t.sign));
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: t.signatureTitle });
    const tab = (name: string) => dialog.getByRole('tablist', { name: t.signatureTitle }).getByRole('tab', { name, exact: true });
    const panel = (name: string) => dialog.getByRole('tabpanel', { name, exact: true });
    await site.tabTo(tab(t.draw));
    await page.keyboard.press(next);
    await expect(tab(t.type)).toBeFocused();
    await press(page, next, 2);
    await expect(tab(t.draw)).toBeFocused();
    await page.keyboard.press(before);
    await expect(tab(t.photo)).toBeFocused();
    // Nothing is chosen on the way. The field for a name takes the keyboard, and nobody would get past it with the arrows.
    await expect(panel(t.draw)).toBeVisible();
    await page.keyboard.press(before);
    await page.keyboard.press('Enter');
    await expect(tab(t.type)).toHaveAttribute('aria-selected', 'true');
    await expect(panel(t.type).getByRole('textbox')).toBeFocused();
  });
}

test('everyone can use a field for a signature', { tag: '@accessibility' }, async ({ page, site }) => {
  await openFile(page, site, toBeSigned);
  await expect(page.getByText('Sign here')).toBeVisible();
  await site.expectAccessible();
});

test('a signature goes into the field for it, and from there the keyboard finds its way back', async ({ page, site }) => {
  await openFile(page, site, toBeSigned, signed);
  const field = page.getByRole('button', { name: 'Sign here: signature' });
  await site.tabTo(field);
  await page.keyboard.press('Enter');
  await expect(field).toHaveCount(0);
  await expect(item(page, 'Signature')).toBeFocused();
  const middle = await placeOf(item(page, 'Signature'));
  expect({ x: middle.x + middle.width / 2, y: middle.y + middle.height / 2 }).toBeNear({ x: 190, y: HEIGHT - 625 }, 2);
  await page.keyboard.press('Escape');
  await expect(button(page, 'Select')).toBeFocused();
});

test('from a text box the keyboard gets to its buttons, and the text stays open', async ({ page, site }) => {
  await openFile(page, site, await contract());
  await put(page, site, 'Check');
  await page.keyboard.press('Escape');
  await put(page, site, 'Text');
  await page.keyboard.type('Agreed');
  const before = await placeOf(textBox(page));
  await site.tabTo(button(page, 'Larger'));
  await press(page, 'Enter', 6);
  expect((await placeOf(textBox(page))).height).toBeGreaterThan(before.height * 1.4);
  // On its buttons the keys are for this text too, and nothing else is undone. The letters stay: Chromium would take back
  // the last one, wherever the keyboard is.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(items(page)).toHaveCount(1);
  await expect(textBox(page)).toHaveValue('Agreed');
  await page.keyboard.press('Escape');
  await expect(item(page, 'Agreed')).toBeFocused();
  // It was all one thing to do, and is one to undo. The tool is still the one for text.
  await expect(button(page, 'Text')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+z');
  await expect(items(page)).toHaveCount(1);
  await expect(item(page, 'Check')).toBeVisible();
  await expect(button(page, 'Text')).toBeFocused();

  // An empty one is no text, and its own button throws it away as well.
  await page.keyboard.press('Enter');
  await expect(textBox(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Text')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('No');
  await site.tabTo(button(page, 'Delete'));
  await page.keyboard.press('Enter');
  await expect(textBox(page)).toHaveCount(0);
  await expect(button(page, 'Text')).toBeFocused();
  await expect(items(page)).toHaveCount(1);
});

test('a key that is held down does its work once', async ({ page, site }) => {
  await openFile(page, site, await contract(), signed);
  await site.tabTo(button(page, 'Check'));
  await hold(page, 'Enter');
  await expect(button(page, 'Check')).toHaveAttribute('aria-pressed', 'true');
  await expect(items(page)).toHaveCount(0);
  await hold(page, 'Enter');
  await expect(items(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await site.tabTo(button(page, 'Signature'));
  await hold(page, 'Enter');
  await expect(items(page)).toHaveCount(2);

  await page.keyboard.press('Escape');
  await put(page, site, 'Text');
  await page.keyboard.type('Agreed');
  // Closes the text box, and does not go on to leave the text as well.
  await hold(page, 'Escape');
  await expect(item(page, 'Agreed')).toBeFocused();
  // Opens it, and does not go on to fill it with empty lines.
  await hold(page, 'Enter');
  await expect(textBox(page)).toHaveValue('Agreed');
});

test('the hint tells about the keyboard while it is in use, and only then', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await contract());
  const about = 'Click where you want a check mark.';
  await button(page, 'Check').click();
  await expect(hint(page)).toHaveText(about);
  await site.tabTo(button(page, 'Cross'));
  await expect(hint(page)).toHaveText(about);
  await site.tabTo(button(page, 'Check'));
  await expect(hint(page)).toHaveText(`${about} Without a mouse, press Enter and it appears in the middle.`);
  await page.keyboard.press('Enter');
  await expect(hint(page)).toHaveText('The arrow keys move it, with Shift in larger steps. Tab takes you to the buttons for its size. Delete removes it, and Esc leads back to the tools.');
  // A click anywhere, and it is about the mouse again.
  await site.clickAt(paper(page), [100, 200], WIDTH);
  await expect(hint(page)).toHaveText(about);
});

test('the page stays where it is when a mouse takes over from the keyboard', async ({ page, site }) => {
  // So narrow that what is said to the keyboard takes more lines than what is said to the mouse.
  await page.setViewportSize({ width: 390, height: 700 });
  await site.open('/pdf-sign');
  await site.drop(await contract());
  await site.tabTo(button(page, 'Check'));
  await page.keyboard.press('Enter');
  await expect(hint(page)).toContainText('Without a mouse');
  // If the page moved at the press, the check would not be where the click was made.
  await site.clickAt(paper(page), [100, 200], WIDTH);
  const { x, y, width, height } = await placeOf(item(page, 'Check'));
  expect({ x: x + width / 2, y: y + height / 2 }).toBeNear({ x: 100, y: 200 }, 4);

  // The same from a thing, which would move away under the mouse that takes hold of it.
  await button(page, 'Select').click();
  await put(page, site, 'Cross');
  await expect(item(page, 'Cross')).toBeFocused();
  const box = (await item(page, 'Cross').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(hint(page)).not.toContainText('Delete');
  expect(await item(page, 'Cross').boundingBox()).toEqual(box);
  await expect(items(page)).toHaveCount(2);
});

test('whoever uses a mouse gets nothing that was not put there with it', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await contract());
  await button(page, 'Check').click();
  // The button still has the focus. The space bar is for scrolling, and one Enter is not meant for it either.
  for (const key of ['Space', 'Space', 'Space', 'Enter']) await page.keyboard.press(key);
  await expect(items(page)).toHaveCount(0);

  await site.clickAt(paper(page), [100, 200], WIDTH);
  await expect(items(page)).toHaveCount(1);
  await expect(item(page, 'Check')).not.toBeFocused();
  // Esc puts the tool away, as it always did.
  await page.keyboard.press('Escape');
  await expect(button(page, 'Select')).toHaveAttribute('aria-pressed', 'true');

  // A text that is done with Esc is not taken into the hand.
  await button(page, 'Text').click();
  await site.clickAt(paper(page), [100, 300], WIDTH);
  await page.keyboard.type('Agreed');
  await page.keyboard.press('Escape');
  await expect(item(page, 'Agreed')).toBeVisible();
  await expect(item(page, 'Agreed')).not.toBeFocused();
  await expect(page.locator('[data-selected]')).toHaveCount(0);

  // Nor does the focus go to a signature. After the dialog, the browser gives it back to the button.
  await button(page, 'Signature').click();
  await page.getByRole('tab', { name: 'Type' }).click();
  await page.getByRole('textbox', { name: 'Name' }).click();
  await page.keyboard.type('M. Petrova');
  await button(page, 'Place signature').click();
  await expect(item(page, 'Signature')).toBeVisible();
  await expect(item(page, 'Signature')).not.toBeFocused();
});

test('a screen reader says what can be done with each thing', async ({ page, site }) => {
  await openFile(page, site, await contract(), signed);
  const move = 'The arrow keys move it, with Shift in larger steps. Tab takes you to the buttons for its size. Delete removes it, and Esc leads back to the tools.';
  await put(page, site, 'Text');
  await expect(textBox(page)).toHaveAccessibleDescription('Press Esc when you are done.');
  await expect(hint(page)).toHaveText('Press Esc when you are done.');
  await page.keyboard.type('Agreed');
  await page.keyboard.press('Escape');
  await expect(item(page, 'Agreed')).toHaveAccessibleDescription(`Enter opens the text. ${move}`);
  await page.keyboard.press('Escape');
  await site.tabTo(button(page, 'Signature'));
  await page.keyboard.press('Enter');
  await expect(item(page, 'Signature')).toHaveAccessibleDescription(move);
});
