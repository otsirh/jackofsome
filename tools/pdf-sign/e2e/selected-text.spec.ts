import { expect, pdf, test } from '@jackofsome/e2e';

test('a text is written and moved while everything on the page is selected', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  const paper = page.getByRole('region', { name: 'Page 1', exact: true });
  await site.selectAll(paper);
  // A click of a hand that slips a little.
  await site.drag(paper, [150, 200], [155, 203]);
  await page.getByRole('textbox', { name: 'Text' }).fill('Maria Petrova');
  await page.keyboard.press('Escape');

  const text = page.getByRole('application', { name: 'Maria Petrova' });
  const { x, y } = (await text.boundingBox())!;
  await site.selectAll(text);
  await site.drag(paper, [160, 203], [260, 303]);
  await expect.poll(() => text.boundingBox()).toBeNear({ x: x + 100, y: y + 100 });
});

test('a signature is drawn while everything on the page is selected', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  await page.getByRole('button', { name: 'Signature', exact: true }).click();
  const pad = page.getByRole('dialog').locator('canvas');
  await site.selectAll(pad);
  await site.drag(pad, [40, 120], [240, 60]);
  expect((await looks.screen(pad)).find('#1c3296', 60)).toBeNear({ x: 40, y: 60, width: 200, height: 60 }, 4);
});

test('text can still be selected, and dragged in a text box', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  await site.clickAt(page.getByRole('region', { name: 'Page 1', exact: true }), [150, 200]);
  const box = page.getByRole('textbox', { name: 'Text' });
  await box.fill('one two one');
  await box.dblclick();
  // On Windows a double click takes the space after the word along.
  expect(await box.evaluate((field: HTMLTextAreaElement) => field.value.slice(field.selectionStart, field.selectionEnd).trim())).toBe('two');
  const { width, height } = (await box.boundingBox())!;
  await site.drag(box, [width / 2, height / 2], [width - 2, height / 2]);
  // The browsers differ in the spaces that they leave.
  await expect(box).toHaveValue(/^one +one *two *$/);
  await page.keyboard.press('Escape');

  await page.getByText('Click where you want to write.').click({ clickCount: 3 });
  expect((await site.selectedText()).trim()).toBe('Click where you want to write.');
});
