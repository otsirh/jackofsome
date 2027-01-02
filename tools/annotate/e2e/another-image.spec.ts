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

test('another image asks also about marks that were undone, because redo would bring them back', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(shot);
  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 100], [300, 200], WIDTH);
  await undo(page).click();

  const redo = page.getByRole('button', { name: 'Redo' });
  const asked = questions(page, false, true);
  await site.drop(other, beside(page));
  await expect.poll(() => asked).toEqual([QUESTION]);
  await expect(redo).toBeEnabled();
  await site.drop(other, beside(page));
  await expect(redo).toBeDisabled();
  expect(asked).toEqual([QUESTION, QUESTION]);
});

test('another image that does not arrive says so above the one that is open, and takes its place once it is here', async ({ page, site }) => {
  const late = page.getByText('The file has not arrived yet.');
  await page.clock.install();
  await site.open('/annotate');
  await site.drop(shot);
  await expect(undo(page)).toBeVisible();
  const letCome = await site.holdFile('other.png');
  // From here on time goes by only here, however long the computer takes for a step.
  await page.clock.pauseAt('2100-01-01');
  await site.drop(other, beside(page));
  await site.letTimePassUntil(page.getByText('Opening…'));
  await page.clock.runFor(9000);
  await expect(late).toHaveCount(0);
  await site.letTimePassUntil(late);
  await page.clock.resume();
  expect((await site.download(page.getByRole('button', { name: 'Download' }))).name).toBe('shot-marked.png');

  await letCome();
  await expect(late).toHaveCount(0);
  expect((await site.download(page.getByRole('button', { name: 'Download' }))).name).toBe('other-marked.png');
});

test('marks made while another image is on its way are not lost, nor for an image that does not open', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(shot);
  await expect(undo(page)).toBeVisible();
  const letGo = await site.holdNextFile();
  await site.drop(other, beside(page));
  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 100], [300, 200], WIDTH);
  const asked = questions(page, false);
  await letGo();
  await expect.poll(() => asked).toEqual([QUESTION]);
  await expect(undo(page)).toBeEnabled();

  site.expectError(/console\.error/);
  await site.drop(textFile('broken.png', 'x'), beside(page));
  await expect(page.getByRole('alert')).toHaveText('This browser cannot open that image. Try a PNG or JPG.');
  expect(asked).toEqual([QUESTION]);
  await expect(undo(page)).toBeEnabled();
});

test('an image that comes too late takes the place of nothing, and nobody is asked about it', async ({ page, site }) => {
  await site.open('/annotate');
  // As soon as an image is not wanted, it is let go of: a photo takes tens of megabytes.
  const freed = await page.evaluateHandle((width) => {
    const freed = { count: 0 };
    const { close } = ImageBitmap.prototype;
    ImageBitmap.prototype.close = function () {
      // Whatever else is let go of while the file is written is not one of the images.
      if (this.width === width) freed.count++;
      close.call(this);
    };
    return freed;
  }, WIDTH);
  const expectFreed = (count: number) => expect.poll(async () => (await freed.jsonValue()).count).toBe(count);

  const late = [await site.holdNextFile()];
  await site.drop(textFile('broken.png', 'x'));
  late.push(await site.holdNextFile());
  await site.drop(shot);
  await site.drop(other);
  await expect(undo(page)).toBeVisible();
  for (const letGo of late) await letGo();
  await expectFreed(1);
  expect((await site.download(page.getByRole('button', { name: 'Download' }))).name).toBe('other-marked.png');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 100], [300, 200], WIDTH);
  const letGo = await site.holdNextFile();
  await site.drop(shot, beside(page));
  const asked = questions(page, true);
  await beside(page).click();
  await expect(page).toHaveTitle('jackofsome');
  await letGo();
  await expectFreed(3);
  // Only whether to leave.
  expect(asked).toEqual([QUESTION]);
});

test('a photo called .png is saved as the photo it is', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop({ ...jpeg('photo.jpg', WIDTH, 400), name: 'photo.png' });
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.name).toBe('photo-marked.jpg');
});
