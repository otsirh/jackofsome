import { expect, jpeg, test } from '@jackofsome/e2e';

// What else goes out of a name is in `tools/pdf-pages/e2e/names.spec.ts`, and all of it in `packages/kit/test/files.test.ts`.
test('a name that is too long is cut before its ending', async ({ page, site }) => {
  await site.open('/resize');
  await site.give(jpeg(`${'д'.repeat(251)}.jpg`, 40, 30));
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  // As many letters as fit in 230 bytes: a Cyrillic one takes two.
  expect(saved.name).toBe(`${'д'.repeat(113)}.png`);
});
