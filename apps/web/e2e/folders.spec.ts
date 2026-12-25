import { expect, jpeg, pdf, png, test, textFile, type Page, type TestFile } from '@jackofsome/e2e';

// What a page is given for a folder differs from one browser to the next, and the kit's own tests know all three. A real
// folder can be dropped in a test only in Chromium.
test.skip(({ browserName }) => browserName !== 'chromium');

const { bytes: photo } = jpeg('photo.jpg', 40, 30);
const photos = (count: number): TestFile[] => Array.from({ length: count }, (_, index) => ({ name: `${index + 1}.jpg`, bytes: photo }));
const tiles = (page: Page) => page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / });

test('a folder dropped on the home page goes to a tool with every photo that is in it', async ({ page, site }) => {
  await site.open('/');
  await site.dropFolder('Holiday', [...photos(130), textFile('.DS_Store', 'Left by the system')]);
  await expect(page.getByRole('alert')).toHaveText(/^What should we do with Holiday\?/);
  await page.getByRole('button', { name: 'Resize and convert images' }).click();

  await expect(page.getByRole('listitem').locator('bdi')).toHaveText(photos(130).map(({ name }) => name));
  // Of what the system keeps in there for itself, nobody has to hear.
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('the files in a folder and in the folders in it become pages in the order they have there, and what is left out is named', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.dropFolder('Contracts', [
    await pdf('2.pdf', ['Second']), await pdf('10/annex.pdf', ['Tenth, the annex']), png('10/signature.png', 40, 30), await pdf('1.pdf', ['First']),
    textFile('10/letter.docx', 'A letter'), textFile('film.mov', 'A film'),
  ]);
  await expect(tiles(page)).toHaveCount(4);
  expect(await tiles(page).evaluateAll((all) => all.map((tile) => tile.getAttribute('aria-label')))).toEqual(
    ['Page 1. 1.pdf', 'Page 2. 2.pdf', 'Page 3. annex.pdf', 'Page 4. signature.png'],
  );
  await expect(page.getByRole('alert')).toHaveText('This tool cannot open letter.docx and film.mov, so they were left out.');

  // Of the next files there is nothing to say.
  await site.drop(await pdf('last.pdf', ['Last']), page.locator('main'));
  await expect(tiles(page)).toHaveCount(5);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a folder with nothing for a tool in it is said to be that', async ({ page, site }) => {
  const nothing = 'There is nothing in this folder that can be opened here.';
  await site.open('/');
  await site.dropFolder('Films', [textFile('film.mov', 'A film')]);
  await expect(page.getByRole('alert')).toHaveText(nothing);

  site.expectError(/^console\.error: Error: nothing$/);
  await site.open('/resize');
  await site.dropFolder('Texts', [textFile('notes.txt', 'Read me first')]);
  await expect(page.getByRole('listitem').locator('bdi')).toHaveText('Texts');
  await expect(page.getByRole('listitem').getByRole('alert')).toHaveText(nothing);
});

test('a tool for one file says that it was given a folder', async ({ page, site }) => {
  test.slow();
  const folder = 'This is a folder. Open it and drop the file that you need.';
  site.expectError(/^console\.error: Error: folder/);
  for (const tool of ['annotate', 'diff', 'json', 'pdf-compress', 'pdf-redact', 'pdf-sign']) {
    await site.open(`/${tool}`);
    await site.dropFolder('Contracts', [await pdf('contract.pdf', ['Contract'])], page.locator('.dropzone, .text-pane').first());
    await expect(page.getByRole('alert'), tool).toHaveText(folder);
  }

  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Signature' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Photo' }).click();
  await site.dropFolder('Signatures', [png('signature.png', 40, 30)], dialog.getByText('Choose a photo of your signature'));
  await expect(dialog.getByRole('alert')).toHaveText(folder);
});
