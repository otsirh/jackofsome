import { expect, heic, test, withoutHeic, type TestFile } from '@jackofsome/e2e';

/** With one wrong byte, in the name of the part that says how large the picture is. */
function damaged({ name, bytes }: TestFile): TestFile {
  return { name: `damaged-${name}`, bytes: bytes.with(Buffer.from(bytes).indexOf('ispe'), 0) };
}

test('a photo that cannot be read because of a single byte says so, and holds up none of the others', async ({ page, site }) => {
  await withoutHeic(page);
  site.expectError(/libheif could not tell the size of the image/);
  await site.open('/resize');
  // With rows that are not a round number of bytes long the decoder's own code failed without a word, and everything waited for it.
  const photos = [1, 2].map((number) => heic(`IMG_000${number}.heic`, 318, 240, '#c03030'));
  await site.give([damaged(photos[0]!), ...photos]);
  await expect(page.getByRole('listitem').filter({ hasText: 'damaged-' }).getByRole('alert')).toHaveText('This browser cannot open this image.');
  await expect(page.getByRole('listitem').filter({ hasText: '318 × 240' })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Download all' })).toBeEnabled();
});
