import { expect, png, test } from '@jackofsome/e2e';

// What else goes out of a name is in `tools/pdf-pages/e2e/names.spec.ts`, and all of it in `packages/kit/test/files.test.ts`.
test('a name that is too long is cut before its ending', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(png(`${'д'.repeat(251)}.png`, 400, 300));
  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 100], [300, 200], 400);
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  // As many letters as fit in 230 bytes: a Cyrillic one takes two.
  expect(saved.name).toBe(`${'д'.repeat(109)}-marked.png`);
});
