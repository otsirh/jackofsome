import { expect, readPdf, test, type Page, type Site, type TestFile } from '@jackofsome/e2e';
import { CFF_PROGRAMS } from '../../../packages/pdf/test/cff.ts';
import { PROGRAMS } from '../../../packages/pdf/test/fonts.ts';
import { scanned } from '../../../packages/pdf/test/scans.ts';
import { TYPE1_PROGRAMS } from '../../../packages/pdf/test/type1.ts';

/** What two documents say on the page that is deleted, and what both of them say on the one that stays. */
const [GONE, STAYS] = [['Ева Захариева-Цонева 0899 120 475', 'Мартин Желев 0887 315 946'], 'Опит Езици Препоръки 2019 CV'];

test.beforeEach(async ({ page }) => {
  // A new file says when it was made.
  await page.clock.setFixedTime(new Date('2026-01-01T12:00:00Z'));
});

const save = (page: Page, site: Site) => site.download(page.getByRole('button', { name: 'Download PDF' }));

async function withoutFirst(page: Page, site: Site, file: TestFile) {
  await site.open('/pdf-pages');
  await site.drop(file);
  await page.getByRole('button', { name: 'Delete: Page 1' }).click();
  return save(page, site);
}

for (const [program, write] of Object.entries({ LibreOffice: PROGRAMS.LibreOffice!, Chrome: PROGRAMS.Chrome!, Ghostscript: CFF_PROGRAMS.Ghostscript!, pdfTeX: TYPE1_PROGRAMS.pdfTeX! })) {
  test(`a font by ${program} does not tell what was on a deleted page, and the other page is as it was`, async ({ page, site, looks }) => {
    const files = GONE.map((gone) => ({ name: 'cv.pdf', mimeType: 'application/pdf', bytes: write([gone, STAYS]) }));
    const [one, other] = [await withoutFirst(page, site, files[0]!), await withoutFirst(page, site, files[1]!)];
    expect(Buffer.from(one.bytes).equals(Buffer.from(other.bytes)), 'the same to the byte').toBe(true);
    const textsOf = async (file: TestFile) => (await readPdf(file)).pages.map(({ text }) => text);
    const before = await textsOf(files[1]!);
    expect(await textsOf(other)).toEqual([before[1]]);
    // On Linux Firefox fits small letters to the dots by all those that are in the font. So some of their edges are a little lighter or darker.
    expect(await looks.pdf(other)).toLookLike(await looks.pdf(files[1]!, { page: 2 }), { except: 100 });

    await page.getByRole('button', { name: 'Undo' }).click();
    const whole = await save(page, site);
    expect(await textsOf(whole)).toEqual(before);
    expect(await looks.pdf(whole)).toLookLike(await looks.pdf(files[1]!));
  });
}

test('a scan that shared its shapes with a deleted page looks as it did', async ({ page, site, looks }) => {
  const file = { name: 'scans.pdf', mimeType: 'application/pdf', bytes: scanned() };
  const saved = await withoutFirst(page, site, file);
  expect(saved).not.toHold('JBIG2Globals');
  expect(await looks.pdf(saved)).toLookLike(await looks.pdf(file, { page: 2 }));
});
