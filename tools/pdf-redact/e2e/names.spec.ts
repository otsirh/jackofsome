import { expect, pdf, test, type Page, type Site } from '@jackofsome/e2e';

const WIDTH = 595;
const contract = (name: string) => pdf(name, [{ text: [{ text: 'Maria Petrova', x: 100, y: 100, size: 20 }] }]);
/** Drags a box over the name. */
const cover = (page: Page, site: Site) => site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [90, 75], [300, 110], WIDTH);

// What else goes out of a name is in `tools/pdf-pages/e2e/names.spec.ts`, and all of it in `packages/kit/test/files.test.ts`.
test('a name that is too long is cut before its ending', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await contract(`${'д'.repeat(251)}.pdf`));
  await cover(page, site);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  // As many letters as fit in 230 bytes: a Cyrillic one takes two.
  expect(saved.name).toBe(`${'д'.repeat(108)}-redacted.pdf`);
});

test('what was covered does not stay in the name of the file, not even the part of it that would be left after a cut', async ({ page, site }) => {
  await site.open('/pdf-redact');
  // Cut to its longest, this name would end in "Maria Petro". That is not the covered name any more, and still says whose the file is.
  await site.drop(await contract(`${'x'.repeat(205)} Maria Petrova.pdf`));
  await cover(page, site);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect(saved.name).toBe('redacted.pdf');
  await expect(page.getByText('The name of the file contained what you covered, so the new file has a different name.')).toBeVisible();
});
