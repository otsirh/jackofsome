import { expect, pdf, readPdf, test, type Locator, type Page, type Site, type TestFile } from '@jackofsome/e2e';

const WIDTH = 595;
/** Most of its letters differ from others only in their dots. */
const NAME = 'فاطمة الزهراء بنت خالد';
/** What is said of letters that cannot be searched for. */
const UNREAD = /the file does not say/i;

const paper = (page: Page, number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true });
/** What stands in the list under a sentence. */
const listed = (panel: Locator, sentence: string) => panel.locator(`p:has-text("${sentence}") + ul > li`);

/** Writes the name on a page of this file, and saves it. */
async function sign(page: Page, site: Site, file: TestFile, number: number): Promise<TestFile> {
  await site.open('/pdf-sign');
  await site.drop(file);
  await site.clickAt(paper(page, number).locator('[data-tool]'), [200, 200], WIDTH);
  await page.keyboard.insertText(NAME);
  return site.download(page.getByRole('button', { name: 'Download PDF' }));
}

test('an Arabic name that was signed on two pages and is covered on one is found on the other', async ({ page, site }) => {
  // One after the other, as two people do it. Each brings a font of their own into the file.
  const once = await sign(page, site, await pdf('contract.pdf', ['', '']), 1);
  const twice = await sign(page, site, once, 2);
  const { pages } = await readPdf(twice);
  expect(pages.map(({ text }) => text)).toEqual([NAME, NAME]);

  await site.open('/pdf-redact');
  await site.drop(twice);
  const { x, y, width } = pages[0]!.items[0]!;
  await site.drag(paper(page, 1), [x - 10, y - 25], [x + width + 10, y + 15], WIDTH);
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const warning = page.getByRole('alert');
  await expect(listed(warning, 'there it can still be read')).toHaveText([`${NAME}Page 2`]);
  await expect(warning).not.toContainText(UNREAD);

  await warning.getByRole('button', { name: 'Cover it there too' }).click();
  await expect(warning).toContainText('Boxes added: 1.');
  await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const done = page.getByRole('status');
  await expect(listed(done, 'It is not there')).toHaveText([NAME]);
  await expect(done).not.toContainText(UNREAD);
});
