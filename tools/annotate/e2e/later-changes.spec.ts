import { expect, test, type Page, type Place } from '@jackofsome/e2e';
import { button, canvas, openPaper, RED, WIDTH } from './lines.ts';

/** Where that is said of a file. What floats over the picture only leads there. */
const outdated = (page: Page) => page.locator('[role=status]').filter({ hasText: 'The file was made without your latest changes. Download it again.' });

test('whoever goes on drawing while the picture is saved hears that the file is without that', async ({ page, site, looks }) => {
  await openPaper(page, site);
  await button(page, 'Box').click();
  const draw = (from: Place, to: Place) => site.drag(canvas(page), from, to, WIDTH);
  const reach = async (file: { bytes: Uint8Array }) => (await looks.picture(file)).find(RED, 60)!;
  await draw([40, 60], [140, 120]);
  const before = await canvas(page).boundingBox();

  const letGo = await site.holdNextFile();
  const first = await site.download(async () => {
    await button(page, 'Download').click();
    await draw([40, 300], [140, 360]);
    await letGo();
  });
  expect((await reach(first)).height).toBeLessThan(100);
  await expect(outdated(page)).toBeVisible();
  // Undo leads back to what is in the file, and the picture to where it was.
  await button(page, 'Undo').click();
  await expect(outdated(page)).toHaveCount(0);
  await expect.poll(() => canvas(page).boundingBox()).toBeNear({ y: before!.y }, 1);
  await button(page, 'Redo').click();
  await expect(outdated(page)).toHaveCount(0);

  expect((await reach(await site.download(button(page, 'Download')))).height).toBeGreaterThan(280);
  await expect(outdated(page)).toHaveCount(0);
});
