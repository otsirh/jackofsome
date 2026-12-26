import { expect, rawPages, rawPdf, stream, test } from '@jackofsome/e2e';

const WIDTH = 595;
/**
 * In letters so large that a line can be drawn through them on a phone too. From the left the number goes from 167 to 300
 * points, and its digits go from 113 to 143 from the top.
 */
const code = rawPdf('code.pdf', { ...rawPages(['', '', '']), 9: stream('BT /F1 40 Tf 60 700 Td (Code 482913 end) Tj ET') });

test('a number with a line through it can still be read, and one press hides all of it', async ({ page, site, looks }) => {
  await site.open('/pdf-redact');
  await site.drop(code);
  await site.drag(page.getByRole('region', { name: 'Page 3', exact: true }), [162, 124], [305, 132], WIDTH);
  const download = page.getByRole('button', { name: 'Download PDF' });
  await download.click();
  const warning = page.getByRole('alert');
  await expect(warning).toContainText('Part of what you covered can still be seen');
  await expect(warning.getByRole('listitem')).toHaveText(['482913Page 3']);
  await expect(page.getByText('It is not there')).toHaveCount(0);
  // It stands above the first page, and whoever is at the third is led to it.
  await expect(warning).toBeInViewport({ ratio: 1 });

  await warning.getByRole('button', { name: 'Cover all of it' }).click();
  await expect(warning).toContainText('Boxes added: 1.');
  const saved = await site.download(download);
  const done = page.getByRole('status');
  await expect(done).toContainText('It is not there');
  await expect(done.getByRole('listitem')).toHaveText(['482913']);

  const paper = await looks.pdf(saved, { page: 3 });
  expect(paper.part({ x: 166, y: 112, width: 136, height: 32 })).toLookLike('#000000', { within: 0 });
  // The words on either side of it can still be read.
  for (const x of [60, 312]) expect(paper.part({ x, y: 112, width: 60, height: 31 }).find('#ffffff', 0)).not.toBeNull();
});
