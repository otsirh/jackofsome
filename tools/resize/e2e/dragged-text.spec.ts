import { expect, grain, png, test } from '@jackofsome/e2e';

test('a limit that is dragged into the other field is there and not in its own, and Undo puts it back', async ({ page, site }) => {
  const [size, side] = [page.getByRole('textbox', { name: 'File up to' }), page.getByRole('textbox', { name: 'Longest side up to' })];
  await site.open('/resize');
  await site.drop(png('photo.png', 300, 200, grain));
  await size.fill('1600');
  // The page has kept it. Now nobody has typed it here, and all that there is for Undo is what comes next.
  await site.open('/resize');
  await site.drop(png('photo.png', 300, 200, grain));
  await expect(size).toHaveValue('1600');
  for (const [act, limits] of [
    [() => site.dragText(size, '1600', side), ['', '1600']],
    [() => page.keyboard.press('ControlOrMeta+z'), ['1600', '']],
    [() => page.keyboard.press('ControlOrMeta+Shift+z'), ['', '1600']],
  ] as const) {
    await act();
    await expect(size).toHaveValue(limits[0]);
    await expect(side).toHaveValue(limits[1]);
  }
  // What the page keeps is what it shows.
  await site.open('/resize');
  await site.drop(png('photo.png', 300, 200, grain));
  await expect(side).toHaveValue('1600');
  await expect(size).toHaveValue('');
});
