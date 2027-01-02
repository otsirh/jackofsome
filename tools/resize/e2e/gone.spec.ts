import { expect, jpeg, test } from '@jackofsome/e2e';

test('what was made of a photo stays when the photo itself is gone', async ({ page, site, looks, browserName }) => {
  site.expectError(/^console\.error: Error: unreadable/);
  // Safari notes it in the console by itself when a file is not there.
  if (browserName === 'webkit') site.expectError(/^console\.error: Failed to load resource/);
  await site.open('/resize');
  const takeAway = await site.giveFromDisk(jpeg('photo.jpg', 400, 300));
  const all = page.getByRole('button', { name: 'Download', exact: true });
  const row = page.getByRole('listitem');
  await page.getByLabel('Longest side up to').fill('200');
  await expect(row).toContainText('200 × 150');
  // How large the photo was, how large the result is, and how much that saves.
  const facts = row.locator('p').filter({ hasText: ' × ' });
  const told = await facts.allTextContents();
  const total = await page.locator('.files-total').textContent();
  await takeAway();

  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  await expect(row.getByRole('alert')).toHaveText('The file could not be read. It may have been moved, deleted or changed since it was chosen. Choose it again.');
  await expect(row).toContainText('This was made with the previous settings.');
  await expect(facts).toHaveText(told);
  await expect(all).toBeDisabled();
  const kept = await site.download(row.getByRole('button', { name: 'Download: photo.jpg' }));
  expect(kept.name).toBe('photo.jpg');
  expect(await looks.picture(kept)).toMatchObject({ width: 200, height: 150 });

  // Whoever goes back to those settings has all of it as it was.
  await page.getByRole('button', { name: 'JPG', exact: true }).click();
  await expect(row.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.files-total')).toHaveText(total!);
  await expect(all).toBeEnabled();
});
