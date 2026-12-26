import { expect, pdf, png, test } from '@jackofsome/e2e';

const INK = '#1c3296';
/** Down from the left and up again, as thick as a pen draws. */
const isInk = (x: number, y: number) => Math.abs(y - (x < 150 ? x : 300 - x) * 0.6) < 8;

test('a signature saved with nothing around it is taken as it is', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('Договор.pdf', ['Договор']));
  await page.getByRole('button', { name: 'Signature' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Photo' }).click();
  await site.give(png('подпис.png', 300, 100, (x, y) => (isInk(x, y) ? INK : '#00000000')), dialog);

  const shown = dialog.getByRole('img', { name: 'Signature' });
  await expect(shown).toBeVisible();
  const [, base64] = (await shown.getAttribute('src'))!.split('base64,');
  const look = await looks.picture({ bytes: Buffer.from(base64!, 'base64') });
  expect(look.at(100, 60)).toBe(INK);
  expect(look.at(150, 30)).toBe('#00000000');
  expect(look.find(INK, 0)).toEqual({ x: 0, y: 0, width: look.width, height: look.height });
});

test('of several photos dropped at once, the one that was taken is named', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Signature' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Photo' }).click();
  const [first, second] = ['first.png', 'second.png'].map((name) => png(name, 300, 100, (x, y) => (isInk(x, y) ? INK : '#00000000')));
  await site.drop([first!, second!], dialog.getByText('Choose a photo of your signature'));
  await expect(dialog.getByRole('img', { name: 'Signature' })).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveText('Only one file at a time can be opened here. Everything but first.png was left out.');

  await site.drop(second!, dialog.getByRole('img', { name: 'Signature' }));
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});
