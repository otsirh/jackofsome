import { expect, outsideFont, rawPages, rawPdf, readPdf, stream, test, type Page, type Site, type TestFile } from '@jackofsome/e2e';
import { CFF_PROGRAMS } from '../../../packages/pdf/test/cff.ts';
import { PROGRAMS } from '../../../packages/pdf/test/fonts.ts';
import { TYPE1_PROGRAMS } from '../../../packages/pdf/test/type1.ts';

/** What two documents say on the first page, and what both of them say on the second one. */
const [COVERED, STAYS] = [['Мартин Желев 0887 315 946', 'Ева Захариева-Цонева 0899 120 475'], 'Опит Езици Препоръки 2019 CV'];

test.beforeEach(async ({ page }) => {
  // A new file says when it was made.
  await page.clock.setFixedTime(new Date('2026-01-01T12:00:00Z'));
});

async function cover(page: Page, site: Site, file: TestFile) {
  await site.open('/pdf-redact');
  await site.drop(file);
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [40, 40], [560, 180], 595);
  return site.download(page.getByRole('button', { name: 'Download PDF' }));
}

for (const [program, write] of Object.entries({ ...PROGRAMS, ...CFF_PROGRAMS, ...TYPE1_PROGRAMS })) {
  test(`a font by ${program} does not tell which letters were covered on another page`, async ({ page, site, looks }) => {
    const files = COVERED.map((covered) => ({ name: 'cv.pdf', mimeType: 'application/pdf', bytes: write([covered, STAYS]) }));
    const [one, other] = [await cover(page, site, files[0]!), await cover(page, site, files[1]!)];
    expect(Buffer.from(one.bytes).equals(Buffer.from(other.bytes)), 'the same to the byte').toBe(true);
    expect((await readPdf(one)).pages[1]!.text).toBe((await readPdf(files[0]!)).pages[1]!.text);
    // On Linux Firefox fits small letters to the dots by all those that are in the font. So some of their edges are a little lighter or darker.
    expect(await looks.pdf(one, { page: 2 })).toLookLike(await looks.pdf(files[0]!, { page: 2 }), { except: 100 });
    await expect(page.getByRole('status')).not.toContainText('still has a font');
  });
}

test('where a font has to stay as it was, the page with it is named', async ({ page, site }) => {
  // The font itself is not in the file, but how wide its letters are, and with that, which ones there were.
  await cover(page, site, rawPdf('cv.pdf', {
    ...rawPages(['', '']), 3: '<< /Font << /F1 30 0 R >> >>', ...outsideFont(30, { widths: '/W [4162 [1000 990]]' }),
    5: stream('BT /F1 24 Tf 60 740 Td <6bd5> Tj ET'), 7: stream('BT /F1 24 Tf 60 740 Td <4e00> Tj ET'),
  }));
  await expect(page.getByRole('status')).toContainText('The new file still has a font that tells which letters were under the boxes.');
  await page.getByRole('status').getByRole('button', { name: 'Page 2' }).click();
  await expect(page.getByRole('region', { name: 'Page 2', exact: true })).toBeInViewport();
});
