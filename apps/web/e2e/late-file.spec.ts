import { expect, pdf, png, test, textFile, type Page } from '@jackofsome/e2e';

const LATE = 'The file has not arrived yet. It may still be on its way from the cloud or from another computer. We will go on with it as soon as it is here.';
const box = (page: Page) => page.locator('.dropzone');
const row = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });

const firstPage = (page: Page) => page.getByRole('region', { name: 'Page 1' });
/** Those that open one file, each with a file for it, and where that is seen once it is open. */
const TOOLS = {
  annotate: { file: png('far.png', 40, 30), opened: (page: Page) => page.getByRole('img', { name: 'Image with annotations' }) },
  json: { file: textFile('far.json', '{"far": 1}'), opened: (page: Page) => page.getByText('Valid JSON') },
  'pdf-redact': { file: pdf('far.pdf', ['Far']), opened: firstPage },
  'pdf-sign': { file: pdf('far.pdf', ['Far']), opened: firstPage },
};
for (const [tool, { file, opened }] of Object.entries(TOOLS)) {
  test(`${tool} says after ten seconds that its file has not arrived yet, and opens it once it is here`, async ({ page, site }) => {
    await page.clock.install();
    await site.open(`/${tool}`);
    const far = await file;
    const letCome = await site.holdFile(far.name);
    await site.drop(far, page.locator('.dropzone, .text-pane'));
    await expect(page.getByText('Opening…')).toBeVisible();
    await page.clock.runFor(9000);
    await expect(page.getByText(LATE)).toHaveCount(0);
    await page.clock.runFor(1000);
    await expect(page.getByText(LATE)).toBeVisible();

    await letCome();
    await expect(opened(page)).toBeVisible();
    await expect(page.getByText(LATE)).toHaveCount(0);
  });
}

test('a file that does not arrive says so on the home page after ten seconds, and is looked into once it is here', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/');
  const letCome = await site.holdFile('far.pdf');
  await site.drop(await pdf('far.pdf', ['Far']));
  await expect(box(page)).toContainText('Loading…');
  await page.clock.runFor(9000);
  await expect(box(page).getByRole('alert')).toHaveCount(0);
  await page.clock.runFor(1000);
  await expect(box(page).getByRole('alert')).toHaveText(LATE);

  await letCome();
  await expect(box(page).getByRole('alert')).toContainText('What should we do with far.pdf?');
});

test('one of several that does not arrive goes by its name, and the tool works on the others meanwhile', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"10","unit":"kb"}' } });
  const letCome = await site.holdFile('far.pdf');
  await site.drop([await pdf('far.pdf', ['Far']), await pdf('here.pdf', ['Here'])]);
  await expect(box(page)).toContainText('Loading…');
  await page.clock.runFor(10_000);
  await expect(box(page).getByRole('alert')).toContainText('What should we do with these 2 files?');
  await page.clock.runFor(600);
  await page.getByRole('button', { name: 'Compress PDF' }).click();
  await expect(row(page, 'far.pdf')).toContainText('Opening…');
  await page.clock.runFor(1000);
  await expect(row(page, 'far.pdf')).toContainText(LATE);
  await expect(row(page, 'here.pdf')).toContainText('The file is already small enough.');

  await letCome();
  await expect(row(page, 'far.pdf')).toContainText('The file is already small enough.');
});
