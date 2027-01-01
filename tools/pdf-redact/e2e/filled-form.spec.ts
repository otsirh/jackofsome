import { expect, outsideFont, rawPages, rawPdf, stream, sumForm, test, type Box } from '@jackofsome/e2e';

/**
 * What somebody has filled in: ten lines, each a name in Chinese and a red bar under it. Programs name the font anew for
 * every line. This one is not in the file, and the site has to look up what its codes stand for.
 */
const lines = Array.from({ length: 10 }, (_, line) => `BT /F1 12 Tf 2 ${line * 30 + 14} Td <738B4F1F> Tj ET 1 0 0 rg 0 ${line * 30} 400 10 re f`);

test('what somebody has filled in is seen on the page, or nobody would cover it', async ({ page, site, looks }) => {
  await site.open('/pdf-redact');
  await site.drop(rawPdf('form.pdf', {
    ...rawPages(['Form'], '/Annots [10 0 R]'),
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R] >> >>',
    10: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T (names) /V (names) /Rect [100 400 500 700] /AP << /N 11 0 R >> >>',
    // Not packed, as Firefox leaves everything that is short.
    11: stream(`/Tx BMC q ${lines.join(' ')} Q EMC`, '/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Resources << /Font << /F1 20 0 R >> >>'),
    ...outsideFont(20),
  }));
  const sheet = page.getByRole('region', { name: 'Page 1' }).locator('canvas');
  await expect(sheet).toBeVisible();
  const { width, height } = (await sheet.boundingBox())!;
  const look = await looks.screen(sheet);
  const barOf = (line: number) => look.at(width / 2, (height * (842 - 405 - line * 30)) / 842);
  expect(barOf(0)).toBeColor('#ff0000');
  expect(barOf(9)).toBeColor('#ff0000');
});

/** As a program fills it in that leaves the drawing to whoever opens the file. */
const undrawn = (name: string, value: string, bottom: number) =>
  `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T (${name}) /V ${value} /DA (/Font 40 Tf 0 g) /Rect [60 ${bottom} 535 ${bottom + 60}] >>`;
const spelled = (text: string) => `<feff${Array.from(text, (letter) => letter.charCodeAt(0).toString(16).padStart(4, '0')).join('')}>`;

test('what a program has filled in without drawing it is seen as well, and can be covered', async ({ page, site, looks }) => {
  await site.open('/pdf-redact');
  // The font of the form has no letters for the second name.
  await site.drop(rawPdf('form.pdf', {
    ...rawPages(['Form'], '/Annots [10 0 R 11 0 R]'),
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R 11 0 R] /DR << /Font << /Font 12 0 R >> >> >> >>',
    10: undrawn('tenant', '(Maria Petrova)', 600),
    11: undrawn('landlord', spelled('Иван Петров'), 400),
    12: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  }));
  const paper = page.getByRole('region', { name: 'Page 1' });
  await expect(paper.locator('canvas')).toBeVisible();
  const [tenant, landlord] = [600, 400].map((bottom) => ({ x: 70, y: 842 - bottom - 50, width: 250, height: 40 })) as [Box, Box];
  const seen = await looks.screen(paper.locator('canvas'));
  const scale = seen.width / 595;
  const onScreen = ({ x, y, width, height }: Box) => seen.part({ x: Math.round(x * scale), y: Math.round(y * scale), width: Math.round(width * scale), height: Math.round(height * scale) });
  expect(onScreen(tenant)).not.toLookLike('#ffffff');
  expect(onScreen(landlord)).not.toLookLike('#ffffff');

  await site.drag(paper, [55, 842 - 665], [540, 842 - 595], 595);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  await expect(page.getByRole('status')).toContainText('Maria Petrova');
  const look = await looks.pdf(saved);
  expect(look.part(tenant)).toLookLike('#000000');
  expect(look.part(landlord)).not.toLookLike('#ffffff');
});

test('whoever redacts a page with a part of a sum is told where the form does not add up any more', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(sumForm('budget.pdf'));
  await site.drag(page.getByRole('region', { name: 'Page 2' }), [55, 80], [300, 120], 595);
  await site.download(page.getByRole('button', { name: 'Download PDF', exact: true }));
  await expect(page.getByRole('heading', { name: 'Downloaded and checked' })).toBeVisible();
  await expect(page.getByText('On page 1 the form no longer does everything by itself')).toBeVisible();
});
