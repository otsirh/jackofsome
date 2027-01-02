import { expect, pdf, png, test, type Locator, type Page, type Site } from '@jackofsome/e2e';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const signatures = (page: Page) => page.getByRole('application', { name: 'Signature', exact: true });

/** Opens the dialog over a contract, for a signature that is made in this way. */
async function sign(page: Page, site: Site, way: 'Draw' | 'Type' | 'Photo'): Promise<Locator> {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await button(page, 'Signature').click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: way }).click();
  return dialog;
}

/** One message, which a screen reader reads out, in sight. */
async function expectMessage(dialog: Locator, text: string): Promise<void> {
  await expect(dialog.getByRole('alert')).toHaveText(text);
  await expect(dialog.getByRole('alert')).toBeInViewport();
}

async function placeIt(page: Page): Promise<void> {
  await button(page, 'Place signature').click();
  await expect(signatures(page)).toHaveCount(1);
  await expect(page.getByRole('dialog')).toBeHidden();
}

/** From now on the page reads this number everywhere on a canvas of more than so many pixels. What this returns puts an end to it. */
async function misread(page: Page, value: number, { above }: { above: number }): Promise<() => Promise<void>> {
  const stop = await page.evaluateHandle(({ value, above }) => {
    const { prototype } = CanvasRenderingContext2D;
    const { getImageData } = prototype;
    prototype.getImageData = function (x: number, y: number, width: number, height: number) {
      const image = getImageData.call(this, x, y, width, height);
      if (this.canvas.width * this.canvas.height > above) image.data.fill(value);
      return image;
    };
    return () => {
      prototype.getImageData = getImageData;
    };
  }, { value, above });
  return () => stop.evaluate((stop) => stop());
}

test('a photo in which no signature is found is told from an empty picture, and can be placed as it is', async ({ page, site }) => {
  const dialog = await sign(page, site, 'Photo');
  await site.give(png('empty.png', 300, 100, '#00000000'), dialog);
  await expectMessage(dialog, 'There is nothing to see in this photo. Choose another one.');
  await expect(button(page, 'Place signature')).toBeDisabled();

  // Pencil on paper, hardly darker than the paper itself.
  await site.give(png('pencil.png', 300, 100, (x, y) => (Math.abs(x - y * 2 - 50) < 3 ? '#b4b4b4' : '#cfcfcf')), dialog);
  await expectMessage(
    dialog,
    'No signature was found in the photo. Sign with a darker pen and take a closer photo in more light. To use this one as it is, turn off “Remove the white background”.',
  );
  await expect(button(page, 'Place signature')).toBeDisabled();

  await dialog.getByRole('checkbox', { name: 'Remove the white background' }).uncheck();
  await expect(dialog.getByRole('img', { name: 'Signature' })).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await placeIt(page);
});

test('a name of which nothing can be seen gets an answer', async ({ page, site }) => {
  const dialog = await sign(page, site, 'Type');
  const name = dialog.getByRole('textbox', { name: 'Name' });
  // A space without width and a sign that joins words. They come along when a name is copied from somewhere.
  await name.fill('\u200b\u2060');
  await button(page, 'Place signature').click();
  await expectMessage(dialog, 'Nothing of this name can be seen. Type it again.');

  await name.fill('Maria Petrova');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await placeIt(page);
});

test('a dot is no signature, and a line is', async ({ page, site }) => {
  const dialog = await sign(page, site, 'Draw');
  const pad = dialog.locator('canvas');
  await site.clickAt(pad, [150, 90]);
  await button(page, 'Place signature').click();
  await expectMessage(dialog, 'A dot is too small for a signature. Draw your signature, then place it.');
  await expect(signatures(page)).toHaveCount(0);

  await site.drag(pad, [40, 120], [240, 60]);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await placeIt(page);
});

test('a browser that has no room to draw the signature says so', async ({ page, site }) => {
  site.expectError(/The browser cannot draw a picture this large/);
  const dialog = await sign(page, site, 'Type');
  // This is what a phone does when it is short of memory: a large canvas takes drawing without a word and stays empty.
  const giveMemory = await misread(page, 0, { above: 50_000 });
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Maria Petrova');
  await button(page, 'Place signature').click();
  await expectMessage(dialog, 'The browser could not draw the signature. It may be short of memory: close other tabs and try again.');

  await giveMemory();
  await placeIt(page);
});

test('a photo and a name wait for a browser that does not let the page read its drawings', async ({ page, site }) => {
  const dialog = await sign(page, site, 'Photo');
  const message = dialog.getByRole('alert');
  // As in Firefox under its strictest protection, where all that a page reads is white.
  let allow = await misread(page, 255, { above: 0 });
  await site.give(png('photo.png', 300, 100, (x, y) => (Math.abs(x - y * 2 - 50) < 3 ? '#1c3296' : '#ffffff')), dialog);
  await expect(message).toContainText('This browser does not let the site read back what it has drawn.');
  await allow();
  await button(page, 'Try again').click();
  await expect(dialog.getByRole('img', { name: 'Signature' })).toBeVisible();
  await expect(message).toHaveCount(0);

  await dialog.getByRole('tab', { name: 'Type' }).click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Maria Petrova');
  allow = await misread(page, 255, { above: 0 });
  await button(page, 'Place signature').click();
  await expect(message).toContainText('This browser does not let the site read back what it has drawn.');
  await allow();
  await button(page, 'Try again').click();
  await expect(signatures(page)).toHaveCount(1);
});
