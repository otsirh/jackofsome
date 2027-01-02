import { expect, heic, test, type Paint } from '@jackofsome/e2e';

const COLORS = ['#e61e1e', '#1ec828', '#1e32dc', '#f0961e', '#808080', '#c87864', '#5aa03c', '#fafafa'];
/** The same photo as Safari and all programs of Apple show it on a screen that is not for HDR: with about half the light (macOS 27.3). */
const BY_APPLE = ['#ad1414', '#15961c', '#1323a4', '#b36e14', '#626262', '#97594a', '#43792c', '#b8b8b8'];
const paint: Paint = (x, y, width, height) => COLORS[Math.floor((y * 2) / height) * 4 + Math.floor((x * 4) / width)]!;

for (const [camera, hdr] of [['Canon', 'pq'], ['Sony or Nikon', 'hlg']] as const) {
  test(`a photo for HDR from a ${camera} is not flat and dark`, async ({ page, site, looks, browserName }) => {
    await site.open('/resize');
    await site.drop(heic('camera.heic', 256, 128, paint, { hdr }));
    await page.getByRole('button', { name: 'PNG', exact: true }).click();
    const saved = await looks.picture(await site.download(page.getByRole('button', { name: 'Download', exact: true })));
    const [meant, within] = browserName === 'webkit' ? [BY_APPLE, 12] : [COLORS, 6];
    meant.forEach((color, index) => expect(saved.at((index % 4) * 64 + 32, index < 4 ? 32 : 96), COLORS[index]).toBeColor(color, within));
  });
}
