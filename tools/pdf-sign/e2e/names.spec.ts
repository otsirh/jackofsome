import { expect, pdf, test } from '@jackofsome/e2e';

// What else goes out of a name is in `tools/pdf-pages/e2e/names.spec.ts`, and all of it in `packages/kit/test/files.test.ts`.
test('a name that is too long is cut before its ending, which is what tells the signed file from the other', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf(`${'д'.repeat(251)}.pdf`, ['Contract']));
  await page.getByRole('button', { name: 'Signature' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Type' }).click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('A. Sample');
  await dialog.getByRole('button', { name: 'Place signature' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  // As many letters as fit in 230 bytes: a Cyrillic one takes two.
  expect(saved.name).toBe(`${'д'.repeat(109)}-signed.pdf`);
});
