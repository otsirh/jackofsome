import { expect, outsideFont, rawPages, rawPdf, stream, test } from '@jackofsome/e2e';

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
