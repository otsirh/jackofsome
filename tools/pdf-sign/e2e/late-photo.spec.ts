import { expect, pdf, png, test } from '@jackofsome/e2e';

const LATE = /^The file has not arrived yet\./;

test('a photo of a signature that does not arrive says so after ten seconds, and is there once it is here', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Signature' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Photo' }).click();
  const letCome = await site.holdFile('far.png');
  // From here on time goes by only here, however long the computer takes for a step.
  await page.clock.pauseAt('2100-01-01');
  await site.give(png('far.png', 300, 100, (x) => (x > 100 && x < 200 ? '#1c3296' : '#00000000')), dialog);
  await site.letTimePassUntil(dialog.getByText('Opening…'));
  await page.clock.runFor(9000);
  await expect(dialog.getByText(LATE)).toHaveCount(0);
  await site.letTimePassUntil(dialog.getByText(LATE));

  await page.clock.resume();
  await letCome();
  await expect(dialog.getByRole('img', { name: 'Signature' })).toBeVisible();
  await expect(dialog.getByText(LATE)).toHaveCount(0);
});
