import { expect, heic, jpeg, pdf, png, test, type TestFile } from '@jackofsome/e2e';

const [WIDTH, HEIGHT] = [320, 256];
const INK = '#102030';
/** Two strokes on white paper. The lower one is in the last rows, which are what goes missing first. */
const paint = (x: number, y: number) => (x >= 40 && x < 280 && ((y >= 32 && y < 64) || y >= HEIGHT - 8) ? INK : '#ffffff');

const photo = jpeg('photo.jpg', WIDTH, HEIGHT, paint);
/** Some programs leave out the two bytes that end a JPEG. Nothing of the picture is missing then. */
const endless = { name: 'endless.jpg', bytes: photo.bytes.subarray(0, -2) };
/** What a download or a copy leaves behind when it stops half-way. */
const half = ({ name, bytes }: TestFile): TestFile => ({ name: `half-${name}`, bytes: bytes.subarray(0, bytes.length / 2) });

test('half a photo of a signature is said to be incomplete and cannot be placed, and a whole one is all there', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['']));
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  const place = dialog.getByRole('button', { name: 'Place signature' });
  const signature = dialog.getByRole('img', { name: 'Signature' });
  for (const whole of [png('screen.png', WIDTH, HEIGHT, paint), heic('IMG_0001.heic', WIDTH, HEIGHT, paint), endless]) {
    // Each in a new dialog, because half a photo leaves the signature from the one before it where it is.
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Signature' }).click();
    await dialog.getByRole('tab', { name: 'Photo' }).click();
    await site.give(half(whole), dialog);
    await expect(dialog.getByRole('alert')).toHaveText('The file is not complete: part of the image is missing. Download or copy it again.');
    await expect(signature).toBeHidden();
    await expect(place).toBeDisabled();

    await site.give(whole, dialog);
    await expect(place).toBeEnabled();
    // Cut to the ink, from the first row of it to the last.
    expect(await signature.evaluate((image: HTMLImageElement) => image.decode().then(() => [image.naturalWidth, image.naturalHeight])), whole.name).toEqual([240, HEIGHT - 32]);
  }

  await place.click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const ink = (await looks.pdf(saved)).find(INK, 40)!;
  expect(ink.width / ink.height).toBeCloseTo(240 / (HEIGHT - 32), 1);
});
