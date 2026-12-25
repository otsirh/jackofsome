import { expect, jpeg, png, readCameraNotes, test, type Page } from '@jackofsome/e2e';

const RED = '#e0261b';
const WIDTH = 600;
/** White, with a dark pattern where a name would be. */
const isName = (x: number, y: number) => x >= 400 && x < 500 && y >= 300 && y < 320;
const shot = png('Екран.png', WIDTH, 400, (x, y) => (isName(x, y) && (x + y) % 4 < 2 ? '#102030' : '#ffffff'));

const canvas = (page: Page) => page.getByRole('img', { name: 'Image with annotations' });

test('a box is drawn and a name hidden on a picture dropped on the home page', async ({ page, site, looks }) => {
  await site.open('/');
  await site.drop(shot);
  await page.getByRole('button', { name: 'Mark up an image' }).click();

  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(canvas(page), [100, 100], [300, 200], WIDTH);
  await page.getByRole('button', { name: 'Hide' }).click();
  await site.drag(canvas(page), [390, 290], [510, 330], WIDTH);
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));

  expect(saved.name).toBe('Екран-marked.png');
  const look = await looks.picture(saved);
  expect([look.width, look.height]).toEqual([WIDTH, 400]);
  // The line has a thickness, which is larger on a phone.
  expect(look.find(RED)).toBeNear({ x: 100, y: 100, width: 200, height: 100 }, 8);
  expect(look.at(200, 150)).toBe('#ffffff');
  // One colour from edge to edge, with nothing left of what was there.
  expect(look.at(450, 310)).not.toBe('#ffffff');
  expect(look.part({ x: 392, y: 292, width: 116, height: 36 })).toLookLike(look.at(450, 310), { within: 0 });
});

test('text is written on a photo, which stays a photo and no longer says where it was taken', async ({ page, site, looks }) => {
  await site.open('/annotate');
  await site.drop(jpeg('photo.jpg', WIDTH, 400, '#e8e8e8', { location: [42.6977, 23.3219] }));
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(canvas(page), [200, 200], WIDTH);
  await page.getByRole('textbox', { name: 'Text' }).fill('Тук');
  await page.keyboard.press('Escape');
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));

  expect(saved.name).toBe('photo-marked.jpg');
  expect(readCameraNotes(saved)).toEqual({});
  const text = (await looks.picture(saved)).find(RED, 60)!;
  expect(text).toBeNear({ x: 200 }, 12);
  expect(text.y).toBeLessThan(200);
  expect(text.y + text.height).toBeGreaterThan(200);
});

test('everyone can use it', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/annotate');
  await site.expectAccessible();
  await site.drop(shot);
  await site.drag(canvas(page), [100, 100], [300, 200], WIDTH);
  await site.expectAccessible();
});
