import { expect, pdf, readPdf, test, type Page } from '@jackofsome/e2e';

const NAME = 'Maria Petrova';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('a box that is undone while the other places are looked for can be redone, and without it its place is covered like them', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', [NAME, NAME, NAME]));
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [50, 60], [200, 90], 595);
  await button(page, 'Download PDF').click();
  const warning = page.getByRole('alert');
  await expect(warning).toContainText('The same text is in other places too');

  const [boxes, cover, undo, redo] = [page.getByRole('application', { name: 'Box' }), button(page, 'Cover it there too'), button(page, 'Undo'), button(page, 'Redo')];
  // One right after the other, so that no page has been read by then.
  await cover.evaluate((cover: HTMLElement, undo) => {
    cover.click();
    (undo as HTMLElement).click();
  }, await undo.elementHandle());
  await expect(warning).toContainText('Boxes added: 3');
  await expect(boxes).toHaveCount(3);

  // One step takes all of them away again. Then the box is gone already when the places are looked for.
  await undo.click();
  await expect(boxes).toHaveCount(0);
  await cover.click();
  await expect(warning).toContainText('Boxes added: 3');

  // Redo leads to the boxes of the first time, and from there to the one drawn by hand, with those that it lacks.
  await redo.click();
  await expect(warning).toContainText('Boxes added: 3');
  await redo.click();
  await expect(warning).toContainText('Boxes added: 2');
  await expect(boxes).toHaveCount(3);
  await expect(redo).toBeDisabled();
  const saved = await site.download(button(page, 'Download PDF'));
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', '', '']);
});
