import { expect, pdf, readPdf, test, type Locator, type Page, type Site } from '@jackofsome/e2e';

const WIDTH = 595;

/** A form with every kind of field. The name is asked for on the second page as well, and it is one and the same field. */
const form = () => pdf('form.pdf', [
  {
    text: 'Form',
    draw: (sheet, { doc, font }) => {
      const fields = doc.getForm();
      fields.createTextField('name').addToPage(sheet, { x: 100, y: 742, width: 300, height: 20, font });
      const notes = fields.createTextField('notes');
      notes.enableMultiline();
      notes.addToPage(sheet, { x: 100, y: 672, width: 300, height: 60, font });
      fields.createCheckBox('agreed').addToPage(sheet, { x: 100, y: 642, width: 14, height: 14 });
      const answer = fields.createRadioGroup('answer');
      answer.addOptionToPage('yes', sheet, { x: 100, y: 612, width: 14, height: 14 });
      answer.addOptionToPage('no', sheet, { x: 160, y: 612, width: 14, height: 14 });
      const city = fields.createDropdown('city');
      city.addOptions(['Sofia', 'Varna', 'Veliko Tarnovo', 'Vidin']);
      city.addToPage(sheet, { x: 100, y: 572, width: 200, height: 20, font });
      const days = fields.createOptionList('days');
      days.addOptions(['Monday', 'Tuesday', 'Friday']);
      days.enableMultiselect();
      days.addToPage(sheet, { x: 100, y: 492, width: 200, height: 60, font });
    },
  },
  {
    text: 'Once more',
    draw: (sheet, { doc, font }) => {
      doc.getForm().getTextField('name').addToPage(sheet, { x: 100, y: 742, width: 300, height: 20, font });
      // It has no room for more than a few words, and even on a phone it is not in sight together with the first page.
      doc.getForm().createTextField('reason').addToPage(sheet, { x: 100, y: 60, width: 60, height: 14, font });
    },
  },
]);

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const paper = (page: Page, number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true });
/** A field by the name it has in the form. */
const field = (page: Page, name: string, number = 1) => paper(page, number).getByTitle(name, { exact: true });
const mark = (page: Page) => page.getByRole('application', { name: 'Check' });

/** Opens it, and waits until it can be filled in. */
async function openForm(page: Page, site: Site): Promise<void> {
  await site.open('/pdf-sign');
  await site.drop(await form());
  await expect(field(page, 'reason', 2)).toBeVisible();
}

/** Puts the cursor behind the last letter of the name. */
const clickBehind = (site: Site, page: Locator) => site.clickAt(page, [390, 90], WIDTH);

/** What the form says on the screen, page after page, and how many marks there are. */
const shown = async (page: Page) => ({
  fields: await page.locator('[data-field]').evaluateAll((fields) => fields.map((field) => {
    if (field instanceof HTMLSelectElement) return [...field.selectedOptions].map(({ value }) => value).filter(Boolean);
    return field instanceof HTMLInputElement && /checkbox|radio/.test(field.type) ? field.checked : (field as HTMLTextAreaElement).value;
  })),
  marks: await mark(page).count(),
});

/** Every press leads to the next of these states. */
async function expectSteps(page: Page, press: () => Promise<void>, states: Awaited<ReturnType<typeof shown>>[]): Promise<void> {
  for (const state of states) {
    await press();
    await expect.poll(() => shown(page)).toEqual(state);
  }
}

test('Undo and Redo go through everything that was done, in the form and on the page, and the file has what the screen shows', async ({ page, site }) => {
  await openForm(page, site);
  const [name, city, answers, notes] = [field(page, 'name'), field(page, 'city'), field(page, 'answer'), field(page, 'notes')];
  await expect(button(page, 'Undo')).toBeDisabled();

  const states = [await shown(page)];
  for (const act of [
    () => name.pressSequentially('Maria'),
    async () => {
      await name.blur();
      await clickBehind(site, paper(page, 1));
      await page.keyboard.type(' Petrova');
    },
    () => answers.nth(0).click(),
    () => answers.nth(1).click(),
    () => city.selectOption('Sofia'),
    // The wrong one.
    () => city.selectOption('Varna'),
    // On the way with the keys lies another city.
    async () => {
      await city.press('v');
      await city.press('i');
    },
    async () => {
      await button(page, 'Check').click();
      await site.clickAt(paper(page, 1), [450, 300], WIDTH);
    },
    () => field(page, 'agreed').click(),
    () => field(page, 'days').selectOption(['Monday', 'Friday']),
    async () => {
      await notes.pressSequentially('Two');
      // Another window comes to the front, and then this one again. The cursor is where it was.
      await notes.dispatchEvent('focusout');
      await page.keyboard.type(' keys');
    },
  ]) {
    await act();
    states.push(await shown(page));
  }
  // The name is on both pages.
  expect(states.at(-1)).toEqual({
    fields: ['Maria Petrova', 'Two keys', true, false, true, ['Vidin'], ['Monday', 'Friday'], 'Maria Petrova', ''], marks: 1,
  });

  await expectSteps(page, () => button(page, 'Undo').click(), states.slice(0, -1).reverse());
  await expect(button(page, 'Undo')).toBeDisabled();
  await expectSteps(page, () => button(page, 'Redo').click(), states.slice(1));
  await expect(button(page, 'Redo')).toBeDisabled();

  await expectSteps(page, () => button(page, 'Undo').click(), states.slice(5, -1).reverse());
  const { pages } = await readPdf(await site.download(button(page, 'Download PDF')));
  const values = pages.flatMap(({ annotations }) => annotations.map(({ field, value }) => [field, value ?? '']));
  expect(values).toEqual([
    ['name', 'Maria Petrova'], ['notes', ''], ['agreed', 'Off'], ['answer', 'no'], ['answer', 'no'], ['city', ['Sofia']], ['days', []],
    ['name', 'Maria Petrova'], ['reason', ''],
  ]);
});

test('while somebody types, Ctrl+Z is the undo of the browser, and then it goes on with what was done before', async ({ page, site }) => {
  await openForm(page, site);
  const name = field(page, 'name');
  const states = [await shown(page)];
  for (const act of [
    () => name.pressSequentially('Maria'),
    () => field(page, 'agreed').click(),
    () => field(page, 'notes').pressSequentially('Two keys'),
    async () => {
      await clickBehind(site, paper(page, 1));
      await page.keyboard.type(' Petrova');
    },
  ]) {
    await act();
    states.push(await shown(page));
  }
  // Whether a press takes back a letter or all that was typed is up to the browser. But it goes no further than that.
  const undo = () => page.keyboard.press('ControlOrMeta+z');
  while (await name.inputValue() !== 'Maria') {
    const before = await name.inputValue();
    await undo();
    await expect(name).not.toHaveValue(before);
  }
  expect(await shown(page)).toEqual(states.at(-2));
  await expectSteps(page, undo, states.slice(0, -2).reverse());
  await expectSteps(page, () => page.keyboard.press('ControlOrMeta+Shift+z'), states.slice(1));
  // All that time the cursor was in the same field, and it can be typed on.
  await expect(name).toBeFocused();
  await page.keyboard.type('!');
  await expect(name).toHaveValue('Maria Petrova!');
});

test('Ctrl+Z also takes back what the browser itself cannot', async ({ page, site }) => {
  await openForm(page, site);
  const notes = field(page, 'notes');
  await notes.click();
  const ways: [text: string, put: () => Promise<void>][] = [
    // The page puts its own check mark in the place of the one from the keyboard.
    ['Paid ✔', async () => {
      await page.keyboard.type('Paid ');
      await page.keyboard.insertText('✅');
    }],
    // A helper that the person has in the browser fills the field in, and the page hears of it only after that.
    ['Paid in cash', () => notes.evaluate((box) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'Paid in cash');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    })],
  ];
  for (const [text, put] of ways) {
    await put();
    await expect(notes).toHaveValue(text);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(notes).toHaveValue('');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(notes).toHaveValue(text);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(notes).toHaveValue('');
  }
});

test('what an input method puts in is one step', async ({ page, site }) => {
  await openForm(page, site);
  const notes = field(page, 'notes');
  await notes.click();
  await site.compose('n', 'にほん');
  await site.compose(' ', '日本');
  await site.compose('Enter', '日本');
  // Firefox tells the page twice of a word that comes in this way, one right after the other.
  await page.keyboard.insertText('語');
  await expect(notes).toHaveValue('日本語');
  await button(page, 'Undo').click();
  await expect(notes).toHaveValue('');
  await expect(button(page, 'Undo')).toBeDisabled();
  await button(page, 'Redo').click();
  await expect(notes).toHaveValue('日本語');
  await expect(button(page, 'Redo')).toBeDisabled();
});

test('Undo in the menu of the browser is the one of the page', async ({ page, site }) => {
  await openForm(page, site);
  const [name, agreed] = [field(page, 'name'), field(page, 'agreed')];
  await name.pressSequentially('Maria');
  await agreed.click();
  // No test can open that menu. This is what the page hears when somebody chooses from it, and the browser takes the last
  // text back, wherever that is. Several of them can come at once.
  const choose = (inputType: string) => name.evaluate(async (field, inputType) => {
    const event = () => new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true });
    const answers = [field.dispatchEvent(event()), field.dispatchEvent(event())];
    // Nobody is back in the menu before the page is done with this.
    await new Promise((resolve) => setTimeout(resolve));
    return answers;
  }, inputType);
  expect(await choose('historyUndo')).toEqual([false, false]);
  await expect(agreed).not.toBeChecked();
  await expect(name).toHaveValue('Maria');
  expect(await choose('historyRedo')).toEqual([false, false]);
  await expect(agreed).toBeChecked();
});

test('the undo of the browser stays out of the form while a text is typed onto the page', async ({ page, site }) => {
  await openForm(page, site);
  const name = field(page, 'name');
  await name.pressSequentially('Maria');
  // Once there is nothing left to take back in this text, Chromium and Safari go on with the one before it.
  await button(page, 'Text').click();
  await site.clickAt(paper(page, 1), [450, 300], WIDTH);
  const text = page.getByRole('textbox', { name: 'Text', exact: true });
  await text.press('x');
  for (let press = 0; press < 7; press++) await text.press('ControlOrMeta+z');
  await text.press('y');
  await expect(text).toHaveValue('y');
  await expect(name).toHaveValue('Maria');
});

test('a text that was cleared, right after it was typed, comes back with Undo', async ({ page, site }) => {
  await openForm(page, site);
  const notes = field(page, 'notes');
  const clear: Record<string, (box: Locator) => Promise<void>> = {
    async 'at once'(box) {
      await box.press('ControlOrMeta+a');
      await box.press('Delete');
    },
    async 'with the key held down'(box) {
      for (let left = 'The lift is broken'.length; left > 0; left--) await box.press('Backspace');
    },
    async 'by typing over it'(box) {
      await box.press('ControlOrMeta+a');
      await box.press('x');
    },
  };
  for (const [how, by] of Object.entries(clear)) {
    await notes.pressSequentially('The lift is broken');
    await by(notes);
    await expect(notes, how).toHaveValue(how === 'by typing over it' ? 'x' : '');
    await button(page, 'Undo').click();
    await expect(notes, how).toHaveValue('The lift is broken');
    await button(page, 'Undo').click();
    await expect(notes, how).toHaveValue('');
  }
});

test('Undo shows what it changes, and leaves the page where it is if that is in sight', async ({ page, site }) => {
  await openForm(page, site);
  const [agreed, reason] = [field(page, 'agreed'), field(page, 'reason', 2)];
  /** Not under the toolbar either, which stays at the top. */
  const isInSight = async (thing: Locator) => {
    const [box, bar] = [(await thing.boundingBox())!, (await page.getByRole('toolbar').boundingBox())!];
    return box.y > bar.y + bar.height && box.y + box.height < page.viewportSize()!.height;
  };
  await agreed.click();
  await reason.scrollIntoViewIfNeeded();
  await reason.pressSequentially('Moving');
  await expect.poll(() => isInSight(reason)).toBe(true);
  expect(await isInSight(agreed)).toBe(false);

  const place = await page.evaluate(() => scrollY);
  await button(page, 'Undo').click();
  await expect(reason).toHaveValue('');
  expect(await page.evaluate(() => scrollY)).toBe(place);
  await button(page, 'Undo').click();
  await expect(agreed).not.toBeChecked();
  await expect.poll(() => isInSight(agreed)).toBe(true);
  // The keyboard is on the button of that tick, and is not where the change is.
  await agreed.focus();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(reason).toHaveValue('Moving');
  await expect.poll(() => isInSight(reason)).toBe(true);
});

test('a text without room loses its note and the question about it with Undo, and gets the note back with Redo', async ({ page, site }) => {
  await openForm(page, site);
  const reason = field(page, 'reason', 2);
  await reason.fill('We are moving to another city at the end of the month');
  await expect(reason).toHaveAttribute('aria-invalid');
  await button(page, 'Download PDF').click();
  const question = page.getByRole('toolbar').getByRole('alert');
  await expect(question).toContainText('reason');

  await button(page, 'Undo').click();
  await expect(question).toHaveCount(0);
  await expect(reason).not.toHaveAttribute('aria-invalid');
  const { pages } = await readPdf(await site.download(button(page, 'Download PDF')));
  expect(pages[1]!.annotations.map(({ value }) => value ?? '')).toEqual(['', '']);
  await button(page, 'Redo').click();
  await expect(reason).toHaveAttribute('aria-invalid');
});

test('leaving asks about a text that only Redo has, and not about one that is in the file or was taken out by hand', async ({ page, site }) => {
  await openForm(page, site);
  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.message());
    return dialog.dismiss();
  });
  const name = field(page, 'name');
  const leave = () => page.getByRole('link', { name: 'jackofsome' }).click();
  await name.pressSequentially('Maria');
  await site.download(button(page, 'Download PDF'));
  await field(page, 'notes').pressSequentially('Two keys');
  await button(page, 'Undo').click();
  await leave();
  await expect.poll(() => asked).toHaveLength(1);

  await button(page, 'Redo').click();
  await site.download(button(page, 'Download PDF'));
  await button(page, 'Undo').click();
  await button(page, 'Undo').click();
  await expect(name).toHaveValue('');
  await leave();
  await expect(page).toHaveURL('/');
  await openForm(page, site);
  await name.pressSequentially('x');
  await name.press('Backspace');
  await expect(button(page, 'Undo')).toBeDisabled();
  await leave();
  await expect(page).toHaveURL('/');
  expect(asked).toHaveLength(1);
});
