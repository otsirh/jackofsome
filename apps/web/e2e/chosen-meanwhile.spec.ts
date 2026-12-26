import { expect, jpeg, pdf, rawPages, rawPdf, stream, test, type Page } from '@jackofsome/e2e';

/** So much is on its page that it is still being drawn when the other file is chosen. */
const contract = rawPdf('contract.pdf', { ...rawPages(['']), 5: stream('0 0 m 595 842 l S\n'.repeat(200_000)) });
const annex = await pdf('annex.pdf', ['Annex', 'Its second page']);
const hasPage2 = (page: Page) => expect(page.getByRole('region', { name: 'Page 2' })).toBeVisible();
const isWide = (page: Page) => expect.poll(() => (
  page.getByRole('img', { name: 'Image with annotations' }).evaluate(({ width, height }: HTMLCanvasElement) => width / height)
)).toBe(2);

for (const [tool, first, chosen, isOpen] of [
  ['annotate', jpeg('photo.jpg', 40, 40), jpeg('other.jpg', 80, 40), isWide],
  ['pdf-compress', contract, annex, (page: Page) => expect(page.getByText('2 pages', { exact: true })).toBeVisible()],
  ['pdf-redact', contract, annex, hasPage2],
  ['pdf-sign', contract, annex, hasPage2],
] as const) {
  test(`${tool}: the file chosen last is the one that opens, also if the one before it was faster`, async ({ page, site }) => {
    await site.open(`/${tool}`);
    const box = page.locator('.dropzone');
    const letGo = await site.holdNextFile();
    await site.drop(first);
    await site.pick(chosen, box.getByRole('button').first(), async () => {
      await letGo();
      await expect(box).toHaveCount(0);
    });
    await isOpen(page);
  });
}
