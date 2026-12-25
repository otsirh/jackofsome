import { expect, png, test } from '@jackofsome/e2e';

const WIDTH = 600;

test('a box is drawn while everything on the page is selected', async ({ page, site, looks }) => {
  await site.open('/annotate');
  await site.drop(png('white.png', WIDTH, 400));
  await page.getByRole('button', { name: 'Box' }).click();
  const picture = page.getByRole('img', { name: 'Image with annotations' });
  await site.selectAll(picture);
  await site.drag(picture, [100, 100], [300, 200], WIDTH);
  // Otherwise Ctrl+C would copy the text of the page, and not the picture.
  expect(await site.selectedText()).toBe('');
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  // The line has a thickness, which is larger on a phone.
  expect((await looks.picture(saved)).find('#e0261b')).toBeNear({ x: 100, y: 100, width: 200, height: 100 }, 8);
});
