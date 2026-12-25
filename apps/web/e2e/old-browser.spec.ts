import { ageBrowser, expect, jpeg, png, test, textFile, textOf } from '@jackofsome/e2e';

// The PDF tools have a test of this kind each, in their own folders.
test('pictures and texts are worked on in an old browser', async ({ page, site, looks }) => {
  await ageBrowser(page);

  await site.open('/resize');
  await site.drop(jpeg('photo.jpg', 800, 600, '#c03030'));
  await page.getByRole('textbox', { name: 'Longest side up to' }).fill('400');
  await expect(page.getByRole('listitem')).toContainText('400 × 300');
  const smaller = await looks.picture(await site.download(page.getByRole('button', { name: 'Download' })));
  expect([smaller.width, smaller.height]).toEqual([400, 300]);

  await site.open('/annotate');
  await site.drop(png('shot.png', 600, 400));
  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 100], [300, 200], 600);
  const marked = await looks.picture(await site.download(page.getByRole('button', { name: 'Download' })));
  expect(marked.find('#e0261b')).toBeNear({ x: 100, y: 100, width: 200, height: 100 }, 8);

  await site.open('/json');
  await site.drop(textFile('data.json', '{"id":12345678901234567890}'), page.getByRole('textbox', { name: 'JSON' }));
  await page.getByRole('button', { name: 'Formatted' }).click();
  expect(textOf(await site.download(page.getByRole('button', { name: 'Download' })))).toBe('{\n  "id": 12345678901234567890\n}');

  await site.open('/diff');
  await page.getByRole('textbox', { name: 'Old version' }).fill('Rent: 500\nPaid');
  await page.getByRole('textbox', { name: 'New version' }).fill('Rent: 550\nPaid');
  await expect(page.getByRole('status')).toHaveText('1 line changed');
});
