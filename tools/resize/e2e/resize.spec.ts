import { expect, grain, jpeg, png, quarters, readCameraNotes, readZip, test } from '@jackofsome/e2e';

const COLORS = quarters('#c03030', '#30a050', '#3050c0', '#e0c040');
/** From a phone held upright, which stores the picture on its side and notes where it was taken. */
const photo = jpeg('Плаж.jpg', 600, 800, COLORS, { orientation: 6, camera: 'Sample 1', location: [42.6977, 23.3219], taken: '2026:12:25 10:30:00' });

test('a photo dropped on the home page comes out smaller, upright, and without where it was taken', async ({ page, site, looks }) => {
  await site.open('/');
  await site.drop(photo);
  await page.getByRole('button', { name: 'Resize and convert images' }).click();
  await expect(page).toHaveTitle('Resize and convert images · jackofsome');

  await page.getByLabel('Longest side up to').fill('400');
  await expect(page.getByRole('listitem')).toContainText('300 × 400');
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));

  expect(saved.name).toBe('Плаж.jpg');
  expect(saved.bytes.length).toBeLessThan(photo.bytes.length);
  expect(await looks.picture(saved)).toLookLike(await looks.picture(png('expected.png', 300, 400, COLORS)), { within: 10, except: 0.02 });
  expect(readCameraNotes(saved)).toEqual({});
});

test('a heavy photo comes out under the size asked for', async ({ page, site, looks }) => {
  await site.open('/resize');
  await site.drop(jpeg('busy.jpg', 800, 600, grain, { quality: 0.95 }));
  await page.getByRole('textbox', { name: 'File up to' }).fill('80');
  await page.getByRole('combobox', { name: 'File up to' }).selectOption('kb');
  await expect(page.getByRole('listitem').locator('strong')).toHaveText(/^\d\d kB$/);

  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.bytes.length).toBeLessThanOrEqual(80_000);
  // Not much smaller either: the limit is there to be used.
  expect(saved.bytes.length).toBeGreaterThan(40_000);
  const { width, height } = await looks.picture(saved);
  expect(width / height).toBeCloseTo(4 / 3, 1);
});

test('several images become PNG and come in one archive', async ({ page, site, looks }) => {
  await site.open('/');
  await site.drop([photo, png('екран.png', 300, 200, COLORS)]);
  await page.getByRole('button', { name: 'Resize and convert images' }).click();
  await page.getByRole('button', { name: 'PNG', exact: true }).click();

  const archive = await site.download(page.getByRole('button', { name: 'Download all' }));
  expect(archive.name).toBe('images.zip');
  const [first, second, ...rest] = readZip(archive);
  expect([first!.name, second!.name, rest]).toEqual(['Плаж.png', 'екран.png', []]);
  expect(await looks.picture(first!)).toLookLike(await looks.picture(png('expected.png', 600, 800, COLORS)), { within: 10, except: 0.02 });
  expect(await looks.picture(second!)).toLookLike(await looks.picture(png('expected.png', 300, 200, COLORS)), { within: 1 });
});

test('everyone can use it', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/resize');
  await site.expectAccessible();
  await site.drop([photo, png('екран.png', 300, 200)]);
  await expect(page.getByRole('button', { name: 'Download: екран.png' })).toBeEnabled();
  await site.expectAccessible({ except: '[aria-pressed=true]' });
});

// In light colours the green of this tool on a tint of itself is 4.09 to 1, and 4.5 is needed: `.btn[aria-pressed]` in the kit.
// Once that is mended, the test above can do without `except`, and this one can go.
test.fail('the button of the chosen format can be read', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/resize');
  await site.drop(png('екран.png', 300, 200));
  await expect(page.getByRole('button', { name: 'JPG' })).toBeVisible();
  await site.expectAccessible();
});
