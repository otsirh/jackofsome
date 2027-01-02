import { brokenGradient, expect, rawPages, rawPdf, readPdf, stream, test, type Page, type Site } from '@jackofsome/e2e';

// pdf.js, which this site and Firefox show files with, gives up a page at the first command that it cannot carry out.
// What a person adds comes last on the page. It is in the file then, and nobody would see it there.

const WIDTH = 595;
/** Around the word that `sign()` writes, in points. */
const PLACE = { x: 195, y: 390, width: 60, height: 20 };

async function sign(page: Page, site: Site, pages: number[]): Promise<void> {
  for (const number of pages) {
    await site.clickAt(page.getByRole('region', { name: `Page ${number}`, exact: true }), [200, 400], WIDTH);
    await page.keyboard.type('Signed');
    await page.keyboard.press('Escape');
  }
}

test('what is written on a page can be seen in the new file, although something that the page asks for is missing', async ({ page, site, looks }) => {
  const contract = rawPdf('contract.pdf', {
    ...rawPages(['']),
    5: stream('BT /F1 20 Tf 60 742 Td (Contract) Tj ET /Pattern cs /Stripes scn 60 600 200 50 re f'),
  });
  await site.open('/pdf-sign');
  await site.drop(contract);
  await sign(page, site, [1]);
  const [before, after] = [await looks.pdf(contract), await looks.pdf(await site.download(page.getByRole('button', { name: 'Download PDF' })))];
  expect(before.part(PLACE)).toLookLike('#ffffff');
  expect(after.part(PLACE)).not.toLookLike('#ffffff');
  const top = { x: 0, y: 0, width: WIDTH, height: PLACE.y };
  expect(before.part(top)).not.toLookLike('#ffffff');
  expect(after.part(top)).toLookLike(before.part(top));
});

test('whoever writes on a page that not every program can show is told so before there is a file', async ({ page, site }) => {
  site.expectError(/^console\.error: IndexSizeError: /);
  site.expectError(/^console\.error: UnknownErrorException: Illegal character/);
  site.expectError(/may not be seen on page 3/);
  await site.open('/pdf-sign');
  await site.drop(rawPdf('contract.pdf', {
    ...rawPages(['Contract', '', '']),
    // Browsers do not draw this one, and nobody can tell before they are asked to.
    6: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Shading << /Gradient ${brokenGradient} >> >> /Contents 7 0 R >>`,
    7: stream('/Gradient sh'),
    // And of this one pdf.js shows nothing: how the colours mix cannot be read.
    8: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /ExtGState << /Mixed << /BM 10 0 R >> >> >> /Contents 9 0 R >>',
    9: stream('1 0 0 rg 60 600 200 50 re f'),
    10: ')',
  }));
  await sign(page, site, [1, 2, 3]);
  await page.getByRole('button', { name: 'Download PDF' }).click();

  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Some programs may not show what you added on pages 2 and 3. Print the document to PDF from another program and try the new file.');
  const saved = await site.download(alert.getByRole('button', { name: 'Download anyway' }));
  await expect(alert).toBeHidden();
  expect((await readPdf(saved)).pages.map(({ text }) => text.includes('Signed'))).toEqual([true, true, true]);
});
