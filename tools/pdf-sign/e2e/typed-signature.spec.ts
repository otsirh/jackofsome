import { expect, pdf, test } from '@jackofsome/e2e';

test('Enter in the field for the name places the signature, once the input method is done with it', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Signature', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Type' }).click();
  const name = dialog.getByRole('textbox', { name: 'Name' });
  // Without a name there is nothing to place, as the button says.
  await name.press('Enter');
  await site.compose('n', 'にほん');
  await site.compose(' ', '日本');
  await site.compose('Enter', '日本');
  await expect(name).toHaveValue('日本');
  await expect(dialog).toBeVisible();

  await name.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('application', { name: 'Signature', exact: true })).toHaveCount(1);
});

test('a name is written in one typeface, and offered only in a font that has all of its letters', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Signature', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Type' }).click();
  /** For each way to write the name, whether it depends on which other typeface could help out. */
  const offered = () => dialog.locator('button[aria-pressed] span[translate="no"]').evaluateAll(async (names) => {
    const context = document.createElement('canvas').getContext('2d')!;
    return Promise.all(names.map(async (name) => {
      const { fontFamily } = getComputedStyle(name);
      await document.fonts.load(`100px ${fontFamily}`);
      const [one, other] = ['serif', 'monospace'].map((help) => {
        context.font = `100px ${fontFamily}, ${help}`;
        return context.measureText(name.textContent!).width;
      });
      return Math.abs(one! - other!) < 0.5 ? 'one typeface' : 'several';
    }));
  });
  const name = dialog.getByRole('textbox', { name: 'Name' });
  await name.fill('Ionuț Țepeș');
  await expect.poll(offered).toEqual(['one typeface', 'one typeface']);
  await name.fill('Əliyev');
  await expect.poll(offered).toEqual(['one typeface']);
  await name.press('Enter');
  await expect(page.getByRole('application', { name: 'Signature', exact: true })).toHaveCount(1);
});
