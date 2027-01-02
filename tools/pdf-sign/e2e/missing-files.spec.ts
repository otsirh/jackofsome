import { ageBrowser, expect, loseFiles, outsideFont, pdf, rawPages, rawPdf, readPdf, stream, test, type Page } from '@jackofsome/e2e';

const field = (bottom: number, name: string) => `<< /Type /Annot /Subtype /Widget /F 4 /Rect [60 ${bottom} 260 ${bottom + 20}] /FT /Tx /T ${name} >>`;
/** The name of its second field is no text. To show such a form, the tool takes a part of the site that it does without otherwise. */
const form = rawPdf('form.pdf', {
  ...rawPages(['Form'], '/Annots [10 0 R 11 0 R]'),
  1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R 11 0 R] >> >>',
  10: field(600, '(name)'),
  11: field(500, 'null'),
});

const download = (page: Page) => page.getByRole('button', { name: 'Download PDF' });
const again = (page: Page) => page.getByRole('button', { name: 'Try again' });
const missing = (page: Page) => page.getByRole('alert').filter({ hasText: 'Part of the site did not load. Check the connection and try again.' });

/** Returns what brings the connection back. */
async function disconnect(page: Page, where: string): Promise<() => Promise<void>> {
  if (where === 'in an old one') {
    // Without a connection Firefox would not ask for the file with which `ageBrowser()` makes the worker old either.
    const bringBack = await loseFiles(page, /\/((assets|tool-assets)\/.*)?$/, 'no answer');
    return async () => bringBack();
  }
  await page.context().setOffline(true);
  return () => page.context().setOffline(false);
}

test('a form waits for the parts of the site that it takes to open and to save it, and is not called damaged', async ({ page, site }) => {
  // Chromium has words of its own for it as well.
  site.expectError(/Error: failed|Failed to load resource/);
  await site.open('/pdf-sign');
  const bringBackOpening = await loseFiles(page, /\/assets\/odd-form-/, 'no answer');
  const bringBackSaving = await loseFiles(page, /\/assets\/export-/, 'no answer');
  await site.drop(form);
  await expect(missing(page)).toBeVisible();
  bringBackOpening();
  await again(page).click();
  await page.getByRole('textbox', { name: 'name' }).fill('Maria');
  await expect(missing(page)).toBeHidden();

  await download(page).click();
  await expect(missing(page)).toBeVisible();
  bringBackSaving();
  const saved = await site.download(again(page));
  expect((await readPdf(saved)).pages[0]!.annotations).toContainEqual(expect.objectContaining({ field: 'name', value: 'Maria' }));
});

test('in an old browser, which gives up on every script that has not come, the work on a PDF can be saved at the next try all the same', async ({ page, site }) => {
  // Chromium has words of its own for it as well.
  site.expectError(/Error: failed|Failed to load resource/);
  await ageBrowser(page);
  await site.open('/pdf-sign');
  const bringBack = await loseFiles(page, /\/assets\/export-/, 'no answer');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await site.clickAt(page.getByRole('region', { name: 'Page 1' }), [120, 300], 595);
  await page.keyboard.type('Signed');
  await page.keyboard.press('Escape');
  await download(page).click();
  await expect(missing(page)).toBeVisible();
  bringBack();
  const saved = await site.download(again(page));
  expect((await readPdf(saved)).pages[0]!.items.map(({ text }) => text)).toEqual(['Contract', 'Signed']);
});

for (const where of ['in a browser of today', 'in an old one']) {
  test(`one message is enough when a page and the new file both wait for the connection: ${where}`, async ({ page, site }) => {
    // Chromium and Safari have words of their own for it as well.
    site.expectError(/Error: offline|Failed to load resource/);
    const sheet = page.getByRole('region', { name: 'Page 1' });
    if (where === 'in an old one') await ageBrowser(page);
    await site.open('/pdf-sign');
    // Whatever it takes to open a file and to save it is here from then on.
    await site.drop(await pdf('first.pdf', ['First']));
    await expect(sheet).toBeVisible();
    await site.download(download(page));
    await page.getByRole('link', { name: 'jackofsome' }).click();
    const connect = await disconnect(page, where);
    await site.drop(rawPdf('letter.pdf', {
      ...rawPages(['']),
      3: '<< /Font << /F1 6 0 R >> >>',
      5: stream('BT /F1 30 Tf 60 742 Td <738B4F1F> Tj ET'),
      ...outsideFont(6),
    }));
    await page.getByRole('button', { name: 'Fill and sign PDF', exact: true }).click();
    const message = page.getByRole('alert');
    const reason = 'There is no connection. We will try again as soon as it is back.';
    await expect(message).toHaveText(reason);

    // In a font that is not here either.
    await site.clickAt(sheet.locator('[data-tool]'), [120, 300], 595);
    await page.keyboard.type('سلام');
    await download(page).click();
    await expect(message).toHaveText(`The file has not been saved yet. Your changes are still here. ${reason}`);

    const saved = await site.download(connect);
    expect(saved.name).toBe('letter-filled.pdf');
    await expect(sheet).not.toContainText('This page cannot be shown whole yet.');
    await expect(message).toBeHidden();
  });
}
