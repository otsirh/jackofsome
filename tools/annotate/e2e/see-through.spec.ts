import { expect, heic, test, type Page } from '@jackofsome/e2e';

const [WIDTH, HEIGHT] = [330, 250];
const GREEN = '#208040';
/** Such a picture comes out of an iPhone when a person lifts somebody out of a photo. Here the left half of them is solid. */
const cutOut = heic('Рая.heic', WIDTH, HEIGHT, (x, y) => (x < 80 || x >= 240 || y < 60 || y >= 180 ? '#00000000' : x < 160 ? GREEN : `${GREEN}80`));

const canvas = (page: Page) => page.getByRole('img', { name: 'Image with annotations' });
const download = (page: Page) => page.getByRole('button', { name: 'Download' });

test('an iPhone picture with nothing around its subject keeps it that way', async ({ page, site, looks }) => {
  await site.open('/annotate');
  await site.drop(cutOut);
  const saved = await site.download(download(page));
  const look = await looks.picture(saved);
  expect(look.at(0, 0)).toBe('#00000000');
  expect(look.at(100, 120)).toBeColor(GREEN, 2);
  expect(look.at(200, 120)).toBeColor(`${GREEN}80`);
  expect([look.width, look.height]).toEqual([WIDTH, HEIGHT]);
  expect(saved.name).toBe('Рая-marked.png');

  // Of what is solid alone comes a photo again, which is many times lighter.
  await page.getByRole('button', { name: 'Crop' }).click();
  await site.drag(canvas(page), [90, 70], [150, 170], WIDTH);
  const cropped = await site.download(download(page));
  expect(cropped.name).toBe('Рая-marked.jpg');
  expect(await looks.picture(cropped)).toLookLike(GREEN);
});

test('one that could have been see-through and is not stays a photo', async ({ page, site, looks }) => {
  await site.open('/annotate');
  await site.drop(heic('Екран.heic', WIDTH, HEIGHT, GREEN, { layer: true }));
  const saved = await site.download(download(page));
  expect(saved.name).toBe('Екран-marked.jpg');
  expect(await looks.picture(saved)).toLookLike(GREEN);
});
