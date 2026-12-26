import { expect, pdf, test, type Page } from '@jackofsome/e2e';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('a signature that is called off while its letters are on their way is neither placed nor kept, and redo stays', async ({ page, site }) => {
  let arrive = () => {};
  const isHere = new Promise<void>((resolve) => (arrive = resolve));
  await page.route(/MarckScript/, async (route) => {
    await isHere;
    await route.continue();
  });
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await button(page, 'Check').click();
  await site.clickAt(page.getByRole('region', { name: 'Page 1', exact: true }), [200, 300]);
  await button(page, 'Undo').click();

  await button(page, 'Signature').click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Type' }).click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Maria Petrova');
  await dialog.getByRole('checkbox', { name: 'Remember my signature' }).check();
  await button(page, 'Place signature').click();
  await button(page, 'Cancel').click();
  await expect(dialog).toBeHidden();

  arrive();
  await page.evaluate(async () => {
    await Promise.all(Array.from(document.fonts, (font) => font.family.includes('Marck') && font.loaded));
    await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
  });
  await expect(page.locator('[data-item]')).toHaveCount(0);
  await expect(button(page, 'Redo')).toBeEnabled();
  // One that was kept would be placed at once, without the dialog.
  await button(page, 'Signature').click();
  await expect(dialog).toBeVisible();
});
