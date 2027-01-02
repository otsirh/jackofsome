import { expect, rawPdf, readPdf, stream, test, type Page, type Site } from '@jackofsome/e2e';

/** The line starts here and stands on this height, in letters so large that a box fits over some of them on a phone too. */
const [WIDTH, SIZE, LEFT, FOOT] = [595, 30, 60, 100];
/** In Courier every letter is as wide. */
const LETTER = SIZE * 0.6;
const LINE = 'Code 482 482 end';

const code = () => rawPdf('code.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`,
  4: stream(`BT /F1 ${SIZE} Tf ${LEFT} ${842 - FOOT} Td (${LINE}) Tj ET`),
  5: '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
});
/** Drags a box over one of the two numbers. */
const cover = (page: Page, site: Site, letter: number) =>
  site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [LEFT + letter * LETTER - 3, FOOT - 25], [LEFT + (letter + 3) * LETTER + 3, FOOT + 8], WIDTH);
const [FIRST, SECOND] = [LINE.indexOf('482'), LINE.lastIndexOf('482')];

test('a number that is found right beside a box is covered by the button too, and then it is gone', async ({ page, site, looks }) => {
  await site.open('/pdf-redact');
  await site.drop(code());
  await cover(page, site, FIRST);
  const download = page.getByRole('button', { name: 'Download PDF' });
  await download.click();
  const warning = page.getByRole('alert');
  await expect(warning.getByRole('listitem')).toHaveText(['482Page 1']);

  await warning.getByRole('button', { name: 'Cover it there too' }).click();
  await expect(warning).toContainText('Boxes added: 1.');
  const saved = await site.download(download);
  const done = page.getByRole('status');
  await expect(done).toContainText('It is not there');
  await expect(done.getByRole('listitem')).toHaveText(['482']);

  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['']);
  const paper = await looks.pdf(saved);
  const word = (letter: number) => paper.part({ x: LEFT + letter * LETTER, y: FOOT - 20, width: 3 * LETTER, height: 20 });
  for (const number of [FIRST, SECOND]) expect(word(number)).toLookLike('#000000', { within: 0 });
  // The word after them can still be read.
  expect(word(LINE.indexOf('end')).find('#ffffff', 0)).not.toBeNull();
});

test('where the button finds nothing more to cover, it says so', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(code());
  await cover(page, site, FIRST);
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const again = page.getByRole('button', { name: 'Cover it there too' });
  await again.waitFor();
  // Covered by hand by now. On a phone the handles of the first box are large enough to be in the way.
  await page.keyboard.press('Escape');
  await cover(page, site, SECOND);
  await again.click();
  await expect(page.getByText('No boxes were added. If any of it is still uncovered, cover it by hand')).toBeVisible();
  await expect(page.getByRole('application', { name: 'Box' })).toHaveCount(2);
});
