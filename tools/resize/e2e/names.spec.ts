import { expect, jpeg, png, readZip, test } from '@jackofsome/e2e';

// What else goes out of a name is in `tools/pdf-pages/e2e/names.spec.ts`, and all of it in `packages/kit/test/files.test.ts`.
test('a name that is too long is cut before its ending', async ({ page, site }) => {
  await site.open('/resize');
  await site.give(jpeg(`${'д'.repeat(251)}.jpg`, 40, 30));
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  // As many letters as fit in 230 bytes: a Cyrillic one takes two.
  expect(saved.name).toBe(`${'д'.repeat(113)}.png`);
});

test('every system can take the images out of the archive', async ({ page, site }) => {
  await site.open('/resize');
  // Windows keeps the first name for itself in any case, and takes the first two for one.
  await site.drop([png('aux.png', 40, 30), png('AUX.png', 40, 30), png('снимка.png', 40, 30)]);
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  const archive = await site.download(page.getByRole('button', { name: 'Download all' }));
  expect(readZip(archive).map(({ name }) => name)).toEqual(['_aux.png', '_AUX (2).png', 'снимка.png']);
});
