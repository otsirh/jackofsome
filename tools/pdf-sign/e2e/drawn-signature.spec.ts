import { expect, pdf, test, textFile } from '@jackofsome/e2e';

const INK = '#1c3296';
const signature = textFile('signature.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100">
  <path d="M10 10L150 90 290 10" fill="none" stroke="${INK}" stroke-width="12"/>
  <text x="130" y="40" font-size="20" fill="${INK}" font-family="Nowhere Script">Ana</text></svg>`);
const empty = textFile('empty.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"/>');

test('a signature that was saved as a drawing is placed with nothing behind it', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Signature' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Photo' }).click();
  await site.give(empty, dialog);
  await expect(dialog.getByRole('alert')).toHaveText('There is nothing to see in this drawing.');

  await site.give(signature, dialog);
  const shown = dialog.getByRole('img', { name: 'Signature' });
  await expect(shown).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByRole('status')).toHaveText(/^This browser does not have the font Nowhere Script, /);
  const [, base64] = (await shown.getAttribute('src'))!.split('base64,');
  const look = await looks.picture({ bytes: Buffer.from(base64!, 'base64') });
  // Nothing is left around it. The ends of a line are soft, and not quite of its color.
  expect(look.find(INK, 0)).toBeNear({ x: 0, y: 0, width: look.width, height: look.height }, 5);
  expect(look.at(look.width / 2, 10)).toBe('#00000000');

  await dialog.getByRole('button', { name: 'Place signature' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await looks.pdf(saved)).find(INK, 40)).not.toBeNull();
});
