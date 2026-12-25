import { expect, grain, jpeg, test } from '@jackofsome/e2e';

test('a photo called .png is known for the JPG it is, and does not come out heavier', async ({ page, site }) => {
  const photo = { ...jpeg('photo.jpg', 800, 600, grain, { quality: 0.3 }), name: 'photo.png' };
  await site.open('/resize');
  await site.drop(photo);
  const facts = page.getByRole('listitem').getByText(/^(JPG|PNG)$/);
  // What it is, and what it becomes.
  await expect(facts).toHaveText(['JPG', 'JPG']);
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.bytes.length).toBeLessThanOrEqual(photo.bytes.length);
});
