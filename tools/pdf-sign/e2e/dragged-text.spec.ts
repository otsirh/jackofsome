import { expect, pdf, test, type Page, type Site } from '@jackofsome/e2e';

const WIDTH = 595;

/** A form to drag texts about in. The name is asked for in two places, and it is one and the same field. */
const form = () => pdf('form.pdf', [{
  text: 'Form',
  draw: (sheet, { doc, font }) => {
    const fields = doc.getForm();
    const name = fields.createTextField('name');
    for (const x of [60, 320]) name.addToPage(sheet, { x, y: 742, width: 200, height: 20, font });
    const notes = fields.createTextField('notes');
    notes.enableMultiline();
    notes.addToPage(sheet, { x: 60, y: 662, width: 200, height: 60, font });
    fields.createTextField('city').addToPage(sheet, { x: 320, y: 702, width: 200, height: 20, font });
    const number = fields.createTextField('number');
    number.setMaxLength(10);
    number.enableCombing();
    number.addToPage(sheet, { x: 320, y: 662, width: 200, height: 20, font });
    const code = fields.createTextField('code');
    code.setMaxLength(4);
    code.addToPage(sheet, { x: 60, y: 622, width: 200, height: 20, font });
  },
}]);

const field = (page: Page, name: string) => page.getByTitle(name, { exact: true });
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true });

async function openForm(page: Page, site: Site): Promise<void> {
  await site.open('/pdf-sign');
  await site.drop(await form());
  await expect(field(page, 'code')).toBeVisible();
}

/** What has been written: in the fields by their names, and on the page. */
const written = (page: Page) => page.getByRole('region', { name: 'Page 1' }).evaluate((sheet) => {
  const texts = [...sheet.querySelectorAll<HTMLInputElement>('[data-field]')].map(({ title, value }) => [title, value]);
  const onPage = [...sheet.querySelectorAll('[data-item]')].map((item) => ['page', (item as HTMLElement).innerText]);
  return Object.fromEntries([...texts, ...onPage].filter(([, text]) => text));
});

test('a text that is dragged from field to field is in the one where it was let go, and each time Undo takes that back in one step', async ({ page, site }) => {
  await openForm(page, site);
  const [notes, city, number] = [field(page, 'notes'), field(page, 'city'), field(page, 'number')];
  const states = [await written(page)];
  for (const act of [
    async () => {
      await notes.pressSequentially('Sofia, the centre');
      await notes.press('Enter');
      await notes.pressSequentially('8001014509, Maria');
    },
    () => site.dragText(notes, 'Sofia', city),
    // It fills all the cells.
    () => site.dragText(notes, '8001014509', number),
    () => site.dragText(number, '8001014509', notes),
  ]) {
    await act();
    states.push(await written(page));
  }
  expect(states).toEqual([
    {},
    { notes: 'Sofia, the centre\n8001014509, Maria' },
    { notes: ', the centre\n8001014509, Maria', city: 'Sofia' },
    { notes: ', the centre\n, Maria', city: 'Sofia', number: '8001014509' },
    { notes: '8001014509, the centre\n, Maria', city: 'Sofia' },
  ]);
  for (const state of states.slice(0, -1).reverse()) {
    await undo(page).click();
    await expect.poll(() => written(page)).toEqual(state);
  }
  await expect(undo(page)).toBeDisabled();
  for (const state of states.slice(1)) {
    await redo(page).click();
    await expect.poll(() => written(page)).toEqual(state);
  }
});

test('a text that has not enough room in another field stays in its own as well', async ({ page, site }) => {
  await openForm(page, site);
  await field(page, 'city').pressSequentially('Vidin');
  await site.dragText(field(page, 'city'), 'Vidin', field(page, 'code'));
  await expect.poll(() => written(page)).toEqual({ city: 'Vidin', code: 'Vidi' });
  // By now there is no room at all.
  await field(page, 'name').first().pressSequentially('Maria');
  await site.dragText(field(page, 'name').first(), 'Maria', field(page, 'code'));
  await field(page, 'notes').pressSequentially('Paid');
  expect(await written(page)).toEqual({ name: 'Maria', city: 'Vidin', code: 'Vidi', notes: 'Paid' });
});

test('a text that is dragged to the other place of its own field stays, as it is there already', async ({ page, site }) => {
  await openForm(page, site);
  const [here, there] = [field(page, 'name').first(), field(page, 'name').last()];
  await here.pressSequentially('Maria');
  await site.dragText(here, 'Maria', there);
  await field(page, 'notes').pressSequentially('Paid');
  for (const name of [here, there]) await expect(name).toHaveValue('Maria');
});

test('a text that is still being typed on the page can be dragged into a field, and with Undo it is on the page again', async ({ page, site }) => {
  await openForm(page, site);
  const states = [await written(page)];
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await site.clickAt(page.getByRole('region', { name: 'Page 1' }), [80, 260], WIDTH);
  const text = page.getByRole('textbox', { name: 'Text', exact: true });
  await text.pressSequentially('Maria');
  await text.press('Enter');
  await text.pressSequentially('Sofia');
  await site.dragText(text, 'Sofia', field(page, 'city'));
  await expect(text).toHaveCount(0);
  states.push({ page: 'Maria\nSofia' }, await written(page));
  // The rest of it as well.
  await page.getByRole('application', { name: 'Maria' }).dblclick();
  await site.dragText(text, 'Maria', field(page, 'name').first());
  await expect(text).toHaveCount(0);
  states.push(await written(page));

  expect(states.slice(2)).toEqual([{ page: 'Maria', city: 'Sofia' }, { name: 'Maria', city: 'Sofia' }]);
  for (const state of states.slice(0, -1).reverse()) {
    await undo(page).click();
    await expect.poll(() => written(page)).toEqual(state);
  }
  await expect(undo(page)).toBeDisabled();
  for (const state of states.slice(1)) {
    await redo(page).click();
    await expect.poll(() => written(page)).toEqual(state);
  }
});
