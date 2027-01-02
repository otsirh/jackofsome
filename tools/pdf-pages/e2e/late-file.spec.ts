import { expect, pdf, png, readPdf, test, type Page } from '@jackofsome/e2e';

const LATE = 'The file has not arrived yet. It may still be on its way from the cloud or from another computer. We will go on with it as soon as it is here.';
/** The pages in the order they are shown, each with its number and where it comes from. */
const pages = (page: Page) => page.getByRole('listitem');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const message = (page: Page) => page.getByRole('alert');

test('a file that does not arrive lets the others go first after ten seconds, and its pages come where it was given', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/pdf-pages');
  const letCome = await site.holdFile('far.pdf');
  // From here on time goes by only here, however long the computer takes for a step.
  await page.clock.pauseAt('2100-01-01');
  await site.drop([await pdf('far.pdf', ['Far']), await pdf('here.pdf', ['Here']), png('drawing.png', 300, 200)]);
  await site.letTimePassUntil(page.getByText('Opening…'));
  await page.clock.runFor(9000);
  await expect(pages(page)).toHaveCount(0);
  await site.letTimePassUntil(message(page));
  await expect(message(page)).toHaveText(`far.pdf: ${LATE}`);
  await page.clock.resume();
  await expect(pages(page)).toHaveText(['1 here.pdf', '2 drawing.png']);
  // Nobody gets a file by mistake in which a part is missing.
  await expect(button(page, 'Download PDF')).toBeDisabled();

  await letCome();
  await expect(pages(page)).toHaveText(['1 far.pdf', '2 here.pdf', '3 drawing.png']);
  await expect(message(page)).toHaveCount(0);
  await expect(button(page, 'Undo')).toBeDisabled();
  const saved = await readPdf(await site.download(button(page, 'Download PDF')));
  expect(saved.pages.map(({ text }) => text)).toEqual(['Far', 'Here', '']);
});

test('whoever does not want to wait for it goes on without it, and it does not come in later either', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/pdf-pages');
  const letCome = [await site.holdFile('one.pdf'), await site.holdFile('two.pdf')];
  // Given alone, there is nothing yet that it could hold up.
  await site.drop(await pdf('one.pdf', ['One']));
  await page.clock.runFor(10_000);
  await expect(page.locator('.dropzone').getByRole('alert')).toHaveText(`one.pdf: ${LATE}`);
  await site.drop([await pdf('two.pdf', ['Two']), await pdf('here.pdf', ['Here'])]);
  await page.clock.runFor(1000);
  await expect(pages(page)).toHaveText(['1 here.pdf']);
  await expect(message(page)).toContainText('one.pdf and two.pdf: The files have not arrived yet.');

  await button(page, 'Go on without them').click();
  await expect(message(page)).toHaveCount(0);
  await expect(button(page, 'Download PDF')).toBeEnabled();
  for (const come of letCome) await come();
  const saved = await readPdf(await site.download(button(page, 'Download PDF')));
  expect(saved.pages.map(({ text }) => text)).toEqual(['Here']);
  await expect(pages(page)).toHaveText(['1 here.pdf']);
});

test('without a mouse the keyboard goes on to what there is to do then', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/pdf-pages');
  await site.holdFile('far.pdf');
  await site.drop(await pdf('far.pdf', ['Far']));
  await page.clock.runFor(10_000);
  await site.tabTo(button(page, 'Go on without it'));
  await page.keyboard.press('Enter');
  await expect(button(page, 'Choose files')).toBeFocused();

  await site.drop([await pdf('far.pdf', ['Far']), await pdf('here.pdf', ['Here'])]);
  await page.clock.runFor(10_000);
  await expect(pages(page)).toHaveText(['1 here.pdf']);
  await site.tabTo(button(page, 'Go on without it'));
  await page.keyboard.press('Enter');
  await expect(button(page, 'Download PDF')).toBeFocused();
});

test('everyone can use what is said of a file that does not arrive', { tag: '@accessibility' }, async ({ page, site }) => {
  await page.clock.install();
  await site.open('/pdf-pages');
  await site.holdFile('far.pdf');
  await site.drop(await pdf('far.pdf', ['Far']));
  await page.clock.runFor(10_000);
  await expect(button(page, 'Go on without it')).toBeVisible();
  await site.expectAccessible();
  await site.drop(await pdf('here.pdf', ['Here']));
  await expect(pages(page)).toHaveText(['1 here.pdf']);
  await expect(button(page, 'Go on without it')).toBeVisible();
  await site.expectAccessible();
});
