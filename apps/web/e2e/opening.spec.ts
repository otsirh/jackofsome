import { expect, jpeg, test, textFile } from '@jackofsome/e2e';

const files = { annotate: jpeg('photo.jpg', 40, 30), diff: textFile('notes.txt', 'Read me first'), json: textFile('data.json', '{"a":1}') };

for (const [tool, file] of Object.entries(files)) {
  test(`${tool} says that a file is on its way, but not if it is here in a moment`, async ({ page, site }) => {
    await page.clock.install();
    await site.open(`/${tool}`);
    const letGo = await site.holdNextFile();
    await page.clock.pauseAt('2100-01-01');
    await site.drop(file, page.locator('.dropzone, .text-pane').first());
    await page.clock.runFor(300);
    await expect(page.getByText('Opening…')).toHaveCount(0);
    await page.clock.runFor(200);
    await expect(page.getByText('Opening…')).toBeVisible();
    await page.clock.resume();
    await letGo();
    await expect(page.getByText('Opening…')).toHaveCount(0);
  });
}
