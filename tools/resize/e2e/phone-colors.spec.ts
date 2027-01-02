import { expect, heic, jpeg, test, type Paint, type TestFile } from '@jackofsome/e2e';

const COLORS = ['#e61e1e', '#1ec828', '#1e32dc', '#f0961e', '#808080', '#c87864', '#5aa03c', '#fafafa'];
/** The same ones in Display P3, as all browsers draw them. Some are beyond what there is in sRGB, and come as near to it as they can. */
const MEANT = ['#fb0000', '#00cc00', '#1733e5', '#ff9100', '#808080', '#d5735f', '#3da227', '#fafafa'];
const paint: Paint = (x, y, width, height) => COLORS[Math.floor((y * 2) / height) * 4 + Math.floor((x * 4) / width)]!;
const P3 = { displayP3: true };
const [WIDTH, HEIGHT] = [256, 128];

const plainJpeg = jpeg('plain.jpg', WIDTH, HEIGHT, paint, P3);
const plainHeic = heic('plain.heic', WIDTH, HEIGHT, paint, P3);
/** The same photo twice: with a map that says how much brighter each place may get on a screen for HDR, and without. */
const PHOTOS: [withMap: TestFile, without: TestFile][] = [
  [jpeg('android.jpg', WIDTH, HEIGHT, paint, { ...P3, gainMap: true }), plainJpeg],
  [heic('iphone.heic', WIDTH, HEIGHT, paint, { ...P3, gainMap: 'apple' }), plainHeic],
  [heic('standard.heic', WIDTH, HEIGHT, paint, { ...P3, gainMap: 'standard' }), plainHeic],
];

test.beforeEach(({ site }) => site.open('/resize'));

for (const photo of [plainJpeg, plainHeic]) {
  test(`a photo from an iPhone keeps its colors: ${photo.name}`, async ({ page, site, looks }) => {
    await site.drop(photo);
    await page.getByRole('button', { name: 'PNG', exact: true }).click();
    const saved = await looks.picture(await site.download(page.getByRole('button', { name: 'Download', exact: true })));
    MEANT.forEach((color, index) => expect(saved.at((index % 4) * 64 + 32, index < 4 ? 32 : 96), COLORS[index]).toBeColor(color, 6));
  });
}

test('whatever a photo holds for brighter screens, it comes out the same', async ({ page, site, looks }) => {
  for (const photos of PHOTOS) {
    const saved: TestFile[] = [];
    for (const photo of photos) {
      await site.drop(photo);
      await page.getByRole('button', { name: 'PNG', exact: true }).click();
      saved.push(await site.download(page.getByRole('button', { name: 'Download', exact: true })));
      await page.getByRole('button', { name: `Remove: ${photo.name}` }).click();
    }
    expect(await looks.picture(saved[0]!), photos[0].name).toLookLike(await looks.picture(saved[1]!), { within: 1 });
  }
});
