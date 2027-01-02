import { expect, pdf, rawPages, rawPdf, readPdf, stream, test, type Locator, type Page, type TestFile } from '@jackofsome/e2e';

const DATA = '<rsm:CrossIndustryInvoice>1200.00 EUR</rsm:CrossIndustryInvoice>';

/** A PDF of one page, with these files attached to it as a whole. */
const withFiles = (name: string, text: string, files: Record<string, string>) => pdf(name, [{
  text,
  draw: async (_, { doc }) => {
    for (const [file, content] of Object.entries(files)) await doc.attach(Buffer.from(content), file);
  },
}]);

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** The notice in which this is said, or any notice with the box in it. */
const notice = (page: Page, says: string | RegExp = '') => page.locator('.notice', { has: page.getByRole('checkbox'), hasText: says });
const box = (within: Page | Locator) => within.getByRole('checkbox', { name: 'Include in the new file' });
const attachedTo = async (file: TestFile) => (await readPdf(file)).attached;

test('the data of an electronic invoice, which no page shows, is told of by name, and comes along when asked', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop([await withFiles('invoice.pdf', 'Invoice', { 'factur-x.xml': DATA }), await pdf('terms.pdf', ['Terms'])]);
  await expect(notice(page)).toHaveText(/^There is an attached file that no page shows: factur-x\.xml\. It goes into the new file only if you include it/);
  // A name stands apart, or an Arabic one would turn the sentence around.
  await expect(notice(page).locator('bdi')).toHaveText('factur-x.xml');
  await site.expectAccessible();
  const without = await site.download(button(page, 'Download PDF'));
  expect(await attachedTo(without)).toEqual({});
  expect(without).not.toHold('factur-x.xml');

  await box(page).check();
  const saved = await site.download(button(page, 'Download PDF'));
  expect(await attachedTo(saved)).toEqual({ 'factur-x.xml': DATA });
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['Invoice', 'Terms']);

  await box(page).uncheck();
  expect(await attachedTo(await site.download(button(page, 'Download PDF')))).toEqual({});
});

test('attached files go with the last page of their document, and come back with it', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop([await withFiles('invoice.pdf', 'Invoice', { 'factur-x.xml': DATA }), await pdf('terms.pdf', ['Terms'])]);
  await box(page).check();
  await button(page, 'Delete: Page 1').click();
  await expect(notice(page)).toBeHidden();
  const saved = await site.download(button(page, 'Download PDF'));
  expect(await attachedTo(saved)).toEqual({});
  expect(saved).not.toHold('factur-x.xml');

  await button(page, 'Undo').click();
  await expect(box(page)).toBeChecked();
  expect(await attachedTo(await site.download(button(page, 'Download PDF')))).toEqual({ 'factur-x.xml': DATA });
});

test('whoever took attached files along is asked again about those that come later', async ({ page, site }) => {
  const names = Array.from({ length: 6 }, (_, index) => `mail ${index + 1}.txt`);
  await site.open('/pdf-pages');
  await site.drop(await withFiles('first.pdf', 'First', { 'factur-x.xml': 'first' }));
  await box(page).check();
  await site.pick(await withFiles('second.pdf', 'Second', { 'factur-x.xml': 'second', ...Object.fromEntries(names.map((name) => [name, name])) }), button(page, 'Add files'));

  // What comes along is said apart from what has not been asked about.
  await expect(notice(page)).toHaveCount(2);
  const later = notice(page, 'There are attached files');
  await expect(later).toContainText('factur-x.xml, mail 1.txt, mail 2.txt, mail 3.txt, and 3 more. They go');
  await expect(later.locator('bdi')).toHaveText(['factur-x.xml', 'mail 1.txt', 'mail 2.txt', 'mail 3.txt']);
  await expect(box(later)).not.toBeChecked();
  await expect(box(notice(page, 'There is an attached file'))).toBeChecked();
  expect(await attachedTo(await site.download(button(page, 'Download PDF')))).toEqual({ 'factur-x.xml': 'first' });

  await box(later).check();
  await expect(notice(page)).toHaveCount(1);
  await expect(notice(page)).toContainText('factur-x.xml × 2, ');
  await expect(box(page)).toBeChecked();
  expect(await attachedTo(await site.download(button(page, 'Download PDF')))).toEqual({
    'factur-x.xml': 'first', 'factur-x (2).xml': 'second', ...Object.fromEntries(names.map((name) => [name, name])),
  });
});

test('without a mouse the box in use stays in use, whatever it stands for by then', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(await withFiles('first.pdf', 'First', { 'one.txt': 'one' }));
  await site.tabTo(box(page));
  await page.keyboard.press('Space');
  await expect(box(page)).toBeChecked();

  // What comes in now is asked about above it.
  await site.paste(await withFiles('second.pdf', 'Second', { 'two.txt': 'two' }));
  await expect(notice(page)).toHaveCount(2);
  await expect(box(notice(page, 'one.txt'))).toBeFocused();
  await page.keyboard.press('Space');
  await expect(notice(page)).toHaveCount(1);
  await expect(box(page)).toBeFocused();
  await expect(box(page)).not.toBeChecked();
  await page.keyboard.press('Space');
  await expect(box(page)).toBeChecked();
  expect(await attachedTo(await site.download(button(page, 'Download PDF')))).toEqual({ 'one.txt': 'one', 'two.txt': 'two' });

  await site.paste(await withFiles('third.pdf', 'Third', { 'three.txt': 'three' }));
  await site.tabTo(box(notice(page, 'three.txt')));
  await page.keyboard.press('Space');
  await expect(notice(page)).toHaveCount(1);
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toBeChecked();
});

/** A double page that a program has cut in two: each half has all that was on it. */
const spread = rawPdf('spread.pdf', {
  ...rawPages(['', '']),
  1: '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(1) << /F (prices.csv) /EF << /F 10 0 R >> >>] >> >> >>',
  5: stream('BT /F1 20 Tf 60 742 Td (Left) Tj 595 0 Td (Right) Tj ET'),
  ...Object.fromEntries([0, 1].map((side) => [4 + 2 * side, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190 842] /CropBox [${595 * side} 0 ${595 * (side + 1)} 842] /Resources 3 0 R /Contents 5 0 R >>`])),
  10: stream('12;34'),
});

test('a file that waits to be handed over was made without what is included after it', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(spread);
  await button(page, 'Delete: Page 2').click();
  await button(page, 'Download PDF').click();
  const question = page.getByRole('alert');
  await expect(question).toContainText('Page 1 still holds a part of a deleted page.');
  await box(page).check();
  await expect(question).toBeHidden();
  await button(page, 'Download PDF').click();
  expect(await attachedTo(await site.download(button(page, 'Download as it is')))).toEqual({ 'prices.csv': '12;34' });
});

/** The file is being made for as long as what makes it has not come. Returns how to let it come. */
async function holdWork(page: Page): Promise<() => void> {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  await page.route(/\/assets\/assemble-/, (route) => arrived.then(() => route.fallback()));
  return arrive;
}

test('whoever saves with the key while the keyboard is on the box is still there afterwards', async ({ page, site }) => {
  const arrive = await holdWork(page);
  await site.open('/pdf-pages');
  await site.drop(await withFiles('invoice.pdf', 'Invoice', { 'factur-x.xml': DATA }));
  await site.tabTo(box(page));
  const saved = await site.download(async () => {
    await page.keyboard.press('ControlOrMeta+s');
    await expect(box(page)).toBeDisabled();
    await page.keyboard.press('Space');
    arrive();
  });
  expect(await attachedTo(saved)).toEqual({});
  await expect(box(page)).toBeEnabled();
  await expect(box(page)).toBeFocused();
  await expect(box(page)).not.toBeChecked();
});

test('once the file is being made it is too late to choose', async ({ page, site }) => {
  const arrive = await holdWork(page);
  await site.open('/pdf-pages');
  await site.drop(await withFiles('invoice.pdf', 'Invoice', { 'factur-x.xml': DATA }));
  await expect(box(page)).toBeEnabled();
  const saved = await site.download(async () => {
    await button(page, 'Download PDF').click();
    await expect(box(page)).toBeDisabled();
    arrive();
  });
  expect(await attachedTo(saved)).toEqual({});
  await expect(box(page)).toBeEnabled();
});
