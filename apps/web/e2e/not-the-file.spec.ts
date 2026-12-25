import { expect, pdf, png, test, type Page } from '@jackofsome/e2e';

const MESSAGE = 'This browser could not open the file. Reload the page and try again. If that does not help, update the browser or use another one.';

/** Takes away what a browser of today or tomorrow may lack, and what does not work without it. For after the page is opened. */
const forget = (page: Page, place: string, name: string) =>
  page.evaluate(([place, name]) => {
    Reflect.deleteProperty(place.split('.').reduce<object>((found, part) => Reflect.get(found, part) as object, globalThis), name);
  }, [place, name] as const);

test('a PDF that this browser cannot open is not called damaged', async ({ page, site }) => {
  site.expectError(/withResolvers/);
  for (const tool of ['pdf-sign', 'pdf-redact', 'pdf-pages', 'pdf-compress']) {
    await site.open(`/${tool}`);
    await forget(page, 'Promise', 'withResolvers');
    await site.drop(await pdf('contract.pdf', ['Contract']));
    await expect(page.getByRole('alert'), tool).toHaveText(tool === 'pdf-pages' ? `contract.pdf: ${MESSAGE}` : MESSAGE);
  }
});

// pdf.js has opened the file by then, and has said nothing against it.
test('a PDF that this browser cannot save is not called damaged', async ({ page, site }) => {
  site.expectError(/slice is not a function/);
  const contract = await pdf('contract.pdf', ['Contract']);

  await site.open('/pdf-pages');
  await site.drop(contract);
  await expect(page.getByRole('listitem').locator('canvas')).toBeVisible();
  await forget(page, 'Uint8Array.__proto__.prototype', 'slice');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expect(page.getByRole('alert')).toHaveText('contract.pdf could not be included. Remove its pages and try again.');

  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"","unit":"kb"}' } });
  await site.drop(contract);
  await expect(page.getByText('1 page', { exact: true })).toBeVisible();
  await forget(page, 'Uint8Array.__proto__.prototype', 'slice');
  await page.getByRole('textbox', { name: 'File up to' }).fill('1');
  await expect(page.getByRole('alert')).toHaveText(
    'The file could not be made smaller. If it opens in another program, print it to PDF from there and add the new file, or use another browser.',
  );
});

// Another kind of picture, which is what they are told to try otherwise, would not open either.
test('a picture that this browser cannot open is not called one of the wrong kind', async ({ page, site }) => {
  site.expectError(/createImageBitmap/);
  for (const tool of ['annotate', 'resize', 'pdf-pages']) {
    await site.open(`/${tool}`);
    await forget(page, 'globalThis', 'createImageBitmap');
    await site.drop(png('shot.png', 60, 40));
    await expect(page.getByRole('alert'), tool).toHaveText(tool === 'pdf-pages' ? `shot.png: ${MESSAGE}` : MESSAGE);
  }

  // The photo of a signature.
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Signature' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Photo' }).click();
  await forget(page, 'globalThis', 'createImageBitmap');
  await site.give(png('signature.png', 60, 40), dialog);
  await expect(dialog.getByRole('alert')).toHaveText(MESSAGE);
});
