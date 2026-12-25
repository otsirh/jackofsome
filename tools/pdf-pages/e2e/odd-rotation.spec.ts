import { expect, rawPages, rawPdf, readPdf, test, type Page } from '@jackofsome/e2e';

/** How each page stands on the screen. */
const shown = (page: Page) => page.getByRole('listitem').locator('canvas').evaluateAll((sheets) => sheets.map((sheet) => {
  const { width, height } = sheet.getBoundingClientRect();
  return width < height ? 'upright' : 'on its side';
}));

// A page can be turned only by whole quarters. Whatever else a file asks for, it is shown upright.
for (const angle of ['45', '/Ninety']) {
  test(`pages that are to be turned by ${angle} are saved the way they were shown`, async ({ page, site }) => {
    await site.open('/pdf-pages');
    await site.drop(rawPdf('scan.pdf', rawPages(['First', 'Second'], `/Rotate ${angle}`)));
    await expect.poll(() => shown(page)).toEqual(['upright', 'upright']);
    await page.getByRole('button', { name: 'Rotate: Page 2' }).click();
    await expect.poll(() => shown(page)).toEqual(['upright', 'on its side']);
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    expect((await readPdf(saved)).pages.map(({ text, rotate }) => [text, rotate])).toEqual([['First', 0], ['Second', 90]]);
  });
}
