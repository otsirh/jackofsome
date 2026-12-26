import { expect, heic, HEIC_DECODER, holdFiles, png, test, withoutHeic, type Page } from '@jackofsome/e2e';

const photo = heic('IMG_0001.heic', 320, 240);
const row = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });

test('a HEIC photo whose decoder is long in coming lets the others go first, and says so after ten seconds', async ({ page, site }) => {
  const downloadAll = page.getByRole('button', { name: 'Download all' });
  const said = page.getByRole('alert');
  await withoutHeic(page);
  await page.clock.install();
  await site.open('/resize');
  const decoder = await holdFiles(page, HEIC_DECODER);
  await site.drop([photo, png('drawing.png', 300, 200)]);
  await expect(page.getByRole('button', { name: 'Download: drawing.png' })).toBeEnabled();
  // Nobody knows yet that the photo will not be there in a moment, so whoever wants all of them does not get them without it.
  await expect(row(page, photo.name)).toContainText('Working…');
  await expect(downloadAll).toBeDisabled();

  await page.clock.runFor(10_000);
  await expect(said).toHaveText('Part of the site has not loaded yet. The connection may be slow. The page goes on by itself as soon as the rest is here.');
  await expect(row(page, photo.name)).toContainText('Waiting…');
  expect((await site.download(downloadAll)).name).toBe('drawing.jpg');

  decoder.letGo();
  await site.download(page.getByRole('button', { name: 'Download: IMG_0001.heic' }));
  await expect(said).toHaveCount(0);
});
