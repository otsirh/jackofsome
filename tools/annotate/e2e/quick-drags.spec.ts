import { expect, png, test, type Place } from '@jackofsome/e2e';

test('a quick drag goes to where it ends, although a busy phone tells only of its two ends', async ({ page, site, looks, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium lets a test press a pen and let it go somewhere else without a move');
  const canvas = page.getByRole('img', { name: 'Image with annotations' });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const flick = async (from: Place, to: Place) => (await site.hands(canvas, 600)).flick(from, to);
  await site.open('/annotate');
  await site.drop(png('white.png', 600, 400));

  await button('Box').click();
  await flick([100, 100], [200, 150]);
  await expect(button('Top left corner')).toBeVisible();
  // It is moved, and then pulled at its lower right corner.
  await flick([150, 100], [250, 150]);
  await flick([300, 200], [400, 300]);
  await button('Crop').click();
  await flick([50, 50], [500, 350]);

  const saved = await looks.picture(await site.download(button('Download')));
  expect(saved).toMatchObject({ width: 450, height: 300 });
  expect(saved.find('#e0261b')).toBeNear({ x: 150, y: 100, width: 200, height: 150 }, 4);
});
