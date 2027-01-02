import { expect, invoice, loseFiles, readPdf, scriptedForm, test, type Page, type TestFile } from '@jackofsome/e2e';

const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const byHand = (page: Page) => page.getByText('Some fields in this form are calculated automatically. Here you need to fill them in yourself.');
const sum = (...names: string[]) => `AFSimple_Calculate("SUM", new Array(${names.map((name) => `"${name}"`).join()}));`;

async function shows(page: Page, values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) await expect(field(page, name)).toHaveValue(value);
}
/** What is in the fields of a file, by name. */
const valuesIn = async (file: TestFile) =>
  Object.fromEntries((await readPdf(file)).pages[0]!.annotations.map(({ field, value }) => [field, value ?? '']));

test('the totals of a form are right as soon as a field is left, are one step with it, and get into the file', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(invoice());
  await field(page, 'quantity').fill('2');
  await field(page, 'price').fill('1,234.50');
  await page.keyboard.press('Tab');
  const filled = { quantity: '2', price: '1,234.50', amount: '2,469.00', amount2: '0.00', total: '2,469.00', vat: '493.80', all: '2,962.80' };
  await shows(page, filled);
  // Whoever goes on with it has the number without what only makes it easier to read.
  await field(page, 'price').focus();
  await shows(page, { price: '1234.50' });
  await page.keyboard.press('Tab');
  await shows(page, filled);

  await button(page, 'Undo').click();
  await shows(page, { quantity: '2', price: '', amount: '0.00', all: '0.00' });
  await button(page, 'Redo').click();
  await shows(page, filled);

  const saved = await site.download(button(page, 'Download PDF'));
  expect(await valuesIn(saved)).toEqual({
    quantity: '2', price: '1234.50', amount: '2469', quantity2: '', price2: '', amount2: '0', total: '2469', vat: '493.8', all: '2962.8',
  });
  // The drawing in the file is what stands there until something is filled in.
  await site.open('/pdf-sign');
  await site.drop(saved);
  await shows(page, filled);
  await field(page, 'quantity').fill('1');
  await page.keyboard.press('Tab');
  await shows(page, { amount: '1,234.50', all: '1,481.40' });
});

test('a file that is asked for while a field is still open has the totals too', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(invoice());
  await field(page, 'quantity').fill('2');
  await field(page, 'price').fill('10');
  // Not every way to press a button takes the focus there.
  const saved = await site.download(() => button(page, 'Download PDF').evaluate((element) => (element as HTMLElement).click()));
  await expect(field(page, 'price')).toBeFocused();
  expect(await valuesIn(saved)).toMatchObject({ price: '10', amount: '20', all: '24' });
});

test('a text that the form does not take stays as it is, and the page says so', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(invoice('invoice.pdf', { quantity: '2', price: '10' }));
  await field(page, 'price').fill('ten');
  await page.keyboard.press('Tab');
  const refused = page.getByRole('alert').filter({ hasText: 'The form does not accept what you entered in these fields: price (Page 1).' });
  await expect(refused).toBeVisible();
  await expect(field(page, 'price')).toHaveAttribute('aria-invalid', 'true');
  await shows(page, { price: 'ten', amount: '0.00' });
  // On a phone the toolbar with the message lies over the hint.
  await site.expectAccessible({ undecided: /overlap/ });

  await field(page, 'price').fill('12');
  await page.keyboard.press('Tab');
  await shows(page, { price: '12.00', amount: '24.00' });
  await expect(refused).toBeHidden();
});

test('a box counts as soon as it is ticked, in every place where the total stands', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(scriptedForm('form.pdf', {
    gift: { on: 'Yes' }, sum: { isLocked: true, places: 2, scripts: { C: 'event.value = getField("gift").value === "Yes" ? 5 : 0;' } },
  }));
  await page.getByRole('checkbox', { name: 'gift' }).check();
  for (const place of [0, 1]) await expect(field(page, 'sum').nth(place)).toHaveValue('5');
});

test('a total is drawn once, on the ground that the form has for it', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(scriptedForm('form.pdf', { a: { value: '88' }, sum: { value: '88', isLocked: true, scripts: { C: sum('a') } } }));
  const total = field(page, 'sum');
  await expect(async () => {
    const look = await looks.screen(total);
    expect(look.at(look.width - 6, 6)).toBeColor('#e0e0e0');
  }).toPass();
  /** How wide that is what is written there. */
  const ink = async () => (await looks.screen(total)).find('#000000', 60)!.width;
  const before = await ink();
  await field(page, 'a').fill('1');
  await page.keyboard.press('Tab');
  await expect(total).toHaveValue('1');
  // The page has the old number of the file under it, and must not show that.
  await expect.poll(ink).toBeLessThan(before * 0.7);
});

test('what a form does by itself when it is opened is no work of the person, and opens nothing else', async ({ page, site }) => {
  const opened: string[] = [];
  page.on('dialog', (dialog) => {
    opened.push(dialog.message());
    return dialog.dismiss();
  });
  page.context().on('page', (other) => opened.push(other.url()));
  await site.open('/pdf-sign');
  await site.drop(scriptedForm('form.pdf', { number: {}, twice: { isLocked: true, scripts: { C: 'event.value = 2 * getField("number").value;' } } }, {
    document: 'getField("number").value = 21; app.alert("Hello"); app.launchURL("https://example.com/", true); this.print();',
  }));
  await shows(page, { number: '21', twice: '42' });
  await expect(button(page, 'Undo')).toBeDisabled();
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await expect(page).toHaveURL('/');
  expect(opened).toEqual([]);
});

test('a script that never ends holds nobody up, and its total can be filled in by hand', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(scriptedForm('endless.pdf', { a: {}, b: {}, sum: { isLocked: true, scripts: { C: 'for (;;);' } } }));
  await expect(field(page, 'sum')).toBeDisabled();
  await field(page, 'a').fill('1');
  await field(page, 'b').fill('2');
  await expect(byHand(page)).toBeVisible();
  await field(page, 'sum').fill('3');
  expect(await valuesIn(await site.download(button(page, 'Download PDF')))).toEqual({ a: '1', b: '2', sum: '3' });
});

test('a total can be filled in by hand for as long as what runs the scripts does not arrive', async ({ page, site, browserName }) => {
  if (browserName === 'chromium') site.expectError(/^console\.error: Failed to load resource/);
  const bringBack = await loseFiles(page, /quickjs/, 'no answer');
  await site.open('/pdf-sign');
  await site.drop(scriptedForm('form.pdf', { a: {}, sum: { isLocked: true, scripts: { C: sum('a') } }, other: { isLocked: true, value: 'x' } }));
  await expect(byHand(page)).toBeVisible();
  await expect(field(page, 'other')).toHaveCount(0);
  await field(page, 'a').fill('1');
  await field(page, 'sum').fill('7');
  expect(await valuesIn(await site.download(button(page, 'Download PDF')))).toEqual({ a: '1', sum: '7', other: 'x' });

  bringBack();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(byHand(page)).toBeHidden();
  await field(page, 'a').fill('2');
  await page.keyboard.press('Tab');
  await shows(page, { sum: '2' });
});

test('only a form with scripts asks for what runs them', async ({ page, site }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  const engine = () => asked.filter((url) => /quickjs|form-scripts/.test(url)).length;
  await site.open('/pdf-sign');
  await site.drop(scriptedForm('plain.pdf', { a: {}, b: { value: '3', isLocked: true } }));
  await field(page, 'a').fill('1');
  await site.download(button(page, 'Download PDF'));
  expect(engine()).toBe(0);
  await site.open('/pdf-sign');
  await site.drop(invoice());
  await expect.poll(engine).toBeGreaterThan(0);
});
