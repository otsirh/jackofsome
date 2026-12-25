import { expect, jpeg, png, test, textFile, type Page } from '@jackofsome/e2e';

const WIDTH = 600;
const shot = png('shot.png', WIDTH, 400);
const other = png('other.png', WIDTH, 300);
const QUESTION = 'You have changes you have not copied or downloaded. Discard them?';

const beside = (page: Page) => page.getByRole('link', { name: 'jackofsome' });
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' });

/** What the page asks from here on. Each question is answered with the next of these. */
function questions(page: Page, ...answers: boolean[]): string[] {
  const asked: string[] = [];
  page.on('dialog', async (dialog) => {
    asked.push(dialog.message());
    await (answers.shift() ? dialog.accept() : dialog.dismiss());
  });
  return asked;
}

test('another image takes the place of unsaved marks only after a question', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(shot);
  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 100], [300, 200], WIDTH);

  const asked = questions(page, false, false, true);
  await site.drop(other, beside(page));
  await expect.poll(() => asked).toEqual([QUESTION]);
  await site.paste(other);
  await expect.poll(() => asked).toEqual([QUESTION, QUESTION]);
  await expect(undo(page)).toBeEnabled();

  await site.drop(other, page.getByRole('main'));
  await expect(undo(page)).toBeDisabled();
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.name).toBe('other-marked.png');
});

test('marks made while another image is on its way are not lost, nor for an image that does not open', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(shot);
  await expect(undo(page)).toBeVisible();
  // As with a large photo from an iPhone, which takes some seconds.
  const letGo = await page.evaluateHandle(() => {
    const { createImageBitmap } = window;
    let open = () => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    window.createImageBitmap = async (...image: [ImageBitmapSource]) => gate.then(() => createImageBitmap(...image));
    return () => open();
  });
  await site.drop(other, beside(page));
  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 100], [300, 200], WIDTH);
  const asked = questions(page, false);
  await letGo.evaluate((letGo) => letGo());
  await expect.poll(() => asked).toEqual([QUESTION]);
  await expect(undo(page)).toBeEnabled();

  site.expectError(/console\.error/);
  await site.drop(textFile('broken.png', 'x'), beside(page));
  await expect(page.getByRole('alert')).toHaveText('This browser cannot open that image. Try a PNG or JPG.');
  expect(asked).toEqual([QUESTION]);
  await expect(undo(page)).toBeEnabled();
});

test('a photo called .png is saved as the photo it is', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop({ ...jpeg('photo.jpg', WIDTH, 400), name: 'photo.png' });
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.name).toBe('photo-marked.jpg');
});
