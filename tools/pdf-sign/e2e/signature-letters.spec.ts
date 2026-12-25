import { expect, pdf, test } from '@jackofsome/e2e';
import ko from '../src/locales/ko.ts';

/** What a signature is written in, unless another colour is chosen. */
const BLUE = '#1c3296';

// The letters on the button are small, and this makes their proportions easier to tell.
test.use({ deviceScaleFactor: 3 });

test('a typed signature has the letters that its button shows', async ({ page, site, looks }) => {
  await site.open('/pdf-sign', { lang: 'ko' });
  await site.drop(await pdf('계약서.pdf', [{ size: [400, 300] }]));
  await page.getByRole('button', { name: ko.sign, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: ko.signatureTitle });
  await dialog.getByRole('tab', { name: ko.type }).click();
  // None of these are in the fonts for signatures. The font that a Mac has for them is narrower in Korean.
  await dialog.getByRole('textbox', { name: ko.yourName }).fill('直子カナ');
  const button = await dialog.getByRole('button', { name: '直子カナ' }).first().screenshot();
  await dialog.getByRole('button', { name: ko.place }).click();
  await expect(dialog).toBeHidden();
  const saved = await site.download(page.getByRole('button', { name: ko.download }));

  const shown = (await looks.picture({ bytes: button })).find(BLUE, 40)!;
  const signed = (await looks.pdf(saved, { scale: 4 })).find(BLUE, 40)!;
  expect(signed.width / signed.height / (shown.width / shown.height)).toBeCloseTo(1, 1);
});
