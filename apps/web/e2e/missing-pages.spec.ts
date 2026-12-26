import { expect, loseFiles, pdf, rawPages, rawPdf, readPdf, readZip, stream, test, type Page, type TestFile } from '@jackofsome/e2e';

const WIDTH = 595;
/** What is on the three pages. None of it is a word of the format, as "First" is. */
const TEXTS = ['Maria Petrova', 'Rent: 500', 'Sofia'];
const SAYS = 'This PDF is not complete: some of its pages are missing. The new file will have only the pages that are left.';
/** What was typed in pdf-compress the last time. */
const LIMIT = { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"10","unit":"kb"}' } };

/** Objects 4, 6 and 8 are the pages. Whichever of them is not in the list, what was on it is still in the file. There is no object 77. */
const listing = (kids: string, count: number): TestFile => rawPdf('contract.pdf', {
  ...rawPages(TEXTS),
  2: `<< /Type /Pages /Kids [${kids}] /Count ${count} >>`,
  // Nothing leads to this, so it is what pdf-compress can take away.
  10: stream('0'.repeat(20_000)),
});
/** The first page is missing, the second or the last one, and these are left. */
const LACKING: [file: TestFile, left: string[]][] = [
  [listing('77 0 R 6 0 R 8 0 R', 3), ['Rent: 500', 'Sofia']],
  [listing('4 0 R 77 0 R 8 0 R', 3), ['Maria Petrova', 'Sofia']],
  [listing('4 0 R 6 0 R 77 0 R', 3), ['Maria Petrova', 'Rent: 500']],
];

const papers = (page: Page) => page.getByRole('region', { name: /^Page \d$/ });
/** A screen reader reads it out as well. */
const notice = (page: Page) => page.getByRole('status').filter({ hasText: SAYS });
const textsIn = async (file: Pick<TestFile, 'bytes'>) => (await readPdf(file)).pages.map(({ items }) => items.map(({ text }) => text).join(' '));

test('pdf-sign works on the pages that are left of a PDF, and says that some are missing', async ({ page, site }) => {
  for (const [file, left] of LACKING) {
    await site.open('/pdf-sign');
    await site.drop(file);
    await expect(papers(page)).toHaveCount(2);
    await expect(notice(page)).toBeInViewport();
    await site.clickAt(papers(page).last(), [120, 300], WIDTH);
    await page.keyboard.type('Signed');
    await page.keyboard.press('Escape');
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    expect(await textsIn(saved)).toEqual([left[0], `${left[1]} Signed`]);
  }
  // Nothing can tell how well a text on a page can be read.
  await site.expectAccessible({ except: '[data-item]' });
});

test('pdf-redact works on the pages that are left, and nothing of a missing one gets into the new file', async ({ page, site }) => {
  for (const [file, left] of LACKING) {
    const missing = TEXTS.find((text) => !left.includes(text))!;
    expect(file).toHold(missing);
    await site.open('/pdf-redact');
    await site.drop(file);
    await expect(papers(page)).toHaveCount(2);
    await expect(notice(page)).toBeInViewport();
    // Higher than the line. Of a low box axe sees on a phone only how close its corners are, and not how much room each has for a finger.
    await site.drag(papers(page).first(), [50, 60], [300, 130], WIDTH);
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    await expect(page.getByRole('status').filter({ hasText: 'Downloaded and checked' })).toBeVisible();
    expect(await textsIn(saved)).toEqual(['', left[1]]);
    for (const gone of [missing, left[0]!]) expect(saved).not.toHold(gone);
  }
  await site.expectAccessible();
});

test('pdf-pages has a tile for each page that is left, and says which file lacks some', async ({ page, site }) => {
  for (const [file, left] of LACKING) {
    await site.open('/pdf-pages');
    await site.drop([await pdf('annex.pdf', ['Annex']), file]);
    await expect(page.getByRole('button', { name: /^Page \d\. / })).toHaveCount(3);
    await expect(notice(page)).toBeInViewport();
    await expect(notice(page)).toHaveText(/^contract\.pdf: This PDF/);
    await expect(page.getByText('cannot be shown here')).toBeHidden();
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    expect(await textsIn(saved)).toEqual(['Annex', ...left]);
  }
  await site.expectAccessible();
});

test('pdf-compress makes the pages that are left smaller, and says that some are missing', async ({ page, site }) => {
  for (const [file, left] of LACKING) {
    await site.open('/pdf-compress', LIMIT);
    await site.drop(file);
    await expect(notice(page)).toBeInViewport();
    await expect(page.getByText('2 pages')).toBeVisible();
    expect(await textsIn(await site.download(page.getByRole('button', { name: 'Download' })))).toEqual(left);
  }
  await site.expectAccessible();

  // Each of several files is read again as it came.
  await site.open('/pdf-compress', LIMIT);
  await site.drop([await pdf('annex.pdf', ['Annex']), ...LACKING.map(([{ bytes }], index) => ({ name: `${index}.pdf`, bytes }))]);
  await expect(notice(page)).toHaveCount(3);
  await expect(page.getByRole('listitem').filter({ hasText: 'annex.pdf' })).not.toContainText('not complete');
  const files = readZip(await site.download(page.getByRole('button', { name: 'Download all' })));
  expect(await Promise.all(files.map(textsIn))).toEqual([['Annex'], ...LACKING.map(([, left]) => left)]);
});

test('the pages that are left are found also if the part of the site that looks for them comes late', async ({ page, site, browserName }) => {
  if (browserName === 'chromium') site.expectError(/^console\.error: Failed to load resource/);
  await site.open('/pdf-sign');
  const bringBack = await loseFiles(page, /\/assets\/lost-pages-/, 'no answer');
  await site.drop(LACKING[0]![0]);
  await expect(page.getByRole('alert')).toHaveText('Part of the site did not load. Check the connection and try again.');
  bringBack();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(papers(page)).toHaveCount(2);
  await expect(notice(page)).toBeInViewport();
});

test('a PDF whose only page is missing is turned down as one without pages', async ({ page, site }) => {
  site.expectError(/Error: no-pages/);
  for (const tool of ['pdf-sign', 'pdf-redact', 'pdf-pages', 'pdf-compress']) {
    await site.open(`/${tool}`);
    await site.drop(listing('77 0 R', 1));
    await expect(page.getByRole('alert')).toContainText('No pages were found in this PDF. Create it again, or ask the sender for a new one.');
  }
});
